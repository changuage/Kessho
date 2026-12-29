import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createMorphPairPreparer,
  evaluatePreparedMorphPair,
  prepareMorphPair,
  type MorphInterpolationPreset,
} from './morphInterpolation';
import { applyDelay, fromState, readDelay } from '../audio/delayStudio.js';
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


test('power-aware canonical FX morph fades retained active edges and ranges independently of Return', () => {
  const cases = [
    ['reverb','delayA',{ reverbEnabled:true },{ reverbEnabled:false }, 'reverbLevel'],
    ['granular','reverb',{ granularEnabled:true,reverbEnabled:true },{ granularEnabled:false,reverbEnabled:true }, 'granularLevel'],
    ['freeze','reverb',{ spectralFreezeEnabled:true,spectralFreezeActive:true,reverbEnabled:true },{ spectralFreezeEnabled:false,spectralFreezeActive:false,reverbEnabled:true }, 'spectralFreezeMix'],
    ['degrade','delayA',{ degradeEnabled:true,driftEnabled:true,dynamicsEnabled:true },{ degradeEnabled:false,driftEnabled:false,dynamicsEnabled:false }, 'degradeLevel'],
    ['eq1','delayA',{ dynamicsEq1Enabled:true },{ dynamicsEq1Enabled:false }, 'dynamicsEq1Mix'],
    ['eq2','delayA',{ dynamicsEq2Enabled:true },{ dynamicsEq2Enabled:false }, 'dynamicsEq2Mix'],
  ] as const;
  for (const [from,to,on,off,returnKey] of cases) {
    const graph = {version:1 as const,edges:[{from,to,amount:.8,mode:'walk' as const,min:.2,max:1}]};
    const a=makePreset({...on,delayAEnabled:true,[returnKey]:0,fxRoutingGraph:graph});
    const b=makePreset({...off,delayAEnabled:true,[returnKey]:0,fxRoutingGraph:graph});
    const pair=prepareMorphPair(a,b);
    const edge=evaluatePreparedMorphPair(pair,50).state.fxRoutingGraph.edges[0]!;
    assert.equal(edge.amount,.4,from);
    assert.ok(Math.abs(edge.min!-.1)<1e-12,from);
    assert.ok(Math.abs(edge.max!-.5)<1e-12,from);
    const near=evaluatePreparedMorphPair(pair,99).state.fxRoutingGraph.edges[0]!;
    assert.ok(Math.abs(near.amount-.8*.004375)<1e-12,from);
    assert.deepEqual(evaluatePreparedMorphPair(pair,0).state,pair.stateA,from);
    assert.deepEqual(evaluatePreparedMorphPair(pair,100).state,pair.stateB,from);
    const allOn=prepareMorphPair(a,makePreset({...on,delayAEnabled:true,[returnKey]:.7,fxRoutingGraph:graph}));
    assert.equal(evaluatePreparedMorphPair(allOn,50).state.fxRoutingGraph.edges[0]!.amount,.8,from);
  }
});

test('inactive retained authored graph is preserved when a node stays off, but crossed powers cannot create a path', () => {
  const route= {version:1 as const,edges:[{from:'granular' as const,to:'reverb' as const,amount:.8}]};
  const dormant=prepareMorphPair(
    makePreset({granularEnabled:false,reverbEnabled:true,fxRoutingGraph:route}),
    makePreset({granularEnabled:false,reverbEnabled:true,fxRoutingGraph:route}),
  );
  assert.equal(evaluatePreparedMorphPair(dormant,50).state.fxRoutingGraph.edges[0]!.amount,.8);
  const crossed=prepareMorphPair(
    makePreset({granularEnabled:false,reverbEnabled:true,fxRoutingGraph:route}),
    makePreset({granularEnabled:true,reverbEnabled:false,fxRoutingGraph:route}),
  );
  const mid=evaluatePreparedMorphPair(crossed,50).state;
  assert.equal(mid.granularEnabled,true);
  assert.equal(mid.reverbEnabled,true);
  assert.equal(mid.fxRoutingGraph.edges[0]!.amount,0);
  assert.deepEqual(evaluatePreparedMorphPair(crossed,100).state.fxRoutingGraph,crossed.stateB.fxRoutingGraph);
});

