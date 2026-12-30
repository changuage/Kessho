import { normalizeSynthEuclidSource } from '../../audio/coreProductSourceMapping';
import { MANUAL_SYNTH_SOURCE_ENABLED_KEYS } from '../../audio/product/manualSynthSources';
import type { ManualSynthSource } from '../../audio/engineSharedTypes';
import type { SliderState } from '../state';
import type { SequencerMode } from './sequencerModeTypes';

export { MANUAL_SYNTH_SOURCE_ENABLED_KEYS } from '../../audio/product/manualSynthSources';

export const SYNTH_LANE_ENABLED_KEYS = [
  'synthEuclid1Enabled',
  'synthEuclid2Enabled',
  'synthEuclid3Enabled',
  'synthEuclid4Enabled',
  'synthEuclid5Enabled',
  'synthEuclid6Enabled',
] as const satisfies readonly (keyof SliderState)[];

export const SYNTH_LANE_SOURCE_KEYS = [
  'synthEuclid1Source',
  'synthEuclid2Source',
  'synthEuclid3Source',
  'synthEuclid4Source',
  'synthEuclid5Source',
  'synthEuclid6Source',
] as const satisfies readonly (keyof SliderState)[];

export const DRUM_LANE_ENABLED_KEYS = [
  'drumEuclid1Enabled',
  'drumEuclid2Enabled',
  'drumEuclid3Enabled',
  'drumEuclid4Enabled',
  'drumEuclid5Enabled',
  'drumEuclid6Enabled',
] as const satisfies readonly (keyof SliderState)[];

export type SequencerManualSynthSource = Exclude<ManualSynthSource, 'piano'>;

export type SequencerTransportPlan = {
  readonly starting: boolean;
  readonly patch: Partial<SliderState>;
};

export type SequencerTransportStateChange = <K extends keyof SliderState>(
  key: K,
  value: SliderState[K],
) => void;

export function applySequencerTransportPlan(
  plan: SequencerTransportPlan,
  onStateChange: SequencerTransportStateChange,
  onPlaybackStart?: (patch: Partial<SliderState>) => void,
): void {
  for (const [key, value] of Object.entries(plan.patch) as Array<[keyof SliderState, SliderState[keyof SliderState]]>) {
    onStateChange(key, value);
  }
  if (plan.starting) onPlaybackStart?.(plan.patch);
}

function safeLaneIndex(index: number, laneCount: number): number {
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(laneCount - 1, Math.floor(index)));
}

export function manualSynthSourceForLaneSource(source: unknown): SequencerManualSynthSource {
  const normalized = normalizeSynthEuclidSource(source);
  if (normalized === 'lead2') return 'lead2';
  if (normalized === 'sample1') return 'sample1';
  if (normalized === 'sample2') return 'sample2';
  if (normalized === 'pad1') return 'pad1';
  if (normalized === 'pad2') return 'pad2';
  // Legacy `synthN` voice sources are rewritten to a pad when an old preset loads.
  if (normalized.startsWith('synth')) return 'pad1';
  return 'lead1';
}

export function manualSynthSourcesForLaneSource(source: unknown): readonly SequencerManualSynthSource[] {
  if (String(source ?? '').trim().toLowerCase() === 'both') return ['pad1', 'pad2'];
  return [manualSynthSourceForLaneSource(source)];
}

function addSynthSourceEnablePatch(
  patch: Partial<SliderState>,
  state: SliderState,
  source: SequencerManualSynthSource,
): void {
  const enabledKey = MANUAL_SYNTH_SOURCE_ENABLED_KEYS[source];
  if (!Boolean(state[enabledKey])) patch[enabledKey] = true;
}

