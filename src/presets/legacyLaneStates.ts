import type { SerializedSubLaneState } from '../ui/state';
import { clampEuclideanSubLaneSteps } from '../ui/sequencer/sequencerLimits';

/**
 * One-time load migration (M4 L2 and L3). Saved state written before the lane
 * model was unified carries a lane-level pitch binding and has no Probability,
 * Ratchet or trig-condition lane states. Both are folded into the per-lane
 * `followTriggerHits` and lane states here, at the read boundary, and the old
 * field is never written back.
 */
export const OVERRIDE_LANE_KINDS = ['probability', 'ratchet', 'trigCondition'] as const;

export type LaneStates = Record<string, SerializedSubLaneState>;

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

