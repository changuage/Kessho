import assert from 'node:assert/strict';
import test from 'node:test';
import { loadProductEngine, productEngine } from '../audio/product/ProductEngineProxy';
import type { ProductResolvedStateCommit } from '../audio/product/ProductEngineTypes';
import { resetProductControlStateForProductEngine } from '../product-control';
import { mountProbe } from './sequencer/mountSequencerProbe';
import { DEFAULT_STATE, type SliderState } from './state';
import { useProductRuntimeSequencerControls } from './useProductRuntimeSequencerControls';

test('sequencer-only preset restoration cannot send stale visible sound state back to the engine', { timeout: 5000 }, async () => {
  const engine = await loadProductEngine();
  const priorRevision = Object.getOwnPropertyDescriptor(engine, 'getCommittedStateRevision');
  const priorCommit = Object.getOwnPropertyDescriptor(engine, 'commitResolvedState');
  let publishCommit!: (commit: ProductResolvedStateCommit) => void;
  const observed = new Promise<ProductResolvedStateCommit>((resolve) => { publishCommit = resolve; });
  let revision = 0;
  Object.defineProperty(engine, 'getCommittedStateRevision', { configurable: true, value: () => revision });
  Object.defineProperty(engine, 'commitResolvedState', {
    configurable: true,
    value: async (commit: ProductResolvedStateCommit) => {
      revision = commit.revision;
      publishCommit(commit);
      return { applied: true, mode: 'event', revision };
    },
  });
  const loaded: SliderState = {
    ...DEFAULT_STATE,
    granularEnabled: true,
    granularDelayEnabled: true,
    fxRoutingGraph: {
      version: 1,
      edges: [{ from: 'granular', to: 'delayB', amount: 0.76 }, { from: 'delayB', to: 'reverb', amount: 0.62 }],
    },
  };
  resetProductControlStateForProductEngine(productEngine, loaded);
  const oldRender = { current: DEFAULT_STATE };
  const noReference = { available: false, load: async () => { throw new Error('test is Product Core only'); } };
  let api!: ReturnType<typeof useProductRuntimeSequencerControls>;
  function Probe() {
    api = useProductRuntimeSequencerControls({ productRuntimeCore: true, productRuntimeReferenceAdapter: noReference, stateRef: oldRender });
    return null;
  }
  let cleanup: Awaited<ReturnType<typeof mountProbe>> | undefined;
  try {
    cleanup = await mountProbe(Probe);
    api.setProductSynthSubLaneEnabled([{ pitch: true }]);
    const commit = await observed;
    assert.equal(commit.reason, 'sequencer-control-change');
    assert.equal(commit.applyMode, 'event');
    assert.ok(commit.events?.length);
    assert.deepEqual(commit.patch.synthSubLaneEnabled, [{ pitch: true }], 'the intended sequencer edit survives');
    assert.equal(commit.patch.granularEnabled, true);
    assert.equal(commit.patch.granularDelayEnabled, true);
    assert.deepEqual(commit.patch.fxRoutingGraph, loaded.fxRoutingGraph, 'active authored send graph must not be replaced from the old UI');
  } finally {
    await cleanup?.();
    resetProductControlStateForProductEngine(productEngine);
    if (priorRevision) Object.defineProperty(engine, 'getCommittedStateRevision', priorRevision);
    else Reflect.deleteProperty(engine, 'getCommittedStateRevision');
    if (priorCommit) Object.defineProperty(engine, 'commitResolvedState', priorCommit);
    else Reflect.deleteProperty(engine, 'commitResolvedState');
  }
});
