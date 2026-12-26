import test from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import type { ProductSequencerStepPositionCallback } from '../../audio/product/ProductEngineTypes';
import { mountProbe } from './mountSequencerProbe';
import { useSequencerPlaybackPositions } from './useSequencerPlaybackPositions';

test('coalesces audio frames, retains unchanged lanes and cancels pending attacks on stop', async () => {
  let callback: ProductSequencerStepPositionCallback | null = null;
  const register = (fn: typeof callback) => { callback = fn; };
  const emit = (...args: Parameters<ProductSequencerStepPositionCallback>) => callback!(...args);
  let positions!: ReturnType<typeof useSequencerPlaybackPositions>;
  let running!: (value: boolean) => void;
  let renders = 0;
  const cleanup = await mountProbe(() => {
    const [active, setActive] = useState(true);
    running = setActive;
    positions = useSequencerPlaybackPositions('synth', register, active);
    renders++;
    return null;
  });
  const queued = new Map<number, FrameRequestCallback>();
  let id = 0;
  window.requestAnimationFrame = fn => { queued.set(++id, fn); return id; };
  window.cancelAnimationFrame = frame => { queued.delete(frame); };
  const flush = async () => {
    assert.equal(queued.size, 1);
    await act(() => { queued.get(id)!(0); queued.clear(); });
  };
  try {
    const steps = [0, 0, 0, 0, 0, 0];
    const hits = [...steps];
    const attacks = [-1, -1, -1, -1, -1, -1];
    assert.equal(positions.playheads[5], -1);
    emit(steps, hits);
    assert.equal(id, 1);
    hits[5] = 1;
    attacks[5] = 1;
    emit(steps, hits, undefined, steps, attacks);
    attacks[5] = 3;
    emit(steps, hits, undefined, steps, attacks);
    attacks[5] = 0;
    await flush();
    assert.equal(positions.attackSteps[5], 3);
    assert.equal(positions.candidateCounts[5], 0);
    assert.equal(positions.hitCounts[5], 1);
    const previous = positions;
    attacks[5] = 3;
    for (let i = 0; i < 30; i++) emit(steps, hits, undefined, steps, attacks);
    assert.equal(id, 1);
    assert.equal(renders, 2);
    steps[5] = 1;
    emit(steps, hits, undefined, steps, attacks);
    await flush();
    assert.equal(positions.playheads[5], 1);
    assert.equal(positions.attackSteps, previous.attackSteps);
    assert.equal(positions.hitCounts, previous.hitCounts);
    emit(steps, hits);
    await act(() => running(false));
    assert.equal(callback, null);
    assert.equal(positions.playheads[5], -1);
    assert.equal(queued.size, 0);
    assert.equal(positions.attackSteps[5], -1);
    await act(() => running(true));
    emit(steps, hits);
    await flush();
    assert.equal(positions.candidateCounts[5], 1);
    assert.equal(positions.attackSteps[5], -1);
  } finally {
    await cleanup();
  }
});