test('current Sample slots own continuous levels and all sends, independent power, and exact endpoints', () => {
  const keys=(slot:1|2) => [
    `sample${slot}Level`,`sample${slot}ReverbSend`,`sample${slot}DelayASend`,`sample${slot}DelayBSend`,
    `sample${slot}DiffuseSend`,`granularSample${slot}Send`,`degradeSample${slot}Send`,`spectralFreezeSample${slot}Send`,
  ] as (keyof SliderState)[];
  const a=makePreset({sample1Enabled:true,sample2Enabled:true,...Object.fromEntries([...keys(1),...keys(2)].map(k=>[k,.2]))});
  const b=makePreset({sample1Enabled:true,sample2Enabled:true,...Object.fromEntries([...keys(1),...keys(2)].map(k=>[k,.8]))});
  const pair=prepareMorphPair(a,b);
  for (const k of [...keys(1),...keys(2)]) assert.equal(evaluatePreparedMorphPair(pair,50).state[k],.5,k);
  const off=prepareMorphPair(a,{...b,state:{...b.state,sample1Enabled:false}});
  const mid=evaluatePreparedMorphPair(off,50).state;
  assert.equal(mid.sample1Enabled,true);
  for(const k of keys(1))assert.equal(mid[k],.1,k);
  for(const k of keys(2))assert.equal(mid[k],.5,k);
  assert.equal(evaluatePreparedMorphPair(off,100).state.sample1Enabled,false);
  assert.deepEqual(evaluatePreparedMorphPair(off,100).state,off.stateB);
});

test('Lead1 power does not own shared Delay A parameters and Insects master controls child fades', () => {
 const a=makePreset({leadEnabled:true,padEnabled:true,pad1DelayASend:1,delayAEnabled:true,delayAMix:.8,delayAReverbSend:.8,
  delayAFeedback:.2,insectsMasterEnabled:true,insectsEnabled:true,insectsSharedLevel:.8,insectsLevel:.8,insDelayASend:.8});
 const b=makePreset({...a.state,leadEnabled:false,delayAMix:.6,delayAReverbSend:.4,delayAFeedback:.8,insectsMasterEnabled:false});
 const pair=prepareMorphPair(a,b),mid=evaluatePreparedMorphPair(pair,50).state;
 assert.ok(Math.abs(mid.delayAMix-.7)<1e-12);
 assert.ok(Math.abs(mid.delayAReverbSend-.6)<1e-12);
 assert.equal(mid.delayAFeedback,.5);
 assert.equal(mid.pad1DelayASend,1);
 assert.equal(mid.insectsMasterEnabled,true);
 assert.equal(mid.insectsSharedLevel,.4);
 assert.equal(mid.insectsLevel,.4);
 assert.equal(mid.insDelayASend,.4);
 assert.equal(evaluatePreparedMorphPair(pair,100).state.insectsMasterEnabled,false);
});

test('EQ morphs numeric controls and discrete filter types; source Dynamics destinations remain integers', () => {
  const a=makePreset({dynamicsEq1Enabled:true,dynamicsEq2Enabled:true,dynamicsEq1MidGain:-6,dynamicsEq2MidFreq:100,
    dynamicsEq1LowType:'shelf',dynamicsPad1Bus:0,dynamicsSample1Bus:1,dynamicsWaterBus:0} as Partial<SliderState>);
  const b=makePreset({dynamicsEq1Enabled:true,dynamicsEq2Enabled:false,dynamicsEq1MidGain:12,dynamicsEq2MidFreq:500,
    dynamicsEq1LowType:'highpass',dynamicsPad1Bus:3,dynamicsSample1Bus:2,dynamicsWaterBus:2} as Partial<SliderState>);
  const pair=prepareMorphPair(a,b),before=evaluatePreparedMorphPair(pair,49).state,mid=evaluatePreparedMorphPair(pair,50).state;
  assert.equal(mid.dynamicsEq1MidGain,3);
  assert.equal(mid.dynamicsEq2MidFreq,300);
  assert.equal(mid.dynamicsEq2Enabled,true);
  assert.equal(before.dynamicsEq1LowType,pair.stateA.dynamicsEq1LowType);
  assert.equal(mid.dynamicsEq1LowType,pair.stateB.dynamicsEq1LowType);
  assert.equal(before.dynamicsPad1Bus,0);
  assert.equal(mid.dynamicsPad1Bus,3);
  assert.equal(mid.dynamicsSample1Bus,2);
  assert.equal(mid.dynamicsWaterBus,2);
  assert.equal(evaluatePreparedMorphPair(pair,100).state.dynamicsEq2Enabled,false);
});


