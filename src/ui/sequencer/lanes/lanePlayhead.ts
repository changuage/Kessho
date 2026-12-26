import { seqLaneIndex } from '../../../audio/drumSequencer';
import type { LaneDirection } from '../../../audio/drumSeqTypes';

/** Hit counts include the current hit. Grid positions are already zero based. */
export function lanePlayhead(
  steps: number,
  direction: LaneDirection,
  mode: 'step' | 'hit',
  playhead: number,
  hitCount: number,
): number {
  if (playhead < 0 || steps <= 0 || (mode === 'hit' && hitCount <= 0)) return -1;
  const phase = mode === 'step' ? playhead : hitCount - 1;
  return seqLaneIndex({ enabled: true, steps, direction, _ppForward: true }, phase);
}
