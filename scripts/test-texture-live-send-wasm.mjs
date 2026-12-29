import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const root=resolve(process.env.KESSHO_SOURCE_ROOT??'.');
const src=async p=>import(pathToFileURL(resolve(root,p)).href);
const {DEFAULT_STATE}=await src('src/ui/state.ts');
const {TEXTURE_MODELS,dynamicsDriftModeId}=await src('src/audio/CoreProductModeIds.ts');
const {createCoreProductSnapshot,encodeCoreProductSnapshot}=await src('src/audio/coreProductSnapshot.ts');
const {encodeCreativeFx,creativeFlags}=await src('src/audio/coreProductCreativeFx.ts');
const {resolveCoreProductRangeTargets}=await src('src/audio/coreProductEvents.ts');
const {applyCascade,extractCascade}=await src('src/presets/codec.ts');
globalThis.window={location:{origin:'http://127.0.0.1'}};
function state(model='legacy',profile='clean',over={}){
 const x={...DEFAULT_STATE};
 for(const k of Object.keys(x))if(/Send$/.test(k)&&typeof x[k]==='number')x[k]=0;
 return {...x,padEnabled:true,pad1Enabled:true,pad1Level:.7,pad2Enabled:false,leadEnabled:false,drumEnabled:false,granularEnabled:false,reverbEnabled:false,
  dynamicsEnabled:true,degradeEnabled:true,driftEnabled:true,erosionEnabled:true,driftMode:profile,textureModel:model,
  driftMix:1,driftDepth:.59,driftRate:.59,driftDamp:.4,driftStereo:.85,driftLpgAmount:.4,driftEnvFollow:.6,
  erosionMix:1,erosionAge:.74,erosionGeneration:.42,erosionAlias:.78,erosionWow:.5,erosionFlutter:.58,erosionDrift:.32,
  erosionTone:.34,erosionSaturation:.2,erosionNoise:0,erosionCorrosion:0,degradeHp:0,degradeLp:1,
  degradePad1Send:1,degradeLevel:0,delayAEnabled:true,delayAMix:0,
  fxRoutingGraph:{version:1,edges:[{from:'degrade',to:'delayA',amount:1}]},...over};
}
const sourceProfiles=['clean','abyssWater','shallowWater'];const rows=[];
for(const model of ['legacy',...TEXTURE_MODELS]){
 for(const profile of sourceProfiles){
  const s=state(model,profile), id=dynamicsDriftModeId(profile,model),snap=createCoreProductSnapshot(s);
  assert.equal(snap.fx.dynamicsDriftMode,id);
  const a=resolveCoreProductRangeTargets('driftMode');const b=resolveCoreProductRangeTargets('textureModel');
  assert.equal(a.length,1);assert.equal(b.length,1);assert.equal(a[0].paramId,942);assert.equal(b[0].paramId,942);
  assert.equal(a[0].mapValue(0,{state:s}),id);assert.equal(b[0].mapValue(0,{state:s}),id);
 }
}
const v2=state('cassette','shallowWater');
const saved=extractCascade(v2,3,'degrade');assert.equal(saved.textureModel,'cassette');
assert.equal(applyCascade(v2,{driftDepth:.2},3,'degrade').textureModel,'legacy');
assert.equal(applyCascade(v2,{driftDepth:.2},2,'degradeDrift').textureModel,'cassette');
if(process.env.KESSHO_TEXTURE_SOURCE_ONLY==='1'){console.log('Texture combined source contract 21 mode IDs, exact param942 event map and Degrade/Drift preset migration PASS');process.exit(0);}
const wasm=readFileSync(process.env.KESSHO_WASM??resolve(root,'public/worklets/kessho_core.wasm'));
const sha=b=>createHash('sha256').update(b).digest('hex');
const {exports:api}=await WebAssembly.instantiate(await WebAssembly.compile(wasm),{
 env:{emscripten_notify_memory_growth(){},abort(){throw Error('WASM abort');}},
 wasi_snapshot_preview1:{fd_write:()=>0,fd_seek:()=>0,fd_close:()=>0,proc_exit(){},environ_get:()=>0,environ_sizes_get:()=>0,clock_time_get:()=>0}
});
const frames=128,rate=48000,L=api.malloc(4*frames),R=api.malloc(4*frames),E=api.malloc(40);
const copy=b=>{let p=api.malloc(b.byteLength);new Uint8Array(api.memory.buffer,p,b.byteLength).set(new Uint8Array(b));return p};
function emit(engine,kind,target=0,param=0,value=0,value2=0,value3=0){
 new Uint8Array(api.memory.buffer,E,40).fill(0);
 const d=new DataView(api.memory.buffer,E,40);
 d.setUint32(4,kind,true);d.setUint32(8,target,true);d.setUint32(16,param,true);d.setFloat32(20,value,true);d.setFloat32(24,value2,true);d.setFloat32(28,value3,true);
 assert.equal(api.kessho_product_enqueue_event(engine,E),1);
}

