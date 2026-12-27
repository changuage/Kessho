import { creativeFlags, creativeFxEqual, encodeCreativeFx } from '../../coreProductCreativeFx';
import type { CoreProductEvent } from '../../coreProductEvents';
import { encodeCoreProductSnapshot, type CoreProductSnapshot } from '../../coreProductSnapshot';
import { buildCoreProductSnapshotDiff, type SnapshotReloadReason } from '../../CoreProductRuntimeAdapter';
import type { CoreProductSequencerClockRejoinMask } from '../../CoreProductHostSequencerClock';
import { fnv1a32Bytes } from '../../../debug/productStateDebugHash';
import type {
  ProductRuntimeSnapshotMetadata,
  ProductSnapshotAppliedReceipt,
} from '../ProductEngineTypes';
import { logEncodedSnapshotForDebug } from './CoreProductSnapshotDebug';

type CoreProductSnapshotRuntime = {
  postEvent(event: CoreProductEvent): void;
  postEvents?(events: readonly CoreProductEvent[]): void;
  loadSnapshot(
    encodedSnapshot: ArrayBuffer,
    metadata?: ProductRuntimeSnapshotMetadata,
    creativeFx?: ArrayBuffer,
  ): Promise<ProductSnapshotAppliedReceipt>;
  supportsCreativeLiveUpdate?: boolean;
  applyCreativeFx?(creativeFx: ArrayBuffer, metadata: ProductRuntimeSnapshotMetadata): Promise<ProductSnapshotAppliedReceipt>;
};

type CoreProductSnapshotLoadOptions = {
  runtime: CoreProductSnapshotRuntime;
  snapshot: CoreProductSnapshot;
  reason: SnapshotReloadReason;
  metadata?: Omit<ProductRuntimeSnapshotMetadata, 'encodedSnapshotHash'>;
  awaitAudioThreadAck?: boolean;
  nowMs: () => number;
  afterLoad?: () => void | Promise<void>;
};

export type CoreProductFullSnapshotResult = {
  mode: 'full-snapshot';
  snapshot: CoreProductSnapshot;
  reason: SnapshotReloadReason;
  cpuMs: number;
  receipt?: ProductSnapshotAppliedReceipt;
};

export type CoreProductSnapshotUpdateResult =
  | { mode: 'dirty-diff'; snapshot: CoreProductSnapshot; synthPartOrder?: number[] }
  | CoreProductFullSnapshotResult;

export type CoreProductSnapshotUpdateOptions = {
  runtime: CoreProductSnapshotRuntime;
  previousSnapshot: CoreProductSnapshot | null;
  nextSnapshot: CoreProductSnapshot;
  fallbackReloadReason: SnapshotReloadReason;
  pendingReloadReason: SnapshotReloadReason | null;
  forceFullSnapshot?: boolean;
  sequencerClockRejoinMask?: CoreProductSequencerClockRejoinMask;
  forwardRngDiffs?: boolean;
  metadata?: Omit<ProductRuntimeSnapshotMetadata, 'encodedSnapshotHash'>;
  awaitAudioThreadAck?: boolean;
  nowMs: () => number;
  afterFullSnapshotLoad?: () => void | Promise<void>;
};

