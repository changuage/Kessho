import assert from 'node:assert/strict';
import { ProductRuntimeLifecycleController, type ProductLifecycleDelegate } from './ProductRuntimeLifecycleController';
import type { ProductEngineLifecycleState } from '../ProductEngineTypes';
import { CoreProductHostLifecycleCoordinator } from '../host/CoreProductHostLifecycleCoordinator';

type Deferred = {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
};

function createDeferred(): Deferred {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function createDelegate(overrides: Partial<ProductLifecycleDelegate> = {}) {
  const calls: string[] = [];
  const states: ProductEngineLifecycleState[] = [];
  const delegate: ProductLifecycleDelegate = {
    preloadRuntime: async () => { calls.push('preload'); },
    startRuntime: async () => { calls.push('start'); },
    stopRuntime: async () => { calls.push('stop'); },
    suspendRuntime: async () => { calls.push('suspend'); },
    resumeRuntime: async () => { calls.push('resume'); },
    disposeRuntime: async () => { calls.push('dispose'); },
    publishState: (state) => { states.push(state); },
    ...overrides,
  };
  return { calls, delegate, states };
}

{
  const { calls, delegate, states } = createDelegate();
  const controller = new ProductRuntimeLifecycleController(delegate);

  await controller.start();

  assert.equal(controller.currentStatus, 'running');
  assert.deepEqual(calls, ['start']);
  assert.deepEqual(states, ['starting', 'running']);
}

{
  const preloadGate = createDeferred();
  const { calls, delegate, states } = createDelegate({
    preloadRuntime: async () => {
      calls.push('preload');
      await preloadGate.promise;
    },
    startRuntime: async () => { calls.push('start'); },
  });
  const controller = new ProductRuntimeLifecycleController(delegate);

  const preload = controller.preload();
  await Promise.resolve();
  assert.equal(controller.currentStatus, 'preloading');

  const start = controller.start();
  assert.deepEqual(calls, ['preload'], 'start must wait for the in-flight preload');
  assert.equal(
    controller.lastRejectedTransitionReason,
    null,
    'a playback request during preload must not be rejected',
  );

  preloadGate.resolve();
  await preload;
  await start;

  assert.equal(controller.currentStatus, 'running');
  assert.deepEqual(calls, ['preload', 'start']);
  assert.deepEqual(states, ['preloading', 'starting', 'running']);
}

{
  const { calls, delegate, states } = createDelegate();
  const controller = new ProductRuntimeLifecycleController(delegate);

  await controller.start();
  await controller.start();

  assert.equal(controller.currentStatus, 'running');
  assert.equal(controller.lastRejectedTransitionReason, 'duplicate-start');
  assert.deepEqual(calls, ['start'], 'running -> start must no-op');
  assert.deepEqual(states, ['starting', 'running', 'running']);
}

{
  const { calls, delegate, states } = createDelegate();
  const controller = new ProductRuntimeLifecycleController(delegate);

  await controller.start();
  await controller.suspend();
  await controller.resume();

  assert.equal(controller.currentStatus, 'running');
  assert.deepEqual(calls, ['start', 'suspend', 'resume']);
  assert.deepEqual(states, ['starting', 'running', 'suspending', 'suspended', 'starting', 'running']);
}

{
  const { calls, delegate, states } = createDelegate();
  const controller = new ProductRuntimeLifecycleController(delegate);

  await controller.start();
  await controller.suspend();
  await controller.preload();

  assert.equal(controller.currentStatus, 'suspended');
  assert.equal(controller.lastRejectedTransitionReason, 'illegal-preload-while-suspended');
  assert.deepEqual(calls, ['start', 'suspend']);
  assert.deepEqual(states, ['starting', 'running', 'suspending', 'suspended', 'suspended']);
}

{
  const failure = new Error('start failed');
  const { delegate, states } = createDelegate({
    startRuntime: async () => { throw failure; },
  });
  const controller = new ProductRuntimeLifecycleController(delegate);

  await assert.rejects(() => controller.start(), failure);
  await controller.resume();

  assert.equal(controller.currentStatus, 'failed');
  assert.equal(controller.lastRejectedTransitionReason, 'illegal-resume-while-failed');
  assert.deepEqual(states, ['starting', 'failed', 'failed']);
}

{
  const failure = new Error('transient start failure');
  let attempts = 0;
  const { calls, delegate, states } = createDelegate({
    startRuntime: async () => {
      calls.push('start');
      attempts += 1;
      if (attempts === 1) throw failure;
    },
  });
  const controller = new ProductRuntimeLifecycleController(delegate);

  await assert.rejects(() => controller.start(), failure);
  await controller.start();

  assert.equal(controller.currentStatus, 'running');
  assert.equal(controller.lastRejectedTransitionReason, null);
  assert.deepEqual(calls, ['start', 'start']);
  assert.deepEqual(states, ['starting', 'failed', 'starting', 'running']);
}

{
  const gate = createDeferred();
  const { calls, delegate, states } = createDelegate({
    startRuntime: async () => { calls.push('start'); await gate.promise; },
    stopRuntime: async () => { calls.push('stop'); },
  });
  const controller = new ProductRuntimeLifecycleController(delegate);
  const start = controller.start();

  await Promise.resolve();
  const stop = controller.stop();
  assert.deepEqual(calls, ['start'], 'stop must serialize behind in-flight start');
  assert.equal(controller.currentStatus, 'starting');
  gate.resolve();
  await start;
  await stop;

  assert.equal(controller.currentStatus, 'stopped');
  assert.deepEqual(calls, ['start', 'stop']);
  assert.deepEqual(states, ['starting', 'stopping', 'stopped']);
}

{
  const { calls, delegate, states } = createDelegate();
  const controller = new ProductRuntimeLifecycleController(delegate);

  await controller.start();
  await controller.dispose();
  await controller.start();

  assert.equal(controller.currentStatus, 'disposed');
  assert.equal(controller.lastRejectedTransitionReason, 'illegal-start-while-disposed');
  assert.deepEqual(calls, ['start', 'dispose']);
  assert.deepEqual(states, ['starting', 'running', 'disposed', 'disposed']);
}

{
  const calls: string[] = [];
  const snapshotGate = createDeferred();
  let latestState: Record<string, unknown> | null = null;
  const coordinator = new CoreProductHostLifecycleCoordinator({
    runtime: {
      ensureStarted: async () => { calls.push('ensureStarted'); },
      resume: async () => { calls.push('resume'); },
      suspend: async () => { calls.push('suspend'); },
      setOutputGain: (target: number, durationSeconds: number) => {
        calls.push(`outputGain:${target}:${durationSeconds}`);
      },
    } as never,
    assetRegistrar: {
      ensureDefaultAssetsForState: async () => {
        calls.push('ensureAssets');
        return { status: 'ready' };
      },
      clear: () => { calls.push('clearAssets'); },
    } as never,
    journeyMorphClock: {} as never,
    modulationRangeBridge: {
      flushModulationRanges: () => { calls.push('flushModulation'); },
    } as never,
    postSnapshotEvents: {
      clear: () => { calls.push('clearPostSnapshotEvents'); },
    } as never,
    realtimeTimestampMapper: {
      reset: () => { calls.push('resetTimestampMapper'); },
    } as never,
    sequencerChain: {
      start: () => { calls.push('sequencerStart'); },
      stop: () => { calls.push('sequencerStop'); },
    } as never,
    sequencerVisuals: {
      reset: () => { calls.push('resetSequencerVisuals'); },
    } as never,
    latestSliderState: () => latestState,
    setLatestSliderState: (state) => { latestState = state; calls.push('setLatestState'); },
    adapterState: () => ({}),
    setLatestProductSnapshotNull: () => { calls.push('snapshotNull'); },
    setRuntimeReady: (ready) => { calls.push(`runtimeReady:${ready}`); },
    setRunning: (running) => { calls.push(`running:${running}`); },
    resetSequencerEvolveState: () => { calls.push('resetEvolve'); },
    resetSynthNoteRangeOverrides: () => { calls.push('resetNoteRange'); },
    updateRuntimeTelemetryPolling: () => { calls.push('telemetryPolling'); },
    loadLatestSnapshot: async (reason, includeClockStartDelay, awaitAudioThreadAck) => {
      calls.push(`load:${reason}:${String(includeClockStartDelay)}:${String(awaitAudioThreadAck)}`);
      await snapshotGate.promise;
      calls.push('loadDone');
    },
    syncVariationsBeforeStart: async () => { calls.push('variationReceipt'); },
    postRuntimeProductEvent: () => { calls.push('postStart'); },
    flushRuntimeProductEvents: () => { calls.push('flushRuntimeEvents'); },
    publishStateChange: (running) => { calls.push(`publish:${running}`); },
  });

  const start = coordinator.start({
    synthChordGeneratorEnabled: true,
    synthChordGeneratorSource: 'sample2',
  });
  for (let guard = 0; guard < 8 && !calls.includes('load:runtime-start:true:true'); guard += 1) {
    await Promise.resolve();
  }
  assert.deepEqual(
    calls,
    [
      'setLatestState',
      'resume',
      'flushRuntimeEvents',
      'runtimeReady:true',
      'ensureAssets',
      'resetEvolve',
      'load:runtime-start:true:true',
    ],
    'host lifecycle must resume the audio context before waiting for an acked runtime-start snapshot',
  );

  snapshotGate.resolve();
  await start;
  assert.deepEqual(
    calls.slice(calls.indexOf('loadDone')),
    [
      'loadDone',
      'variationReceipt',
      'outputGain:1:0.01',
      'running:true',
      'sequencerStart',
      'telemetryPolling',
      'postStart',
      'flushModulation',
      'publish:true',
    ],
    'running surfaces must start only after the Product Core snapshot and variation receipts have arrived',
  );
}



// Disposing during module startup must not install a stale node or clear a
// replacement startup promise when the original async load finally completes.
{
  const { CoreProductRuntime } = await import('../../coreProductRuntime');
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const moduleLoads = [createDeferred(), createDeferred()] as const;
  let contexts = 0;
  let nodes = 0;
  class StartupContext {
    state = 'suspended';
    audioWorklet = { addModule: () => moduleLoads[contexts++]!.promise };
    close = async () => { this.state = 'closed'; };
  }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {
    AudioContext: StartupContext,
    location: { search: '', protocol: 'https:', origin: 'https://example.test' },
    __pointCloudsEmbeddedProductCoreAssets: {
      workletUrl: 'https://example.test/worklet.js', wasmUrl: 'https://example.test/core.wasm', wasmBinary: new ArrayBuffer(8),
    },
  } });
  try {
    const runtime = new CoreProductRuntime();
    const internals = runtime as unknown as {
      prepareMediaSessionPlayback: () => void;
      createProductWorkletNode: () => never;
      readyPromise: Promise<void> | null;
    };
    internals.prepareMediaSessionPlayback = () => {};
    internals.createProductWorkletNode = () => { nodes += 1; throw new Error('stale node created'); };
    const first = runtime.ensureStarted();
    const firstRejected = assert.rejects(first, /disposed during initialization/);
    runtime.dispose();
    const replacement = runtime.ensureStarted();
    const replacementRejected = assert.rejects(replacement, /disposed during initialization/);
    const replacementPromise = internals.readyPromise;
    moduleLoads[0].resolve();
    await firstRejected;
    assert.equal(nodes, 0, 'late initialization installed a node after disposal');
    assert.equal(internals.readyPromise, replacementPromise, 'old initialization cleared the replacement startup');
    runtime.dispose();
    moduleLoads[1].resolve();
    await replacementRejected;
    assert.equal(nodes, 0);
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
}

