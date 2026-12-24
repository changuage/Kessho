import type { CoreProductSequencerCacheState } from './CoreProductSequencerCacheBridge';
import type { CoreProductManualSynthDiceState } from './CoreProductManualSynthDiceBridge';
import { SYNTH_EUCLIDEAN_LANE_COUNT } from '../../sequencerLaneCounts';

type Slot = { partId?: number };

function slots(state: Record<string, unknown> | null) {
  return (state?.synthSequencerFaces as { slots?: Slot[] } | undefined)?.slots;
}

/** Source position for each destination. Missing or new owners require a reload. */
export function synthPartOrder(previous: Record<string, unknown> | null, next: Record<string, unknown>) {
  const before = slots(previous);
  const after = slots(next);
  if (!before || !after || before === after || before.length !== SYNTH_EUCLIDEAN_LANE_COUNT ||
      after.length !== before.length || before.every((slot, i) => slot?.partId === after[i]?.partId)) return;
  const order = after.map(slot => slot?.partId ? before.findIndex(item => item?.partId === slot.partId) : -1);
  if (!order.includes(-1) && new Set(order).size === before.length) return order;
}

/** Only move data owned by the host. The incoming UI state is already ordered. */
export function moveSynthAdapterState(state: Record<string, unknown>, order: readonly number[]) {
  const moved = { ...state };
  for (const suffix of ['ClockDivision', 'Swing']) {
    for (const [to, from] of order.entries()) {
      if (from === to) continue;
      const source = `synthEuclid${from + 1}${suffix}`;
      const destination = `synthEuclid${to + 1}${suffix}`;
      if (Object.prototype.hasOwnProperty.call(state, source)) moved[destination] = state[source];
      else delete moved[destination];
    }
  }
  for (const key of ['synthPitchSettings', 'synthEuclidEvolveConfigs']) {
    const values = state[key];
    if (Array.isArray(values)) moved[key] = order.map(from => values[from]);
  }
  return moved;
}

export function moveSynthPartCaches(
  order: readonly number[],
  cache: CoreProductSequencerCacheState['synth'],
  dice: CoreProductManualSynthDiceState,
) {
  cache.toggles = order.map(from => cache.toggles[from] ?? []);
  cache.values = order.map(from => cache.values[from] ?? []);
  cache.configs = order.map(from => cache.configs[from] ?? []);
  dice.baselineSignatures = order.map(from => dice.baselineSignatures[from] ?? null);
}