export async function loadCoreProductSnapshot(options: CoreProductSnapshotLoadOptions): Promise<CoreProductFullSnapshotResult> {
  const startMs = options.nowMs();
  const encodedSnapshot = encodeCoreProductSnapshot(options.snapshot);
  const creative = options.snapshot.creativeFx ? encodeCreativeFx(options.snapshot.creativeFx) : undefined;
  let encodedSnapshotHash = fnv1a32Bytes(encodedSnapshot);
  if (creative?.byteLength) {
    // The receipt binds both records; legacy requests keep their old hash.
    const both = new Uint8Array(encodedSnapshot.byteLength + creative.byteLength);
    both.set(new Uint8Array(encodedSnapshot)); both.set(new Uint8Array(creative), encodedSnapshot.byteLength);
    encodedSnapshotHash = fnv1a32Bytes(both);
  }
  const metadata = options.awaitAudioThreadAck && options.metadata
    ? { ...options.metadata, encodedSnapshotHash }
    : undefined;
  const awaitReceipt = options.awaitAudioThreadAck === true;
  logEncodedSnapshotForDebug(options.snapshot, options.reason, encodedSnapshot, options.metadata);
  let receiptPromise: Promise<ProductSnapshotAppliedReceipt>;
  if (creative?.byteLength) {
    receiptPromise = options.runtime.loadSnapshot(encodedSnapshot, metadata, creative);
  } else if (metadata !== undefined) {
    receiptPromise = options.runtime.loadSnapshot(encodedSnapshot, metadata);
  } else {
    receiptPromise = options.runtime.loadSnapshot(encodedSnapshot);
  }
  const receipt = awaitReceipt ? await receiptPromise : undefined;
  if (!awaitReceipt) {
    void receiptPromise.catch((error: unknown) => {
      console.warn('Core Product snapshot application failed after host post:', error);
    });
  }
  await options.afterLoad?.();
  return {
    mode: 'full-snapshot',
    snapshot: options.snapshot,
    reason: options.reason,
    cpuMs: Math.max(0, options.nowMs() - startMs),
    ...(receipt ? { receipt } : {}),
  };
}

function loadSnapshotUpdate(options: CoreProductSnapshotUpdateOptions, reason: SnapshotReloadReason): Promise<CoreProductFullSnapshotResult> {
  return loadCoreProductSnapshot({
    runtime: options.runtime, snapshot: options.nextSnapshot, reason,
    metadata: options.metadata,
    awaitAudioThreadAck: options.awaitAudioThreadAck,
    nowMs: options.nowMs, afterLoad: options.afterFullSnapshotLoad,
  });
}

export async function applyCoreProductSnapshotUpdate(options: CoreProductSnapshotUpdateOptions): Promise<CoreProductSnapshotUpdateResult> {
  if (options.forceFullSnapshot) {
    return loadSnapshotUpdate(options, options.pendingReloadReason ?? options.fallbackReloadReason);
  }

  if (options.previousSnapshot) {
    const before = options.previousSnapshot, after = options.nextSnapshot;
    const creativeChanged = !creativeFxEqual(before.creativeFx, after.creativeFx);
    if (creativeChanged && before.creativeFx && after.creativeFx &&
        creativeFlags(before.creativeFx) === creativeFlags(after.creativeFx) &&
        options.runtime.supportsCreativeLiveUpdate && options.runtime.applyCreativeFx) {
      // Strip only our additive records for the existing legacy diff. Any
      // other changed field still uses an atomic full paired snapshot.
      const legacyBefore={...before,creativeFx:undefined},legacyAfter={...after,creativeFx:undefined};
      const legacy=buildCoreProductSnapshotDiff(legacyBefore,legacyAfter,{
        forwardRngDiffs:options.forwardRngDiffs,sequencerClockRejoinMask:options.sequencerClockRejoinMask,
      });
      if (legacy.applied && !legacy.events.length && !legacy.synthPartOrder) {
        const bytes=encodeCreativeFx(after.creativeFx);
        await options.runtime.applyCreativeFx(bytes,{
          revision:options.metadata?.revision??0,reason:options.metadata?.reason??'creative-fx',
          triggerCritical:options.metadata?.triggerCritical??false,encodedSnapshotHash:fnv1a32Bytes(bytes),
        });
        return { mode:'dirty-diff',snapshot:after };
      }
    }
    const diff = buildCoreProductSnapshotDiff(options.previousSnapshot, options.nextSnapshot, {
      forwardRngDiffs: options.forwardRngDiffs,
      sequencerClockRejoinMask: options.sequencerClockRejoinMask,
    });
    if (diff.applied) {
      if (diff.events.length > 0) {
        if (options.runtime.postEvents) {
          options.runtime.postEvents(diff.events);
        } else {
          for (const event of diff.events) options.runtime.postEvent(event);
        }
      }
      return { mode: 'dirty-diff', snapshot: options.nextSnapshot, ...(diff.synthPartOrder && { synthPartOrder: diff.synthPartOrder }) };
    }
    return loadSnapshotUpdate(options, options.pendingReloadReason ?? diff.reason ?? options.fallbackReloadReason);
  }

  return loadSnapshotUpdate(options, 'initial-snapshot');
}
