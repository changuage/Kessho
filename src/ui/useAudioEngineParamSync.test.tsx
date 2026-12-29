import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import { loadProductEngine, productEngine } from '../audio/product/ProductEngineProxy';
import { resetProductControlStateForProductEngine } from '../product-control';
import type { ProductResolvedStateCommit, ProductSnapshotPatchReason } from '../audio/product/ProductEngineTypes';
import { DEFAULT_GROOVE } from '../audio/groove';
import { calibratedCharacter, createForm } from '../audio/coreProductCreativeFx';
import { kitAt, updateKit } from './drums/drumKits';
import { DEFAULT_STATE, type SliderState } from './state';
import { useAudioEngineParamSync, type AudioEngineParamUpdateOptions } from './useAudioEngineParamSync';

type AudioEngineParamScheduler = (
  nextState: SliderState,
  options?: AudioEngineParamUpdateOptions,
) => Promise<void>;

function makeState(masterVolume: number, rootNote: number = DEFAULT_STATE.rootNote): SliderState {
  return { ...DEFAULT_STATE, masterVolume, rootNote };
}

test('audio scheduler flushes current morph targets and drops stale timer values', async () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const previousActEnvironment = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  const timers = new Map<number, () => void>();
  let timerSerial = 0;
  const setTimeoutShim = (callback: TimerHandler): number => {
    const id = ++timerSerial;
    timers.set(id, () => {
      if (typeof callback === 'function') callback();
    });
    return id;
  };
  const clearTimeoutShim = (id: number): void => {
    timers.delete(id);
  };
  const advanceTimers = async (): Promise<void> => {
    while (timers.size > 0) {
      const callbacks = [...timers.values()];
      timers.clear();
      callbacks.forEach((callback) => callback());
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  const documentShim: any = {
    visibilityState: 'visible',
    activeElement: null,
    body: null,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const container: any = {
    nodeType: 1,
    tagName: 'DIV',
    namespaceURI: 'http://www.w3.org/1999/xhtml',
    ownerDocument: documentShim,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  documentShim.documentElement = container;
  const windowShim: any = {
    document: documentShim,
    setTimeout: setTimeoutShim,
    clearTimeout: clearTimeoutShim,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  windowShim.setTimeout = setTimeoutShim;
  windowShim.clearTimeout = clearTimeoutShim;
  for (const name of ['HTMLIFrameElement', 'HTMLElement', 'SVGElement', 'Element', 'Node']) {
    windowShim[name] = class {};
  }
  documentShim.defaultView = windowShim;
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: windowShim });
  Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: documentShim });
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, writable: true, value: true });

  const engine = await loadProductEngine();
  const originalMethods = new Map<string, PropertyDescriptor | undefined>();
  const resolvedCommits: ProductResolvedStateCommit[] = [];
  const timerDispatches: Array<{
    kind: 'timer' | 'immediate';
    reason: ProductSnapshotPatchReason;
    target: number;
    rootNote?: number;
  }> = [];
  const replace = (name: string, value: unknown): void => {
    originalMethods.set(name, Object.getOwnPropertyDescriptor(engine, name));
    Object.defineProperty(engine, name, { configurable: true, writable: true, value });
  };
  replace('getCommittedStateRevision', () => 0);
  replace('updateSnapshotPatch', (reason: ProductSnapshotPatchReason, patch: Record<string, unknown>) => {
    timerDispatches.push({
      kind: 'timer',
      reason,
      target: patch.masterVolume as number,
      rootNote: patch.rootNote as number | undefined,
    });
  });
  replace('commitResolvedState', async (commit: ProductResolvedStateCommit) => {
    resolvedCommits.push(commit);
    timerDispatches.push({
      kind: 'immediate',
      reason: commit.reason,
      target: commit.patch.masterVolume as number,
      rootNote: commit.patch.rootNote as number | undefined,
    });
    return { revision: commit.revision, applied: true, mode: 'dirty-diff' as const };
  });

  let schedule: AudioEngineParamScheduler | null = null;
  function Probe() {
    schedule = useAudioEngineParamSync();
    return null;
  }
  let root: ReturnType<typeof createRoot> | null = null;
  try {
    root = createRoot(container);
    await act(async () => root!.render(React.createElement(Probe)));
    assert.ok(schedule);
    const getSchedule = (): AudioEngineParamScheduler => {
      if (schedule === null) throw new Error('audio scheduler hook did not mount');
      return schedule;
    };

    await getSchedule()(makeState(0.85), { immediate: true, reason: 'ui-control-change' });
    timerDispatches.length = 0;

    getSchedule()(makeState(0.1), { reason: 'ui-control-change' });
    getSchedule()(makeState(0.2), { reason: 'ui-control-change' });
    getSchedule()(makeState(0.3), { reason: 'ui-control-change' });
    await advanceTimers();
    assert.deepEqual(timerDispatches.map(({ target }) => target), [0.3], 'burst coalesces to the newest target');
    timerDispatches.length = 0;

    await getSchedule()(makeState(0.4), { reason: 'morph-control-change', immediate: true });
    assert.deepEqual(timerDispatches.map(({ target }) => target), [0.4], 'interior release submits immediately');
    timerDispatches.length = 0;

    await getSchedule()(makeState(0), { reason: 'morph-control-change', immediate: true });
    await getSchedule()(makeState(1), { reason: 'morph-control-change', immediate: true });
    assert.deepEqual(timerDispatches.map(({ target }) => target), [0, 1], 'both endpoint releases submit their current targets');
    timerDispatches.length = 0;

    getSchedule()(makeState(0.55), { reason: 'ui-control-change' });
    assert.equal(timers.size, 1, 'ordinary movement leaves one audio timer pending');
    await getSchedule()(makeState(0.55), { reason: 'morph-control-change', immediate: true });
    await advanceTimers();
    assert.deepEqual(timerDispatches.map(({ target }) => target), [0.55], 'same-position release cancels the pending audio target');
    timerDispatches.length = 0;

    getSchedule()(makeState(0.65, 4), { reason: 'ui-control-change' });
    await getSchedule()(makeState(0.65, 9), { reason: 'morph-control-change', immediate: true });
    await advanceTimers();
    assert.deepEqual(
      timerDispatches.map(({ target, rootNote }) => ({ target, rootNote })),
      [{ target: 0.65, rootNote: 9 }],
      'endpoint content replacement at the same position cannot replay stale work',
    );
    const armed = { ...makeState(0.65, 9), spectralFreezeActive: true, spectralFreezeCaptureSerial: 1 };
    await getSchedule()(armed, { immediate: true });
    assert.equal(resolvedCommits[resolvedCommits.length - 1]!.applyMode, 'event', 'pure Freeze gesture uses direct events');
    await getSchedule()({ ...armed, spectralFreezeActive: false, spectralFreezeTone: 0.5, nature1FilterCutoff: 900 }, { immediate: true });
    const mixed = resolvedCommits[resolvedCommits.length - 1]!;
    assert.notEqual(mixed.applyMode, 'event', 'mixed Freeze/morph patch must apply all parameters');
    assert.equal(mixed.patch.nature1FilterCutoff, 900);
    assert.equal(mixed.patch.spectralFreezeTone, 0.5);
    // A real ordinary coalesced creative edit must update the same authoritative
    // store used by an unrelated later trigger-critical full commit.
    const creativeBefore = { ...armed, spectralFreezeActive: false, reverbCharacterV1: calibratedCharacter(4), granularFormV1: createForm() };
    await getSchedule()(creativeBefore, { immediate: true, reason: 'preset-load' });
    const creativeAfter = { ...creativeBefore, reverbCharacterV1: { ...creativeBefore.reverbCharacterV1, character: 150 }, granularFormV1: { ...creativeBefore.granularFormV1, form: 1 } };
    const beforeCreativeEdits = resolvedCommits.length;
    void getSchedule()(creativeAfter);
    await advanceTimers();
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(resolvedCommits.length, beforeCreativeEdits + 1);
    assert.deepEqual(Object.keys(resolvedCommits[resolvedCommits.length - 1]!.patch).sort(), ['granularFormV1', 'reverbCharacterV1']);
    await getSchedule()({ ...creativeAfter, spectralFreezeActive: true, spectralFreezeCaptureSerial: 2, nature1FilterCutoff: 901 }, { immediate: true, forceFullSnapshot: true });
    const creativeReceipt = resolvedCommits[resolvedCommits.length - 1]!;
    assert.equal((creativeReceipt.patch.reverbCharacterV1 as typeof creativeAfter.reverbCharacterV1).character, 150);
    assert.equal((creativeReceipt.patch.granularFormV1 as typeof creativeAfter.granularFormV1).form, 1);

    const wet: SliderState = {
      ...armed,
      granularEnabled: true,
      granularDelayEnabled: true,
      reverbEnabled: true,
      fxRoutingGraph: {
        version: 1,
        edges: [{ from: 'granular', to: 'delayB', amount: 0.76 }, { from: 'delayB', to: 'reverb', amount: 0.62 }],
      },
    };
    await getSchedule()(wet, { immediate: true, reason: 'preset-load' });
    resetProductControlStateForProductEngine(productEngine, DEFAULT_STATE);
    const next = { ...wet, granularLevel: 0.7 };
    await getSchedule()(next, { immediate: true, reason: 'journey-morph-change' });
    const transition = resolvedCommits[resolvedCommits.length - 1]!;
    assert.equal(transition.reason, 'journey-morph-change');
    assert.equal(transition.patch.granularEnabled, true, 'unchanged authored FX must not inherit stale off switches');
    assert.equal(transition.patch.granularDelayEnabled, true);
    assert.deepEqual(transition.patch.fxRoutingGraph, wet.fxRoutingGraph);
    assert.notEqual(transition.applyMode, 'full-snapshot', 'Journey must retain the existing change-based path');

    const stoppedDrums = { ...next, drumEuclidMasterEnabled: false, drumEuclid6Enabled: true };
    await getSchedule()(stoppedDrums, { immediate: true, reason: 'preset-load' });
    const groove = updateKit(stoppedDrums.drumKits, 5, kit => ({ ...kit, mode: 'groove', groove: DEFAULT_GROOVE }));
    const triplet = updateKit(groove, 5, kit => ({ ...kit, groove: { ...DEFAULT_GROOVE, rate: 12 } }));
    const beforeKitEdits = resolvedCommits.length;
    void getSchedule()({ ...stoppedDrums, drumKits: groove });
    void getSchedule()({ ...stoppedDrums, drumKits: triplet });
    assert.equal(timers.size, 1, 'Kit edits still coalesce');
    await advanceTimers();
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(resolvedCommits.length, beforeKitEdits + 1, 'coalesced kit edits must reach the resolved control owner');
    const kitEdit = resolvedCommits[resolvedCommits.length - 1]!;
    assert.deepEqual(Object.keys(kitEdit.patch), ['drumKits'], 'coalesced edits never reassert unrelated audio state');
    assert.equal(kitEdit.triggerCritical, false);
    assert.equal(kitAt(kitEdit.patch.drumKits as SliderState['drumKits'], 5).groove?.rate, 12);
    await getSchedule()({ ...stoppedDrums, drumKits: triplet, drumEuclidMasterEnabled: true });
    const start = resolvedCommits[resolvedCommits.length - 1]!;
    assert.equal(start.patch.drumEuclidMasterEnabled, true);
    assert.deepEqual(start.patch.drumKits, triplet, 'starting drums must not clear the coalesced kit program');

    const steps = updateKit(triplet, 5, kit => ({ ...kit, mode: undefined }));
    // Starting before the coalescing timer fires must carry the latest kit too.
    const preset = { ...stoppedDrums, drumKits: triplet };
    await getSchedule()(preset, { immediate: true, reason: 'preset-load' });
    void getSchedule()({ ...preset, drumKits: steps });
    await getSchedule()({ ...preset, drumKits: steps, drumEuclidMasterEnabled: true });
    await advanceTimers();
    assert.equal(timers.size, 0);
    assert.deepEqual(resolvedCommits[resolvedCommits.length - 1]!.patch.drumKits, steps, 'return to Steps survives an immediate start');
  } finally {
    resetProductControlStateForProductEngine(productEngine);
    if (root) await act(async () => root!.unmount());
    for (const [name, descriptor] of originalMethods) {
      if (descriptor) Object.defineProperty(engine, name, descriptor);
      else Reflect.deleteProperty(engine, name);
    }
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else Reflect.deleteProperty(globalThis, 'document');
    if (previousActEnvironment) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previousActEnvironment);
    else Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  }
});
