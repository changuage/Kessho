import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createForm,calibratedCharacter} from '../audio/coreProductCreativeFx';
import {fromState} from '../audio/delayStudio.js';
import {DEFAULT_STATE,type SavedPreset} from '../ui/state';
import {completeCanonicalPresetState} from './presetStateCompatibility';
import {extractCascade,getVersionData,compressVersions,applyCascade} from './codec';
import {encodeExactPresetJson} from './presetExactEncoding';
import {planStudioGraph,resolveStudioGraph,decodeStudioDefinition} from './studioGraphV3';
import {studioAuthoringIssues,studioAuthoringOmissions,projectStudioAuthoringData,projectStudioAuthoringMetadata,studioAuthoringOmitsBinding} from './studioAuthoringCompatibility';
import {buildPresetSavePlan,PresetCommandService,type PresetSaveCommand} from './presetCommands';
import {studioDelayFactory,studioFormFactory,studioReverbFactory} from './factoryPresets';
import type {PresetEntry,PresetVersionMetadata} from './types';
import type {IPresetStore,PresetStoreSaveOptions} from './PresetStore';
const exact=(a:unknown,b:unknown)=>assert.equal(encodeExactPresetJson(a),encodeExactPresetJson(b));
const originalFile=()=>JSON.parse(readFileSync(new URL('../../public/presets/StringWaves.json',import.meta.url),'utf8')) as SavedPreset;
const original=()=>extractCascade(completeCanonicalPresetState(originalFile().state),4,'global');
const disabled=()=>({...original(),granularEnabled:false,reverbEnabled:false,delayAEnabled:false,granularDelayEnabled:false,degradeEnabled:false,driftEnabled:false,erosionEnabled:false});
const modern=()=>({...original(),granularFormV1:createForm(),reverbCharacterV1:calibratedCharacter(4),delayStudioV1:JSON.stringify(fromState(DEFAULT_STATE)),textureModel:'uncolored'});
const stateCommand=(data:Record<string,unknown>,metadata?:PresetVersionMetadata):PresetSaveCommand=>({type:'state',scope:'global',name:'Test authoring',data,metadata,now:100});

