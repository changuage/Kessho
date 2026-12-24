import { act, useReducer } from 'react';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createFixedChord, type Chord } from '../audio/harmony/chord';
import { mountProbe } from './sequencer/mountSequencerProbe';
import { PerformanceSession, usePerformanceSession, useSynthChordTarget } from './performanceSession';

test('Brain placement survives lazy loading once and is discarded on interruption or target changes', async () => {
  const chord = createFixedChord([{ midi: 63, velocity: 1 }]);
  const placed: Chord[] = [];
  let session!: NonNullable<ReturnType<typeof usePerformanceSession>>;
  let refresh!: () => void;
  let page = 'global';
  let mounted = false;
  let preset = 1;
  let partId: number | undefined = 42;
  let variation: 'A' | 'B' = 'B';
  let selection = [1, 3];
  function Editor() {
    useSynthChordTarget(partId, variation, selection, value => placed.push(value));
    return null;
  }
  function Workspace() {
    session = usePerformanceSession()!;
    return page === 'synth' && mounted ? <Editor /> : null;
  }
  const cleanup = await mountProbe(() => {
    [, refresh] = useReducer(value => value + 1, 0);
    return <PerformanceSession page={page} synthVersion={preset} drumVersion={1} open={() => {}}>
      <Workspace />
    </PerformanceSession>;
  });
  const visit = async (name: string, ready = true) => {
    page = name;
    mounted = ready;
    await act(() => refresh());
  };
  const request = async () => {
    await visit('global');
    session.pending.current = { page: 'synth', placement: {
      target: { partId: 42, variation: 'B', cells: [1, 3] }, chord,
    } };
    await visit('synth', false);
  };
  try {
    await request();
    assert.equal(placed.length, 0);
    await visit('synth');
    await visit('synth');
    assert.deepEqual(placed, [chord]);
    assert.equal(session.pending.current?.placement, undefined);
    await request();
    await visit('drums');
    await visit('synth');
    await request();
    preset++;
    await visit('synth');
    await request();
    partId = 43;
    await visit('synth');
    partId = 42;
    await visit('synth');
    await request();
    variation = 'A';
    await visit('synth');
    variation = 'B';
    await request();
    selection = [1];
    await visit('synth');
    selection = [1, 3];
    await request();
    partId = undefined;
    await visit('synth');
    assert.equal(session.synth.target, undefined);
    assert.deepEqual(placed, [chord], 'a stale command survived');
  } finally {
    await cleanup();
  }
});
