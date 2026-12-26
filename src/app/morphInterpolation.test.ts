import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createMorphPairPreparer,
  evaluatePreparedMorphPair,
  prepareMorphPair,
  type MorphInterpolationPreset,
} from './morphInterpolation';
import { alignSynthParts } from '../ui/sequencer/synthPartOrder';
import { autoPrintSynthSequenceVariation } from '../ui/sequencer/synthSequenceVariations';
import { DEFAULT_STATE, migratePreset, type SliderState } from '../ui/state';

function makePreset(overrides: Partial<SliderState>, extras: Partial<MorphInterpolationPreset> = {}): MorphInterpolationPreset {
  return {
    state: { ...DEFAULT_STATE, ...overrides },
    ...extras,
  };
}

test('prepared morphs preserve endpoint direction, off-side fades, dual ranges and CoF drift', () => {
  const presetA = makePreset({
    padEnabled: false,
    synthLevel: 0.2,
    rootNote: 4,
    cofDriftEnabled: true,
  }, {
    dualRanges: { delayATime: { min: 100, max: 200 } },
    sliderModes: { delayATime: 'walk' },
    dualSliderConfigs: { delayATime: { source: 'a', range: [100, 200] } },
  });
  const presetB = makePreset({
    padEnabled: true,
    synthLevel: 0.8,
    rootNote: 7,
    cofDriftEnabled: true,
  }, {
    dualRanges: { delayATime: { min: 300, max: 500 } },
    sliderModes: { delayATime: 'sampleHold' },
    dualSliderConfigs: { delayATime: { source: 'b', range: [300, 500] } },
  });
  const prepared = prepareMorphPair(presetA, presetB);

  const atA = evaluatePreparedMorphPair(prepared, 0, 1, undefined, 'toB');
  const nearA = evaluatePreparedMorphPair(prepared, 1, 1, undefined, 'toB');
  const middle = evaluatePreparedMorphPair(prepared, 50, 1, undefined, 'toB');
  const nearB = evaluatePreparedMorphPair(prepared, 99, 1, undefined, 'toA');
  const atB = evaluatePreparedMorphPair(prepared, 100, 1, undefined, 'toA');
  const reverseNearA = evaluatePreparedMorphPair(prepared, 1, 1, undefined, 'toA');
  const reverseMiddle = evaluatePreparedMorphPair(prepared, 50, 1, undefined, 'toA');
  const reverseAtA = evaluatePreparedMorphPair(prepared, 0, 1, undefined, 'toA');

  assert.equal(atA.state.synthLevel, atA.endpointStateA.synthLevel);
  assert.equal(atB.state.synthLevel, atB.endpointStateB.synthLevel);
  assert.ok(Math.abs(nearA.state.synthLevel - 0.8 * 0.004375) < 1e-12, "first percent should ease toward A");
  assert.ok(Math.abs(nearB.state.synthLevel - 0.8 * 0.995625) < 1e-12, "last percent should ease toward B");
  assert.equal(middle.state.synthLevel, 0.8 * 0.5);
  assert.equal(reverseNearA.state.synthLevel, nearA.state.synthLevel);
  assert.equal(reverseMiddle.state.synthLevel, middle.state.synthLevel);
  assert.equal(reverseAtA.state.synthLevel, reverseAtA.endpointStateA.synthLevel);
  assert.deepEqual(middle.dualRanges.delayATime, { min: 200, max: 350 });
  assert.equal(middle.dualModes.delayATime, 'sampleHold');
  assert.deepEqual(middle.dualConfigs.delayATime, { source: 'b', range: [200, 350] });
  assert.ok(middle.morphCoFInfo);
  assert.notEqual(middle.morphCoFInfo.startRoot, presetA.state.rootNote);
  assert.equal(reverseAtA.morphCoFInfo?.targetRoot, presetA.state.rootNote);
});

