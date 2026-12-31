import test from 'node:test';
import assert from 'node:assert/strict';
import {independentStudioShareCopy,makeStudioShareFile,readStudioShareFile} from './studioShare';
import {DEFAULT_STATE} from '../ui/state';
import {extractCascade,getVersionData} from './codec';
import {fromState} from '../audio/delayStudio.js';
import {encodeExactPresetJson} from './presetExactEncoding';
import type {PresetEntry} from './types';
const base=(data:Record<string,unknown>):PresetEntry=>({id:'studio-v3:private-owner-entry',remoteId:'studio-v3:private-owner-entry',type:'state',scope:'global',name:'Archived share',author:'user',library:'cloud',visibility:'private',currentVersion:2,createdAt:1,updatedAt:2,versions:[{v:1,data:{masterVolume:.2},note:'old',timestamp:1},{v:2,id:'private-version-id',data,note:'selected',timestamp:2}]});
test('exact share is one detached selected playable version, never a fake full backup',async()=>{
 const data={masterVolume:.123456789012345,padOscAPitch:-0,delayStudioV1:JSON.stringify(fromState(DEFAULT_STATE))},entry=base(data),before=structuredClone(entry);
 const file=await makeStudioShareFile(entry);assert.ok(!file.encoded.includes('private-owner-entry')&&!file.encoded.includes('private-version-id'));const copy=await readStudioShareFile(JSON.parse(JSON.stringify(file)));assert.equal(copy.currentVersion,1);assert.equal(copy.versions.length,1);assert.equal(copy.visibility,'private');assert.equal(encodeExactPresetJson(getVersionData(copy)),encodeExactPresetJson(data));assert.deepEqual(entry,before);
 await assert.rejects(readStudioShareFile({...file,encoded:file.encoded.replace('123456789012345','999999999999999')}),/hash mismatch/);
});
test('archived named reference is detached only when complete authored child material exists locally',()=>{
 const full=base(Object.fromEntries(Object.entries(extractCascade(DEFAULT_STATE,4,'global')).filter(([,v])=>v!==undefined)));
 full.versions[1]!.refs={synth:{name:'Different current cloud source',id:'legacy-other',scope:'synth',version:'latest'}};
 const detached=independentStudioShareCopy(full);assert.equal(detached.versions[0]!.refs,undefined);assert.equal(encodeExactPresetJson(getVersionData(detached)),encodeExactPresetJson(getVersionData(full)));
 const incomplete=base({masterVolume:.5});incomplete.versions[1]!.refs=full.versions[1]!.refs;assert.throws(()=>independentStudioShareCopy(incomplete),/incomplete/);
});
