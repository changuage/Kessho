import { SYNTH_EUCLIDEAN_LANE_COUNT } from '../../audio/sequencerLaneCounts';
import type { SavedPreset, SliderState } from '../state';
import type { SynthSequencerFaceState } from './sequencerModeTypes';

/** Index in the previous layout for each current part. A replacement has no edit history. */
export function previousPartIndices(previous: SynthSequencerFaceState, current: SynthSequencerFaceState): number[] {
  return current.slots.map(({ partId }) => previous.slots.findIndex(slot => slot.partId === partId));
}

/**
 * Pair shared parts by identity once, when preparing an L4 morph. A owns the
 * live order throughout the morph. Keep unshared parts in place where possible,
 * then fill any displaced positions in order. Never edit either saved preset.
 */
export function alignSynthParts<T extends Partial<SavedPreset> & { state: SliderState }>(
  reference: SliderState,
  endpoint: T,
): T {
  const { state } = endpoint;
  const faces = state.synthSequencerFaces;
  if (faces?.slots?.length !== SYNTH_EUCLIDEAN_LANE_COUNT ||
      reference.synthSequencerFaces?.slots?.length !== SYNTH_EUCLIDEAN_LANE_COUNT) return endpoint;
  const order = previousPartIndices(faces, reference.synthSequencerFaces);
  if (!order.some((from, to) => from >= 0 && from !== to)) return endpoint;
  for (let i = 0; i < order.length; i++) {
    if (order[i] === -1 && !order.includes(i)) order[i] = i;
  }
  const remaining = order.map((_, i) => i).filter(i => !order.includes(i));
  for (const [i, source] of order.entries()) {
    if (source < 0) order[i] = remaining.shift() ?? -1;
  }
  if (new Set(order).size !== order.length || order.includes(-1)) return endpoint;
  const destination = order.map((_, source) => order.indexOf(source));
  const moveKeys = <M extends object>(record: M): M => {
    const moved: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record)) {
      const match = /^synthEuclid([1-9]\d*)(?=[A-Z])/.exec(key);
      const to = match && destination[Number(match[1]) - 1];
      const next = match && to != null ? 'synthEuclid' + (to + 1) + key.slice(match[0].length) : key;
      moved[next] = value;
    }
    return moved as M;
  };
  const chain = state.synthSequencerChain;
  const aligned = {
    ...endpoint,
    state: {
      ...moveKeys(state),
      synthSequencerFaces: { ...faces, slots: order.map(from => faces.slots[from]!) },
      synthSequenceVariationBanks: order.map(from => state.synthSequenceVariationBanks?.[from] ?? null),
      synthSequencerChain: {
        ...chain,
        entries: chain.entries.map(entry => ({ ...entry, laneIndex: destination[entry.laneIndex] ?? entry.laneIndex })),
      },
    },
  };
  if (endpoint.dualRanges) aligned.dualRanges = moveKeys(endpoint.dualRanges);
  if (endpoint.sliderModes) aligned.sliderModes = moveKeys(endpoint.sliderModes);
  if (endpoint.dualSliderConfigs) aligned.dualSliderConfigs = moveKeys(endpoint.dualSliderConfigs);
  const moveArray = (values: unknown[]) => order.map(from => values[from]);
  for (const key of ['synthEvolveConfigs', 'synthClockDivs', 'synthSwings', 'synthLinked',
    'synthSubLaneStates', 'synthPitchSettings', 'synthSequenceVariationBanks'] as const) {
    const values = endpoint[key];
    if (values) Object.assign(aligned, { [key]: moveArray(values) });
  }
  if (endpoint.synthStepOverrides) {
    aligned.synthStepOverrides = Object.fromEntries(Object.entries(endpoint.synthStepOverrides)
      .map(([key, values]) => [key, Array.isArray(values) ? moveArray(values) : values]));
  }
  return aligned;
}
