import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { instantiateProductWorklet, waitForMessage } from './lib/productWorkletHarness.mjs';
import { DEFAULT_STATE } from '../src/ui/state.ts';
import { previewPlan } from '../src/presets/previewPlan.ts';
import { newStudioSession } from '../src/ui/creativeFx/studioSession.ts';
import { encodeCreativeFx, creativeFlags } from '../src/audio/coreProductCreativeFx.ts';
import { createCoreProductSnapshot, encodeCoreProductSnapshot } from '../src/audio/coreProductSnapshot.ts';
import { fromState, controlFrame } from '../src/audio/delayStudio.js';
import { getEffectiveSequencerBpm } from '../src/audio/transport.ts';

const path='public/worklets/kessho-core-product.worklet.js';
const source=readFileSync(path,'utf8');
const wasm=readFileSync('public/worklets/kessho_core.wasm');
const original={...structuredClone(DEFAULT_STATE),delayStudioV1:undefined,granularFormV1:undefined,reverbCharacterV1:undefined,
  delayAEnabled:true,granularDelayEnabled:true,delayAMix:.83,granularDelayMix:.84,delayAFeedback:.65,granularDelayRepeats:.62,
  drumDelayNoteL:'1/8',drumDelayNoteR:'1/8',granularDelayTime:'1/8',delayAToBSend:.22,delayBToASend:.18};
const originalCopy=structuredClone(original);
const studio=newStudioSession(original);
function disabled(state,scope){
 if(['delay','echoLine','clockedSpace','delayKit'].includes(scope))return {...state,delayAEnabled:false,granularDelayEnabled:false,delayStudioV1:undefined,drumDelayASend:0,drumDelayBSend:0,delayAMix:0,granularDelayMix:0};
 if(scope==='reverb')return {...state,reverbEnabled:false,drumReverbSend:0};
 if(scope==='granular')return {...state,granularEnabled:false,granularPad1Send:0,granularLevel:0};
 if(scope==='degrade')return {...state,degradeEnabled:false,driftEnabled:false,erosionEnabled:false,degradeDrumSend:0};
 throw new Error(scope);
}
async function render(plan,state) {
  const snapshot=createCoreProductSnapshot(state);
  const bytes=wasm.buffer.slice(wasm.byteOffset,wasm.byteOffset+wasm.length);
  const {processor:p,messages}=instantiateProductWorklet(path, source, bytes, WebAssembly,creativeFlags(snapshot.creativeFx??{}));
  const ready=await waitForMessage(messages,m=>m.type==='error'||m.type==='ready');assert.equal(ready.type,'ready',ready.message);
  p.handleMessage({type:'snapshot',snapshot:encodeCoreProductSnapshot(snapshot),creativeFx:snapshot.creativeFx?encodeCreativeFx(snapshot.creativeFx):undefined});
  if(state.delayStudioV1)p.handleMessage({type:'delay-studio',frame:controlFrame(fromState(state),getEffectiveSequencerBpm(state))});
  const events=[...plan.events];const out=[[new Float32Array(128),new Float32Array(128)]];
  const blocks=plan.duration>10000?Math.ceil(plan.duration*48/128):900;
  const pcm=new Float32Array(blocks*128*2);let i=0,total=0,tail=0;
  for(let block=0;block<blocks;block++){
    while(events.length&&events[0].at+40<=block*128/48)p.handleMessage({type:'event',event:events.shift().event});
    p.process([],out);
    for(const channel of out[0])for(const v of channel){pcm[i++]=v;total+=v*v;if(block>225)tail+=v*v;}
  }
  assert.deepEqual(messages.filter(m=>m.type==='error'||m.type==='snapshot-rejected'),[]);
  assert.ok(Number.isFinite(total)&&total>1e-6);
  return {pcm,total,tail,snapshot};
}

for(const [scope,input] of [['echoLine',original],['clockedSpace',original],['delayKit',original],['delay',original],['delay',studio],['reverb',original],['granular',original],['granular',{...original,granularBufferSeconds:32,granularV1Slice:15}],['degrade',{...original,textureModel:'legacy',degradeEnabled:true,driftEnabled:true,erosionEnabled:true,driftMix:1,erosionMix:1,erosionAge:.95}]]){
 const plan=previewPlan(input,scope);
 const wet=await render(plan,plan.state),dry=await render(plan,disabled(plan.state,scope));
 let difference=0,tailDifference=0;
 for(let i=0;i<wet.pcm.length;i++){const diff=(wet.pcm[i]-dry.pcm[i])**2;difference+=diff;if(i>226*128*2)tailDifference+=diff;}
 assert.ok(difference>1e-5,scope+' bypassed the selected actual native processor');
 if(['echoLine','clockedSpace','delayKit','delay','reverb'].includes(scope)){
  assert.equal(plan.events.length,1,scope+' must use the same single original test strike');
  assert.ok(tailDifference>1e-5,scope+' lacks genuine selected wet tail'); assert.equal(plan.duration,7500);
 }
 if(scope==='echoLine')assert.deepEqual([plan.state.delayAEnabled,plan.state.granularDelayEnabled,plan.state.drumDelayASend,plan.state.drumDelayBSend],[true,false,1,0]);
 if(scope==='clockedSpace')assert.deepEqual([plan.state.delayAEnabled,plan.state.granularDelayEnabled,plan.state.drumDelayASend,plan.state.drumDelayBSend],[false,true,0,1]);
 if(scope==='delayKit'){assert.equal(plan.state.fxRoutingGraph.legacyDelayBilateral,true);assert.equal(plan.state.delayAToBSend,.22);assert.equal(plan.state.delayBToASend,.18);}
 if(input===original)assert.ok(!wet.snapshot.creativeFx,'Original preset must not be converted to Studio');
 if(scope==='degrade')assert.equal(plan.state.textureModel,'legacy');
 console.log(JSON.stringify({scope,renderer:input===studio?'Studio':'Original',total:wet.total,dryTotal:dry.total,tail:wet.tail,dryTail:dry.tail,difference,tailDifference}));
}
const longPlan=previewPlan({...original,granularBufferSeconds:32,granularV1Slice:15},'granular');
assert.equal(longPlan.duration,35000);
assert.deepEqual(longPlan.events.map(e=>[e.at,e.event.value3]),[[0,20],[20000,12]]);
assert.equal(longPlan.state.granularV1Slice,15);
assert.deepEqual(original,originalCopy);
assert.throws(()=>previewPlan({...original,reverbCharacterV1:{}},'reverb'),/Invalid Studio Character/);
assert.throws(()=>previewPlan({...original,granularFormV1:{}},'granular'),/Invalid Studio Form/);
console.log('All 9 original/Studio isolated actual worklet audition contracts passed');
