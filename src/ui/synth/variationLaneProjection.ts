import { variationTriggerMask, type SynthSequenceVariation } from '../sequencer/synthSequenceVariations';

/**
 * Reading a printed variation's lanes by lane index, shared by the Synth page
 * and its lane stack.
 */

export function variationTriggerPattern(variation: SynthSequenceVariation | null | undefined): boolean[] {
  if (!variation) return [];
  const mask = variationTriggerMask(variation.lane.overrides, variation.steps);
  return Array.from({ length: variation.steps }, (_, step) => (mask & (1 << step)) !== 0);
}

/** The steps that fire, in order. */
export function variationHitSteps(variation: SynthSequenceVariation): number[] {
  return variationTriggerPattern(variation).flatMap((hit, step) => hit ? [step] : []);
}

export function variationHitIndex(variation: SynthSequenceVariation, step: number): number {
  return variationHitSteps(variation).indexOf(step);
}

export type VariationValueLane = 'pitch' | 'expression' | 'morph' | 'distance' | 'nudge';

export const SYNTH_TRIG_CONDITION_CYCLE: readonly (readonly [number, number])[] = [
  [1, 1], [1, 2], [2, 2], [1, 3], [2, 3], [3, 3], [1, 4], [2, 4], [3, 4], [4, 4],
];

export function nextSynthTrigCondition(current: readonly [number, number] | null | undefined): [number, number] {
  const index = SYNTH_TRIG_CONDITION_CYCLE.findIndex((condition) => condition[0] === (current?.[0] ?? 1) && condition[1] === (current?.[1] ?? 1));
  const next = SYNTH_TRIG_CONDITION_CYCLE[(index + 1) % SYNTH_TRIG_CONDITION_CYCLE.length]!;
  return [next[0], next[1]];
}

export function variationLaneUsesTriggerHits(variation: SynthSequenceVariation, lane: VariationValueLane): boolean {
  return variation.lane.state.subLaneStates?.[lane]?.followTriggerHits === true;
}

export function variationLaneIndex(variation: SynthSequenceVariation, lane: VariationValueLane, step: number): number {
  if (!variationLaneUsesTriggerHits(variation, lane)) return Math.max(0, Math.round(step));
  return variationHitIndex(variation, step);
}

export function variationHitLaneValues(
  variation: SynthSequenceVariation | null | undefined,
  lane: VariationValueLane,
  steps: number | undefined,
): number[] {
  const values = variation?.lane.overrides[lane]?.[0];
  const count = Math.max(1, Math.round(steps ?? values?.length ?? 1));
  // Serialized pitch overrides are root-relative (including the printed
  // `notes` mode), so an empty hit starts at degree/semitone zero.
  const fallback = lane === 'pitch' ? 0 : lane === 'expression' ? 1 : 0;
  return Array.from({ length: count }, (_, index) => (
    Array.isArray(values) && typeof values[index % Math.max(1, values.length)] === 'number'
      ? values[index % Math.max(1, values.length)] as number
      : fallback
  ));
}

export function variationHitStep(variation: SynthSequenceVariation, step: number): number {
  const hitSteps = variationHitSteps(variation);
  if (hitSteps.length === 0) return Math.max(0, Math.min(variation.steps - 1, Math.round(step)));
  return hitSteps[((Math.round(step) % hitSteps.length) + hitSteps.length) % hitSteps.length] ?? hitSteps[0]!;
}
