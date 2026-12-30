import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { instantiateProductWorklet, waitForMessage } from './lib/productWorkletHarness.mjs';
import { DEFAULT_STATE, MOBILE_STATE } from '../src/ui/state.ts';
import { newStudioSession } from '../src/ui/creativeFx/studioSession.ts';
import { encodeCreativeFx, creativeFlags } from '../src/audio/coreProductCreativeFx.ts';
import { createCoreProductSnapshot, encodeCoreProductSnapshot } from '../src/audio/coreProductSnapshot.ts';
import { createCoreProductStartEvent } from '../src/audio/coreProductEvents.ts';
import { fromState, controlFrame } from '../src/audio/delayStudio.js';
import { getEffectiveSequencerBpm } from '../src/audio/transport.ts';

const path='public/worklets/kessho-core-product.worklet.js';
const source=readFileSync(path,'utf8');
const wasm=readFileSync('public/worklets/kessho_core.wasm');
const bytes=wasm.buffer.slice(wasm.byteOffset,wasm.byteOffset+wasm.byteLength);
for(const [name,input] of [['desktop',DEFAULT_STATE],['mobile',MOBILE_STATE]]) {
 const copy=structuredClone(input),state=newStudioSession(input);
 assert.deepEqual(input,copy,'fresh initializer mutated its baseline');
 assert.equal(state.synthEuclideanMasterEnabled,false);assert.equal(state.drumEuclidMasterEnabled,false);
 assert.equal(state.synthEuclid1Enabled,false);assert.equal(state.synthEuclid2Enabled,true);assert.equal(state.synthEuclid2Source,'pad1');assert.equal(state.synthSequencerFaces.slots[1].mode,'random');
 assert.deepEqual(state.synthSequencerFaces.slots.map(s=>s.partId),input.synthSequencerFaces.slots.map(s=>s.partId));
 assert.deepEqual(state.synthSequencerFaces.slots.filter((_,i)=>i!==1),input.synthSequencerFaces.slots.filter((_,i)=>i!==1));
 const snapshot=createCoreProductSnapshot(state);
 assert.ok(snapshot.creativeFx?.reverb&&snapshot.creativeFx?.granular);assert.ok(state.delayStudioV1);assert.equal(state.textureModel,'uncolored');
 const lane=snapshot.synthLanes[1];
 assert.equal(lane.sequencerMode,3);assert.equal(lane.targetSourceId,1);assert.equal(lane.enabled,true);assert.equal(lane.muted,false);
 assert.ok(snapshot.synthLanes.filter((_,i)=>i!==1).every(l=>!l.enabled),'other Pattern lanes accidentally armed');
 const {processor:p,messages}=instantiateProductWorklet(path,source,bytes,WebAssembly,creativeFlags(snapshot.creativeFx));
 const ready=await waitForMessage(messages,m=>m.type==='error'||m.type==='ready');assert.equal(ready.type,'ready',ready.message);
 p.handleMessage({type:'snapshot',snapshotRequestId:1,metadata:{revision:1,encodedSnapshotHash:'fresh-init-proof'},snapshot:encodeCoreProductSnapshot(snapshot),creativeFx:encodeCreativeFx(snapshot.creativeFx)});
 p.handleMessage({type:'delay-studio',frame:controlFrame(fromState(state),getEffectiveSequencerBpm(state))});
 const out=[[new Float32Array(128),new Float32Array(128)]];
 p.process([],out);
 assert.ok(messages.some(m=>m.type==='snapshot-applied'&&m.requestId===1),'no genuine actual native snapshot receipt');
 p.handleMessage({type:'event',event:createCoreProductStartEvent()});
 let peak=0,energy=0,activeVoices=0,hits=0;
 for(let block=0;block<4500;block++){
   p.process([],out);
   for(const c of out[0])for(const x of c){peak=Math.max(peak,Math.abs(x));energy+=x*x;}
   if(block%100===0){const t=p.readTelemetry();activeVoices=Math.max(activeVoices,t.activeVoices??0);hits=Math.max(hits,t.synthSequencerHitCounts?.[1]??0);}
 }
 assert.ok(peak>1e-5&&energy>1e-5&&activeVoices>0,'fresh actual output or generated voice absent');
 assert.deepEqual(messages.filter(m=>m.type==='error'||m.type==='snapshot-rejected'),[]);
 console.log(JSON.stringify({name,peak,energy,activeVoices,hits,selectedLane:lane.targetSourceId,mode:lane.sequencerMode}));
}
// Preserve already-authored clocks/Random sources and Earth generators,
// and confirm the shipping URL-state path always bypasses fresh startup.
const patterned={...DEFAULT_STATE,synthEuclideanMasterEnabled:true};
assert.deepEqual(newStudioSession(patterned).synthSequencerFaces,patterned.synthSequencerFaces);
const existing={...DEFAULT_STATE,synthSequencerFaces:{...DEFAULT_STATE.synthSequencerFaces,slots:DEFAULT_STATE.synthSequencerFaces.slots.map((s,i)=>i===1?{...s,mode:'random'}:s)},synthEuclid2Source:'lead2'};
assert.deepEqual(newStudioSession(existing).synthSequencerFaces,existing.synthSequencerFaces);
const earth={...DEFAULT_STATE,waterEnabled:true};
assert.deepEqual(newStudioSession(earth).synthSequencerFaces,earth.synthSequencerFaces);
const entry=readFileSync('src/ui/useProductRuntimeModeSession.ts','utf8');
assert.ok(entry.indexOf('if (urlState) return normalizeState(urlState);')<entry.indexOf('studioOnly ? newStudioSession(initial) : initial')&&entry.includes('if (urlState) return normalizeState(urlState);'));
console.log('Fresh desktop/mobile authored isolated startup actual native generated sound; existing lane/URL initialization guard preserved.');
