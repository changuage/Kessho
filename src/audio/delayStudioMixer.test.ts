import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_STATE} from '../ui/state';
import {applyDelay,fromState,readDelay,delayMixer,delayStudioActivation,syncDelayMixerState} from './delayStudio.js';
import {deriveLegacyFxRoutingGraphState,updateFxRoutingGraphFromLegacyParam} from './fxRoutingGraph';

test('direct Patch Return and Power own the audible midpoint without re-authoring either Delay endpoint',()=>{
  const doc=fromState({...DEFAULT_STATE,delayStudioV1:undefined,delayAEnabled:true,delayAMix:.8});
  doc.pair[0]!.data.a.on=true;doc.pair[0]!.data.a.level=80;
  doc.pair[1]!.data.a.on=false;doc.pair[1]!.data.a.level=20;doc.pos=.5;
  const state=applyDelay(DEFAULT_STATE,doc);
  assert.equal(delayMixer(doc,'a').gain,.5);assert.equal(delayMixer(doc,'a').level,40);
  const edited=syncDelayMixerState({...state,delayAMix:.25,delayAEnabled:false});
  const saved=readDelay(edited.delayStudioV1)!;
  assert.deepEqual(saved.pair,doc.pair);assert.deepEqual(saved.mixer?.a,{on:false,level:25});
  assert.equal(delayStudioActivation(edited as unknown as Record<string,unknown>)?.a,0);
  assert.equal(applyDelay(edited,saved).delayAMix,.25);
  assert.deepEqual(fromState({...edited,lead1Level:.9}).mixer?.a,{on:false,level:25});
  const restored=syncDelayMixerState({...edited,delayAEnabled:true});
  assert.equal(delayStudioActivation(restored as unknown as Record<string,unknown>)?.a,1);
  assert.equal(delayMixer(readDelay(restored.delayStudioV1)!,'a').level,25);
});
test('legacy terminal inserts migrate, edit through canonical graph, and cannot displace an opposing route',()=>{
  const legacy=deriveLegacyFxRoutingGraphState({dynamicsReverbBus:1,dynamicsGranularBus:2});
  assert.equal(legacy.dynamicsBuses?.reverb,1);assert.equal(legacy.dynamicsBuses?.granular,2);
  const current={version:1 as const,edges:[{from:'eq1' as const,to:'reverb' as const,amount:.5}]};
  assert.equal(updateFxRoutingGraphFromLegacyParam(current,'dynamicsReverbBus',1),current);
  const next=updateFxRoutingGraphFromLegacyParam(current,'dynamicsReverbBus',2);
  assert.equal(next.dynamicsBuses?.reverb,2);assert.deepEqual(next.edges,current.edges);
});
