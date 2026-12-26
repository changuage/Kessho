import { DRUM_EUCLIDEAN_LANE_COUNT, SYNTH_EUCLIDEAN_LANE_COUNT } from '../audio/sequencerLaneCounts';
import { createEmptyStepOverrides, deserializeStepOverrides } from '../ui/sequencer/stepOverrideSerialization';
import { triggerPatternForLane } from '../ui/sequencer/triggerClipLegacyBridge';
import { migrateLegacyLaneStates, type LaneStates } from './legacyLaneStates';
import { DEFAULT_STATE, type SerializedStepOverrides, type SliderState } from '../ui/state';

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
