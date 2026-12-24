import { euclideanLaneNumbers, type EuclideanSequencerKind } from './sequencerLaneCounts';
import type { BeatClockSource, SequencerJoinPolicy } from '../ui/state';

type Part = `${EuclideanSequencerKind}Euclid${ReturnType<typeof euclideanLaneNumbers>[number]}`;
export type SequencerPartTimingState = Record<`${Part}ClockSource`, BeatClockSource | 'inherit'>
  & Record<`${Part}JoinPolicy`, SequencerJoinPolicy | 'inherit'>;
export type SequencerPartTimingKey = keyof SequencerPartTimingState;
export type SequencerPartTiming = { source: BeatClockSource; join: SequencerJoinPolicy };

export function partTimingKeys(kind: EuclideanSequencerKind, lane: number) {
  const part = `${kind}Euclid${lane}` as Part;
  return { source: `${part}ClockSource`, join: `${part}JoinPolicy` } as const;
}

export const PART_TIMING_KEYS = (['synth', 'drum'] as const).flatMap(kind =>
  euclideanLaneNumbers(kind).flatMap(lane => Object.values(partTimingKeys(kind, lane))));

export const PART_TIMING_DEFAULTS = Object.fromEntries(
  PART_TIMING_KEYS.map(key => [key, 'inherit']),
) as SequencerPartTimingState;

export function isPartTimingKey(key: string): key is SequencerPartTimingKey {
  return Object.prototype.hasOwnProperty.call(PART_TIMING_DEFAULTS, key);
}

export function normalizePartTimingValue(key: SequencerPartTimingKey, value: unknown) {
  if (key.endsWith('ClockSource')) return value === 'localBeat' || value === 'globalBeat' ? value : 'inherit';
  return value === 'grid' || value === 'bar' ? value : 'inherit';
}

/** Inherited timing keeps old presets and the two Global defaults meaningful.
 * A part may override either setting without freezing the other. */
export function resolvePartTiming(
  state: object | undefined, kind: EuclideanSequencerKind, lane: number,
): SequencerPartTiming {
  const record = state as Record<string, unknown> | undefined;
  const keys = partTimingKeys(kind, lane);
  const source = normalizePartTimingValue(keys.source, record?.[keys.source]);
  const join = normalizePartTimingValue(keys.join, record?.[keys.join]);
  return {
    source: (source === 'inherit' ? record?.[`${kind}EuclidClockSource`] : source) === 'globalBeat' ? 'globalBeat' : 'localBeat',
    join: (join === 'inherit' ? record?.[`${kind}EuclidJoinPolicy`] : join) === 'grid' ? 'grid' : 'bar',
  };
}