console.log('Product runtime lifecycle controller regression passed');

// Creative FX renderer preparation shares the existing serialized lifecycle.
// A real mount-time preload is allowed to finish; live and failed runtime
// contexts never receive a stopped-only replacement.
{
  const pending = createDeferred();
  const { calls, delegate } = createDelegate({ preloadRuntime: async () => { calls.push('preload'); await pending.promise; } });
  const controller = new ProductRuntimeLifecycleController(delegate);
  const preload = controller.preload();
  await Promise.resolve();
  assert.equal(controller.currentStatus, 'preloading');
  const prepared = controller.prepareWhileStopped(async () => { calls.push('creative-prepare'); });
  await Promise.resolve();
  assert.deepEqual(calls, ['preload']);
  pending.resolve(); await preload; await prepared;
  assert.equal(controller.currentStatus, 'ready');
  assert.deepEqual(calls, ['preload', 'creative-prepare']);
  await controller.start();
  await assert.rejects(() => controller.prepareWhileStopped(async () => { calls.push('illegal'); }), /Stop playback/);
  assert.equal(calls.includes('illegal'), false);
}
{
  const failure = new Error('actual preload failure');
  const { delegate } = createDelegate({ preloadRuntime: async () => { throw failure; } });
  const controller = new ProductRuntimeLifecycleController(delegate);
  const preload = controller.preload();
  const prepare = controller.prepareWhileStopped(async () => assert.fail('failed preload must not replace renderer'));
  await assert.rejects(() => preload, failure);
  await assert.rejects(() => prepare, failure);
}
