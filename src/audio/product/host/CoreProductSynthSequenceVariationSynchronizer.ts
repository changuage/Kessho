import {
  normalizeSynthSequenceVariationBank,
  type SynthSequenceVariationBank,
} from '../../../ui/sequencer/synthSequenceVariations';

export type CoreProductSynthSequenceVariationRuntimeBridge = {
  commitSynthSequenceVariationBank: (
    laneIndex: number,
    bank: SynthSequenceVariationBank | null,
    partId?: number,
  ) => Promise<boolean>;
};

function contentSignature(bank: SynthSequenceVariationBank | null): string | null {
  return bank === null ? null : JSON.stringify(bank);
}

function assertAccepted(accepted: boolean, laneIndex: number): void {
  if (accepted !== true) throw new Error(`Synth variation bank lane ${laneIndex} was not applied`);
}

/** Serializes bank transactions and keeps the last accepted target for replay. */
export class CoreProductSynthSequenceVariationSynchronizer {
  private readonly targets: Array<SynthSequenceVariationBank | null>;
  // undefined means a submitted transaction lost its receipt; the native
  // bank may have changed, so even an empty latest target must be replayed.
  private applied: Array<{ signature: string | null | undefined }>;
  private readonly partIds: Array<number | undefined>;
  private readonly targetSignatures: Array<string | null>;
  private readonly owners: Array<string | undefined>;
  private readonly ownerVersions: number[];
  private sourceValues: readonly unknown[] | null = null;
  private operations: Promise<void> = Promise.resolve();

  constructor(private readonly laneCount: number) {
    if (!Number.isInteger(laneCount) || laneCount <= 0) throw new RangeError('Invalid synth variation lane count');
    this.owners = new Array(laneCount);
    this.ownerVersions = new Array(laneCount).fill(0);
    this.targets = Array.from({ length: laneCount }, () => null);
    this.applied = Array.from({ length: laneCount }, () => ({ signature: null }));
    this.partIds = new Array(laneCount);
    this.targetSignatures = Array.from({ length: laneCount }, () => null);
  }

  // An outstanding audio receipt keeps its record when the physical lane
  // changes. This avoids resending the bank and resetting its Evolve stream.
  moveApplied(order: readonly number[]): void {
    this.applied = order.map(from => this.applied[from]!);
  }

  setTargetsFromState(raw: unknown, state?: Record<string, unknown>): void {
    const faces = state?.synthSequencerFaces as { slots?: Array<{ partId?: number; mode?: string }> } | undefined;
    const slots = faces?.slots;
    const values = raw === undefined || raw === null
      ? []
      : Array.isArray(raw) ? raw : (() => { throw new TypeError('Synth variation banks must be an array'); })();
    for (let laneIndex = 0; laneIndex < this.laneCount; laneIndex += 1) {
      const slot = slots?.[laneIndex];
      this.partIds[laneIndex] = slot?.partId;
      const player = slot?.mode === 'random' ? state?.[`synthEuclid${laneIndex + 1}RandomMode`] : slot?.mode;
      const owner = slot?.partId ? `${slot.partId}:${player}` : undefined;
      const moved = owner !== this.owners[laneIndex];
      if (moved) {
        this.owners[laneIndex] = owner;
        this.ownerVersions[laneIndex] = (this.ownerVersions[laneIndex] ?? 0) + 1;
      }
      // State updates commonly replace the outer array while retaining the
      // unchanged bank objects. Keep those lanes on their existing normalized
      // signature; JSON serialization here is otherwise needless CPU work.
      if (!moved && this.sourceValues && this.sourceValues[laneIndex] === values[laneIndex]) continue;
      const bank = normalizeSynthSequenceVariationBank(values[laneIndex]);
      this.targets[laneIndex] = bank;
      this.targetSignatures[laneIndex] = contentSignature(bank);
    }
    this.sourceValues = values;
  }

