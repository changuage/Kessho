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
// Successor to the archived hard-clip audit: independently verify actual
// native stereo-linked gain, bounded release and ceiling sample by sample.
function limiter(raw,ceilingDb=-.5){
 const x=raw[6],y=raw[7],ceiling=Math.pow(10,ceilingDb/20),release=1-Math.exp(-1/(.04*SR));
 let n=0,overload=0,rail=0,peak=0,postPeak=0,energy=0,linkError=0,releaseError=0,previous=null;
 for(let i=0;i<x[0].length;i++){
  const a=x[0][i]*1.2,b=x[1][i]*1.2,l=y[0][i],r=y[1][i],max=Math.max(Math.abs(a),Math.abs(b));
  const gain=max>1e-6?(Math.abs(a)>=Math.abs(b)?l/a:r/b):null;
  peak=Math.max(peak,max);postPeak=Math.max(postPeak,Math.abs(l),Math.abs(r));energy+=l*l+r*r;n+=2;
  for(const sample of [a,b])if(Math.abs(sample)>ceiling)overload++;
  for(const sample of [l,r])if(Math.abs(Math.abs(sample)-ceiling)<1e-6)rail++;
  if(gain!==null){linkError=Math.max(linkError,Math.abs(l-a*gain),Math.abs(r-b*gain));check(gain>=-1e-6&&gain<=1.00001,'nonphysical limiter gain');
   if(previous!==null){const needed=max>ceiling?ceiling/max:1;const expected=Math.min(needed,previous+(1-previous)*release);releaseError=Math.max(releaseError,Math.abs(gain-expected));}
   previous=gain;
  }else previous=null;
 }
 check(postPeak<=ceiling+2e-6,'linked limiter exceeded sample ceiling');check(linkError<2e-6,'stereo gain unlinked '+linkError);check(releaseError<3e-5,'gain release did not match physical 40ms law '+releaseError);
 return{n,overload,overloadFraction:overload/n,rail,railFraction:rail/n,preMakeupPeak:peak,postPeak,prePeakDb:db(peak),postPeakDb:db(postPeak),rmsDb:db(Math.sqrt(energy/n)),linkError,releaseError};
}
function ratio(a,b,t,amplitude){wet(a,t);wet(b,t);const measured=Math.sqrt(a[t].e/b[t].e);check(Math.abs(measured-amplitude)<.015,`tap ${t} gain ${measured} expected ${amplitude}`);return measured;}
const levels=async(name,state,taps,seconds,notes=[{block:0,midi:57,duration:120}],prepare)=>{const q=await player(state,[...new Set([...taps,6,7])],prepare);try{const raw=q.render(seconds,{notes}),m=collect(raw),headroom=limiter(raw,state.masterLimiterCeilingDb??-.5);report.cases.push({name,metrics:m,headroom});if(name.startsWith('texture-return-'))Object.defineProperty(m,'raw',{value:raw,enumerable:false});console.log(name,JSON.stringify({peak:Object.fromEntries(taps.map(t=>[t,m[t].peak])),headroom}));return m;}finally{q.close();}};
const post=(q,param,value)=>q.p.handleMessage({type:'event',event:createCoreProductParamEvent(param,value)});
const freezeState=(mode,mix=1,route=false)=>({...zeroState,spectralFreezeEnabled:true,spectralFreezeActive:false,spectralFreezeLead1Send:1,spectralFreezeMix:mix,spectralFreezeMode:mode,spectralFreezeSustain:1,spectralFreezeRefresh:0,spectralFreezeInputSensitivity:.5,reverbEnabled:route,reverbLevel:route?.5:0,fxRoutingGraph:{version:1,edges:route?[{from:'freeze',to:'reverb',amount:.5}]:[]}});
async function freezeRun(label,mode,mix,route=false,steps=false,patch={}){const state={...freezeState(mode,mix,route),...patch},taps=[0,21,25,26,42,6,7],q=await player(state,taps);try{
 const preRaw=q.render(2,{notes:notes.slice(0,7)}),pre=collect(preRaw);post(q,Id.FxSpectralFreezeActive,1);post(q,Id.FxSpectralFreezeCaptureSerial,1);
 const settleRaw=q.render(.75),settle=collect(settleRaw);const heldRaw=q.render(2),held=collect(heldRaw);let release,boundaries;
 if(steps){const jump=(a,b,t)=>{let edge=0,local=0;for(let c=0;c<2;c++){const x=a[t][c],y=b[t][c];edge=Math.max(edge,Math.abs(y[0]-x[x.length-1]));for(let i=Math.max(1,x.length-256);i<x.length;i++)local=Math.max(local,Math.abs(x[i]-x[i-1]));for(let i=1;i<Math.min(256,y.length);i++)local=Math.max(local,Math.abs(y[i]-y[i-1]));}return{edge,localNeighborMax:local,ratio:local?edge/local:null,edgeDb:db(edge)};};post(q,Id.FxSpectralFreezeMix,0);const mutedRaw=q.render(.5);post(q,Id.FxSpectralFreezeMix,1);const restoredRaw=q.render(.5);post(q,Id.FxSpectralFreezeActive,0);const tailRaw=q.render(.5),quietRaw=q.render(.5);const settledMute=Object.fromEntries(Object.entries(mutedRaw).map(([k,v])=>[k,v.map(c=>c.slice(Math.ceil(.02*SR)))]));release={muted:collect(settledMute),restored:collect(restoredRaw),tail:collect(tailRaw),quiet:collect(quietRaw)};boundaries={returnMute:jump(heldRaw,mutedRaw,26),returnRestore:jump(mutedRaw,restoredRaw,26),activeRelease:jump(restoredRaw,tailRaw,26),masterMute:jump(heldRaw,mutedRaw,7),masterRestore:jump(mutedRaw,restoredRaw,7)};}
 const result={pre,settle,held,...(release?{release,boundaries}:{})};report.cases.push({name:label,windows:result,headroom:limiter(heldRaw)});console.log(label,JSON.stringify({pre:pre[26].peak,settle:settle[26].peak,held:held[26].peak,energy:held[26].e,route:held[0].e,headroom:limiter(heldRaw),release:release&&Object.fromEntries(Object.entries(release).map(([k,v])=>[k,v[26].peak]))}));return result;
 }finally{q.close();}}
