import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
const root=resolve(process.env.KESSHO_SOURCE_ROOT ?? resolve(import.meta.dirname,'..'));
const load=p=>import(pathToFileURL(resolve(root,p)).href);
const {DEFAULT_STATE}=await load('src/ui/state.ts');
const {createCoreProductSnapshot,encodeCoreProductSnapshot}=await load('src/audio/coreProductSnapshot.ts');
const {KESSHO_PRODUCT_PARAM_IDS:Id}=await load('src/audio/generated/kesshoProductParams.ts');
const {createCoreProductManualNoteEvent,createCoreProductStartEvent,createCoreProductParamEvent}=await load('src/audio/coreProductEvents.ts');
const {createForm,createCharacter,encodeCreativeFx,creativeFlags,holdCharacter,holdFormLayer,resolveCharacter}=await load('src/audio/coreProductCreativeFx.ts');
const {applyDelay,controlFrame,readDelay,copy,bank}=await load('src/audio/delayStudio.js');
const {prepareMorphPair,evaluatePreparedMorphPair}=await load('src/app/morphInterpolation.ts');
const {waitForMessage}=await load('scripts/lib/productWorkletHarness.mjs');
const workletFile=resolve(root,'public/worklets/kessho-core-product.worklet.js'), wasmFile=resolve(root,'public/worklets/kessho_core.wasm');
const code=readFileSync(workletFile,'utf8'), wasm=readFileSync(wasmFile), moduleBytes=wasm.buffer.slice(wasm.byteOffset,wasm.byteOffset+wasm.length);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const SR=48000,B=128;
const zeroState={...DEFAULT_STATE,padEnabled:false,pad2Enabled:false,leadEnabled:true,lead2Enabled:false,drumEnabled:false,synthEuclideanMasterEnabled:false,drumEuclidMasterEnabled:false,
  lead1Attack:.001,lead1Decay:.035,lead1Sustain:.7,lead1Release:.02,lead1ReverbSend:0,leadReverbSend:0,lead1DelayASend:0,lead1DelayBSend:0,granularLead1Send:0,degradeLead1Send:0,
  reverbEnabled:false,granularEnabled:false,delayAEnabled:false,delayAMix:0,granularDelayMix:0,delayBGranularLinked:false,degradeEnabled:false,driftEnabled:false,erosionEnabled:false,spectralFreezeEnabled:false,
  fxRoutingGraph:{version:1,edges:[]},rngSeed:42,sequencerMasterBPM:120};