test('actual bundled Original String Waves remains unchanged, authoring blocks enabled legacy FX',()=>{
 const raw=originalFile(),before=JSON.stringify(raw),d=original(),snapshot=encodeExactPresetJson(d);
 const warnings=studioAuthoringIssues('state','global',d);
 assert.ok(warnings.includes('Granular (Form)'));assert.ok(warnings.includes('Delay A/B (Studio)'));assert.ok(warnings.includes('Reverb (Character)'));
 assert.throws(()=>projectStudioAuthoringData('state','global',d),/Cannot save Original FX settings/);
 assert.equal(encodeExactPresetJson(d),snapshot);assert.equal(JSON.stringify(raw),before);
 const ordinaryRecall=completeCanonicalPresetState(raw.state);assert.equal(ordinaryRecall.granularEnabled,true);assert.equal(ordinaryRecall.delayAEnabled,true);
});
test('all disabled legacy FX are omitted only in new saved copy; actual route, compatible mix, Freeze and EQ retained',async()=>{
 const d={...disabled(),reverbDecay:8.12345,delayATime:1234,granularV1Slice:321,driftDepth:.54321,erosionWow:.6789,spectralFreezeEnabled:true,spectralFreezeMix:.39,dynamicsEq1Enabled:true,pad1ReverbSend:.61,masterVolume:.43123456789};
 const before=encodeExactPresetJson(d);assert.deepEqual(studioAuthoringIssues('state','global',d),[]);assert.equal(studioAuthoringOmissions('state','global',d).length,4);
 const p=projectStudioAuthoringData('state','global',d);assert.deepEqual(p.omitted,['granular','reverb','delay','degrade']);
 for(const k of ['reverbDecay','delayATime','granularV1Slice','driftDepth','erosionWow','textureModel','granularFormV1','reverbCharacterV1','delayStudioV1','drumDelayNoteL','drumDelayNoteR'])assert.ok(!(k in p.data),k);
 for(const k of ['reverbEnabled','granularEnabled','delayAEnabled','granularDelayEnabled','degradeEnabled','driftEnabled','erosionEnabled','delayBGranularLinked'])assert.equal(p.data[k],false,k);
 for(const k of ['spectralFreezeEnabled','spectralFreezeMix','dynamicsEq1Enabled','pad1ReverbSend','masterVolume','fxRoutingGraph'])exact(p.data[k],(d as Record<string,unknown>)[k]);
 assert.equal(encodeExactPresetJson(d),before);
 const g=await planStudioGraph({identity:{level:4,scope:'global'},data:p.data});const resolved=await resolveStudioGraph(g);exact(resolved.data,p.data);
 const docs=await Promise.all(g.nodes.map(decodeStudioDefinition));for(const scope of ['reverbEngine','granularVoice1','granularKit','degradeDrift','degradeErosion'])assert.equal(docs.some(x=>x.scope===scope),false,scope);
 assert.ok(docs.some(x=>x.scope==='spectralFreeze'));
 const recalled=completeCanonicalPresetState(resolved.data);assert.equal(recalled.reverbEnabled,false);assert.equal(recalled.delayAEnabled,false);assert.equal(recalled.granularDelayEnabled,false);assert.equal(recalled.granularEnabled,false);assert.equal(recalled.degradeEnabled,false);assert.equal(recalled.driftEnabled,false);assert.equal(recalled.erosionEnabled,false);
 assert.notEqual(recalled.reverbDecay,8.12345);assert.notEqual(recalled.delayATime,1234);assert.notEqual(recalled.granularV1Slice,321);assert.notEqual(recalled.driftDepth,.54321);assert.notEqual(recalled.erosionWow,.6789);
 assert.equal(recalled.spectralFreezeEnabled,true);assert.equal(recalled.dynamicsEq1Enabled,true);
});
test('modern renderer values retained exactly, separate enabled legacy blocks, disabled malformed modern docs reject',()=>{
 const d=modern();assert.deepEqual(studioAuthoringIssues('state','global',d),[]);const p=projectStudioAuthoringData('state','global',d);assert.equal(p.data,d);assert.deepEqual(p.omitted,[]);
 assert.throws(()=>projectStudioAuthoringData('state','global',{...d,delayStudioV1:undefined,delayAEnabled:true,granularDelayEnabled:false}),/Delay A\/B/);
 assert.throws(()=>projectStudioAuthoringData('state','global',{...d,delayStudioV1:undefined,delayAEnabled:false,granularDelayEnabled:true}),/Delay A\/B/);
 for(const [key,value] of [['granularFormV1',{}],['reverbCharacterV1',{}],['delayStudioV1','{}'],['textureModel','bad']])assert.throws(()=>projectStudioAuthoringData('state','global',{...disabled(),[key as string]:value}),/Cannot save/);
 const partial={...d,granularFormV1:undefined,granularEnabled:false,granularV1Slice:765};const r=projectStudioAuthoringData('state','global',partial);assert.deepEqual(r.omitted,['granular']);assert.ok(!('granularV1Slice'in r.data));exact(r.data.reverbCharacterV1,d.reverbCharacterV1);exact(r.data.delayStudioV1,d.delayStudioV1);
});
test('all 39 actual Studio factory documents are valid independent authoring; legacy component rejected even off',async()=>{
 for(const [scope,entries] of [['reverb',await studioReverbFactory()],['granular',await studioFormFactory()],['delay',await studioDelayFactory()]] as const)for(const e of entries){const d=getVersionData(e)!;assert.deepEqual(studioAuthoringIssues('source',scope,d),[],e.name);assert.equal(projectStudioAuthoringData('source',scope,d).data,d);}
 for(const [type,scope] of [['source','granular'],['source','reverb'],['source','delay'],['source','degrade'],['engine','reverbEngine'],['kit','degradeDrift'],['kit','degradeErosion'],['engine','clockedSpace'],['kit','delayKit']] as const)assert.throws(()=>projectStudioAuthoringData(type,scope,disabled()),/Cannot save/);
 assert.throws(()=>projectStudioAuthoringData('engine','granularVoice1',modern()),/Granular/);
 const texture={driftMix:.9};assert.throws(()=>projectStudioAuthoringData('kit','degradeDrift',texture),/Texture/);assert.equal(projectStudioAuthoringData('kit','degradeDrift',texture,modern()).data,texture);
 for(const scope of ['spectralFreeze','pad1','equalizer','saturator','dynamicsSidechain','dynamicsEndChain'])assert.deepEqual(studioAuthoringIssues('engine',scope,{}),[]);
});
test('omitted parameter ranges and named refs removed from new version including inherited metadata; old version exact',()=>{
 const old=original();const meta:PresetVersionMetadata={dualRanges:{reverbDecay:{min:1,max:4},pad1ReverbSend:{min:.1,max:.6},driftDepth:{min:.1,max:.2}},sliderModes:{reverbDecay:'walk',pad1ReverbSend:'walk',driftDepth:'walk'},refs:{granular:{name:'Old grain',version:1},reverb:{name:'Old verb',version:1},'reverb/reverbKit/spectralFreeze':{name:'Freeze',version:1},visualizer:{name:'View',version:'latest'}}};
 const first=buildPresetSavePlan(null,stateCommand(old,meta)).entry;const firstBytes=JSON.stringify(first);
 const plan=buildPresetSavePlan(first,stateCommand(disabled()),true);assert.equal(plan.version,2);assert.equal(JSON.stringify(first),firstBytes);
 const current=plan.entry.versions[1]!;assert.deepEqual(current.dualRanges,{pad1ReverbSend:{min:.1,max:.6}});assert.deepEqual(current.sliderModes,{pad1ReverbSend:'walk'});assert.deepEqual(Object.keys(current.refs??{}).sort(),['reverb/reverbKit/spectralFreeze','visualizer']);
 compressVersions(plan.entry);exact(getVersionData(plan.entry,1),old);assert.ok(!('reverbDecay'in getVersionData(plan.entry,2)!));assert.equal(getVersionData(plan.entry,2)!.reverbEnabled,false);
 assert.equal(studioAuthoringOmitsBinding(['reverb','reverbKit','spectralFreeze'],['reverb']),false);assert.equal(studioAuthoringOmitsBinding(['reverb','reverbKit','reverbEngine'],['reverb']),true);assert.equal(studioAuthoringOmitsBinding(['granular','granularKit'],['granular']),true);assert.equal(studioAuthoringOmitsBinding(['synth','pad1Kit'],['granular']),false);
 assert.deepEqual(projectStudioAuthoringMetadata(meta,['reverb'])?.dualRanges,{pad1ReverbSend:{min:.1,max:.6},driftDepth:{min:.1,max:.2}});
});
test('central command refuses before store lookup or commit, successful omission transported separately; historical import remains exact',async()=>{
 let entry:PresetEntry|null=null,loads=0,writes=0,options:PresetStoreSaveOptions|undefined;
 const store:Pick<IPresetStore,'load'|'save'|'rename'|'updateMetadata'|'delete'>={async load(){loads++;return entry?structuredClone(entry):null;},async save(e,o){writes++;options=o;entry=structuredClone(e);},async rename(){return null;},async updateMetadata(){return false;},async delete(){}};
 const service=new PresetCommandService(store,true);await assert.rejects(service.save(stateCommand(original())),/Cannot save/);assert.equal(loads,0);assert.equal(writes,0);
 const historic=buildPresetSavePlan(null,stateCommand(original())).entry;await service.importEntry(historic);assert.equal(writes,1);exact(getVersionData(entry!),historic.versions[0]!.data);
 const result=await service.save({...stateCommand(disabled()),note:'Explicitly remove disabled legacy FX'});assert.equal(result.version,2);assert.equal(writes,2);assert.deepEqual(options?.studioAuthoringOmissions,['granular','reverb','delay','degrade']);assert.ok(!('reverbDecay'in getVersionData(result.entry)!));exact(getVersionData(result.entry,1),historic.versions[0]!.data);
});


