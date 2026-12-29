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
await group('Spectral Freeze all modes actual capture, held output and single return level law',async()=>{
for(const mode of ['solid','slushy','stretch','livingStretch']){
 const full=await freezeRun('freeze-'+mode+'-full',mode,1),quarter=await freezeRun('freeze-'+mode+'-quarter',mode,.25);silent(full.pre,26);silent(quarter.pre,26);wet(full.pre,25);wet(full.held,26);wet(quarter.held,26);equals(full.pre,quarter.pre,25);equals(full.held,quarter.held,25);equals(full.held,quarter.held,42);ratio(quarter.held,full.held,26,.25);
}
});
await group('Spectral Freeze input send and Sustain affect actual frozen response',async()=>{
const a=await freezeRun('freeze-send-full','solid',1),b=await freezeRun('freeze-send-quarter','solid',1,false,false,{spectralFreezeLead1Send:.25}),z=await freezeRun('freeze-send-zero','solid',1,false,false,{spectralFreezeLead1Send:0}),d=await freezeRun('freeze-sustain-zero','solid',1,false,false,{spectralFreezeSustain:0});
ratio(b.pre,a.pre,25,.25);silent(z.pre,25);silent(z.held,26);wet(a.held,26);wet(b.held,26);equals(a.pre,b.pre,42);equals(a.pre,z.pre,42);check(b.held[26].e<a.held[26].e,'lower capture send should lower held energy under fixture');check(d.held[26].e<a.held[26].e*.5,'low Sustain must decay held energy');equals(a.pre,d.pre,25);
});
await group('Spectral Freeze direct return zero does not mute explicit Freeze→Reverb send; release settles',async()=>{
const full=await freezeRun('freeze-routed-full','solid',1,true,true),zero=await freezeRun('freeze-routed-zero-return','solid',0,true);wet(full.held,26);silent(zero.held,26);wet(zero.held,0);wet(zero.held,21);equals(full.held,zero.held,0);equals(full.held,zero.held,21);silent(full.release.muted,26);wet(full.release.restored,26);silent(full.release.quiet,26);
check(full.boundaries.returnMute.edge<.004,'Freeze Return mute click '+full.boundaries.returnMute.edge);
check(full.boundaries.returnRestore.edge<.004,'Freeze Return restore click '+full.boundaries.returnRestore.edge);
});
await group('Pad/Lead/Drum dry level controls scale dry independently of send',async()=>{
const cases=[['pad1',1,32,33,'synthLevel',{padEnabled:true,leadEnabled:false,pad1ReverbSend:.5}],['pad2',2,37,38,'pad2Level',{pad2Enabled:true,leadEnabled:false,pad2ReverbSend:.5}],['lead1',3,42,43,'lead1Level',{leadEnabled:true,lead1ReverbSend:.5}],['lead2',4,47,48,'lead2Level',{leadEnabled:false,lead2Enabled:true,lead2ReverbSend:.5}],['drum',5,27,28,'drumLevel',{leadEnabled:false,drumEnabled:true,drumReverbSend:.5}]];
for(const [name,id,dry,send,key,patch] of cases){const base={...zeroState,...patch,reverbEnabled:true,reverbLevel:0};const n=[{block:0,midi:id===5?36:57,duration:id<=2?1800:120,source:id}];const a=await levels(name+'-level-1',{...base,[key]:1},[dry,send],3,n),b=await levels(name+'-level-quarter',{...base,[key]:.25},[dry,send],3,n),z=await levels(name+'-level-zero',{...base,[key]:0},[dry,send],3,n);ratio(b,a,dry,.25);silent(z,dry);wet(a,send);equals(a,b,send);equals(a,z,send);}
});
await group('Sampler slot dry levels with registered technical PCM; no external recording',async()=>{
const {getCoreProductPianoAssetIdForMidiVariant}=await load('src/audio/coreProductAssets.ts');
for(const [slot,source,dry,send] of [['sample1',6,52,53],['sample2',8,110,111]]){
const state={...zeroState,leadEnabled:false,reverbEnabled:true,reverbLevel:0,[slot+'Enabled']:true,[slot+'LibraryKey']:'piano',[slot+'SelectionMode']:'nearest',[slot+'DynamicMode']:'legacy-piano-parity',[slot+'FixedDynamic']:'regular',[slot+'VariantMode']:'stable',[slot+'LoopEnabled']:false,[slot+'ReverbSend']:.5};
// A technical tapered 220Hz sine is generated privately, never reads or reconstructs a recording.
const pcm=Float32Array.from({length:SR},(_,i)=>.2*Math.sin(2*Math.PI*220*i/SR)*Math.min(1,i/240,(SR-i)/240));
const prep=(p,messages)=>{for(const variant of ['regular','short']){const assetId=getCoreProductPianoAssetIdForMidiVariant(60,variant);p.handleMessage({type:'register-asset',assetId,channels:[pcm],sampleRate:SR,flags:2});assert.ok(messages.some(m=>m.type==='asset-registration-complete'&&m.assetId===assetId),'technical sample registration not accepted');}};
const n=[{block:0,midi:60,duration:120,source}],key=slot+'Level';
const a=await levels(slot+'-level1',{...state,[key]:1},[dry,send],2,n,prep),b=await levels(slot+'-level-quarter',{...state,[key]:.25},[dry,send],2,n,prep),z=await levels(slot+'-level-zero',{...state,[key]:0},[dry,send],2,n,prep);ratio(b,a,dry,.25);silent(z,dry);wet(a,send);equals(a,b,send);equals(a,z,send);
}
});
await group('Earth procedural Water/Insects family and master levels',async()=>{
const base={...zeroState,leadEnabled:false,waterEnabled:true,waterLevel:1,insectsMasterEnabled:false,insectsEnabled:false,insects2Enabled:false,natureMasterEnabled:false,oceanSampleEnabled:false,soundscapeParityFixture:true,earthLevel:1};
const a=await levels('earth-water-level1',base,[66,67,68],4,[]),b=await levels('earth-water-quarter',{...base,waterLevel:.25},[66,67,68],4,[]),z=await levels('earth-water-zero',{...base,waterLevel:0},[66,67,68],4,[]);wet(a,66);ratio(b,a,66,.25);silent(z,66);silent(a,67);silent(a,68);
const i={...base,waterEnabled:false,insectsMasterEnabled:true,insectsEnabled:true,insectsLevel:.8,insectsSharedLevel:1};const x=await levels('earth-insects-shared1',i,[66,67,68],4,[]),y=await levels('earth-insects-sharedquarter',{...i,insectsSharedLevel:.25},[66,67,68],4,[]),w=await levels('earth-insects-sharedzero',{...i,insectsSharedLevel:0},[66,67,68],4,[]);wet(x,67);ratio(y,x,67,.25);silent(w,67);silent(x,66);silent(x,68);
const master=await levels('earth-master-quarter',{...base,earthLevel:.25},[66,67,68],4,[]);equals(master,a,66,'Earth master is downstream of family tap');ratio(master,a,6,.25);
});
await group('Earth Nature/Waves actual texture sample family level with technical registered PCM',async()=>{
const {natureSampleDefinition}=await load('src/audio/natureSampleCatalog.ts');
// The production asset URL resolver requires a location even though this
// offline test supplies all PCM itself; same minimal origin shim as existing Nature regression.
globalThis.window ??= {location:{origin:'http://localhost'}};
for(const sampleId of ['ghetary-waves','birds-alps']){
const state={...zeroState,leadEnabled:false,waterEnabled:false,insectsMasterEnabled:false,insectsEnabled:false,insects2Enabled:false,natureMasterEnabled:true,nature1Enabled:true,nature1SampleId:sampleId,nature1Level:1,natureLevel:1,nature1SliceDuration:1.5,nature1SliceDensity:1,nature1FilterType:'lowpass',nature1FilterCutoff:12000,nature1FilterResonance:.1,earthLevel:1,soundscapeParityFixture:false};const assetId=natureSampleDefinition(sampleId,1).assetId;
const pcm=Float32Array.from({length:SR*6},(_,i)=>.12*Math.sin(2*Math.PI*157*i/SR)+.025*Math.sin(2*Math.PI*351*i/SR));
const prep=(p,messages)=>{p.handleMessage({type:'register-asset',assetId,channels:[pcm],sampleRate:SR,flags:5});assert.ok(messages.some(m=>m.type==='asset-registration-complete'&&m.assetId===assetId),'technical texture registration not accepted');};
const a=await levels('nature-'+sampleId+'-full',state,[65,66,67,68],4,[],prep),b=await levels('nature-'+sampleId+'-quarter',{...state,natureLevel:.25},[65,66,67,68],4,[],prep),z=await levels('nature-'+sampleId+'-zero',{...state,natureLevel:0},[65,66,67,68],4,[],prep);
wet(a,68);ratio(b,a,68,.25);silent(z,68);silent(a,65);silent(a,66);silent(a,67);
}
});
await group('FX returns scale expected graph output and retain independent source drive',async()=>{
const c=createCharacter(),g={...createForm(),form:0,timeMs:120,activity:.8,repeats:.4};
function doc(){const d=copy(bank['One echo']);Object.assign(d.a,{on:true,left:'1/16',right:'1/16',feedback:0,level:100,width:100,tone:100,depth:0,pL:0,pR:0});Object.assign(d.b,{on:true,time:'1/4',feedback:0,level:100,medium:0,drive:0,age:0,wow:0,flutter:0});d.b.heads=d.b.heads.map((h,i)=>({...h,play:i===3,feed:false,gain:100,pan:0,pitch:0,rev:false}));return{version:1,pair:[{name:'Technical',data:d},{name:'Technical',data:copy(d)}],pos:0,policy:'Blend',duration:12,dir:1};}
const ds=applyDelay({...zeroState,lead1DelayASend:1,lead1DelayBSend:1},doc());
const cases=[['character',reverb(c),'reverbLevel',0,21],['form',form(g),'granularLevel',3,16],['delay-A',ds,'delayAMix',1,8],['delay-B',ds,'granularDelayMix',2,12]];
for(const [name,s,key,input,output] of cases){const n=name==='form'?notes:[{block:0,midi:57,duration:120}];const a=await levels(name+'-return-full',{...s,[key]:1},[input,output,42],4,n),b=await levels(name+'-return-quarter',{...s,[key]:.25},[input,output,42],4,n),z=await levels(name+'-return-zero',{...s,[key]:0},[input,output,42],4,n);ratio(b,a,output,.25);silent(z,output);equals(a,b,42);equals(a,z,42);equals(a,b,input);equals(a,z,input);}
// Degrade output lacks a dedicated return tap; compare exact same source
// and the actual master sum, not a fictional Texture-only graph identifier.
const d={...zeroState,degradeEnabled:true,driftEnabled:true,driftMix:1,degradeLead1Send:1,degradeLevel:1,driftDepth:.8,driftRate:.4};const a=await levels('texture-return-full',d,[42],3),b=await levels('texture-return-quarter',{...d,degradeLevel:.25},[42],3),z=await levels('texture-return-zero',{...d,degradeLevel:0},[42],3);equals(a,b,42);equals(a,z,42);distinct(a,b,6);distinct(b,z,6);let eFull=0,eQuarter=0,delta=0;for(let ch=0;ch<2;ch++)for(let i=0;i<a.raw[6][ch].length;i++){const full=a.raw[6][ch][i]-z.raw[6][ch][i],quarter=b.raw[6][ch][i]-z.raw[6][ch][i];eFull+=full*full;eQuarter+=quarter*quarter;delta=Math.max(delta,Math.abs(quarter-.25*full));}check(eFull>0,'Texture has no independent wet contribution');check(Math.abs(Math.sqrt(eQuarter/eFull)-.25)<.015,'Texture return not quarter amplitude');report.cases.push({name:'texture-differential-return',numerical:{amplitude:Math.sqrt(eQuarter/eFull),delta}});
});
await group('Master gain and ceiling transfer, representative combined high-return stress',async()=>{
const base={...zeroState,masterVolume:1,lead1Level:1};const low=await levels('master-normal-quarter',{...base,masterVolume:.25},[42],3),high=await levels('master-normal-full',base,[42],3);ratio(low,high,6,.25);equals(low,high,42);
const s={...base,padEnabled:true,pad2Enabled:true,lead2Enabled:true,drumEnabled:true,drumLevel:1,synthLevel:1,pad2Level:1,lead2Level:1,reverbEnabled:true,reverbLevel:1,reverbCharacterV1:{...createCharacter(),character:100},lead1ReverbSend:1,lead2ReverbSend:1,pad1ReverbSend:1,pad2ReverbSend:1,drumReverbSend:1,granularEnabled:true,granularLevel:1,granularFormV1:{...createForm(),form:.5,activity:1,repeats:.7},granularLead1Send:1,granularLead2Send:1,granularPad1Send:1,granularPad2Send:1,granularDrumSend:1};
const n=Array.from({length:6},(_,i)=>[1,2,3,4,5].map((source,j)=>({block:i*94,midi:source===5?36:48+j*5,duration:source===5?100:source<=2?1200:230,source,velocity:1}))).flat();
const moderate={...s,masterVolume:.85,synthLevel:.6,pad2Level:.6,lead1Level:.8,lead2Level:.6,drumLevel:.55,reverbLevel:.15,granularLevel:.15,pad1ReverbSend:.5,pad2ReverbSend:.5,lead1ReverbSend:.5,lead2ReverbSend:.5,drumReverbSend:.15,granularLead1Send:.5,granularLead2Send:.5,granularPad1Send:.5,granularPad2Send:.5,granularDrumSend:.3};const ordinary=await levels('combined-moderate-return',moderate,[27,32,37,42,47,16,21],5,n);wet(ordinary,6);wet(ordinary,7);const result=await levels('combined-valid-max-return-stress',s,[27,32,37,42,47,16,21],5,n);wet(result,6);wet(result,7);
});
report.headroomFindings=report.cases.filter(c=>c.headroom?.overload>0).map(c=>({name:c.name,...c.headroom,assessment:'Linked limiting under overload; rail sample fraction reported independently'}));
if(process.env.KESSHO_SONIC_REPORT)writeFileSync(process.env.KESSHO_SONIC_REPORT,JSON.stringify(report,null,2)+'\n');assert.ok(report.cases.some(x=>x.contract)||report.failures.length,'No level audit ran');assert.equal(report.failures.length,0,JSON.stringify(report.failures.map(x=>({contract:x.contract,message:x.message}))));