// Prepare only the take's sound. A keyboard recording needs no running pattern,
// and Random runs independently of the Steps master.
export function planSynthTakePlayback(
  state: SliderState, lane: number, mode: SequencerMode,
): Partial<SliderState> {
  const patch: Partial<SliderState> = {};
  const source = state[SYNTH_LANE_SOURCE_KEYS[lane]!];
  for (const sound of manualSynthSourcesForLaneSource(source)) addSynthSourceEnablePatch(patch, state, sound);
  if (mode !== 'euclid') {
    const key = SYNTH_LANE_ENABLED_KEYS[lane]!;
    if (!state[key]) patch[key] = true;
    if (mode !== 'random' && !state.synthEuclideanMasterEnabled) patch.synthEuclideanMasterEnabled = true;
  }
  return patch;
}

export function planSynthSequencerTransportToggle(
  state: SliderState,
  activeLaneIndex: number,
  playbackIsRunning = true,
): SequencerTransportPlan {
  // With the global clock stopped, an already armed group resumes exactly as authored.
  // A local Stop only disarms a running group; do not mutate sources or intentionally off lanes on resume.
  if (!playbackIsRunning && state.synthEuclideanMasterEnabled) return { starting: true, patch: {} };
  const starting = !state.synthEuclideanMasterEnabled;
  const patch: Partial<SliderState> = { synthEuclideanMasterEnabled: starting };
  if (!starting) return { starting, patch };

  const activeLane = safeLaneIndex(activeLaneIndex, SYNTH_LANE_ENABLED_KEYS.length);
  const anyLaneEnabled = SYNTH_LANE_ENABLED_KEYS.some((key) => Boolean(state[key]));
  const requestedLane = anyLaneEnabled ? null : activeLane;
  if (requestedLane !== null) {
    const requestedLaneKey = SYNTH_LANE_ENABLED_KEYS[requestedLane] ?? SYNTH_LANE_ENABLED_KEYS[0];
    patch[requestedLaneKey] = true;
  }

  for (let laneIndex = 0; laneIndex < SYNTH_LANE_ENABLED_KEYS.length; laneIndex += 1) {
    const laneEnabledKey = SYNTH_LANE_ENABLED_KEYS[laneIndex] ?? SYNTH_LANE_ENABLED_KEYS[0];
    const laneSourceKey = SYNTH_LANE_SOURCE_KEYS[laneIndex] ?? SYNTH_LANE_SOURCE_KEYS[0];
    if (!Boolean(state[laneEnabledKey]) && laneIndex !== requestedLane) continue;
    const sourceValue = state[laneSourceKey] ?? 'lead1';
    for (const source of manualSynthSourcesForLaneSource(sourceValue)) {
      addSynthSourceEnablePatch(patch, state, source);
    }
  }

  return { starting, patch };
}

export function planDrumSequencerTransportToggle(
  state: SliderState,
  activeLaneIndex: number,
  laneEnableTouched: boolean,
  playbackIsRunning = true,
): SequencerTransportPlan {
  if (!playbackIsRunning && state.drumEuclidMasterEnabled) return { starting: true, patch: {} };
  const starting = !state.drumEuclidMasterEnabled;
  const patch: Partial<SliderState> = { drumEuclidMasterEnabled: starting };
  if (!starting) return { starting, patch };

  if (!state.drumEnabled) patch.drumEnabled = true;
  const anyLaneEnabled = DRUM_LANE_ENABLED_KEYS.some((key) => Boolean(state[key]));
  if (shouldAutoEnableDrumLaneOnTransportStart({ starting, anyLaneEnabled, laneEnableTouched })) {
    const activeLane = safeLaneIndex(activeLaneIndex, DRUM_LANE_ENABLED_KEYS.length);
    const activeLaneKey = DRUM_LANE_ENABLED_KEYS[activeLane] ?? DRUM_LANE_ENABLED_KEYS[0];
    patch[activeLaneKey] = true;
  }

  return { starting, patch };
}

export function shouldAutoEnableDrumLaneOnTransportStart(options: {
  readonly starting: boolean;
  readonly anyLaneEnabled: boolean;
  readonly laneEnableTouched: boolean;
}): boolean {
  return options.starting && !options.anyLaneEnabled && !options.laneEnableTouched;
}

export function drumLaneEnableTouchedAfterPresetRestore(options: {
  readonly anyLaneEnabled: boolean;
}): boolean {
  return !options.anyLaneEnabled;
}