test('same-name drafts interpolate and preparation keys use endpoint content references', () => {
  const stateA = { ...DEFAULT_STATE, synthLevel: 0.1 };
  const stateB = { ...DEFAULT_STATE, synthLevel: 0.9 };
  const presetA = { name: 'same', state: stateA } as MorphInterpolationPreset;
  const presetB = { name: 'same', state: stateB } as MorphInterpolationPreset;
  const prepared = prepareMorphPair(presetA, presetB);
  const middle = evaluatePreparedMorphPair(prepared, 50);
  assert.equal(middle.state.synthLevel, 0.5);

  let preparationCount = 0;
  const preparer = createMorphPairPreparer((left, right) => {
    preparationCount += 1;
    return prepareMorphPair(left, right);
  });
  const fallbackState = { ...DEFAULT_STATE, synthLevel: 0.2 };
  const fallbackRanges = { delayATime: { min: 10, max: 20 } };
  const fallbackModes = { delayATime: 'walk' as const };
  const fallbackConfigs = { delayATime: { source: 'a' as const, range: [10, 20] as [number, number] } };
  const fallbackA = {
    name: 'Current',
    state: fallbackState,
    dualRanges: fallbackRanges,
    sliderModes: fallbackModes,
    dualSliderConfigs: fallbackConfigs,
  } as MorphInterpolationPreset;
  const fallbackBRanges = { delayATime: { min: 30, max: 40 } };
  const fallbackBModes = { delayATime: 'sampleHold' as const };
  const fallbackBConfigs = { delayATime: { source: 'b' as const, range: [30, 40] as [number, number] } };
  const fallbackB = {
    name: 'same',
    state: stateB,
    dualRanges: fallbackBRanges,
    sliderModes: fallbackBModes,
    dualSliderConfigs: fallbackBConfigs,
  } as MorphInterpolationPreset;

  let currentA = fallbackA;
  let currentB = fallbackB;
  const initialPrepared = preparer.get(currentA, currentB);
  evaluatePreparedMorphPair(initialPrepared, 0);
  evaluatePreparedMorphPair(initialPrepared, 50);
  preparer.get(
    { ...fallbackA, name: 'new wrapper' } as MorphInterpolationPreset,
    { ...fallbackB, name: 'new wrapper' } as MorphInterpolationPreset,
  );
  assert.equal(preparationCount, 1, 'repeated evaluation and wrapper/name changes do not invalidate the pair');

  currentA = { ...currentA, state: { ...currentA.state, synthLevel: 0.3 } };
  preparer.get(currentA, currentB);
  assert.equal(preparationCount, 2, 'state replacement invalidates preparation');
  currentA = { ...currentA, dualRanges: { delayATime: { min: 20, max: 30 } } };
  preparer.get(currentA, currentB);
  assert.equal(preparationCount, 3, 'range replacement invalidates preparation');
  currentA = { ...currentA, sliderModes: { delayATime: 'sampleHold' } };
  preparer.get(currentA, currentB);
  assert.equal(preparationCount, 4, 'mode replacement invalidates preparation');
  currentA = { ...currentA, dualSliderConfigs: { delayATime: { source: 'b', range: [0, 1] } } };
  preparer.get(currentA, currentB);
  assert.equal(preparationCount, 5, 'config replacement invalidates preparation');
  currentB = { ...currentB, state: { ...currentB.state, synthLevel: 0.8 } };
  preparer.get(currentA, currentB);
  assert.equal(preparationCount, 6, 'B-side state replacement invalidates preparation');
  currentB = { ...currentB, dualRanges: { delayATime: { min: 40, max: 50 } } };
  preparer.get(currentA, currentB);
  assert.equal(preparationCount, 7, 'B-side range replacement invalidates preparation');
  currentB = { ...currentB, sliderModes: { delayATime: 'walk' } };
  preparer.get(currentA, currentB);
  assert.equal(preparationCount, 8, 'B-side mode replacement invalidates preparation');
  currentB = { ...currentB, dualSliderConfigs: { delayATime: { source: 'a', range: [40, 50] } } };
  preparer.get(currentA, currentB);
  assert.equal(preparationCount, 9, 'B-side config replacement invalidates preparation');
});

test('Freeze controls interpolate, fade the return when inactive, and keep exact endpoints', () => {
  const a = makePreset({ spectralFreezeEnabled: true, spectralFreezeActive: true,
    spectralFreezeTone: -1, spectralFreezeStretchSpeed: 0, spectralFreezeMix: 0.8 });
  const b = makePreset({ spectralFreezeEnabled: true, spectralFreezeActive: true,
    spectralFreezeTone: 1, spectralFreezeStretchSpeed: 1, spectralFreezeMix: 0.4 });
  const pair = prepareMorphPair(a, b);
  const middle = evaluatePreparedMorphPair(pair, 50).state;
  assert.equal(middle.spectralFreezeTone, 0);
  assert.equal(middle.spectralFreezeStretchSpeed, 0.5);
  assert.ok(Math.abs(middle.spectralFreezeMix - 0.6) < 1e-10);
  assert.deepEqual(evaluatePreparedMorphPair(pair, 0).state, pair.stateA);
  assert.deepEqual(evaluatePreparedMorphPair(pair, 100).state, pair.stateB);
  const off = makePreset({ spectralFreezeEnabled: false, spectralFreezeActive: false });
  const fading = prepareMorphPair(a, off);
  assert.equal(evaluatePreparedMorphPair(fading, 50).state.spectralFreezeMix, 0.4);
  assert.equal(evaluatePreparedMorphPair(fading, 99).state.spectralFreezeActive, true);
  assert.equal(evaluatePreparedMorphPair(fading, 100).state.spectralFreezeActive, false);
});