function makeSnapshot(s){const x=createCoreProductSnapshot(s);x.rng.state=42;x.transport.bpm=120;x.harmony.seedMaterial='2026-12-29T00|contract';return x;}
let request=0;
async function player(state,taps,prepare){
  const snapshot=makeSnapshot(state), flags=creativeFlags(snapshot.creativeFx??{}), messages=[];
  let P;class AudioWorkletProcessor{constructor(){this.port={onmessage:null,postMessage:m=>messages.push(m)};}}
  const sandbox={AudioWorkletProcessor,registerProcessor:(_n,p)=>P=p,sampleRate:SR,WebAssembly,ArrayBuffer,Uint8Array,Float32Array,DataView,Map,Error,Math,Number,console,fetch:async()=>{throw Error('offline test cannot fetch')}};
  vm.createContext(sandbox);vm.runInContext(code,sandbox,{filename:workletFile});
  const p=new P({processorOptions:{wasmBinary:moduleBytes,creativeFxFlags:flags,graphCaptureAllowed:true}});
  const ready=await waitForMessage(messages,m=>m.type==='ready'||m.type==='error');assert.equal(ready.type,'ready',ready.message);
  const out=[[new Float32Array(B),new Float32Array(B)]];
  const block=()=>p.process([],out);
  function receipt(s,live=false){const id=++request,z=makeSnapshot(s),fx=encodeCreativeFx(z.creativeFx??{}),snap=encodeCoreProductSnapshot(z), hash=sha(Buffer.from(live?fx:snap));
    p.handleMessage({type:'snapshot',snapshotRequestId:id,metadata:{revision:id,encodedSnapshotHash:hash},...(live?{creativeOnly:true}:{snapshot:snap}),...(fx.byteLength?{creativeFx:fx}:{})});
    assert(!messages.some(m=>m.type==='snapshot-applied'&&m.requestId===id),'premature snapshot ack');block();
    const r=messages.find(m=>m.requestId===id&&['snapshot-applied','snapshot-rejected'].includes(m.type));assert.equal(r?.type,'snapshot-applied',r?.message);assert.equal(r.revision,id);assert.equal(r.encodedSnapshotHash,hash);return id;
  }
  receipt(state);
  function delay(s){const d=readDelay(s.delayStudioV1);p.handleMessage({type:'delay-studio',frame:d?controlFrame(d,s.sequencerMasterBPM):null});}
  if(state.delayStudioV1)delay(state);
  if(prepare)prepare(p,messages);
  p.handleMessage({type:'event',event:createCoreProductStartEvent()});block();
  for(const tapId of taps)p.handleMessage({type:'graph-capture-start',tapId,chunkFrames:8192});
  function play(midi=57,duration=120,source=3,velocity=.75){p.handleMessage({type:'event',event:createCoreProductManualNoteEvent(source,midi,velocity,duration)});}
  function render(seconds,{notes=[]}={}){const count=Math.ceil(seconds*SR/B), data=Object.fromEntries(taps.map(t=>[t,[]]));
    for(let i=0;i<count;i++){for(const n of notes)if(n.block===i)play(n.midi,n.duration,n.source,n.velocity);block();}
    for(const tapId of taps)p.handleMessage({type:'graph-capture-flush',tapId});
    for(const msg of messages.splice(0)){assert.notEqual(msg.type,'error',msg.message);assert.notEqual(msg.type,'snapshot-rejected',msg.message);if(msg.type==='graph-capture-chunk')data[msg.tapId].push(msg);}
    return Object.fromEntries(taps.map(t=>{const left=new Float32Array(count*B),right=new Float32Array(count*B);let offset=0;for(const m of data[t]){left.set(m.left,offset);right.set(m.right,offset);offset+=m.frameCount;}assert.equal(offset,count*B,'missing actual graph capture frames');return [t,[left,right]]}));
  }
  function discardCapture(){for(const tapId of taps)p.handleMessage({type:'graph-capture-flush',tapId});for(const m of messages.splice(0))assert.notEqual(m.type,'error',m.message);}
  function close(){p.resolve("kessho_product_destroy")(p.engine);}
  return {render,receipt,delay,play,p,close,discardCapture};
}
function metrics(pair){const [l,r]=pair;let e=0,leftEnergy=0,rightEnergy=0,peak=0,first=-1,side=0,high=0,prev=0,band=0,lp4=0,lp8=0;const segments=Array(Math.ceil(l.length/SR)).fill(0);for(let i=0;i<l.length;i++){assert(Number.isFinite(l[i])&&Number.isFinite(r[i]));leftEnergy+=l[i]*l[i];rightEnergy+=r[i]*r[i];const v=l[i]*l[i]+r[i]*r[i];e+=v;segments[Math.floor(i/SR)]+=v;peak=Math.max(peak,Math.abs(l[i]),Math.abs(r[i]));if(first<0&&Math.max(Math.abs(l[i]),Math.abs(r[i]))>1e-6)first=i;side+=(l[i]-r[i])**2;const mid=(l[i]+r[i])*.5;high+=(mid-prev)**2;prev=mid;lp4+=.407615*(mid-lp4);lp8+=.64908*(mid-lp8);band+=(lp8-lp4)**2;}return{e,leftEnergy,rightEnergy,leftHash:sha(Buffer.from(l.buffer)),rightHash:sha(Buffer.from(r.buffer)),peak,first,side,high,band,segments,hash:sha(Buffer.concat([Buffer.from(l.buffer),Buffer.from(r.buffer)]))};}
const report={wasm:sha(wasm),worklet:sha(Buffer.from(code)),cases:[],failures:[]};
const measure=async(name,state,taps,seconds,notes=[{block:0,midi:57,duration:120}],prepare)=>{const q=await player(state,taps,prepare);try{const result=q.render(seconds,{notes});const m=Object.fromEntries(Object.entries(result).map(([k,v])=>[k,metrics(v)]));const drumHits=name.startsWith('flux-')?q.p.readTelemetry().drumSequencerHitCounts[0]:undefined;report.cases.push({name,metrics:m,...(drumHits!==undefined?{drumHits}:{})});Object.defineProperty(m,'raw',{value:result,enumerable:false});if(drumHits!==undefined){Object.defineProperty(m,'drumHits',{value:drumHits,enumerable:false});console.log('FLUX actual hit count',name,drumHits);}console.log(name,JSON.stringify(Object.fromEntries(Object.entries(m).map(([k,v])=>[k,{e:v.e,first:v.first,peak:v.peak,segments:v.segments,side:v.side,high:v.high,band:v.band}]))));return m;}finally{q.close();}};
const reverb=(char)=>({...zeroState,reverbEnabled:true,reverbLevel:1,lead1ReverbSend:1,leadReverbSend:1,reverbCharacterV1:char});
const form=(g)=>({...zeroState,granularEnabled:true,granularLevel:1,granularLead1Send:1,granularV1Enabled:true,granularV2Enabled:false,granularV3Enabled:false,granularV4Enabled:false,granularFormV1:g});
const notes=Array.from({length:10},(_,i)=>({block:i*94,midi:57+i%2*4,duration:180}));
const check=(condition,message)=>assert.ok(condition,message);
const equals=(a,b,t,message)=>assert.equal(a[t].hash,b[t].hash,message);
const wet=(x,t)=>check(x[t].peak>1e-5,`tap ${t} is silent`);
const silent=(x,t)=>check(x[t].peak===0,`tap ${t} leaked ${x[t].peak}`);
const distinct=(a,b,t)=>assert.notEqual(a[t].hash,b[t].hash,`tap ${t} did not respond`);
const after=(x,t,s)=>x[t].segments.slice(s).reduce((a,b)=>a+b,0)/Math.max(x[t].e,1e-20);
async function group(name,fn){if(process.env.KESSHO_SONIC_GROUP&&!name.includes(process.env.KESSHO_SONIC_GROUP))return;try{await fn();report.cases.push({contract:name,passed:true});console.log('PASS',name)}catch(e){report.failures.push({contract:name,message:e.message,stack:e.stack});console.error('FAIL',name,e.message)}}
const collect=(raw)=>Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,metrics(v)]));
const db=v=>v>0?20*Math.log10(v):null;
function limiter(raw,ceilingDb=-.5){const x=raw[6],y=raw[7],ceiling=Math.pow(10,ceilingDb/20);let n=0,clipped=0,peak=0,postPeak=0,energy=0,maxDelta=0;for(let c=0;c<2;c++)for(let i=0;i<x[c].length;i++){const a=x[c][i]*1.2,b=y[c][i];peak=Math.max(peak,Math.abs(a));postPeak=Math.max(postPeak,Math.abs(b));energy+=b*b;n++;if(Math.abs(a)>ceiling)clipped++;maxDelta=Math.max(maxDelta,Math.abs(b-Math.max(-ceiling,Math.min(ceiling,a))));}check(maxDelta<2e-6,'limiter transfer differs from declared 1.2 makeup/hard ceiling '+maxDelta);return{n,clipped,clippedFraction:clipped/n,preMakeupPeak:peak,postPeak,prePeakDb:db(peak),postPeakDb:db(postPeak),rmsDb:db(Math.sqrt(energy/n)),maxDelta};}
function ratio(a,b,t,amplitude){wet(a,t);wet(b,t);const measured=Math.sqrt(a[t].e/b[t].e);check(Math.abs(measured-amplitude)<.015,`tap ${t} gain ${measured} expected ${amplitude}`);return measured;}
const levels=async(name,state,taps,seconds,notes=[{block:0,midi:57,duration:120}],prepare)=>{const q=await player(state,[...new Set([...taps,6,7])],prepare);try{const raw=q.render(seconds,{notes}),m=collect(raw),headroom=limiter(raw,state.masterLimiterCeilingDb??-.5);report.cases.push({name,metrics:m,headroom});if(name.startsWith('texture-return-'))Object.defineProperty(m,'raw',{value:raw,enumerable:false});console.log(name,JSON.stringify({peak:Object.fromEntries(taps.map(t=>[t,m[t].peak])),headroom}));return m;}finally{q.close();}};
const post=(q,param,value)=>q.p.handleMessage({type:'event',event:createCoreProductParamEvent(param,value)});
const freezeState=(mode,mix=1,route=false)=>({...zeroState,spectralFreezeEnabled:true,spectralFreezeActive:false,spectralFreezeLead1Send:1,spectralFreezeMix:mix,spectralFreezeMode:mode,spectralFreezeSustain:1,spectralFreezeRefresh:0,spectralFreezeInputSensitivity:.5,reverbEnabled:route,reverbLevel:route?.5:0,fxRoutingGraph:{version:1,edges:route?[{from:'freeze',to:'reverb',amount:.5}]:[]}});
async function freezeRun(label,mode,mix,route=false,steps=false,patch={}){const state={...freezeState(mode,mix,route),...patch},taps=[0,21,25,26,42,6,7],q=await player(state,taps);try{
 const preRaw=q.render(2,{notes:notes.slice(0,7)}),pre=collect(preRaw);post(q,Id.FxSpectralFreezeActive,1);post(q,Id.FxSpectralFreezeCaptureSerial,1);
 const settleRaw=q.render(.75),settle=collect(settleRaw);const heldRaw=q.render(2),held=collect(heldRaw);let release,boundaries;
 if(steps){const jump=(a,b,t)=>{let edge=0,local=0;for(let c=0;c<2;c++){const x=a[t][c],y=b[t][c];edge=Math.max(edge,Math.abs(y[0]-x[x.length-1]));for(let i=Math.max(1,x.length-256);i<x.length;i++)local=Math.max(local,Math.abs(x[i]-x[i-1]));for(let i=1;i<Math.min(256,y.length);i++)local=Math.max(local,Math.abs(y[i]-y[i-1]));}return{edge,localNeighborMax:local,ratio:local?edge/local:null,edgeDb:db(edge)};};post(q,Id.FxSpectralFreezeMix,0);const mutedRaw=q.render(.5);post(q,Id.FxSpectralFreezeMix,1);const restoredRaw=q.render(.5);post(q,Id.FxSpectralFreezeActive,0);const tailRaw=q.render(.5),quietRaw=q.render(.5);release={muted:collect(mutedRaw),restored:collect(restoredRaw),tail:collect(tailRaw),quiet:collect(quietRaw)};boundaries={returnMute:jump(heldRaw,mutedRaw,26),returnRestore:jump(mutedRaw,restoredRaw,26),activeRelease:jump(restoredRaw,tailRaw,26),masterMute:jump(heldRaw,mutedRaw,7),masterRestore:jump(mutedRaw,restoredRaw,7)};}
 const result={pre,settle,held,...(release?{release,boundaries}:{})};report.cases.push({name:label,windows:result,headroom:limiter(heldRaw)});console.log(label,JSON.stringify({pre:pre[26].peak,settle:settle[26].peak,held:held[26].peak,energy:held[26].e,route:held[0].e,headroom:limiter(heldRaw),release:release&&Object.fromEntries(Object.entries(release).map(([k,v])=>[k,v[26].peak]))}));return result;
 }finally{q.close();}}