test('omitted FX cannot be reactivated by saved Patch mute-scene membership or synthetic behavior ranges',()=>{
 const m:PresetVersionMetadata={routingMuteGroups:{schemaVersion:3,slots:[{mutedSourceIds:['pad2'],statePatch:{padEnabled:true,reverbEnabled:true,granularEnabled:true,granularV1Enabled:true,delayAEnabled:true,granularDelayEnabled:true,degradeEnabled:true,driftEnabled:true,spectralFreezeEnabled:true}},{mutedSourceIds:['pad1']},null]},dualRanges:{reverbCharacterPosition:{min:0,max:50},pad1ReverbSend:{min:.1,max:.2}}};
 const before=JSON.stringify(m),r=projectStudioAuthoringMetadata(m,['granular','reverb','delay','degrade'])!;assert.equal(JSON.stringify(m),before);
 const a=r.routingMuteGroups!.slots[0]!,b=r.routingMuteGroups!.slots[1]!;for(const id of ['granular','reverb','delayAOut','delayBOut','degrade','pad2'])assert.ok(a.mutedSourceIds.includes(id as never));
 assert.equal(a.statePatch!.padEnabled,true);assert.equal(a.statePatch!.spectralFreezeEnabled,true);for(const k of ['reverbEnabled','granularEnabled','granularV1Enabled','delayAEnabled','granularDelayEnabled','degradeEnabled','driftEnabled','erosionEnabled'])assert.equal((a.statePatch as Record<string,unknown>)[k],false,k);
 assert.equal(b.statePatch,undefined);assert.ok(b.mutedSourceIds.includes('pad1'));assert.equal(r.routingMuteGroups!.slots[2],null);
 assert.deepEqual(r.dualRanges,{pad1ReverbSend:{min:.1,max:.2}});
});