  commit(
    laneIndex: number,
    bank: SynthSequenceVariationBank | null,
    runtime: () => CoreProductSynthSequenceVariationRuntimeBridge | null,
    canAcceptStoppedAuthored: () => boolean = () => false,
  ): Promise<boolean> {
    this.assertLane(laneIndex);
    const normalized = bank === null ? null : normalizeSynthSequenceVariationBank(bank);
    // Stopped edits are accepted as authored data only, before any possibly
    // pending audio transaction. React publishes the guarded target; next
    // Play syncs it. Never set the native applied signature here.
    if (canAcceptStoppedAuthored()) return Promise.resolve(true);
    const previousTargetSignature = this.targetSignatures[laneIndex];
    const version = this.ownerVersions[laneIndex];
    const normalizedSignature = contentSignature(normalized);
    return this.enqueue(async () => {
      if (version !== this.ownerVersions[laneIndex]) return false;
      const bridge = runtime();
      if (!bridge) {
        if (canAcceptStoppedAuthored()) return true;
        throw new Error('Product Core runtime is not ready for a synth variation commit');
      }
      const applied = this.applied[laneIndex]!;
      let accepted: boolean;
      try {
        accepted = await bridge.commitSynthSequenceVariationBank(laneIndex, normalized, this.partIds[laneIndex]);
        assertAccepted(accepted, laneIndex);
      } catch (error) {
        applied.signature = undefined;
        throw error;
      }
      applied.signature = normalizedSignature;
      // Two empty banks have identical signatures. A receipt still belongs
      // to the player that requested it, even if it moved away and back.
      if (version !== this.ownerVersions[laneIndex]) {
        await this.syncNow(runtime);
        return false;
      }
      if (this.targetSignatures[laneIndex] === previousTargetSignature) {
        this.targets[laneIndex] = normalized;
        this.targetSignatures[laneIndex] = normalizedSignature;
      }
      return accepted;
    });
  }

  sync(runtime: () => CoreProductSynthSequenceVariationRuntimeBridge | null): Promise<void> {
    return this.enqueue(() => this.syncNow(runtime));
  }

  resetAppliedForRendererReplacement(): Promise<void> {
    return this.enqueue(async()=>{this.applied=Array.from({length:this.laneCount},()=>({signature:null}));});
  }

  replay(runtime: () => CoreProductSynthSequenceVariationRuntimeBridge | null): Promise<void> {
    return this.enqueue(async () => {
      await this.syncNow(runtime, true);
    });
  }

  /** A stopped transport on a running renderer can genuinely acknowledge
   * variation banks. Startup alone holds START until the latest authored
   * target is acknowledged, including empty banks with unknown native state. */
  replayBeforeStart(runtime: () => CoreProductSynthSequenceVariationRuntimeBridge | null): Promise<void> {
    const requireRuntime = () => {
      const bridge = runtime();
      if (!bridge) throw Object.assign(new Error('Synth variation startup replay cancelled'), { name: 'AbortError' });
      return bridge;
    };
    return this.enqueue(async () => {
      await this.syncNow(requireRuntime, true, requireRuntime);
      // A newer authored target can arrive while a genuine receipt is
      // outstanding. Catch up before START, not on the first playing phrase.
      while (this.targetSignatures.some((signature, lane) => signature !== this.applied[lane]?.signature)) {
        await this.syncNow(requireRuntime, false, requireRuntime);
      }
      requireRuntime();
    });
  }

  private async syncNow(
    runtime: () => CoreProductSynthSequenceVariationRuntimeBridge | null,
    force = false,
    assertStartupCurrent?: () => unknown,
  ): Promise<void> {
    const bridge = runtime();
    if (!bridge) return;
    for (let laneIndex = 0; laneIndex < this.laneCount; laneIndex += 1) {
      assertStartupCurrent?.();
      const bank = this.targets[laneIndex] ?? null;
      const signature = this.targetSignatures[laneIndex] ?? null;
      const applied = this.applied[laneIndex]!;
      if ((!force && signature === applied.signature) ||
          (force && bank === null && applied.signature === null)) continue;
      try {
        const accepted = await bridge.commitSynthSequenceVariationBank(laneIndex, bank, this.partIds[laneIndex]);
        assertAccepted(accepted, laneIndex);
      } catch (error) {
        applied.signature = undefined;
        throw error;
      }
      // The target can change while the bridge waits for an audio boundary.
      // Mark the bank that actually received the accepted receipt; a later
      // sync will submit the newer target.
      applied.signature = signature;
      assertStartupCurrent?.();
    }
  }

  private assertLane(laneIndex: number): void {
    if (!Number.isInteger(laneIndex) || laneIndex < 0 || laneIndex >= this.laneCount) {
      throw new RangeError(`Invalid synth variation lane: ${laneIndex}`);
    }
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.operations.then(operation, operation);
    this.operations = result.then(() => undefined, () => undefined);
    return result;
  }
}
