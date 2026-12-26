import assert from 'node:assert/strict';
import test from 'node:test';
import { lanePlayhead } from './lanePlayhead';
import { liveOverdubTargetStep } from '../useLiveOverdubRecorder';

test('a hidden drum cursor falls back to the edit step during recording', () => {
  assert.equal(liveOverdubTargetStep(-1, 3, 16), 3);
  assert.equal(liveOverdubTargetStep(0, 3, 16), 0);
});

test('gated hits move past a rejected trigger while the pitch cursor stays put', () => {
  const phase = (counts: number[]) => counts.map((count, i) => lanePlayhead(3, 'forward', 'hit', i, count));
  assert.deepEqual(phase([1, 1, 2, 2, 3, 3, 4, 4]), [0, 0, 1, 1, 2, 2, 0, 0]);
  assert.deepEqual(phase([1, 1, 1, 1, 2, 2, 3, 3]), [0, 0, 0, 0, 1, 1, 2, 2]);
});

test('both clock modes wrap in the selected direction and hide stopped cursors', () => {
  for (const mode of ['step', 'hit'] as const) {
    const path = (direction: 'reverse' | 'pingpong', length = 3) =>
      Array.from({ length: 6 }, (_, i) => lanePlayhead(length, direction, mode,
        mode === 'step' ? i : 0, mode === 'hit' ? i + 1 : 0));
    assert.deepEqual(path('reverse'), [2, 1, 0, 2, 1, 0]);
    assert.deepEqual(path('pingpong'), [0, 1, 2, 1, 0, 1]);
    assert.deepEqual(path('reverse', 1), [0, 0, 0, 0, 0, 0]);
    assert.equal(lanePlayhead(3, 'forward', mode, -1, 8), -1);
  }
  assert.equal(lanePlayhead(3, 'reverse', 'hit', 0, 0), -1);
});
