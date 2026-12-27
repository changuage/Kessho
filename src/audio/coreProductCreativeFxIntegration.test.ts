import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STATE, type SliderState } from '../ui/state';
import { applyParams,applyCascade,extractParams,extractCascade,compressVersions,getVersionData } from '../presets/codec';
import type { PresetEntry } from '../presets/types';
import { enforceProductCorePresetBoundaryState } from '../presets/productCorePresetBoundary';
import { prepareMorphPair,evaluatePreparedMorphPair } from '../app/morphInterpolation';
import { createCoreProductSnapshot,encodeCoreProductSnapshot } from './coreProductSnapshot';
import { createForm,calibratedCharacter,encodeCreativeFx,decodeCreativeFx,resolveCharacter,holdCharacter,creativeFxEqual,creativeFxFromSliderState } from './coreProductCreativeFx';
import { applyCoreProductSnapshotUpdate } from './product/host/CoreProductSnapshotCoordinator';
import { buildCoreProductSceneDiff } from './CoreProductRuntimeAdapter';
const rec=(s:SliderState)=>s as unknown as Record<string,unknown>;
const base=():SliderState=>({...DEFAULT_STATE});
const creative=():SliderState=>({...base(),granularFormV1:createForm(),reverbCharacterV1:calibratedCharacter(4)});
const snapshot=(s:SliderState)=>createCoreProductSnapshot(rec(s));
const raw=(b:ArrayBuffer)=>Buffer.from(b).toString('hex');

test('scoped authoring preserves legacy absence and version deltas cannot resurrect opted-out renderer',()=>{
 const old=base(),newer=creative();assert.ok(!('granularFormV1' in extractCascade(old,3,'granular')));assert.ok(!('reverbCharacterV1' in extractParams(old,1,'reverbEngine')));
 const gp=extractCascade(newer,3,'granular'),rp=extractParams(newer,1,'reverbEngine');assert.ok('granularFormV1' in gp);assert.ok(!('reverbCharacterV1' in gp));assert.ok(!('granularFormV1' in rp));
 const loaded=applyParams(applyCascade(old,gp,3,'granular'),rp,1,'reverbEngine');assert.deepEqual(loaded.granularFormV1,newer.granularFormV1);assert.deepEqual(loaded.reverbCharacterV1,newer.reverbCharacterV1);
 const oldRoom=applyParams(loaded,extractParams(old,1,'reverbEngine'),1,'reverbEngine');assert.equal(oldRoom.reverbCharacterV1,undefined);assert.deepEqual(oldRoom.granularFormV1,newer.granularFormV1);
 const oldGrain=applyCascade(loaded,extractCascade(old,3,'granular'),3,'granular');assert.equal(oldGrain.granularFormV1,undefined);assert.deepEqual(oldGrain.reverbCharacterV1,newer.reverbCharacterV1);
 const entry={name:'private version fixture',type:'engine',author:'user',scope:'reverbEngine',currentVersion:2,createdAt:0,updatedAt:0,versions:[{v:1,data:rp,ts:0},{v:2,data:extractParams(old,1,'reverbEngine'),ts:1}]} as unknown as PresetEntry;
 compressVersions(entry);assert.equal(getVersionData(entry,2)?.reverbCharacterV1,null);assert.equal(creativeFxFromSliderState(getVersionData(entry,2)).reverb,undefined);
 assert.throws(()=>enforceProductCorePresetBoundaryState({...newer,reverbCharacterV1:{...newer.reverbCharacterV1!,character:NaN}}));
});

test('actual Product snapshot V2 remains byte-identical while new paired state survives',()=>{
 const old=base(),newer=creative(),a=snapshot(old),b=snapshot(newer);assert.equal(a.creativeFx,undefined);assert.ok(b.creativeFx);assert.equal(raw(encodeCoreProductSnapshot(a)),raw(encodeCoreProductSnapshot(b)));
 assert.ok(creativeFxEqual(decodeCreativeFx(encodeCreativeFx(b.creativeFx!)),b.creativeFx));const next=creative();next.reverbCharacterV1=holdCharacter(next.reverbCharacterV1!,'bloom',-80);assert.equal(buildCoreProductSceneDiff(b,snapshot(next)).applied,false);
});

test('compatible authored morph is continuous, exact endpoints, mixed renderers refuse before Journey',()=>{
 const a=creative(),b=creative();a.reverbCharacterV1=holdCharacter(a.reverbCharacterV1!,'bloom',-80);b.reverbCharacterV1=calibratedCharacter(6);
 a.granularFormV1={...a.granularFormV1!,form:0,timeMs:80,echoOverrideMask:0};b.granularFormV1={...b.granularFormV1!,form:1,timeMs:1800,echoOverrideMask:7,echoTimeMs:160};
 const pair=prepareMorphPair({state:a},{state:b});for(let i=0;i<=100;i++){const out=evaluatePreparedMorphPair(pair,i).state;assert.ok(out.granularFormV1&&out.reverbCharacterV1);const encoded=encodeCreativeFx(creativeFxFromSliderState(rec(out)));assert.equal(encoded.byteLength,332);assert.ok(Number.isFinite(resolveCharacter(out.reverbCharacterV1!).macro[3]));}
 assert.deepEqual(evaluatePreparedMorphPair(pair,0).state.granularFormV1,a.granularFormV1);assert.deepEqual(evaluatePreparedMorphPair(pair,100).state.reverbCharacterV1,b.reverbCharacterV1);
 assert.throws(()=>prepareMorphPair({state:a},{state:base()}),/stopped handoff/);
});

test('creative-only host edits use the audio receipt, mixed state uses paired snapshot exactly once',async()=>{
 const a=creative(),b=creative();b.reverbCharacterV1=holdCharacter(b.reverbCharacterV1!,'decay',10);const first=snapshot(a),next=snapshot(b);
 const calls:string[]=[];let finish: (()=>void)|undefined;
 const runtime={supportsCreativeLiveUpdate:true,postEvent:()=>{calls.push('event')},applyCreativeFx:async(bytes:ArrayBuffer,meta:import('./product/ProductEngineTypes').ProductRuntimeSnapshotMetadata)=>{assert.equal(raw(bytes),raw(encodeCreativeFx(next.creativeFx!)));calls.push('live');await new Promise<void>(r=>finish=r);return {revision:meta.revision,applied:true as const,encodedSnapshotHash:meta.encodedSnapshotHash}},loadSnapshot:async(_bytes:ArrayBuffer,meta?:import('./product/ProductEngineTypes').ProductRuntimeSnapshotMetadata,fx?:ArrayBuffer)=>{assert.ok(fx);calls.push('paired');return {revision:meta?.revision??0,applied:true as const,encodedSnapshotHash:meta?.encodedSnapshotHash??''}}};
 const common={runtime,fallbackReloadReason:'product-patch' as const,pendingReloadReason:null,nowMs:()=>0};let done=false;
 const result=applyCoreProductSnapshotUpdate({...common,previousSnapshot:first,nextSnapshot:next}).then(x=>{done=true;return x});await Promise.resolve();assert.deepEqual(calls,['live']);assert.equal(done,false);finish?.();assert.equal((await result).mode,'dirty-diff');
 const mixed={...next,transport:{...next.transport,bpm:next.transport.bpm+2}};const changed={...mixed,creativeFx:{...mixed.creativeFx!,reverb:calibratedCharacter(6)}};assert.equal((await applyCoreProductSnapshotUpdate({...common,previousSnapshot:next,nextSnapshot:changed})).mode,'full-snapshot');assert.deepEqual(calls,['live','paired']);
});