test('new standalone Synth/Drums source never captures independent old Delay audition settings, while old recall stays exact',async()=>{
 const oldState={...DEFAULT_STATE,delayStudioV1:undefined,delayAEnabled:true,delayATime:1234,delayAFeedback:.371,drumDelayNoteL:'1/8' as const,drumDelayNoteR:'1/4' as const,pad1DelayASend:.63,drumDelayASend:.39};
 const active={...oldState,delayStudioV1:JSON.stringify(fromState(DEFAULT_STATE))};
 for(const source of ['synth','drums'] as const){
  const data=extractCascade(oldState,3,source),before=encodeExactPresetJson(data);
  for(const context of [oldState,active]){
   const projected=projectStudioAuthoringData('source',source,data,context as unknown as Record<string,unknown>);
   assert.deepEqual(projected.omitted,['delay']);
   for(const key of ['delayAEnabled','delayATime','delayAFeedback','drumDelayNoteL','drumDelayNoteR'])assert.ok(!(key in projected.data),`${source}:${key}`);
   const send=source==='synth'?'pad1DelayASend':'drumDelayASend';assert.equal(projected.data[send],data[send]);assert.equal(encodeExactPresetJson(data),before);
   const graph=await planStudioGraph({identity:{level:3,scope:source},data:projected.data});exact((await resolveStudioGraph(graph)).data,projected.data);
   const recalled=applyCascade({...oldState,delayATime:987,delayAFeedback:.81,delayAEnabled:false,drumDelayNoteL:'1/2'},projected.data,3,source);
   assert.equal(recalled.delayATime,987);assert.equal(recalled.delayAFeedback,.81);assert.equal(recalled.delayAEnabled,false);assert.equal(recalled.drumDelayNoteL,'1/2');
  }
  const exactOld=applyCascade(DEFAULT_STATE,data,3,source);assert.equal(exactOld.drumDelayNoteL,'1/8');if(source==='synth')assert.equal(exactOld.delayATime,1234);
 }
 const metadata:PresetVersionMetadata={dualRanges:{delayATime:{min:100,max:900},pad1DelayASend:{min:.1,max:.6}},refs:{leadDelay:{name:'Legacy delay',version:1},pad1Kit:{name:'Pad',version:1}}};
 const filtered=projectStudioAuthoringMetadata(metadata,['delay'],'source','synth')!;
 assert.deepEqual(filtered.dualRanges,{pad1DelayASend:{min:.1,max:.6}});assert.deepEqual(filtered.refs,{pad1Kit:{name:'Pad',version:1}});
 assert.equal(studioAuthoringOmitsBinding(['synth','leadDelay'],['delay']),true);
});
