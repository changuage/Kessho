import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { instantiateProductWorklet, waitForMessage } from './lib/productWorkletHarness.mjs';
import { DEFAULT_STATE } from '../src/ui/state.ts';
import { previewPlan, patternPreview } from '../src/presets/previewPlan.ts';
import { newStudioSession, needsStudio } from '../src/ui/creativeFx/studioSession.ts';
import { encodeCreativeFx, creativeFlags } from '../src/audio/coreProductCreativeFx.ts';
import { createCoreProductSnapshot, encodeCoreProductSnapshot } from '../src/audio/coreProductSnapshot.ts';
import { fromState, controlFrame } from '../src/audio/delayStudio.js';
import { getEffectiveSequencerBpm } from '../src/audio/transport.ts';

const path='public/worklets/kessho-core-product.worklet.js';
const source=readFileSync(path,'utf8');
const wasm=readFileSync('public/worklets/kessho_core.wasm');
const patch=newStudioSession({...DEFAULT_STATE,delayAEnabled:true,delayAMix:.75,delayAFeedback:.54});
for (const [effect,key] of [['granular','granularEnabled'],['reverb','reverbEnabled'],['degrade','driftEnabled']]) {
  const legacy={...DEFAULT_STATE,driftEnabled:false,erosionEnabled:false,[key]:false};
  assert.equal(needsStudio(legacy,effect),false);
  assert.equal(needsStudio({...legacy,[key]:true},effect),true);
  assert.equal(needsStudio({...patch,[key]:true},effect),false);
}
assert.equal(needsStudio(DEFAULT_STATE,'delayA'),false);
assert.deepEqual(previewPlan(patch,'delay').events,previewPlan(patch,'reverb').events);
const original=structuredClone(patch);
async function render(scope, input) {
  const {state,events}=previewPlan(input,scope);
  const scene=createCoreProductSnapshot(state);
  const {processor:p,messages}=instantiateProductWorklet(path,source,wasm.buffer.slice(wasm.byteOffset,wasm.byteOffset+wasm.length),WebAssembly,creativeFlags(scene.creativeFx??{}));
  const ready=await waitForMessage(messages,m=>m.type==='error'||m.type==='ready');
  assert.equal(ready.type,'ready',ready.message);
  p.handleMessage({type:'snapshot',snapshot:encodeCoreProductSnapshot(scene),
    creativeFx:scene.creativeFx?encodeCreativeFx(scene.creativeFx):undefined});
  if(state.delayStudioV1)p.handleMessage({type:'delay-studio',frame:controlFrame(fromState(state),getEffectiveSequencerBpm(state))});
  const out=[[new Float32Array(128),new Float32Array(128)]];
  let total=0,tail=0;
  for(let block=0;block<900;block++){
    while(events.length&&events[0].at+40<=block*128/48)p.handleMessage({type:'event',event:events.shift().event});
    p.process([],out);
    for(const channel of out[0])for(const v of channel){total+=v*v;if(block>225)tail+=v*v;}
  }
  assert.deepEqual(messages.filter(m=>m.type==='error'),[]);
  console.log(scope,{total,tail});
  assert.ok(Number.isFinite(total)&&total>1e-6,scope+' is silent');
  if(['reverb','delay'].includes(scope))assert.ok(tail>1e-5,scope+' needs an audible tail');
  return total;
}
for (const scope of ['delay','reverb','granular','drumKick','drumKit','lead1','pad1','degrade','global'])await render(scope,patch);
const loop=await render('drumKit',patch);
for (const [scope,params] of [
  ['dynamicsEq1Enabled',{dynamicsEq1LowGain:-12}],
  ['dynamicsEq2Enabled',{dynamicsEq2LowGain:-12}],
  ['sidechainEnabled',{}],
  ['dynamicsSaturationEnabled',{dynamicsSaturationDrive:.9,dynamicsSaturationMode:'tape'}],
  ['masterSaturationEnabled',{masterSaturationDrive:.9,masterSaturationMode:'tape'}],
  ['endCompEnabled',{endCompThreshold:-48}],
  ['driftEnabled',{driftMode:'abyssWater',driftMix:1}],
  ['erosionEnabled',{erosionMix:1,erosionAge:.95}],
]) {
  const wet=await render(scope,{...patch,...params});
  assert.ok(Math.abs(wet-loop)>1e-5,scope+' did not change the preview loop');
}
const saturation = tone => render('dynamicsSaturationEnabled',{...patch,dynamicsSaturationMode:'tape',
  dynamicsSaturationDrive:.9,dynamicsSaturationTone:tone});
