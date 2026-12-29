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
function run(s,options={}){
 const snap=createCoreProductSnapshot(s), scene=encodeCoreProductSnapshot(snap),fx=snap.creativeFx?encodeCreativeFx(snap.creativeFx):null;
 const e=api.kessho_product_create(rate,frames,snap.creativeFx?creativeFlags(snap.creativeFx):0);assert.ok(e);
 const sp=copy(scene),fp=fx?copy(fx):0;
 assert.equal(fx?api.kessho_product_load_snapshot_with_creative_fx_v1(e,sp,scene.byteLength,fp,fx.byteLength):api.kessho_product_load_snapshot_v2(e,sp,scene.byteLength),1);
 assert.equal(api.kessho_product_set_graph_taps_enabled(e,1),1);
 let energy=0,stereo=0,peak=0,maxJump=0,lastL=0,lastR=0,latePeak=0,first=-1;
 const digest=createHash('sha256');
 try{
  for(let block=0;block<(options.blocks??450);block++){
   if(block===8)emit(e,14,1,0,60,.85,.35);
   if(block===options.noteOffAt)emit(e,15,1,0,60);
   if(block===options.switchAt)emit(e,1,0,942,options.switchMode);
   const result=api.kessho_product_render(e,L,R,frames);if(result!==undefined)assert.equal(result,1);
   if(options.tap!==false)assert.equal(api.kessho_product_get_graph_tap(e,1,L,R,frames),1);
   const l=new Float32Array(api.memory.buffer,L,frames),r=new Float32Array(api.memory.buffer,R,frames);
   const bytes=new Float32Array(frames*2);
   for(let j=0;j<frames;j++){
    const x=l[j],y=r[j];assert.ok(Number.isFinite(x)&&Number.isFinite(y));
    energy+=x*x+y*y;stereo+=Math.abs(x-y);peak=Math.max(peak,Math.abs(x),Math.abs(y));
    maxJump=Math.max(maxJump,Math.abs(x-lastL),Math.abs(y-lastR));lastL=x;lastR=y;
    if(block>=(options.lateAt??99999))latePeak=Math.max(latePeak,Math.abs(x),Math.abs(y));
    if(first<0&&Math.max(Math.abs(x),Math.abs(y))>1.e-7)first=block*frames+j;
    bytes[2*j]=x;bytes[2*j+1]=y;
   }digest.update(Buffer.from(bytes.buffer));
  }
  return {id:snap.fx.dynamicsDriftMode,hash:digest.digest('hex'),energy,stereo,peak,maxJump,first,latePeak};
 }finally{api.kessho_product_destroy(e);api.free(sp);if(fp)api.free(fp)}
}
for(const model of ['legacy',...TEXTURE_MODELS]){
 for(const profile of sourceProfiles){
  const r=run(state(model,profile));assert.ok(r.energy>1.e-8,model+'/'+profile+' graph-only wet silence');
  assert.ok(r.peak<4,model+'/'+profile+' unbounded');if(model!=='legacy')assert.ok(r.stereo>1.e-5,model+'/'+profile+' stereo lost');
  rows.push({model,profile,...r});console.log('actual wet mode',model,profile,r.id,r.energy.toFixed(7),r.hash.slice(0,12));
 }
}
assert.equal(new Set(rows.filter(r=>r.model!=='legacy').map(r=>r.hash)).size,18,'distinct actual V2 modes collapse');
const routeOnly=run(state('vhs','shallowWater'));
const routePlusReturn=run(state('vhs','shallowWater',{degradeLevel:1}));
assert.equal(routeOnly.hash,routePlusReturn.hash,'direct Return changes outgoing graph wet');
const off=run(state('vhs','shallowWater',{degradeEnabled:false,driftEnabled:false,erosionEnabled:false,dynamicsEnabled:false}),{blocks:450});
assert.ok(off.energy<1.e-12,'explicit Off with stale send emits wet');
const held=run(state('legacy','shallowWater'));
const transitioned=run(state('legacy','shallowWater'),{switchAt:80,switchMode:20});
assert.notEqual(held.hash,transitioned.hash,'incremental model event ignored');
assert.ok(transitioned.maxJump<4&&transitioned.peak<4,'cross renderer transition unbounded');
const reverse=run(state('digital','shallowWater'),{switchAt:80,switchMode:2});
assert.notEqual(reverse.hash,rows.find(r=>r.model==='digital'&&r.profile==='shallowWater').hash);
const drained=run(state('cassette','shallowWater'),{blocks:3000,noteOffAt:140,lateAt:2700});
assert.ok(drained.energy>1.e-8&&drained.latePeak<1.e-6,'long silence stale wet');
const satGraph={version:1,edges:[{from:'degrade',to:'creativeSaturation',amount:1},{from:'creativeSaturation',to:'delayA',amount:1}]};
const sat=(tone,bias)=>run(state('uncolored','clean',{fxRoutingGraph:satGraph,dynamicsSaturationEnabled:true,dynamicsSaturationDrive:.6,dynamicsSaturationTone:tone,dynamicsSaturationBias:bias}));
const creativeDark=sat(0,.2),creativeBright=sat(1,.8);
assert.ok(creativeDark.energy>1.e-8&&creativeBright.energy>1.e-8&&creativeDark.hash!==creativeBright.hash);
const master=(tone,bias)=>run(state('uncolored','clean',{degradeLevel:1,masterSaturationEnabled:true,masterSaturationDrive:.6,masterSaturationTone:tone,masterSaturationBias:bias}),{tap:false});
const masterDark=master(0,.2),masterBright=master(1,.8);
assert.ok(masterDark.energy>1.e-8&&masterBright.energy>1.e-8&&masterDark.hash!==masterBright.hash);
const report={wasmSha:sha(wasm),rows,routeOnly,routePlusReturn,off,held,transitioned,reverse,drained,creativeDark,creativeBright,masterDark,masterBright};
if(process.env.KESSHO_TEXTURE_REPORT)writeFileSync(process.env.KESSHO_TEXTURE_REPORT,JSON.stringify(report,null,2)+'\n');
console.log('Texture combined actual WASM 21 modes, 2 incremental transitions, zero Return, explicit off, drain and both saturation routes PASS');