const edge=(from,to,amount=1)=>({from,to,amount});
const graph=edges=>({version:1,edges});
const {FX_ROUTING_NODE_IDS}=await load('src/audio/fxRoutingGraph.ts');
const base={...zeroState,lead1Level:.6,masterVolume:.55,delayAEnabled:true,delayAMix:.3,delayAFeedback:0,drumDelayNoteL:'1/16',drumDelayNoteR:'1/16',delayAReverbSend:0,granularDelayReverbSend:0,delayAGranularSend:0,granularDelayASend:0,granularDelayBSend:0,reverbDegradeSend:0,degradeReverbSend:0,granularReverbSend:0,granularDegradeSend:0,dynamicsEnabled:false,degradeEnabled:false,driftMix:0,erosionMix:0,granularDelayEnabled:false,spectralFreezeActive:false};
const c={...createCharacter(),character:100},g={...createForm(),form:0,timeMs:120,activity:.8,repeats:.4};
const char={...base,reverbEnabled:true,reverbLevel:1,reverbCharacterV1:c,lead1ReverbSend:1,leadReverbSend:1,fxRoutingGraph:graph([edge('reverb','delayA')])};
const formS={...base,granularEnabled:true,granularLevel:1,granularLead1Send:1,granularV1Enabled:true,granularV2Enabled:false,granularV3Enabled:false,granularV4Enabled:false,granularFormV1:g,fxRoutingGraph:graph([edge('granular','delayA')])};
const tex={...base,degradeEnabled:true,dynamicsEnabled:true,driftEnabled:true,driftMix:1,degradeLevel:1,degradeLead1Send:1,driftDepth:.8,driftRate:.4,fxRoutingGraph:graph([edge('degrade','delayA')])};
const freeze={...base,spectralFreezeEnabled:true,spectralFreezeActive:true,spectralFreezeCaptureSerial:1,spectralFreezeLead1Send:1,spectralFreezeMix:1,spectralFreezeMode:'solid',spectralFreezeSustain:1,spectralFreezeRefresh:0,spectralFreezeInputSensitivity:.5,fxRoutingGraph:graph([edge('freeze','delayA')])};
const mstate=(a,b,t)=>evaluatePreparedMorphPair(prepareMorphPair({state:a},{state:b}),t).state;
const describe=(s,from,to)=>{const x=makeSnapshot(s),i=FX_ROUTING_NODE_IDS.indexOf(from),j=FX_ROUTING_NODE_IDS.indexOf(to);return{state:{reverbEnabled:s.reverbEnabled,reverbLevel:s.reverbLevel,granularEnabled:s.granularEnabled,granularLevel:s.granularLevel,granularLead1Send:s.granularLead1Send,freezeEnabled:s.spectralFreezeEnabled,freezeActive:s.spectralFreezeActive,freezeMix:s.spectralFreezeMix,degradeEnabled:s.degradeEnabled,degradeLevel:s.degradeLevel,driftEnabled:s.driftEnabled,driftMix:s.driftMix,erosionEnabled:s.erosionEnabled,erosionMix:s.erosionMix,degradeLead1Send:s.degradeLead1Send,dynamicsEnabled:s.dynamicsEnabled},resolved:{reverbMix:x.fx.reverbMix,granularMix:x.fx.granularMix,spectralFreezeMix:x.fx.spectralFreezeMix,driftEnabled:x.fx.dynamicsDriftEnabled,driftMix:x.fx.dynamicsDriftMix,erosionEnabled:x.fx.dynamicsErosionEnabled,erosionMix:x.fx.dynamicsErosionMix,dynamicsEnabled:x.fx.dynamicsEnabled,degradeReturn:x.routing.degradeReturnLevel,edgeMask:x.routing.fxEdgeMask[i],edgeAmount:x.routing.fxRouteAmount[i*FX_ROUTING_NODE_IDS.length+j]}};};
const rr=async(label,s,taps,sec,n=notes)=>{report.cases.push({name:label,snapshot:describe(s,s.fxRoutingGraph.edges[0]?.from??'reverb',s.fxRoutingGraph.edges[0]?.to??'delayA')});return measure(label,s,taps,sec,n);};
const amp=(x,y,t)=>Math.sqrt(x[t].e/Math.max(y[t].e,1e-20));
await group('Character Reverb explicit outgoing graph independent of direct return; retained edge power morph',async()=>{
 const off={...char,reverbEnabled:false};
 const a=await rr('character-on',char,[0,1,8,21,42],4),z=await rr('character-direct-zero',{...char,reverbLevel:0},[0,1,8,21,42],4);
 wet(a,21);wet(z,1);silent(z,21);equals(a,z,1);equals(a,z,8);equals(a,z,42);
 const results=[a];
 for(const p of [50,99,100])results.push(await rr('character-power-'+p,mstate(char,off,p),[0,1,8,21,42],4));
 const ratios={direct:results.map(x=>amp(x,a,21)),route:results.map(x=>amp(x,a,1)),source:results.map(x=>amp(x,a,0))};report.cases.push({name:'character-power-ratios',ratios});
 silent(results[3],21);silent(results[3],1);check(ratios.route[2]<.05,'HOLD: retained Character route remains audible near power-off endpoint');
});
await group('Granular Form graph independent of direct return; capture drive fades across power morph',async()=>{
 const off={...formS,granularEnabled:false};
 const a=await rr('form-on',formS,[1,3,8,16,18,42],4),z=await rr('form-direct-zero',{...formS,granularLevel:0},[1,3,8,16,18,42],4);
 wet(a,16);wet(z,1);silent(z,16);equals(a,z,1);equals(a,z,8);equals(a,z,42);
 const result=[a];for(const p of [50,99,100])result.push(await rr('form-power-'+p,mstate(formS,off,p),[1,3,8,16,18,42],4));
 const ratios={direct:result.map(x=>amp(x,a,16)),route:result.map(x=>amp(x,a,1)),source:result.map(x=>amp(x,a,3))};report.cases.push({name:'form-power-ratios',ratios});silent(result[3],16);silent(result[3],1);check(ratios.route[2]<.05,'HOLD: Form route remains audible near power-off');
});
// A live tail test avoids mistaking attenuated fresh capture for output gain.
await group('Texture Drift and Erosion graph-only direct Return zero and retained power morph',async()=>{
 for(const [name,on] of [['drift',tex],['erosion',{...tex,driftEnabled:false,driftMix:0,erosionEnabled:true,erosionMix:1}]]){
 const off={...on,degradeEnabled:false,dynamicsEnabled:false,driftEnabled:false,erosionEnabled:false,degradeLead1Send:0};
 const rs=[];
 for(const [p,s] of [[0,on],['return-zero',{...on,degradeLevel:0}],[50,mstate(on,off,50)],[99,mstate(on,off,99)],[100,mstate(on,off,100)]]){
 const w=await rr(name+'-power-'+p,s,[1,8,42,6],3);rs.push(w);
 }
 const ratios={route:[rs[0],...rs.slice(2)].map(x=>amp(x,rs[0],1))};report.cases.push({name:name+'-power-ratios',ratios});
 wet(rs[0],1);wet(rs[1],1);equals(rs[0],rs[1],1);silent(rs[4],1);
 // A bypass blend is not necessarily a simple output fade, record if it remains full.
 check(ratios.route[2]<.1,'Texture graph return did not fade near off');
 }
});
await group('Explicit Texture sink graph, legacy scalar activation and graph authority',async()=>{
 const s={...char,reverbLevel:0,delayAMix:0,degradeEnabled:true,dynamicsEnabled:true,driftEnabled:true,driftMix:1,degradeLevel:1,fxRoutingGraph:graph([edge('reverb','degrade')])};
 const a=await rr('degrade-graph-only-enabled',s,[0,21,42,6],3),z=await rr('degrade-graph-only-zero',{...s,fxRoutingGraph:graph([edge('reverb','degrade',0)])},[0,21,42,6],3);
 equals(a,z,42);distinct(a,z,6);
 const stale={...s,reverbDegradeSend:1,degradeReverbSend:1};const k=await rr('degrade-explicit-with-legacy-conflict',stale,[0,21,42,6],3);for(const t of [0,21,42,6])equals(a,k,t);
 const disabled={...s,degradeEnabled:false,dynamicsEnabled:false,driftEnabled:false,driftMix:0};const cold=await rr('degrade-graph-declared-disabled',disabled,[0,21,42,6],3),legacy=await rr('degrade-graph-disabled-legacy-positive',{...disabled,reverbDegradeSend:1},[0,21,42,6],3);
 report.cases.push({name:'degrade-legacy-activation-readback',resolved:[describe(disabled,'reverb','degrade'),describe({...disabled,reverbDegradeSend:1},'reverb','degrade')]});equals(cold,z,6);equals(legacy,z,6);
});
await group('Granular Form existing capture/tail on live power morph',async()=>{
 const off={...formS,granularEnabled:false};
 const rs=[];
 for(const p of [0,50,99,100]){
  const q=await player(formS,[1,3,8,16,18,42]);try{
   const pre=collect(q.render(1.75,{notes}));wet(pre,1);
   const s=mstate(formS,off,p);const id=q.receipt(s);q.discardCapture();const w=collect(q.render(.5));rs.push(w);report.cases.push({name:'form-live-tail-'+p,receipt:id,state:describe(s,'granular','delayA'),pre,window:w});
  }finally{q.close();}
 }
 const ratios={direct:rs.map(x=>amp(x,rs[0],16)),route:rs.map(x=>amp(x,rs[0],1)),source:rs.map(x=>amp(x,rs[0],3))};report.cases.push({name:'form-live-tail-ratios',ratios});
 wet(rs[0],1);silent(rs[3],1);check(ratios.route[2]<.05,'HOLD: Form held tail retained near endpoint despite direct fade');
});
await group('Captured Spectral Freeze retained outgoing graph across live power morph and release',async()=>{
 const off={...freeze,spectralFreezeEnabled:false,spectralFreezeActive:false};
 const rs=[];
 for(const p of [0,50,99,100]){
  const q=await player({...freeze,spectralFreezeActive:false,spectralFreezeCaptureSerial:0},[1,8,25,26,42]);try{
   const read=collect(q.render(2,{notes}));wet(read,25);
   post(q,Id.FxSpectralFreezeActive,1);post(q,Id.FxSpectralFreezeCaptureSerial,1);q.render(.75);
   const pre=collect(q.render(.5));wet(pre,26);wet(pre,1);
   const s=mstate(freeze,off,p);const id=q.receipt(s);q.discardCapture();const w=collect(q.render(.75));rs.push(w);report.cases.push({name:'freeze-live-power-'+p,receipt:id,state:describe(s,'freeze','delayA'),pre,window:w});
  }finally{q.close();}
 }
 const ratios={direct:rs.map(x=>amp(x,rs[0],26)),route:rs.map(x=>amp(x,rs[0],1))};report.cases.push({name:'freeze-live-power-ratios',ratios});silent(rs[3],1);check(ratios.route[2]<.05,'HOLD: captured Freeze route retains audible output near power-off endpoint');
});