test('explicit graph dynamics power does not snap midpoint when legacy master is off', () => {
  for (const [node,key,extra] of [
    ['sidechain','sidechainEnabled',{}], ['creativeSaturation','dynamicsSaturationEnabled',{}],
    ['degrade','driftEnabled',{degradeEnabled:true}],
  ] as const) {
    const graph={version:1 as const,edges:[{from:node,to:'delayA' as const,amount:1}]};
    const a=makePreset({dynamicsEnabled:false,delayAEnabled:true,[key]:true,...extra,fxRoutingGraph:graph});
    const b=makePreset({dynamicsEnabled:false,delayAEnabled:true,[key]:false,degradeEnabled:false,fxRoutingGraph:graph});
    const pair=prepareMorphPair(a,b);
    const near=evaluatePreparedMorphPair(pair,99).state;
    assert.equal(near[key],true,key);
    assert.ok(Math.abs(near.fxRoutingGraph.edges[0]!.amount-.004375)<1e-12,key);
    assert.equal(evaluatePreparedMorphPair(pair,100).state[key],false,key);
  }
});

test('Freeze capture release fades only outgoing held route while armed capture feed remains', () => {
  const graph={version:1 as const,edges:[{from:'delayA' as const,to:'freeze' as const,amount:.8},
    {from:'freeze' as const,to:'reverb' as const,amount:.7,mode:'range' as const,min:.3,max:.9}]};
  const a=makePreset({spectralFreezeEnabled:true,spectralFreezeActive:true,delayAEnabled:true,reverbEnabled:true,fxRoutingGraph:graph});
  const b=makePreset({...a.state,spectralFreezeActive:false});
  const pair=prepareMorphPair(a,b),mid=evaluatePreparedMorphPair(pair,50).state;
  assert.equal(mid.fxRoutingGraph.edges[0]!.amount,.8);
  assert.equal(mid.fxRoutingGraph.edges[1]!.amount,.35);
  assert.ok(Math.abs(mid.fxRoutingGraph.edges[1]!.min!-.15)<1e-12);
  assert.equal(mid.spectralFreezeActive,true);
  assert.deepEqual(evaluatePreparedMorphPair(pair,100).state,pair.stateB);
});


test('opposite source and Granular destination power cannot generate a phantom send or modulation', () => {
  const a=makePreset({leadEnabled:true,sample1Enabled:true,granularEnabled:false,
    granularLead1Send:.8,granularSample1Send:.8},{
    dualRanges:{granularLead1Send:{min:.2,max:1},granularSample1Send:{min:.2,max:1}},
    sliderModes:{granularLead1Send:'walk',granularSample1Send:'walk'},
  });
  const b=makePreset({leadEnabled:false,sample1Enabled:false,granularEnabled:true,
    granularLead1Send:.7,granularSample1Send:.7},{
    dualRanges:{granularLead1Send:{min:.1,max:.9},granularSample1Send:{min:.1,max:.9}},
    sliderModes:{granularLead1Send:'walk',granularSample1Send:'walk'},
  });
  const pair=prepareMorphPair(a,b);
  for (const pos of [1,25,50,75,99]) {
    const m=evaluatePreparedMorphPair(pair,pos);
    assert.equal(m.state.granularLead1Send,0,pos.toString());
    assert.equal(m.state.granularSample1Send,0,pos.toString());
    assert.equal(m.dualRanges.granularLead1Send,undefined);
    assert.equal(m.dualRanges.granularSample1Send,undefined);
  }
  assert.deepEqual(evaluatePreparedMorphPair(pair,0).state,pair.stateA);
  assert.deepEqual(evaluatePreparedMorphPair(pair,100).state,pair.stateB);
});


