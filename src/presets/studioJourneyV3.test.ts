import assert from 'node:assert/strict';
import test from 'node:test';
import { createDiamondJourney } from '../audio/journeyTypes';
import { prepareStudioJourney,decodeStudioJourney,materializeStudioJourney,freezeResolvedJourneyBindings } from './studioJourneyV3';
import { collectJourneySceneSnapshot } from './journeySceneSnapshot';
import { DEFAULT_STATE,type SavedPreset } from '../ui/state';
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',v1='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',v2='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const scene=(version?:string):SavedPreset=>({id:'studio-v3:'+id,name:'Scene',timestamp:'2026-12-31T12:00:00Z',state:DEFAULT_STATE,studioVersionId:version});
test('new private Journey defaults to exact selected version, Follow Latest explicit, same authored document bytes',async()=>{
 const config=createDiamondJourney([scene(v1),scene()]);const left=config.nodes.find(n=>n.position==='left')!,top=config.nodes.find(n=>n.position==='top')!;
 assert.equal(left.sceneBinding?.mode,'pinned');assert.equal(left.sceneBinding?.versionId,v1);
 let reads=0;const p=await prepareStudioJourney(config,async()=>{reads++;return {versionId:v2};});assert.equal(reads,1);assert.equal(p.bindings[0]?.versionId,v1);assert.equal(p.bindings[1]?.versionId,v2);
 top.sceneBinding={entryId:id,mode:'followLatest',versionId:null};const live=await prepareStudioJourney(config,async()=>{throw new Error('must not fetch live head at saving boundary')});assert.equal(live.document.hash,p.document.hash);assert.equal(live.bindings[1]?.versionId,null);
 const doc=await decodeStudioJourney(live.document);const resolved=live.bindings.map(b=>({...b,versionId:b.mode==='pinned'?v1:v2,rootHash:'a'.repeat(64),trashedAt:null}));const frozen=freezeResolvedJourneyBindings(doc,live.bindings,resolved);assert.ok(frozen.every(b=>b.mode==='pinned'));assert.equal(frozen[1]?.versionId,v2);
 const reload=materializeStudioJourney(doc,live.bindings,new Map(live.bindings.map(b=>[b.slot,'Scene renamed'])),'Journey renamed');const again=await prepareStudioJourney(reload,async()=>{throw new Error('explicit binding must survive')});assert.equal(again.document.hash,live.document.hash);assert.deepEqual(again.bindings,live.bindings);
});
test('all filled endpoints resolved once per session; later edits cannot change the active morph snapshot',async()=>{
 const config=createDiamondJourney([scene(v1),scene(v1)]);let value=10,calls=0;const snap=await collectJourneySceneSnapshot(config,async()=>{calls++;return {value};});assert.equal(calls,1);value=99;assert.ok([...snap.nodes.values()].every(s=>s.value===10));const next=await collectJourneySceneSnapshot(config,async()=>({value}));assert.ok([...next.nodes.values()].every(s=>s.value===99));
 let valid=true;await assert.rejects(collectJourneySceneSnapshot(config,async()=>{valid=false;return {value};},()=>valid),/session changed/);
 await assert.rejects(collectJourneySceneSnapshot(config,async()=>null),/scene unavailable/);
});