test('FX graph amounts and ranges morph continuously without introducing cyclic routes', () => {
  const a = makePreset({ fxRoutingGraph: { version: 1, edges: [
    { from: 'granular', to: 'reverb', amount: 0.2, mode: 'walk', min: 0.1, max: 0.3 },
    { from: 'delayA', to: 'reverb', amount: 0.5 },
  ] } });
  const b = makePreset({ fxRoutingGraph: { version: 1, edges: [
    { from: 'granular', to: 'reverb', amount: 0.8, mode: 'walk', min: 0.5, max: 0.9 },
    { from: 'delayB', to: 'reverb', amount: 0.7 },
  ] } });
  const pair = prepareMorphPair(a, b);
  const middle = evaluatePreparedMorphPair(pair, 50).state.fxRoutingGraph;
  const route = middle.edges.find((edge) => edge.from === 'granular')!;
  assert.equal(route.amount, 0.5);
  assert.ok(Math.abs(route.min! - 0.3) < 1e-10);
  assert.ok(Math.abs(route.max! - 0.6) < 1e-10);
  assert.equal(middle.edges.find((edge) => edge.from === 'delayA')!.amount, 0.25);
  assert.equal(middle.edges.find((edge) => edge.from === 'delayB')!.amount, 0.35);
  assert.deepEqual(evaluatePreparedMorphPair(pair, 0).state.fxRoutingGraph, pair.stateA.fxRoutingGraph);
  assert.deepEqual(evaluatePreparedMorphPair(pair, 100).state.fxRoutingGraph, pair.stateB.fxRoutingGraph);
  const opposite = prepareMorphPair(
    makePreset({ fxRoutingGraph: { version: 1, edges: [{ from: 'granular', to: 'reverb', amount: 1 }] } }),
    makePreset({ fxRoutingGraph: { version: 1, edges: [{ from: 'reverb', to: 'granular', amount: 1 }] } }),
  );
  assert.equal(opposite.fxUnionCompatible, false);
  assert.equal(evaluatePreparedMorphPair(opposite, 25).state.fxRoutingGraph.edges[0]!.amount, 0.5);
  assert.equal(evaluatePreparedMorphPair(opposite, 50).state.fxRoutingGraph.edges[0]!.amount, 0);
  assert.equal(evaluatePreparedMorphPair(opposite, 75).state.fxRoutingGraph.edges[0]!.amount, 0.5);
});

test('morphing to a single slider removes its previous modulation assignment', () => {
  const a = makePreset({}, { dualSliderConfigs: { nature1FilterCutoff: { source: 'a', range: [100, 1000] } } });
  const b = makePreset({}, { sliderModes: { nature1FilterCutoff: 'single' } });
  const result = evaluatePreparedMorphPair(prepareMorphPair(a, b), 75);
  assert.equal(result.dualModes.nature1FilterCutoff, 'single');
  assert.equal(result.dualConfigs.nature1FilterCutoff, undefined);
});