test('Delay Studio fractional activation is baked once into global graph, not direct Return', () => {
  const start=makePreset({delayAEnabled:true,reverbEnabled:true,delayAMix:0,
    fxRoutingGraph:{version:1,edges:[{from:'delayA',to:'reverb',amount:.8,mode:'range',min:.2,max:1}]}});
  const doc=fromState(start.state);
  doc.pair[0]!.data.a.on=true;doc.pair[1]!.data.a.on=false;
  doc.pair[0]!.data.a.level=0;doc.pair[1]!.data.a.level=0;
  const half=applyDelay(start.state,{...doc,pos:.5});
  const full=applyDelay(start.state,{...doc,pos:0});
  const pair=prepareMorphPair({state:half},{state:full});
  const mid=evaluatePreparedMorphPair(pair,50).state;
  assert.ok(Math.abs(mid.fxRoutingGraph.edges[0]!.amount-.6)<1e-12);
  assert.ok(Math.abs(mid.fxRoutingGraph.edges[0]!.min!-.15)<1e-12);
  assert.equal(mid.delayAMix,0);
  assert.equal(readDelay(mid.delayStudioV1)?.graphPowerInGraph,true);
  const resumed=prepareMorphPair({state:mid},{state:full});
  assert.ok(Math.abs(evaluatePreparedMorphPair(resumed,50).state.fxRoutingGraph.edges[0]!.amount-.7)<1e-12);
});


test('explicit legacy bilateral Delay intent is preserved only through like-to-like Journey', () => {
  const graph={version:1 as const,edges:[],legacyDelayBilateral:true as const};
  const a=makePreset({delayAEnabled:true,granularDelayEnabled:true,delayAToBSend:.2,delayBToASend:.3,fxRoutingGraph:graph});
  const b=makePreset({delayAEnabled:true,granularDelayEnabled:true,delayAToBSend:.3,delayBToASend:.2,fxRoutingGraph:graph});
  const pair=prepareMorphPair(a,b),mid=evaluatePreparedMorphPair(pair,50).state;
  assert.equal(mid.fxRoutingGraph.legacyDelayBilateral,true);
  assert.equal(mid.delayAToBSend,.25);
  assert.equal(mid.delayBToASend,.25);
  assert.deepEqual(evaluatePreparedMorphPair(pair,100).state,pair.stateB);
  assert.throws(()=>prepareMorphPair(a,makePreset({delayAEnabled:true,granularDelayEnabled:true,fxRoutingGraph:{version:1,edges:[]}})),/stopped handoff/);
});

test('Texture renderer class cannot change during Journey; V2 character remains discrete', () => {
  const withModel=(model:string)=>makePreset({textureModel:model} as unknown as Partial<SliderState>);
  assert.throws(()=>prepareMorphPair(withModel('legacy'),withModel('reel')),/Texture renderer changes require a stopped handoff/);
  const pair=prepareMorphPair(withModel('reel'),withModel('vhs'));
  assert.equal((evaluatePreparedMorphPair(pair,49).state as unknown as Record<string,unknown>).textureModel,'reel');
  assert.equal((evaluatePreparedMorphPair(pair,50).state as unknown as Record<string,unknown>).textureModel,'vhs');
  assert.deepEqual(evaluatePreparedMorphPair(pair,100).state,pair.stateB);
});


test('same fractional Delay Studio document still marks the globally weighted graph', () => {
  const start=makePreset({delayAEnabled:true,reverbEnabled:true,delayAMix:.3,
    fxRoutingGraph:{version:1,edges:[{from:'delayA',to:'reverb',amount:.8}]}});
  const doc=fromState(start.state);
  doc.pair[0]!.data.a.on=true;doc.pair[1]!.data.a.on=false;
  const half=applyDelay(start.state,{...doc,pos:.5});
  const pair=prepareMorphPair({state:half},{state:{...half,reverbLevel:.9}});
  const mid=evaluatePreparedMorphPair(pair,50).state;
  assert.ok(Math.abs(mid.fxRoutingGraph.edges[0]!.amount-.4)<1e-12);
  assert.equal(readDelay(mid.delayStudioV1)?.graphPowerInGraph,true);
  assert.deepEqual(evaluatePreparedMorphPair(pair,0).state,pair.stateA);
  assert.deepEqual(evaluatePreparedMorphPair(pair,100).state,pair.stateB);
});
