import {
  CORE_PRODUCT_STEP_TOGGLE_FLAGS,
  CORE_PRODUCT_STEP_VALUE_FIELDS,
  CORE_PRODUCT_SUBLANE_DIRECTIONS,
  createCoreProductSequencerSubLaneConfigEvent,
  type CoreProductEvent,
  type CoreProductStepValueField,
} from '../coreProductEvents';
import {
  normalizeSubLaneEnabledStates,
  type SequencerKind,
} from '../CoreProductHostSequencerAdapter';

/** Probability, Ratchet and trig conditions are lanes of their own only on Synth. */
const SYNTH_ONLY_SUB_LANE_FIELDS: ReadonlyArray<readonly [string, CoreProductStepValueField]> = Object.freeze([
  ['probability', CORE_PRODUCT_STEP_VALUE_FIELDS.probability],
  ['ratchet', CORE_PRODUCT_STEP_VALUE_FIELDS.ratchet],
  ['trigCondition', CORE_PRODUCT_STEP_VALUE_FIELDS.trigCondition],
] as const);

const SUB_LANE_FIELDS: ReadonlyArray<readonly [string, CoreProductStepValueField]> = Object.freeze([
  ['pitch', CORE_PRODUCT_STEP_VALUE_FIELDS.midiNote],
  ['expression', CORE_PRODUCT_STEP_VALUE_FIELDS.expression],
  ['morph', CORE_PRODUCT_STEP_VALUE_FIELDS.morph],
  ['distance', CORE_PRODUCT_STEP_VALUE_FIELDS.distance],
  ['nudge', CORE_PRODUCT_STEP_VALUE_FIELDS.nudge],
] as const);

export function createCoreProductSequencerSubLaneEnabledEvents(
  sequencer: SequencerKind,
  states: unknown,
): CoreProductEvent[] {
  const normalized = normalizeSubLaneEnabledStates(states);
  const events: CoreProductEvent[] = [];
  // Drums repost these on every sub-lane change; the extra events would crowd the engine's event queue.
  const fields = sequencer === 'synth' ? [...SYNTH_ONLY_SUB_LANE_FIELDS, ...SUB_LANE_FIELDS] : SUB_LANE_FIELDS;
  for (let laneIndex = 0; laneIndex < normalized.length; laneIndex += 1) {
    const state = normalized[laneIndex] ?? {};
    for (const [key, field] of fields) {
      events.push(createCoreProductSequencerSubLaneConfigEvent(
        sequencer,
        laneIndex,
        field,
        1,
        CORE_PRODUCT_SUBLANE_DIRECTIONS.forward,
        true,
        state[key] === true,
        CORE_PRODUCT_STEP_TOGGLE_FLAGS.subLaneEnabledState,
      ));
    }
  }
  return events;
}