const {buildCoreProductSnapshotDiff}=await src('src/audio/CoreProductRuntimeAdapter.ts');
function liveSend(param,tap,key){
 const base=state('cassette','shallowWater',{
   degradePad1Send:0,spectralFreezePad1Send:0,
   spectralFreezeEnabled:true,spectralFreezeActive:false,spectralFreezeMix:0,
   fxRoutingGraph:{version:1,edges:[{from:'degrade',to:'delayA',amount:1},{from:'freeze',to:'delayA',amount:1}]}
 });
 const snapshots=[0,1].map(value=>createCoreProductSnapshot({...base,[key]:value}));
 const snap=snapshots[0], scene=encodeCoreProductSnapshot(snap),fx=snap.creativeFx?encodeCreativeFx(snap.creativeFx):null;
 const e=api.kessho_product_create(rate,frames,snap.creativeFx?creativeFlags(snap.creativeFx):0);assert.ok(e);
 const sp=copy(scene),fp=fx?copy(fx):0;
 assert.equal(fx?api.kessho_product_load_snapshot_with_creative_fx_v1(e,sp,scene.byteLength,fp,fx.byteLength):api.kessho_product_load_snapshot_v2(e,sp,scene.byteLength),1);
 assert.equal(api.kessho_product_set_graph_taps_enabled(e,1),1);
 const windows=Array.from({length:3},()=>({energy:0,peak:0,dryEnergy:0}));
 const emitted=[];
 try{
   for(let block=0;block<850;block++){
     if(block===8)emit(e,14,1,0,60,.85,.35);
     if(block===120||block===280){
       const on=block===120,diff=buildCoreProductSnapshotDiff(snapshots[on?0:1],snapshots[on?1:0]);
       assert.ok(diff.applied);
       const events=diff.events.filter(x=>x.paramId===param);
       assert.deepEqual(events.map(x=>[x.eventKind,x.targetId,x.paramId,x.value]),[[1,1,param,on?1:0]]);
       for(const event of events){emit(e,event.eventKind,event.targetId,event.paramId,event.value);emitted.push(event)}
     }
     const result=api.kessho_product_render(e,L,R,frames);if(result!==undefined)assert.equal(result,1);
     let w=block<120?windows[0]:block<280?windows[1]:block>=760?windows[2]:null;
     if(!w)continue;
     assert.equal(api.kessho_product_get_graph_tap(e,32,L,R,frames),1);
     for(const ptr of [L,R])for(const x of new Float32Array(api.memory.buffer,ptr,frames)){assert.ok(Number.isFinite(x));w.dryEnergy+=x*x;}
     assert.equal(api.kessho_product_get_graph_tap(e,tap,L,R,frames),1);
     for(const ptr of [L,R])for(const x of new Float32Array(api.memory.buffer,ptr,frames)){assert.ok(Number.isFinite(x));w.energy+=x*x;w.peak=Math.max(w.peak,Math.abs(x));}
   }
   console.log(key,JSON.stringify(windows));
   assert.ok(windows[0].energy<1e-12 && windows[1].energy>1e-6 && windows[2].energy<1e-12, key+' routed audio must be zero, actual active, then drained');
   assert.ok(windows.every(w=>w.dryEnergy>1e-6),key+' note source must truly be active throughout all windows');
   return {key,param,tap,emitted,windows};
 }finally{api.kessho_product_destroy(e);api.free(sp);if(fp)api.free(fp)}
}
const report={wasmSha:sha(wasm),routes:[liveSend(124,1,'degradePad1Send'),liveSend(134,25,'spectralFreezePad1Send')]};
if(process.env.KESSHO_TEXTURE_REPORT)writeFileSync(process.env.KESSHO_TEXTURE_REPORT,JSON.stringify(report,null,2)+'\n');
console.log('actual native graph source-send on/off/drain PASS');
