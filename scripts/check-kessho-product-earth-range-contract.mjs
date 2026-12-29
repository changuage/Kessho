// Actual compiled Product WASM, public modulation debug telemetry. No fixture
// injection into renderer memory except documented event/float output buffers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { resolveCoreProductRangeTargets, createCoreProductModulationRangeEvent,
  CORE_PRODUCT_MODULATION_RANGE_MODE as M, CORE_PRODUCT_SOUNDSCAPE_TEXTURE_PARAM_TARGET_BASE as B } from '../src/audio/coreProductEvents.ts';
import { KESSHO_PRODUCT_PARAM_IDS as P } from '../src/audio/generated/kesshoProductParams.ts';
const file=resolve(process.argv[2]??'public/worklets/kessho_core.wasm');
const bytes=readFileSync(file);
const {instance}=await WebAssembly.instantiate(bytes,{env:{emscripten_notify_memory_growth() {},abort(){}},wasi_snapshot_preview1:{fd_write:()=>0,fd_seek:()=>0,fd_close:()=>0,proc_exit:()=>{},environ_get:()=>0,environ_sizes_get:()=>0,clock_time_get:()=>0}});
const w=instance.exports, fn=n=>{const f=w[n]??w['_'+n];assert.equal(typeof f,'function',n);return f;};
const malloc=fn('malloc'),free=fn('free'),create=fn('kessho_product_create'),destroy=fn('kessho_product_destroy'),enqueue=fn('kessho_product_enqueue_event'),render=fn('kessho_product_render'),refresh=fn('kessho_product_refresh_telemetry'),copy=fn('kessho_product_copy_telemetry');
const ptr=malloc(40),t=malloc(14976),left=malloc(512),right=malloc(512),engine=create(48000,128,0);assert(ptr&&t&&left&&right&&engine);
const v=()=>new DataView(w.memory.buffer);
const rows=[['oceanReverbSend','oceanDelayASend','oceanDelayBSend','granularWavesSend','degradeWavesSend','spectralFreezeWavesSend'],['waterReverbSend','waterDelayASend','waterDelayBSend','granularWaterSend','degradeWaterSend','spectralFreezeWaterSend'],['insectsReverbSend','insDelayASend','insDelayBSend','granularInsectsSend','degradeInsectsSend','spectralFreezeInsectsSend'],['natureReverbSend','natureDelayASend','natureDelayBSend','granularNatureSend','degradeNatureSend','spectralFreezeNatureSend']];
const param=[P.SourceReverbSend,P.SourceDelayASend,P.SourceDelayBSend,P.SourceGranularSend,P.SourceDegradeSend,P.SourceSpectralFreezeSend];
const keys=rows.flat(); const near=(a,b)=>Math.abs(a-b)<1e-5;
function send(e){const d=v();for(const [off,x] of [[0,e.sampleOffset],[4,e.eventKind],[8,e.targetId],[12,e.index],[16,e.paramId],[36,e.flags]])d.setUint32(ptr+off,x??0,true);for(const [off,x] of [[20,e.value],[24,e.value2],[28,e.value3],[32,e.value4]])d.setFloat32(ptr+off,x??0,true);assert.equal(enqueue(engine,ptr),1,'event enqueue rejected '+JSON.stringify(e));}
function read(){render(engine,left,right,128);assert.equal(refresh(engine),1);assert.equal(copy(engine,t),1);const d=v(),n=d.getUint32(t+1648,true),base=t+1652,cap=96,f=base+cap*9*4;return Array.from({length:n},(_,i)=>({control:d.getUint32(base+i*4,true),target:d.getUint32(base+cap*4+i*4,true),param:d.getUint32(base+cap*8+i*4,true),mode:d.getUint32(base+cap*12+i*4,true),min:d.getFloat32(f+i*4,true),max:d.getFloat32(f+cap*4+i*4,true),current:d.getFloat32(f+cap*8+i*4,true)}));}
function targets(key,mode){const r=resolveCoreProductRangeTargets(key,mode);assert.equal(r.length,1,key);return r[0];}
function set(target,value,mode){send(createCoreProductModulationRangeEvent(target,{min:value,max:value},mode,value));}
function clear(target,mode){send(createCoreProductModulationRangeEvent(target,null,mode));}
function verify(actual,expected,mode){assert.equal(actual.length,expected.size,`actual runtime range count: ${actual.length} != ${expected.size}`);for(const r of actual){const x=expected.get(r.target+':'+r.param);assert(x,`unexpected physical native range ${r.target}:${r.param}`);assert.equal(r.mode,mode);assert.equal(r.control,x.controlId);assert(near(r.min,x.value)&&near(r.max,x.value)&&near(r.current,x.value),`native neighbor/value mismatch ${JSON.stringify(r)} vs ${x.value}`);}}
let cases=0,neighborChecks=0,wrongChecked=0;
try{
 for(const mode of [M.sampleHold,M.randomWalk,M.shapeLfo]){
  const all=keys.map((k,i)=>{const a=targets(k,mode);assert.equal(a.targetId,B+i);assert.equal(a.paramId,param[i%6]);return a;});
  all.push(targets('synthLevel',mode),targets('pad2Level',mode));assert.deepEqual(all.slice(-2).map(x=>[x.targetId,x.paramId]),[[1,P.SourceLevel],[2,P.SourceLevel]]);
  const expected=new Map();const key=a=>a.targetId+':'+a.paramId;for(const [i,a] of all.entries()){const value=.05+i*.02;set(a,value,mode);expected.set(key(a),{...a,value});}verify(read(),expected,mode);
  for(const [i,a] of all.entries()){
   const old=expected.get(key(a)).value, changed=.82+i*.004;set(a,changed,mode);expected.set(key(a),{...a,value:changed});verify(read(),expected,mode);neighborChecks+=all.length-1;
   if(i<24){const wrong={...a,paramId:param[(i+1)%6]};set(wrong,.99,mode);verify(read(),expected,mode);wrongChecked++}
   clear(a,mode);expected.delete(key(a));verify(read(),expected,mode);
   set(a,old,mode);expected.set(key(a),{...a,value:old});verify(read(),expected,mode);cases++;
  }
  for(const a of all)clear(a,mode);assert.equal(read().length,0);
 }
 console.log(JSON.stringify({status:'PASS',wasmSha256:createHash('sha256').update(bytes).digest('hex'),cases,neighborChecks,wrongChecked,semanticSlots:24,modes:[1,2,3],padTargets:[1,2]},null,2));
}finally{destroy(engine);for(const p of [ptr,t,left,right])free(p);}
