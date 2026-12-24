import { nextTakeDestination, TAKE_DESTINATIONS } from './takeDestination';
import { SYNTH_EUCLIDEAN_LANE_NUMBERS } from '../../audio/sequencerLaneCounts';
import type { SliderState } from '../state';
import type { SequencerMode } from './sequencerModeTypes';
import {
  isSameSynthSequenceVariationBank,
  type SynthSequenceVariationBank,
  type SynthSequenceVariationId,
} from './synthSequenceVariations';

type Bank = SynthSequenceVariationBank | null;

/** An editor gesture is bound to the part that owned the lane at dispatch. */
export function editSynthPartBank(
  state: SliderState,
  laneIndex: number,
  partId: number,
  updater: (bank: Bank) => Bank,
): SliderState {
  if (!Number.isInteger(laneIndex) || !partId || state.synthSequencerFaces.slots[laneIndex]?.partId !== partId) return state;
  const banks = state.synthSequenceVariationBanks;
  const current = banks?.[laneIndex] ?? null;
  const next = updater(current);
  if (next === current) return state;
  return { ...state, synthSequenceVariationBanks: SYNTH_EUCLIDEAN_LANE_NUMBERS.map((_, i) =>
    i === laneIndex ? next : banks?.[i] ?? null) };
}

export function initialVariations(banks: readonly Bank[] | undefined): SynthSequenceVariationId[] {
  return SYNTH_EUCLIDEAN_LANE_NUMBERS.map((_, slot) =>
    TAKE_DESTINATIONS[banks?.[slot]?.playVariation ?? 0] ?? 'A');
}

export function selectNotesAt(
  selections: number[][], slot: number, cell: number, additive: boolean,
): number[][] {
  return selections.map((selected, index) => {
    if (index !== slot) return selected;
    if (additive) return selected.includes(cell) ? selected.filter(value => value !== cell) : [...selected, cell];
    return selected.length === 1 && selected[0] === cell ? [] : [cell];
  });
}

/** Preserve a deliberately selected edit destination. For a generator prefer a free slot. */
export function takeDestination(bank: Bank, selected: SynthSequenceVariationId, mode: SequencerMode) {
  if (mode === 'euclid') return selected;
  return nextTakeDestination(bank?.variations, selected);
}

export type TakeChange = {
  laneIndex: number;
  partId: number;
  before: Bank;
  after: SynthSequenceVariationBank;
  mode: SequencerMode;
  selected: SynthSequenceVariationId;
  target: SynthSequenceVariationId;
};

export function canApplyTake(state: SliderState, change: TakeChange, undo: boolean): boolean {
  const { laneIndex, partId, mode, before, after } = change;
  const slot = state.synthSequencerFaces.slots[laneIndex];
  return slot?.partId === partId && slot.mode === (undo ? 'euclid' : mode)
    && isSameSynthSequenceVariationBank(state.synthSequenceVariationBanks?.[laneIndex], undo ? after : before);
}

/** Publish a runtime-acknowledged bank and player together. Leave other edits alone. */
export function applyTake(state: SliderState, change: TakeChange, undo: boolean): SliderState {
  if (!canApplyTake(state, change, undo)) return state;
  const faces = state.synthSequencerFaces;
  const slots = faces.slots.map((slot, index) => index === change.laneIndex
    ? { ...slot, mode: undo ? change.mode : 'euclid' as const }
    : slot);
  const banks = SYNTH_EUCLIDEAN_LANE_NUMBERS.map((_, index) =>
    index === change.laneIndex ? (undo ? change.before : change.after) : state.synthSequenceVariationBanks?.[index] ?? null);
  return { ...state, synthSequencerFaces: { ...faces, slots }, synthSequenceVariationBanks: banks };
}
