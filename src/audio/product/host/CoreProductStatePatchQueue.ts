import type { SnapshotReloadReason } from '../../CoreProductRuntimeAdapter';
import type { ProductResolvedStateApplyMode, ProductResolvedStateCommitReceipt } from '../ProductEngineTypes';

export type CoreProductStateApplyOptions = {
  forceFullSnapshot?: boolean;
  revision?: number;
  commitReason?: string;
  triggerCritical?: boolean;
  applyMode?: ProductResolvedStateApplyMode;
  /** Explicit trigger-critical legacy group-start commit; never infer from merged authored state. */
  sequencerTransportStartIntent?: boolean;
  /** Internal lifecycle fence, not part of a persisted Product commit. */
  isCurrent?: () => boolean;
};

export type CoreProductPatchApplyReceipt = Omit<ProductResolvedStateCommitReceipt, 'revision'>;

type PendingPatchReceipt = {
  resolve: (receipt: CoreProductPatchApplyReceipt) => void;
  reject: (error: unknown) => void;
};

type CoreProductStatePatchQueueOptions = {
  latestSliderState: () => Record<string, unknown> | null;
  applyProductState: (
    sliderState: Record<string, unknown>,
    fallbackReloadReason: SnapshotReloadReason,
    options?: CoreProductStateApplyOptions,
  ) => Promise<CoreProductPatchApplyReceipt>;
};

export class CoreProductStatePatchQueue {
  private pendingPatch: Record<string, unknown> | null = null;
  private pendingReason: SnapshotReloadReason | null = null;
  private flushQueued = false;
  private tail: Promise<void> = Promise.resolve();
  private generation = 0;
  private readonly pendingReceipts: PendingPatchReceipt[] = [];

  constructor(private readonly options: CoreProductStatePatchQueueOptions) {}

  apply(
    patch: Record<string, unknown>,
    fallbackReloadReason: SnapshotReloadReason,
    options?: CoreProductStateApplyOptions,
  ): Promise<CoreProductPatchApplyReceipt> {
    if (
      options?.forceFullSnapshot === true ||
      options?.triggerCritical === true ||
      typeof options?.revision === 'number' ||
      options?.applyMode === 'full-snapshot'
    ) {
      // Older ordinary edits can contribute disjoint fields, but the newer
      // critical revision wins any overlapping field. Submit at call time
      // rather than waiting for RAF, preserving order across awaited assets.
      const pending = this.takePending();
      const receipt = this.enqueue({ ...pending.patch, ...patch }, fallbackReloadReason, options);
      this.settlePending(receipt, pending.receipts);
      return receipt;
    }
    const pendingPatch = this.pendingPatch ?? (this.pendingPatch = {});
    Object.assign(pendingPatch, patch);
    this.pendingReason = fallbackReloadReason;
    const receipt = new Promise<CoreProductPatchApplyReceipt>((resolve, reject) => {
      this.pendingReceipts.push({ resolve, reject });
    });
    this.queueFlush();
    return receipt;
  }

  private queueFlush(): void {
    if (this.flushQueued) return;
    this.flushQueued = true;
    const flush = () => { void this.flushPendingPatch(); };
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(flush);
      return;
    }
    if (typeof queueMicrotask === 'function') { queueMicrotask(flush); return; }
    void Promise.resolve().then(flush);
  }

  /** Stop/dispose must not replay old queued edits into a new runtime. */
  invalidate(): void {
    this.generation += 1;
    const pending = this.takePending();
    const deferred: CoreProductPatchApplyReceipt = { applied: false, mode: 'deferred' };
    for (const { resolve } of pending.receipts) resolve(deferred);
  }

  private takePending() {
    const patch = this.pendingPatch;
    const reason = this.pendingReason ?? 'product-patch';
    const receipts = this.pendingReceipts.splice(0);
    this.pendingPatch = null;
    this.pendingReason = null;
    return { patch, reason, receipts };
  }

  private enqueue(
    patch: Record<string, unknown>, reason: SnapshotReloadReason, options?: CoreProductStateApplyOptions,
  ): Promise<CoreProductPatchApplyReceipt> {
    const generation = this.generation;
    const isCurrent = () => generation === this.generation;
    const receipt = this.tail.then(() => {
      if (!isCurrent()) throw Object.assign(new Error('Product state commit cancelled'), { name: 'AbortError' });
      return this.options.applyProductState(
        { ...(this.options.latestSliderState() ?? {}), ...patch }, reason, { ...options, isCurrent },
      );
    });
    this.tail = receipt.then(() => undefined, () => undefined);
    return receipt;
  }

  private settlePending(receipt: Promise<CoreProductPatchApplyReceipt>, pending: PendingPatchReceipt[]): void {
    void receipt.then(
      (result) => { for (const { resolve } of pending) resolve(result); },
      (error) => {
        for (const { resolve, reject } of pending) {
          if (error instanceof Error && error.name === 'AbortError') resolve({ applied: false, mode: 'deferred' });
          else reject(error);
        }
      },
    );
  }

  private flushPendingPatch(): void {
    this.flushQueued = false;
    const { patch, reason, receipts } = this.takePending();
    if (patch) this.settlePending(this.enqueue(patch, reason), receipts);
  }
}