const {normalizeFxRoutingGraphState,canEnableFxRoute,FX_ROUTING_NODE_IDS}=await load('src/audio/fxRoutingGraph.ts');
const edge=(from,to,amount)=>({from,to,amount});
const graph=edges=>({version:1,edges});
function doc(reverse=false){const d=copy(bank['One echo']);Object.assign(d.a,{on:true,left:'1/16',right:'1/16',feedback:0,level:100,width:100,tone:100,depth:0,pL:0,pR:0});Object.assign(d.b,{on:true,time:'1/4',feedback:0,level:100,medium:0,drive:0,age:0,wow:0,flutter:0});d.b.heads=d.b.heads.map((h,i)=>({...h,play:i===3,feed:false,gain:100,pan:0,pitch:0,rev:reverse}));return{version:1,pair:[{name:'Technical',data:d},{name:'Technical',data:copy(d)}],pos:0,policy:'Blend',duration:12,dir:1};}
const bstate=applyDelay({...zeroState,lead1Level:.6,masterVolume:.6,lead1DelayASend:0,lead1DelayBSend:0,delayAReverbSend:0,granularDelayReverbSend:0,delayAToBSend:0,delayBToASend:0,delayAGranularSend:0,delayBGranularSend:0,delayADegradeSend:0,delayBDegradeSend:0},doc());
function config(src,a=1,edges=[],extra={}){return {...bstate,lead1DelayASend:src==='delayA'?a:0,lead1DelayBSend:src==='delayB'?a:0,fxRoutingGraph:graph(edges),...extra};}
function snapshotRoutes(s){const x=makeSnapshot(s);return{mask:x.routing.fxEdgeMask,amount:x.routing.fxRouteAmount,delayA:x.fx.delayAEnabled,delayB:x.fx.delayBEnabled};}
function routeAssertion(s,from,to,expected){const x=snapshotRoutes(s),i=FX_ROUTING_NODE_IDS.indexOf(from),j=FX_ROUTING_NODE_IDS.indexOf(to);assert.equal(x.amount[i*FX_ROUTING_NODE_IDS.length+j],expected);if(expected>0)check(x.mask[i]&(1<<j),'positive graph edge missing');return x;}
const impulse=[{block:0,midi:57,duration:120}];
const routeReport=(label,s)=>report.cases.push({name:label,snapshotRoutes:snapshotRoutes(s)});
const rr=async(label,s,taps,secs=4,n=impulse)=>{routeReport(label,s);return measure(label,s,taps,secs,n);};
await group('New Delay Studio independent Patch source sends and legacy separately',async()=>{
 const taps=[1,2,8,12,42,44,45,6,7];
 const z=await rr('source-none',config(null),taps);
 for(const [src,input,out,otherIn,otherOut,send,otherSend] of [['delayA',1,8,2,12,44,45],['delayB',2,12,1,8,45,44]]){
  const one=await rr(src+'-source-full',config(src),taps),quarter=await rr(src+'-source-quarter',config(src,.25),taps);
  wet(one,input);wet(one,out);wet(quarter,out);ratio(quarter,one,input,.25);ratio(quarter,one,send,.25);equals(one,quarter,42);equals(one,z,42);silent(one,otherIn);silent(one,otherOut);silent(one,otherSend);silent(z,input);silent(z,out);
 }
 const newB=await rr('new-B-reverse',applyDelay(config('delayB'),doc(true)),taps), legacy=await rr('legacy-B-separate',{...config('delayB'),delayStudioV1:undefined,delayBAlgorithm:'classic'},taps);
 wet(newB,12);wet(legacy,12);distinct(newB,legacy,12);equals(newB,legacy,2);equals(newB,legacy,42);
});
await group('Explicit A to B and B to A, return zero independent, normalized cycle rejection',async()=>{
 for(const [src,dest,sourceOut,destIn,destOut,edgeTap,sourceReturn] of [['delayA','delayB',8,2,12,10,'delayAMix'],['delayB','delayA',12,1,8,14,'granularDelayMix']]){
  const taps=[1,2,8,10,12,14,42];
  const s=config(src,1,[edge(src,dest,1)]),quarter=config(src,1,[edge(src,dest,.25)]),zero=config(src,1,[edge(src,dest,0)]),directZero={...s,[sourceReturn]:0};
  routeAssertion(s,src,dest,1);routeAssertion(quarter,src,dest,.25);
  const a=await rr(src+'-cross-full',s,taps),q=await rr(src+'-cross-quarter',quarter,taps),z=await rr(src+'-cross-zero',zero,taps),d=await rr(src+'-cross-direct-return-zero',directZero,taps);
  wet(a,destOut);wet(q,destOut);ratio(q,a,edgeTap,.25);ratio(q,a,destIn,.25);equals(a,q,sourceOut);silent(z,edgeTap);silent(z,destIn);silent(z,destOut);silent(d,sourceOut);equals(a,d,edgeTap);equals(a,d,destIn);equals(a,d,destOut);
  const e=[edge(src,dest,1)];assert.equal(canEnableFxRoute(e,dest,src),false);const normalized=normalizeFxRoutingGraphState(graph([...e,edge(dest,src,1)]));assert.deepEqual(normalized.edges,e);assert.throws(()=>makeSnapshot(config(src,1,[...e,edge(dest,src,1)])),/cycle-free/);
 }
});
const destSettings={reverb:{reverbEnabled:true,reverbLevel:1,reverbCharacterV1:createCharacter()},granular:{granularEnabled:true,granularLevel:1,granularV1Enabled:true,granularV2Enabled:false,granularV3Enabled:false,granularV4Enabled:false,granularFormV1:{...createForm(),form:0,timeMs:120,activity:.8,repeats:.4}},degrade:{degradeEnabled:true,driftEnabled:true,driftMix:1,degradeLevel:1,driftDepth:.8,driftRate:.4},freeze:{spectralFreezeEnabled:true,spectralFreezeActive:false,spectralFreezeMix:1,spectralFreezeMode:'solid',spectralFreezeSustain:1,spectralFreezeRefresh:0,spectralFreezeInputSensitivity:.5,spectralFreezeLead1Send:0}};
await group('Both Delay Studio engines send to Character Reverb and Form independently of direct return',async()=>{
 for(const [src,sourceOut,ret] of [['delayA',8,'delayAMix'],['delayB',12,'granularDelayMix']])for(const [dest,input,out,sendA,sendB] of [['reverb',0,21,9,13],['granular',3,16,11,15]]){
 const tap=src==='delayA'?sendA:sendB,taps=[sourceOut,input,out,tap,42],extra={...destSettings[dest],[ret]:0};
 const full=config(src,1,[edge(src,dest,1)],extra),quarter=config(src,1,[edge(src,dest,.25)],extra),z=config(src,1,[edge(src,dest,0)],extra);
 routeAssertion(full,src,dest,1);routeAssertion(quarter,src,dest,.25);
 const a=await rr(src+'-'+dest+'-full',full,taps,5,notes),q=await rr(src+'-'+dest+'-quarter',quarter,taps,5,notes),b=await rr(src+'-'+dest+'-zero',z,taps,5,notes);
 wet(a,out);wet(q,out);silent(a,sourceOut);ratio(q,a,input,.25);ratio(q,a,tap,.25);silent(b,input);silent(b,out);silent(b,tap);equals(a,b,42);
 }
});
await group('Both Delay Studio engines feed Texture Drift via canonical Patch edge',async()=>{
 for(const [src,sourceOut,ret] of [['delayA',8,'delayAMix'],['delayB',12,'granularDelayMix']]){
  const taps=[6,sourceOut,42];const extra={...destSettings.degrade,[ret]:0};
  const a=await rr(src+'-texture-full',config(src,1,[edge(src,'degrade',1)],extra),taps,4,notes),q=await rr(src+'-texture-quarter',config(src,1,[edge(src,'degrade',.25)],extra),taps,4,notes),z=await rr(src+'-texture-zero',config(src,1,[edge(src,'degrade',0)],extra),taps,4,notes);
  silent(a,sourceOut);silent(q,sourceOut);equals(a,q,42);equals(a,z,42);
  let e=0,eq=0,delta=0;for(let ch=0;ch<2;ch++)for(let i=0;i<a.raw[6][ch].length;i++){const f=a.raw[6][ch][i]-z.raw[6][ch][i],v=q.raw[6][ch][i]-z.raw[6][ch][i];e+=f*f;eq+=v*v;delta=Math.max(delta,Math.abs(v-.25*f));}check(e>1e-8,'explicit Delay→Texture has no independent wet contribution');check(eq>0&&eq<e,'quarter Texture edge does not reduce differential master energy');report.cases.push({name:src+'-texture-differential',e,eq,ratio:Math.sqrt(eq/e),delta});
 }
});
await group('Both Delay Studio engines feed Spectral capture; zero direct return and edge level independent',async()=>{
 for(const [src,sourceOut,ret] of [['delayA',8,'delayAMix'],['delayB',12,'granularDelayMix']]){
 const results=[];
 for(const level of [1,.25,0]){
 const s=config(src,1,[edge(src,'freeze',level)],{...destSettings.freeze,[ret]:0});routeReport(src+'-freeze-'+level,s);
 const q=await player(s,[25,26,sourceOut,42,6,7]);
 try{const pre=collect(q.render(2,{notes}));post(q,Id.FxSpectralFreezeActive,1);post(q,Id.FxSpectralFreezeCaptureSerial,1);q.render(.75);const held=collect(q.render(2));results.push({pre,held});report.cases.push({name:src+'-freeze-'+level,pre,held});}finally{q.close();}
 }
 const [a,b,z]=results;wet(a.pre,25);wet(a.held,26);wet(b.held,26);ratio(b.pre,a.pre,25,.25);silent(z.pre,25);silent(z.held,26);silent(a.pre,sourceOut);equals(a.pre,z.pre,42);
 }
});
await group('Graph document overrides legacy contradictory route scalars, explicit disabled source/destination gating',async()=>{
const taps=[1,2,8,10,12,42];
const s=config('delayA',1,[edge('delayA','delayB',.25)],{delayAToBSend:1,delayBToASend:1});
const a=await rr('graph-authority-contradiction',s,taps),b=await rr('graph-authority-clean',config('delayA',1,[edge('delayA','delayB',.25)]),taps);
for(const t of taps)equals(a,b,t);routeAssertion(s,'delayA','delayB',.25);routeAssertion(s,'delayB','delayA',0);
const srcOff={...s,delayAEnabled:false},destOff={...s,granularDelayEnabled:false};const x=await rr('graph-disabled-source',srcOff,taps),y=await rr('graph-disabled-destination',destOff,taps);
routeAssertion(srcOff,'delayA','delayB',0);routeAssertion(destOff,'delayA','delayB',0);silent(x,8);silent(x,10);silent(x,12);silent(y,10);silent(y,12);wet(y,8);
});
await group('Canonical graph disabled source/destination gating without stale legacy pair',async()=>{
 const taps=[1,2,8,10,12,42];
 const s=config('delayA',1,[edge('delayA','delayB',.25)]);
 const srcOff={...s,delayAEnabled:false},destOff={...s,granularDelayEnabled:false};const x=await rr('graph-disabled-source',srcOff,taps),y=await rr('graph-disabled-destination',destOff,taps);
 routeAssertion(srcOff,'delayA','delayB',0);routeAssertion(destOff,'delayA','delayB',0);silent(x,8);silent(x,10);silent(x,12);silent(y,10);silent(y,12);wet(y,8);
});
await group('Empty canonical graph cannot have hidden cross feedback',async()=>{
 const taps=[1,2,8,10,12,14,42];
 const s=config('delayA',1,[],{delayAToBSend:1,delayBToASend:1});
 routeAssertion(s,'delayA','delayB',0);routeAssertion(s,'delayB','delayA',0);
 const a=await rr('empty-graph-stale-legacy-pair',s,taps),b=await rr('empty-graph-clean',config('delayA'),taps);
 wet(a,8);silent(b,2);silent(b,12);equals(a,b,42);silent(a,2);silent(a,12);
});
await group('Delay Studio endpoint activation and explicit downstream path morph',async()=>{
 for(const [src,ret,out,input,edgeTap] of [['delayA','delayAMix',8,1,9],['delayB','granularDelayMix',12,2,13]]){
  const pair=doc(); pair.pair[1].data[src==='delayA'?'a':'b'].on=false;
  const cases=[];
  for(const pos of [0,.5,.99,1]){
   const s=applyDelay(config(src,1,[edge(src,'reverb',1)],{reverbEnabled:true,reverbLevel:1,reverbCharacterV1:createCharacter()}),{...pair,pos});
   const x=await rr(src+'-on-to-off-'+pos,s,[input,out,edgeTap,0,21,42],3,impulse); cases.push(x);
  }
  const [a,b,c,z]=cases;wet(a,out);wet(a,edgeTap);ratio(b,a,out,.5);ratio(c,a,out,.01);silent(z,out);silent(z,edgeTap);
  report.cases.push({name:src+'-endpoint-on-off-measurement',directRatios:[1,...[b,c,z].map(x=>Math.sqrt(x[out].e/a[out].e))],routeRatios:[1,...[b,c,z].map(x=>Math.sqrt(x[edgeTap].e/a[edgeTap].e))],reverbInputRatios:[1,...[b,c,z].map(x=>Math.sqrt(x[0].e/a[0].e))]});
  check(Math.abs(Math.sqrt(b[edgeTap].e/a[edgeTap].e)-.5)<.015&&Math.abs(Math.sqrt(c[edgeTap].e/a[edgeTap].e)-.01)<.015,'HOLD: explicit downstream route fails to fade with on→off morph');
 }
});
await group('Patch direct Delay A mix with inherited drum delay enabled',async()=>{
 const s=applyDelay(config('delayA',1,[],{drumDelayEnabled:true}),doc());const a=makeSnapshot(s);assert.equal(a.fx.delayAMix,1);
 const q={...s,delayAMix:.25},z={...s,delayAMix:0},synced={...z,drumDelayMix:0};
 const results=[];
 for(const [name,state] of [['full',s],['patch-quarter',q],['patch-zero',z],['both-zero',synced]])results.push(await rr('drum-active-A-'+name,state,[1,8,42],3));
 const [x,y,w,t]=results;wet(x,8);silent(t,8);equals(x,y,1);equals(x,w,1);
 report.cases.push({name:'drum-active-A-return-measurement',acceptedScalar:[s,q,z,synced].map(s=>makeSnapshot(s).fx.delayAMix),amplitude:[x,y,w,t].map(v=>Math.sqrt(v[8].e/x[8].e))});
 ratio(y,x,8,.25);silent(w,8);
});
if(process.env.KESSHO_SONIC_REPORT)writeFileSync(process.env.KESSHO_SONIC_REPORT,JSON.stringify(report,null,2)+'\n');assert.ok(report.cases.some(x=>x.contract)||report.failures.length,'No routing audit ran');assert.equal(report.failures.length,0,JSON.stringify(report.failures.map(x=>({contract:x.contract,message:x.message}))));