await group('Texture power off with retained authored source send and direct Return',async()=>{
 for(const [name,on] of [['drift',tex],['erosion',{...tex,driftEnabled:false,driftMix:0,erosionEnabled:true,erosionMix:1}]]){
 const off={...on,degradeEnabled:false,dynamicsEnabled:false,driftEnabled:false,erosionEnabled:false};
 const rs=[];
 for(const p of [0,50,99,100]){const s=mstate(on,off,p);const w=await rr(name+'-retained-send-power-'+p,s,[1,8,42,6],3);rs.push(w);}
 const ratios={route:rs.map(x=>amp(x,rs[0],1)),master:rs.map(x=>amp(x,rs[0],6))};report.cases.push({name:name+'-retained-send-ratios',ratios,stateAtOff:describe(off,'degrade','delayA')});
 wet(rs[0],1);silent(rs[3],1);
 // Direct Return may be nonzero at endpoint via legacy auto-enabling; compare to source-only baseline at same source.
 const dry=await rr(name+'-fully-silent-texture',{...off,degradeLead1Send:0,degradeLevel:0},[1,8,42,6],3);equals(rs[3],dry,42);
 equals(rs[3],dry,6,'explicit Texture Off must match no Texture input/return'); check(ratios.route[2]<.1,'Texture retained source power transition');
 }
});
await group('EQ1 EQ2 Sidechain Saturator canonical graph routing and power endpoints',async()=>{
 for(const [name,key,patch] of [['eq1','dynamicsEq1Enabled',{dynamicsEq1OutputGain:-6,dynamicsEq1Mix:1}],['eq2','dynamicsEq2Enabled',{dynamicsEq2OutputGain:-6,dynamicsEq2Mix:1}],['sidechain','sidechainEnabled',{sidechainAmount:.8,sidechainMix:1}],['creativeSaturation','dynamicsSaturationEnabled',{dynamicsSaturationDrive:.7,dynamicsSaturationBias:.5}]]){
 const a={...char,reverbLevel:0,dynamicsEnabled:true,dynamicsBusEnabled:true,[key]:true,...patch,fxRoutingGraph:graph([edge('reverb',name),edge(name,'delayA')])}, off={...a,[key]:false};
 const rs=[];
 for(const [p,s] of [[0,a],['quarter',{...a,fxRoutingGraph:graph([edge('reverb',name),edge(name,'delayA',.25)])}],[50,mstate(a,off,50)],[99,mstate(a,off,99)],[100,mstate(a,off,100)]]){
 const w=await rr(name+'-route-'+p,s,[0,1,8,21,42,6],3);rs.push(w);report.cases.push({name:name+'-toggle-'+p,flag:s[key],edges:makeSnapshot(s).routing.fxEdgeMask});
 }
 wet(rs[0],1);ratio(rs[1],rs[0],1,.25);silent(rs[4],1);equals(rs[0],rs[1],42);
 const ratios={route:[rs[0],...rs.slice(2)].map(x=>amp(x,rs[0],1))};report.cases.push({name:name+'-power-ratios',ratios,assessment:'near-off measured'}); check(ratios.route[2]<.1,'dynamics graph endpoint cliff');
 }
});
await group('Current Sample slots true generated technical PCM level morph',async()=>{
 globalThis.window ??= {location:{origin:'http://localhost'}};
 const {getCoreProductPianoAssetIdForMidiVariant}=await load('src/audio/coreProductAssets.ts');
 const pcm=Float32Array.from({length:SR},(_,i)=>.2*Math.sin(2*Math.PI*220*i/SR)*Math.min(1,i/240,(SR-i)/240));
 const prep=(p,messages)=>{for(const variant of ['regular','short']){const assetId=getCoreProductPianoAssetIdForMidiVariant(60,variant);p.handleMessage({type:'register-asset',assetId,channels:[pcm],sampleRate:SR,flags:2});assert.ok(messages.some(m=>m.type==='asset-registration-complete'&&m.assetId===assetId));}};
 for(const [slot,source,dry,send] of [['sample1',6,52,53],['sample2',8,110,111]]){
 const a={...base,leadEnabled:false,reverbEnabled:true,reverbLevel:0,[slot+'Enabled']:true,[slot+'LibraryKey']:'piano',[slot+'SelectionMode']:'nearest',[slot+'DynamicMode']:'legacy-piano-parity',[slot+'FixedDynamic']:'regular',[slot+'VariantMode']:'stable',[slot+'LoopEnabled']:false,[slot+'ReverbSend']:.2,[slot+'Level']:.2},b={...a,[slot+'Level']:.8,[slot+'ReverbSend']:.8};
 const x=[];for(const p of [0,50,99,100]){const state=mstate(a,b,p);const n=[{block:0,midi:60,duration:120,source}];const z=await measure(slot+'-morph-'+p,state,[dry,send],2,n,prep);x.push(z);report.cases.push({name:slot+'-scalar-'+p,level:state[slot+'Level'],send:state[slot+'ReverbSend']});}
 const ratios={dry:x.map(z=>amp(z,x[0],dry)),send:x.map(z=>amp(z,x[0],send))};report.cases.push({name:slot+'-level-ratios',ratios,assessment:'expected 2.5 at halfway for .2→.8'});
 check(ratios.dry[3]>3.8&&ratios.send[3]>3.8,'fixture endpoint not actually responding');check(Math.abs(ratios.dry[1]-2.5)<.015&&Math.abs(ratios.send[1]-2.5)<.015,'sample morph not linear');
 }
});
await group('Lead1 powers off while Pad1 independently drives Delay A',async()=>{
 const a={...base,padEnabled:true,synthLevel:.6,pad1DelayASend:1,lead1DelayASend:0,delayAEnabled:true,delayAMix:1},b={...a,leadEnabled:false};
 const x=[];for(const p of [0,50,99,100]){const s=mstate(a,b,p),n=[{block:0,midi:48,duration:800,source:1}];x.push(await measure('pad-delay-lead-off-'+p,s,[1,8,32,34],3,n));report.cases.push({name:'pad-delay-scalar-'+p,delayAMix:s.delayAMix,delayAEnabled:s.delayAEnabled,pad1DelayASend:s.pad1DelayASend});}
 const ratios={delayInput:x.map(z=>amp(z,x[0],1)),delayReturn:x.map(z=>amp(z,x[0],8)),padSend:x.map(z=>amp(z,x[0],34))};report.cases.push({name:'pad-delay-independent-owner-ratios',ratios});check(ratios.delayInput.every(x=>Math.abs(x-1)<.015),'Pad send did change; fixture confounded');check(ratios.delayReturn[3]>.95,'endpoint failed');check(ratios.delayReturn[1]>.95&&ratios.delayReturn[2]>.95,'HOLD: unrelated Lead1 toggle makes shared Delay A fade');
});
await group('Graph-only upstream and downstream Form power morph',async()=>{
 const a={...formS,lead1DelayASend:1,delayAMix:0,granularLead1Send:0,reverbEnabled:true,reverbLevel:1,reverbCharacterV1:c,fxRoutingGraph:graph([edge('delayA','granular'),edge('granular','reverb')])};
 const b={...a,granularEnabled:false};const rs=[];
 for(const p of [0,50,99,100]){const x=await rr('graph-only-form-'+p,mstate(a,b,p),[1,3,11,16,17,0,21,42],4);rs.push(x);}
 wet(rs[0],3);wet(rs[0],17);silent(rs[3],17);const ratios={input:rs.map(x=>amp(x,rs[0],3)),route:rs.map(x=>amp(x,rs[0],17)),direct:rs.map(x=>amp(x,rs[0],16))};report.cases.push({name:'graph-only-form-ratios',ratios});
 check(ratios.route[2]<.05,'HOLD: Form full graph-only capture retained near off despite direct fade');
});
await group('Graph-only upstream and downstream Drift and Erosion power morph',async()=>{
 for(const [name,on] of [['drift',tex],['erosion',{...tex,driftEnabled:false,driftMix:0,erosionEnabled:true,erosionMix:1}]]){
 const a={...on,degradeLead1Send:0,reverbEnabled:true,reverbLevel:0,reverbCharacterV1:c,lead1ReverbSend:1,leadReverbSend:1,fxRoutingGraph:graph([edge('reverb','degrade'),edge('degrade','delayA')])},b={...a,degradeEnabled:false,dynamicsEnabled:false,driftEnabled:false,erosionEnabled:false};
 const rs=[];for(const p of [0,50,99,100])rs.push(await rr('graph-only-'+name+'-'+p,mstate(a,b,p),[0,1,8,21,42,6],3));
 wet(rs[0],1);silent(rs[3],1);const ratios={route:rs.map(x=>amp(x,rs[0],1))};report.cases.push({name:'graph-only-'+name+'-ratios',ratios,assessment:'near-off measured'});check(ratios.route[2]<.1,'graph-only Texture endpoint cliff');
 }
});
await group('Water Delay A dual range targets dedicated family route without changing Insects',async()=>{
 const {resolveCoreProductRangeTargets,createCoreProductModulationRangeEvent,CORE_PRODUCT_MODULATION_RANGE_MODE}=await load('src/audio/coreProductEvents.ts');
 const a={...base,leadEnabled:false,waterEnabled:true,waterLevel:1,insectsMasterEnabled:true,insectsEnabled:true,insects2Enabled:false,insectsLevel:.8,insectsSharedLevel:1,natureMasterEnabled:false,oceanSampleEnabled:false,soundscapeParityFixture:true,earthLevel:1,waterDelayASend:.2,insDelayASend:.4,delayAMix:1};
 const targets=resolveCoreProductRangeTargets('waterDelayASend'),targetsI=resolveCoreProductRangeTargets('insDelayASend');assert.equal(targets.length,1);report.cases.push({name:'water-insects-event-targets',water:targets.map(x=>({targetId:x.targetId,paramId:x.paramId,controlId:x.controlId})),insects:targetsI.map(x=>({targetId:x.targetId,paramId:x.paramId,controlId:x.controlId}))});
 const event=createCoreProductModulationRangeEvent(targets[0],{min:.79,max:.81},CORE_PRODUCT_MODULATION_RANGE_MODE.randomWalk,.8,{state:a,randomWalkMode:'localBrownian',randomWalkSpeed:1});
 const tap=[1,8,66,67,74,78];const rs=[];
 for(const [name,s,eventOn] of [['baseline',a,false],['actual-water-dual-event',a,true],['positive-control-water-single',{...a,waterDelayASend:.8},false]]){
 const q=await player(s,tap);try{if(eventOn)q.p.handleMessage({type:'event',event});const w=collect(q.render(3));rs.push(w);report.cases.push({name,metrics:w,event:eventOn?event:undefined});}finally{q.close();}
 }
 wet(rs[0],74);wet(rs[0],78);equals(rs[0],rs[2],66);equals(rs[0],rs[2],78);ratio(rs[2],rs[0],74,4);
 const ratios={water:rs.map(x=>amp(x,rs[0],74)),insects:rs.map(x=>amp(x,rs[0],78))};report.cases.push({name:'water-range-ratios',ratios});equals(rs[0],rs[1],78);check(ratios.water[1]>3.8,'HOLD: actual Water dual range failed to update dedicated Water send');
});
await group('Granular Delay canonical graph remains authoritative over contradictory legacy fields',async()=>{
 const taps=[1,3,8,11,16,18,42];
 const a={...formS,granularLevel:.5,fxRoutingGraph:graph([edge('granular','delayA',.25)])};const b={...a,granularDelayASend:1,delayAGranularSend:1};
 const x=await rr('form-explicit-clean',a,taps,3),y=await rr('form-explicit-stale-legacy-bilateral',b,taps,3);
 wet(x,18);silent(x,11);for(const t of taps)equals(x,y,t);const empty={...b,fxRoutingGraph:graph([])},z=await rr('form-empty-stale-legacy-bilateral',empty,taps,3);silent(z,1);silent(z,18);silent(z,11);wet(z,16);equals(x,z,42);
});
await group('Legacy FX EQ bus assignment versus explicit canonical route',async()=>{
 const props={...char,reverbLevel:1,dynamicsEnabled:true,dynamicsBusEnabled:true,dynamicsEq1Enabled:true,dynamicsEq1OutputGain:-12,dynamicsEq1Mix:1,delayAMix:0};
 const rs=[];
 for(const [name,state]of [['no-assignment',{...props,fxRoutingGraph:undefined,dynamicsReverbBus:0}],['legacy-bus-EQ1',{...props,fxRoutingGraph:undefined,dynamicsReverbBus:1}],['graph-bus-EQ1',{...props,fxRoutingGraph:{version:1,edges:[],dynamicsBuses:{reverb:1}}}],['explicit-EQ1',{...props,fxRoutingGraph:graph([edge('reverb','eq1')])}]]){
 const snapshot=makeSnapshot(state);const w=await measure(name,state,[0,21,42,6],3,notes);rs.push(w);report.cases.push({name:name+'-snapshot-buses',bus:snapshot.routing.fxDynamicsBus,legacy:snapshot.routing.dynamicsReverbBus,edges:snapshot.routing.fxEdgeMask});
 }
 const [a,b,c,d]=rs;wet(a,21);for(const t of [0,21,42]){equals(a,b,t);equals(a,c,t);equals(a,d,t);}equals(b,c,6);distinct(a,b,6);distinct(a,d,6);distinct(b,d,6);
 report.cases.push({name:'legacy-EQ1-insert-vs-additive',measurement:{noAssignment:a[6].e,legacyBus:b[6].e,graphBus:c[6].e,explicitEWetAdded:d[6].e}});
});
await group('Actual explicit Degrade Off with retained direct input and half return',async()=>{
 const off={...tex,degradeEnabled:false,driftEnabled:false,erosionEnabled:false,dynamicsEnabled:false,degradeLevel:.5,fxRoutingGraph:graph([])},on={...off,degradeEnabled:true,driftEnabled:true,dynamicsEnabled:true},quiet={...off,degradeLead1Send:0};
 const rs=[];for(const [n,s]of [['off',off],['on',on],['quiet',quiet]]){const w=await rr('degrade-half-'+n,s,[42,6,7],3);rs.push(w);report.cases.push({name:'degrade-half-'+n+'-state',resolved:describe(s,'degrade','delayA')});}
 distinct(rs[0],rs[1],6);equals(rs[0],rs[2],42);equals(rs[0],rs[2],6);report.cases.push({name:'degrade-off-isolation',measurement:{off:rs[0][6].e,on:rs[1][6].e,quiet:rs[2][6].e}});
});
await group('Actual explicit Granular Form Off with stale legacy Degrade send',async()=>{
 const off={...formS,granularEnabled:false,granularLevel:.5,granularDegradeSend:1,fxRoutingGraph:graph([])},on={...off,granularEnabled:true},quiet={...off,granularDegradeSend:0};
 const rs=[];for(const [n,s]of [['off',off],['on',on],['quiet',quiet]]){const w=await rr('granular-off-legacy-'+n,s,[3,16,42,6],3);rs.push(w);const x=makeSnapshot(s);report.cases.push({name:'granular-off-legacy-'+n+'-resolved',flag:x.fx.granularEnabled,mix:x.fx.granularMix});}
 silent(rs[0],16);wet(rs[1],16);silent(rs[2],16);equals(rs[0],rs[2],42);equals(rs[0],rs[2],6);
 report.cases.push({name:'granular-off-isolation',measurement:{off:rs[0][16].e,on:rs[1][16].e,quiet:rs[2][16].e}});
});
report.headroomFindings=report.cases.filter(c=>c.headroom?.overload>0).map(c=>({name:c.name,...c.headroom,assessment:'Linked limiting under overload; rail sample fraction reported independently'}));
if(process.env.KESSHO_SONIC_REPORT)writeFileSync(process.env.KESSHO_SONIC_REPORT,JSON.stringify(report,null,2)+'\n');assert.ok(report.cases.some(x=>x.contract)||report.failures.length,'No level audit ran');assert.equal(report.failures.length,0,JSON.stringify(report.failures.map(x=>({contract:x.contract,message:x.message}))));
