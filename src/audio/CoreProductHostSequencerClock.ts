import { resolvePartTiming } from './sequencerPartTiming';
import { euclideanLaneCount } from './sequencerLaneCounts';

type SequencerClockKind = 'synth' | 'drum';

const CORE_PRODUCT_CLOCK_START_DELAY_STATE_KEY = '__coreProductClockStartDelay';
const CORE_PRODUCT_SNAPSHOT_WALL_SEC_STATE_KEY = '__coreProductSnapshotWallSec';

function booleanFromState(state: Record<string, unknown>, key: string, fallback = false): boolean {
  const value = state[key];
  return typeof value === 'boolean' ? value : fallback;
}

export type CoreProductSequencerClockRejoinMask = Readonly<{
  synth: number;
  drum: number;
}>;

export const EMPTY_CORE_PRODUCT_SEQUENCER_CLOCK_REJOIN_MASK: CoreProductSequencerClockRejoinMask = {
  synth: 0,
  drum: 0,
};

export function hasCoreProductSequencerClockRejoin(
  mask: CoreProductSequencerClockRejoinMask,
): boolean {
  return mask.synth !== 0 || mask.drum !== 0;
}

function sequencerKindRejoinMask(
  previous: Record<string, unknown>,
  next: Record<string, unknown>,
  kind: SequencerClockKind,
): number {
  const masterKey = kind === 'synth' ? 'synthEuclideanMasterEnabled' : 'drumEuclidMasterEnabled';
  const active = (state: Record<string, unknown>) => booleanFromState(state, masterKey, false)
    && (kind === 'synth' || booleanFromState(state, 'drumEnabled', false));
  if (!active(next)) return 0;
  const laneCount = euclideanLaneCount(kind);
  if (!active(previous)) return (1 << laneCount) - 1;
  const slots = (state: Record<string, unknown>) =>
    (state.synthSequencerFaces as { slots?: { partId?: number }[] } | undefined)?.slots;
  const prior = kind === 'synth' ? slots(previous) : undefined;
  const current = kind === 'synth' ? slots(next) : undefined;
  let mask = 0;
  for (let lane = 1; lane <= laneCount; lane++) {
    const id = current?.[lane - 1]?.partId;
    const from = id && prior && prior[lane - 1]?.partId !== id ? prior.findIndex(slot => slot.partId === id) : -1;
    const before = resolvePartTiming(previous, kind, from >= 0 ? from + 1 : lane);
    const after = resolvePartTiming(next, kind, lane);
    if (before.source !== after.source || before.join !== after.join) mask |= 1 << (lane - 1);
  }
  return mask;
}

export function coreProductSequencerClockRejoinMask(
  previous: Record<string, unknown> | null,
  next: Record<string, unknown>,
): CoreProductSequencerClockRejoinMask {
  if (!previous) return EMPTY_CORE_PRODUCT_SEQUENCER_CLOCK_REJOIN_MASK;
  return {
    synth: sequencerKindRejoinMask(previous, next, 'synth'),
    drum: sequencerKindRejoinMask(previous, next, 'drum'),
  };
}

export function shouldRejoinCoreProductSequencerClocks(
  previous: Record<string, unknown> | null,
  next: Record<string, unknown>,
): boolean {
  return hasCoreProductSequencerClockRejoin(coreProductSequencerClockRejoinMask(previous, next));
}

export function withCoreProductClockStartDelayState(
  state: Record<string, unknown> | undefined,
): Record<string, unknown> {
  return {
    ...(state ?? {}),
    [CORE_PRODUCT_CLOCK_START_DELAY_STATE_KEY]: true,
    [CORE_PRODUCT_SNAPSHOT_WALL_SEC_STATE_KEY]: Date.now() / 1000,
  };
}
