import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
import { mountProbe } from './mountSequencerProbe';
import { beginNativeCountIn, advanceNativeCountIn, nativeLiveOverdubReceipt, useLiveOverdubRecorder, type LiveOverdubReceipt } from './useLiveOverdubRecorder';
import type { CoreProductTelemetrySnapshot } from '../../audio/coreProductTelemetry';

test('native visual receipt advances on an unchanged authored lane revision, never falls back to a cursor', () => {
  const source = {
    absoluteSampleTime: 12345, beatPosition: .29, transportRunning: true,
    sequencerUiStateRevision: 12, drumSequencerCurrentSteps: [0, 3],
  } as CoreProductTelemetrySnapshot;
  assert.deepEqual(nativeLiveOverdubReceipt(source, true, 0), { frame: 12345, beat: .29, step: 0 });
  assert.deepEqual(nativeLiveOverdubReceipt({ ...source, absoluteSampleTime: 54321, beatPosition: 5.16,
    drumSequencerCurrentSteps: [9, 0] }, true, 0), { frame: 54321, beat: 5.16, step: 9 });
  assert.equal(nativeLiveOverdubReceipt(source, false, 0), null, 'host Stop defeats stale native transport');
  assert.equal(nativeLiveOverdubReceipt(source, true, 4), null, 'no guessed lane step');
  assert.equal(nativeLiveOverdubReceipt({ ...source, beatPosition: undefined }, true, 0), null);
});

test('native beat count-in waits four complete beats, never advances on an unchanged receipt', () => {
  let clock = beginNativeCountIn({ frame: 1, beat: .29, step: 0 }, 4);
  for (const [beat, remaining, click, ready] of [[.29,4,false,false],[1.3,4,true,false],[1.8,4,false,false],
    [2.4,3,true,false],[3.4,2,true,false],[4.3,1,true,false],[5.16,0,true,true]] as const) {
    const next = advanceNativeCountIn(clock, { frame: 1, beat, step: 0 });
    assert.equal(next.remaining, remaining); assert.equal(next.click, click); assert.equal(next.ready, ready);
    clock = next.state;
  }
});

test('REC waits for accepted startup and fresh native receipt, Metro OFF silent, then exact lane step; Stop and part switch cancel', async () => {
  let owner = 'preset:part1';
  let running = false;
  let receipt: LiveOverdubReceipt | null = null;
  let resolve!: (ok: boolean) => void;
  let recorder!: ReturnType<typeof useLiveOverdubRecorder>;
  let rerender!: () => void;
  const slots = new Map<number, FrameRequestCallback>();
  let serial = 0, oscillatorContexts = 0;
  const originalRAF = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
  const originalCancel = Object.getOwnPropertyDescriptor(globalThis, 'cancelAnimationFrame');
  Object.defineProperty(globalThis, 'requestAnimationFrame', { configurable: true, value: (cb: FrameRequestCallback) => { slots.set(++serial, cb); return serial; } });
  Object.defineProperty(globalThis, 'cancelAnimationFrame', { configurable: true, value: (id: number) => slots.delete(id) });
  function Probe() {
    [, rerender] = React.useReducer(n => n + 1, 0);
    recorder = useLiveOverdubRecorder({ owner, transportActive: running, getReceipt: () => receipt,
      requestStart: () => new Promise(ok => { resolve = ok; }) });
    return null;
  }
  const cleanup = await mountProbe(Probe);
  // A constructor would be an audible-side-effect failure even before recording.
  Object.defineProperty(window, 'AudioContext', { configurable: true, value: class { constructor() { oscillatorContexts++; } } });
  const tick = async (now: number) => {
    await act(async () => { const frames = [...slots.values()]; slots.clear(); for (const fn of frames) fn(now); });
  };
  try {
    await act(async () => recorder.toggleMetronome());
    await act(async () => recorder.start());
    assert.equal(recorder.status, 'starting');
    await tick(1000);
    assert.equal(recorder.recordingStep(), null);
    await act(async () => { running = true; receipt = { frame: 10, beat: .29, step: 0 }; rerender(); });
    await tick(2000); // native running alone does not accept a pending start
    assert.equal(recorder.status, 'starting');
    await act(async () => resolve(true));
    await tick(2100);
    assert.equal(recorder.status, 'count-in');
    await tick(4000); // stale frame can't progress
    assert.equal(recorder.countInRemaining, 4);
    for (let beat = 1; beat <= 5; beat++) {
      receipt = { frame: 10 + beat, beat: beat + .16, step: beat + 4 };
      await tick(4000 + beat * 100);
    }
    assert.equal(recorder.status, 'recording');
    assert.equal(recorder.recordingStep(), 9);
    receipt = { frame: 16, beat: 6.1, step: 11 };
    assert.equal(recorder.recordingStep(), 11, 'input captures latest native step before next React redraw');
    assert.equal(oscillatorContexts, 0);
    await act(async () => { running = false; rerender(); });
    assert.equal(recorder.status, 'idle');
    assert.equal(recorder.recordingStep(), null);
    await act(async () => recorder.start());
    await act(async () => resolve(false));
    assert.equal(recorder.status, 'idle');
    assert.match(recorder.error ?? '', /did not start/);
    await act(async () => recorder.start());
    await act(async () => { owner = 'preset:part2'; rerender(); });
    await act(async () => resolve(true)); // superseded startup cannot re-arm
    await tick(6000);
    assert.equal(recorder.status, 'idle');
    assert.equal(recorder.recordingStep(), null);
    assert.equal(oscillatorContexts, 0);
  } finally {
    await cleanup();
    if (originalRAF) Object.defineProperty(globalThis, 'requestAnimationFrame', originalRAF);
    else Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
    if (originalCancel) Object.defineProperty(globalThis, 'cancelAnimationFrame', originalCancel);
    else Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
  }
});
