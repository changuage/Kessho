import assert from 'node:assert/strict';
import test from 'node:test';
import { createDiamondJourney } from '../audio/journeyTypes';
import { DEFAULT_STATE, type SavedPreset } from '../ui/state';
import { getPresetStore, LocalStoragePresetStore, setPresetStore, type IPresetStore } from './PresetStore';
import { prepareJourneySceneSnapshot } from './journeySceneSnapshot';

const bundled:SavedPreset={id:'fd6730ce-0a93-47a3-bc08-7098becddc43',name:'String Waves',timestamp:'2026-01-01T00:00:00Z',source:'bundled',state:{...DEFAULT_STATE,masterVolume:.37}};
const config=()=>createDiamondJourney([bundled,bundled]);
const noName=async()=>{throw new Error('Stable identity must never resolve by name');};

test('device-only stable bundle identity resolves exact materialized scene once, not its name',async()=>{
 const previous=getPresetStore(),local=new LocalStoragePresetStore();setPresetStore(local);
 try{
  let reads=0;const actual=await prepareJourneySceneSnapshot(config(),noName,local,async()=>{reads++;return [bundled];});
  assert.equal(reads,1);assert.equal(actual.nodes.size,2);
  for(const scene of actual.nodes.values()){assert.equal(scene.id,bundled.id);assert.equal(scene.source,'bundled');assert.equal(scene.state.masterVolume,.37);assert.notEqual(scene,bundled);}
  for(const candidates of [[{...bundled,id:'other'}],[bundled,{...bundled}],[{...bundled,source:'cloud' as const}],[{...bundled,deferred:true}]]){
   await assert.rejects(prepareJourneySceneSnapshot(config(),noName,local,async()=>candidates),/Journey scene unavailable/);
  }
  const historical=config();for(const n of historical.nodes)if(n.position!=='center'&&n.presetId)n.presetId=n.presetName;
  let names=0;await prepareJourneySceneSnapshot(historical,async name=>{assert.equal(name,bundled.name);names++;return bundled;},local,async()=>{throw new Error('Historical name-only route is unchanged');});assert.equal(names,1);
 }finally{setPresetStore(previous);}
});

test('cloud or other store missing the same stable UUID never falls back to local stock',async()=>{
 const previous=getPresetStore(),cloud={loadById:async()=>null} as unknown as IPresetStore;setPresetStore(cloud);
 try{
  let reads=0;await assert.rejects(prepareJourneySceneSnapshot(config(),noName,cloud,async()=>{reads++;return [bundled];}),/Journey scene unavailable/);assert.equal(reads,0);
 }finally{setPresetStore(previous);}
});
