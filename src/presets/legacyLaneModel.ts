import { DRUM_EUCLIDEAN_LANE_COUNT, SYNTH_EUCLIDEAN_LANE_COUNT } from '../audio/sequencerLaneCounts';
import { clampEuclideanSubLaneSteps } from '../ui/sequencer/sequencerLimits';
import { createEmptyStepOverrides, deserializeStepOverrides } from '../ui/sequencer/stepOverrideSerialization';
import { triggerPatternForLane } from '../ui/sequencer/useEuclideanSequencer';
import { DEFAULT_STATE, type SerializedStepOverrides, type SerializedSubLaneState, type SliderState } from '../ui/state';

/**
 * One-time load migration (M4 L2 and L3). Saved state written before the lane
 * model was unified carries a lane-level pitch binding and has no Probability,
 * Ratchet or trig-condition lane states. Both are folded into the per-lane
 * `followTriggerHits` and lane states here, at the read boundary, and the old
 * field is never written back.
 */
export const OVERRIDE_LANE_KINDS = ['probability', 'ratchet', 'trigCondition'] as const;

type LaneStates = Record<string, SerializedSubLaneState>;

export interface LegacyLaneContext {
  triggerSteps: number;
  triggerHits: number;
  /** Which per-step override arrays the lane carries. */
  overridesPresent: Readonly<Record<typeof OVERRIDE_LANE_KINDS[number], boolean>>;
  /** The saved pitch binding (`polyrhythmic`, `linked` or `sequence`), if any. */
  pitchBinding?: unknown;
  /** Advance of a saved lane state that predates the field. */
  absentAdvanceHits: boolean;
}

function isPitchBinding(value: unknown): value is 'polyrhythmic' | 'linked' | 'sequence' {
  return value === 'polyrhythmic' || value === 'linked' || value === 'sequence';
}

export function migrateLegacyLaneStates(states: LaneStates | undefined, context: LegacyLaneContext): LaneStates {
  const next: LaneStates = { ...(states ?? {}) };
  for (const kind of OVERRIDE_LANE_KINDS) {
    if (next[kind] !== undefined) continue;
    // Length = trigger steps, forward, Advance Steps: the index equals the trigger step.
    // Ratchet used to play only while the slot's Expression lane was on, so it is enabled by
    // its overrides AND that lane; Probability and trig conditions are enabled by overrides.
    next[kind] = {
      enabled: context.overridesPresent[kind] && (kind !== 'ratchet' || next.expression?.enabled === true),
      steps: clampEuclideanSubLaneSteps(context.triggerSteps),
      direction: 'forward',
      followTriggerHits: false,
    };
  }
  for (const [kind, state] of Object.entries(next)) {
    if (kind !== 'pitch' && state && typeof state.followTriggerHits !== 'boolean') {
      next[kind] = { ...state, followTriggerHits: context.absentAdvanceHits };
    }
  }
  const pitch = next.pitch;
  if (pitch && typeof pitch.followTriggerHits === 'boolean') return next;
  const binding = context.pitchBinding;
  if (!isPitchBinding(binding)) {
    if (pitch) next.pitch = { ...pitch, followTriggerHits: true };
    return next;
  }
  const base: SerializedSubLaneState = pitch ?? { enabled: false, steps: 5, direction: 'forward' };
  next.pitch = {
    ...base,
    followTriggerHits: binding !== 'sequence',
    ...(binding === 'linked' ? { steps: clampEuclideanSubLaneSteps(Math.max(1, context.triggerHits)) } : {}),
  };
  return next;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasValues(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0;
}

/** Migrates the Synth and Drum lane metadata of one stored preset version in place. */
export function migrateStoredLaneModel(version: Record<string, unknown>, data: Record<string, unknown>): void {
  const pitchBindings = version.synthPitchBindingModes;
  delete version.synthPitchBindingModes;
  const sliderState = { ...DEFAULT_STATE, ...data } as SliderState;
  for (const kind of ['synth', 'drum'] as const) {
    const statesKey = `${kind}SubLaneStates`;
    const overridesKey = `${kind}StepOverrides`;
    const storedStates = Array.isArray(version[statesKey]) ? version[statesKey] as (LaneStates | undefined)[] : undefined;
    const serializedOverrides = isRecord(version[overridesKey]) ? version[overridesKey] as unknown as SerializedStepOverrides : undefined;
    const legacyBindings = kind === 'synth' && Array.isArray(pitchBindings) ? pitchBindings : undefined;
    if (!storedStates && !serializedOverrides && !legacyBindings) continue;
    const overrides = deserializeStepOverrides(serializedOverrides) ?? createEmptyStepOverrides();
    const laneCount = Math.max(
      kind === 'synth' ? SYNTH_EUCLIDEAN_LANE_COUNT : DRUM_EUCLIDEAN_LANE_COUNT,
      storedStates?.length ?? 0,
    );
    version[statesKey] = Array.from({ length: laneCount }, (_, laneIndex) => {
      const pattern = triggerPatternForLane(sliderState, kind, laneIndex, overrides);
      return migrateLegacyLaneStates(storedStates?.[laneIndex], {
        triggerSteps: pattern.length,
        triggerHits: pattern.filter(Boolean).length,
        overridesPresent: {
          probability: hasValues(serializedOverrides?.probability?.[laneIndex]),
          ratchet: hasValues(serializedOverrides?.ratchet?.[laneIndex]),
          trigCondition: hasValues(serializedOverrides?.trigCondition?.[laneIndex]),
        },
        pitchBinding: legacyBindings?.[laneIndex],
        absentAdvanceHits: true,
      });
    });
  }
}