test('L4 pairs swapped Random parts by identity through save, load, mode changes and both morph directions', () => {
  const faces = structuredClone(DEFAULT_STATE.synthSequencerFaces);
  faces.slots[4]!.mode = faces.slots[5]!.mode = 'random';
  const swapped = structuredClone(faces);
  swapped.slots.splice(4, 2, faces.slots[5]!, faces.slots[4]!);
  const a = makePreset({
    synthSequencerFaces: faces, synthEuclid5RandomDensity: 2, synthEuclid6RandomDensity: 9,
    synthEuclid5RandomMode: 'chords', synthEuclid6RandomMode: 'notes',
  }, {
    dualSliderConfigs: { synthEuclid5RandomDensity: { source: 'a', range: [1, 3] } },
  });
  const printed = autoPrintSynthSequenceVariation({
    baseLane: { overrides: {}, state: {} }, phraseBeats: 4, targetVariation: 'B', bank: null,
    notes: [{ onsetBeats: 1, durationBeats: 0.5, velocity: 0.7, pitch: 65 }],
  }).bank!;
  const b = migratePreset(JSON.parse(JSON.stringify({
    name: 'Swapped', timestamp: 'x',
    state: { ...DEFAULT_STATE, synthSequencerFaces: swapped,
      synthEuclid6RandomDensity: 6, synthEuclid5RandomDensity: 11,
      synthEuclid6RandomMode: 'notes', synthEuclid5RandomMode: 'chords',
      synthEuclid6Source: 'lead2', synthEuclid6VoiceMask: 128,
      synthEuclid6ClockSource: 'globalBeat', synthEuclid6JoinPolicy: 'grid',
      synthSequenceVariationBanks: [null, null, null, null, null, printed],
      synthSequencerChain: { version: 1, enabled: true, entries: [{ laneIndex: 5, repeats: 3 }] },
    },
    dualSliderConfigs: { synthEuclid6RandomDensity: { source: 'b', range: [5, 7] } },
    dualRanges: { synthEuclid6RandomDensity: { min: 5, max: 7 }, synthEuclid5RandomWaveSpread: { min: 0.25, max: 0.75 } },
    sliderModes: { synthEuclid6RandomDensity: 'sampleHold', synthEuclid5RandomWaveSpread: 'walk' },
    synthSwings: [0, 0, 0, 0, 0.1, 0.2],
    synthStepOverrides: { pitch: [null, null, null, null, [7], [12]] },
  })));
  const original = JSON.stringify(b);
  const pair = prepareMorphPair(a, b);
  for (const direction of ['toA', 'toB'] as const) {
    const mid = evaluatePreparedMorphPair(pair, 50, 0, undefined, direction);
    assert.equal(mid.state.synthEuclid5RandomDensity, 4);
    assert.equal(mid.state.synthEuclid6RandomDensity, 10);
    assert.equal(mid.state.synthEuclid5RandomMode, 'notes');
    assert.deepEqual(mid.dualConfigs.synthEuclid5RandomDensity, { source: 'b', range: [3, 5] });
    assert.equal(mid.dualConfigs.synthEuclid6RandomDensity, undefined);
  }
  const end = evaluatePreparedMorphPair(pair, 100);
  assert.deepEqual(end.state.synthSequencerFaces.slots.map(s => s.partId), faces.slots.map(s => s.partId));
  assert.equal(end.state.synthEuclid5Source, 'lead2');
  assert.equal(end.state.synthEuclid5VoiceMask, 128);
  assert.equal(end.state.synthEuclid5ClockSource, 'globalBeat');
  assert.equal(end.state.synthEuclid5JoinPolicy, 'grid');
  assert.equal(end.state.synthSequenceVariationBanks[4]?.playVariation, 1);
  assert.deepEqual(end.state.synthSequencerChain.entries, [{ laneIndex: 4, repeats: 3 }]);
  assert.deepEqual(end.dualConfigs.synthEuclid5RandomDensity, { source: 'b', range: [5, 7] });
  const aligned = alignSynthParts(a.state, b);
  assert.deepEqual(aligned.synthSwings?.slice(4), [0.2, 0.1]);
  assert.deepEqual(aligned.synthStepOverrides?.pitch?.slice(4), [[12], [7]]);
  assert.equal(aligned.sliderModes?.synthEuclid6RandomWaveSpread, 'walk');
  assert.deepEqual(aligned.dualRanges?.synthEuclid6RandomWaveSpread, { min: 0.25, max: 0.75 });
  assert.equal(alignSynthParts(a.state, aligned), aligned);
  assert.equal(JSON.stringify(b), original);
});

test('partial matches reserve shared parts once and keep unrelated presets positional', () => {
  const makeFaces = (ids: number[]) => ({
    ...DEFAULT_STATE.synthSequencerFaces,
    slots: DEFAULT_STATE.synthSequencerFaces.slots.map((slot, i) => ({ ...slot, partId: ids[i]! })),
  });
  const reference = makePreset({ synthSequencerFaces: makeFaces([1, 2, 3, 4, 5, 6]) }).state;
  const mixed = makePreset({ synthSequencerFaces: makeFaces([8, 3, 9, 10, 11, 12]) });
  assert.deepEqual(alignSynthParts(reference, mixed).state.synthSequencerFaces.slots.map(s => s.partId),
    [8, 9, 3, 10, 11, 12]);
  const unrelated = makePreset({ synthSequencerFaces: makeFaces([7, 8, 9, 10, 11, 12]) });
  assert.equal(alignSynthParts(reference, unrelated), unrelated);
});
