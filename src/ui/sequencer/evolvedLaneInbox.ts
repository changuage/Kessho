import type { PitchSettings, StepOverrides, SubLaneKind, SubLaneState } from './useEuclideanSequencer';

export type EvolvedSubLanePatch = Partial<Record<SubLaneKind, Partial<SubLaneState>>>;
export type EvolvedSequencerPatch = {
  laneIndex: number;
  version: number;
  data: Partial<StepOverrides> & { pitchSettings?: (PitchSettings | null)[]; manualDiceHome?: boolean };
  swing?: number;
  subLaneStates?: EvolvedSubLanePatch;
};

export type EvolvedOverrideDelivery = {
  version: number;
  drain: () => EvolvedSequencerPatch[];
};

// React may batch several native callbacks into one render. Keep at most one
// pending patch per lane and consume it once; retain disjoint partial fields.
export function createEvolvedLaneInbox(laneCount: number) {
  const pending = new Map<number, EvolvedSequencerPatch>();
  return {
    push(patch: EvolvedSequencerPatch): void {
      if (!Number.isInteger(patch.laneIndex) || patch.laneIndex < 0 || patch.laneIndex >= laneCount) return;
      const previous = pending.get(patch.laneIndex);
      if (!previous) {
        pending.set(patch.laneIndex, patch);
        return;
      }
      const subLaneStates: EvolvedSubLanePatch = { ...previous.subLaneStates };
      for (const [key, value] of Object.entries(patch.subLaneStates ?? {})) {
        const lane = key as SubLaneKind;
        subLaneStates[lane] = { ...subLaneStates[lane], ...value };
      }
      pending.set(patch.laneIndex, {
        ...previous, ...patch,
        data: { ...previous.data, ...patch.data },
        subLaneStates,
      });
    },
    drain(): EvolvedSequencerPatch[] {
      const result = Array.from(pending.values()).sort((a, b) => a.version - b.version);
      pending.clear();
      return result;
    },
    drop(laneIndex: number): void { pending.delete(laneIndex); },
    clear(): void { pending.clear(); },
  };
}


export type SequencerHomeCaptureRequest = { token: number; cancel: () => void };
let homeCaptureToken = 0;

// A UI load owns its lane immediately, even before React's effects send the
// native home marker. Only the matching acknowledged request can open it.
export function createSequencerHomeCaptureFence(laneCount: number) {
  const pending = new Uint32Array(laneCount);
  return {
    begin(laneIndex: number): SequencerHomeCaptureRequest {
      if (!Number.isInteger(laneIndex) || laneIndex < 0 || laneIndex >= laneCount) throw new RangeError('invalid sequencer home lane');
      homeCaptureToken = ((homeCaptureToken + 1) >>> 0) || 1;
      const token = homeCaptureToken;
      pending[laneIndex] = token;
      return { token, cancel: () => { if (pending[laneIndex] === token) pending[laneIndex] = 0; } };
    },
    pending(laneIndex: number): boolean { return pending[laneIndex] !== undefined && pending[laneIndex] !== 0; },
    acceptMutation(laneIndex: number, receipt: unknown): boolean {
      if (typeof receipt === 'number') {
        if (pending[laneIndex] === receipt) pending[laneIndex] = 0;
        return false; // a receipt is not a musical mutation
      }
      return pending[laneIndex] === 0;
    },
  };
}