assert.notEqual(await saturation(0),await saturation(1),'saturator tone must affect the preview');
await render('journey',patch);
await render('earthKit',{...patch,padEnabled:false,waterEnabled:true});
await render('earthKit',{...patch,padEnabled:false,insectsMasterEnabled:true,insectsEnabled:true});
for (const kind of ['drum','synth']) {
  const pattern=patternPreview(DEFAULT_STATE, {euclideanPatternSteps:8,euclideanPatternHits:4},kind);
  await render('euclideanPattern',pattern);
}
assert.deepEqual(patch,original);

// Serialize exactly like a local browser reload, using disposable storage.
const values = new Map();
globalThis.localStorage = {
  getItem:key=>values.get(key)??null, setItem:(key,value)=>values.set(key,String(value)),
  removeItem:key=>values.delete(key), get length(){return values.size;}, key:i=>[...values.keys()][i]??null,
};
const {LocalStoragePresetStore} = await import('../src/presets/PresetStore.ts');
const {getPresetCommandService} = await import('../src/presets/presetCommands.ts');
const {studioReverbFactory} = await import('../src/presets/factoryPresets.ts');
const {getVersionData,applyCascade} = await import('../src/presets/codec.ts');
const {characterVoiceId} = await import('../src/ui/creativeFx/creativeControlValues.ts');
const library=new LocalStoragePresetStore(true);
const voices=await studioReverbFactory();
assert.equal(voices.length,18);
for(const [id,preset] of voices.entries()){
  await library.save(preset);
  const loaded=await new LocalStoragePresetStore().load('source',preset.name,'reverb');
  const next=applyCascade(DEFAULT_STATE,getVersionData(loaded),3,'reverb');
  assert.equal(characterVoiceId(next.reverbCharacterV1),id,preset.name);
  await render('reverb',next);
}
const write=getPresetCommandService(library);
const originalStock=await library.load('source',voices[0].name,'reverb');
const copy={type:'source',name:'Personal space',scope:'reverb',tags:['small'],note:'First take',
  data:getVersionData(originalStock),forkReadOnly:true};
await assert.rejects(write.save({...copy,name:originalStock.name,data:getVersionData(voices[1])}),/stock preset/);
assert.deepEqual(await library.load('source',originalStock.name,'reverb'),originalStock);
await write.save(copy);
await write.save({...copy,data:getVersionData(voices[1]),note:'Second take'});
const restored=await new LocalStoragePresetStore().load('source',copy.name,copy.scope);
assert.equal(restored.currentVersion,2);
assert.equal(restored.versions.at(-1).note,'Second take');
assert.deepEqual(restored.tags,copy.tags);
assert.equal(characterVoiceId(getVersionData(restored).reverbCharacterV1),1);
assert.deepEqual(await library.load('source',voices[0].name,'reverb'),originalStock);
console.log('18 Studio voices and local version round-trip passed');

// Exercise the asynchronous browser host independently of the DSP render loop.
const {playPreview}=await import('../src/presets/previewAudio.ts');
const contexts=[],nodes=[],completed=[];
globalThis.window={setTimeout,clearTimeout,location:{origin:'https://test.invalid'}};
globalThis.fetch=async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(16)});
globalThis.AudioContext=class {
  currentTime=0;
  audioWorklet={addModule:async()=>{}};
  constructor(){ contexts.push(this); }
  createGain(){return {connect(){},gain:{cancelScheduledValues(){},linearRampToValueAtTime(){},
    setTargetAtTime:value=>{this.fade=value;}}};}
  async resume(){}
  async close(){this.closed=true;}
};
globalThis.AudioWorkletNode=class {
  messages=[];
  port={postMessage:m=>this.messages.push(m)};
  connect(){}
  constructor(){nodes.push(this);}
};
const tick=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let release;
const delayed=new Promise(resolve=>{release=resolve;});
const firstStop=playPreview(()=>delayed,'global',()=>completed.push('first'));
const secondStop=playPreview(async()=>patch,'global',()=>completed.push('second'));
release(patch);
await tick(1);
assert.equal(nodes.length,1);
nodes[0].port.onmessage({data:{type:'ready'}});
assert.equal(nodes[0].messages[0].type,'snapshot');
firstStop();
secondStop();
secondStop();
await tick(85);
assert.deepEqual(completed,['first','second']);
assert.ok(contexts.every(c=>c.closed&&c.fade===0));
assert.ok(!nodes[0].messages.some(m=>m.type==='event'));
assert.deepEqual(patch,original);
console.log('Rapid replacement, cancelled reads, fade and stale-event isolation passed');
