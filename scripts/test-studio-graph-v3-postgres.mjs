/** Exact existing V2/R6 preservation + actual private V3 SQL in disposable PostgreSQL WASM.
 * No network, no production or external auth. The adapter uses the same real RPC
 * arguments; this port only translates the Supabase SDK call to SQL parameters. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { StudioJourneyStoreV3 } from '../src/presets/StudioJourneyStoreV3.ts';
import { persistJourneyPreset } from '../src/presets/useJourneyPresets.ts';
import { createDiamondJourney } from '../src/audio/journeyTypes.ts';
import { statePresetEntryToSavedPreset } from '../src/presets/statePresetRuntime.ts';
import { prepareJourneySceneSnapshot } from '../src/presets/journeySceneSnapshot.ts';
import { getPresetStore,setPresetStore } from '../src/presets/PresetStore.ts';
import { StudioV3PresetFacade } from '../src/presets/StudioV3PresetFacade.ts';
import { PresetCommandService } from '../src/presets/presetCommands.ts';
import { getVersionData } from '../src/presets/codec.ts';
import { StudioGraphPresetStoreV3 } from '../src/presets/StudioGraphPresetStoreV3.ts';
import { StudioPrivateRoutingStore } from '../src/presets/StudioPrivateRoutingStore.ts';
import { encodeExactPresetJson,hashExactPresetJson } from '../src/presets/presetExactEncoding.ts';
import { DEFAULT_STATE } from '../src/ui/state.ts';
import { extractCascade } from '../src/presets/codec.ts';
import { createForm, calibratedCharacter } from '../src/audio/coreProductCreativeFx.ts';
import { fromState } from '../src/audio/delayStudio.js';
const base='../supabase/pending/studio-v3/';
const get=p=>fs.readFile(new URL(p,import.meta.url),'utf8');
const ordered=JSON.parse(await get(base+'Manifest.json'));
const sqlName=ordered.order.find(x=>x.purpose==='Graph R3').path;
const C='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const db=new PGlite({extensions:{pgcrypto}});const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const calls=[];let loseReceipt=false;let corruptBody=false;
const one=async(s,params=[])=>Object.values((await db.query(s,params)).rows[0])[0];
const actor=async owner=>{await db.exec('RESET ROLE; SET ROLE authenticated;');await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[owner]);};
const rpc=async(name,args)=>{
 calls.push({name,args:structuredClone(args)});
 try{
  const signatures={kessho_studio_graph_ready_v3:[],kessho_studio_migration_ready_v3:[],kessho_studio_full_archive_ready_v3:[],kessho_get_studio_full_library_snapshot_v3:[],kessho_import_studio_full_library_v3:[['request','jsonb']],kessho_get_studio_full_storage_stats_v3:[],kessho_get_studio_legacy_mapping_v3:[['legacy_entry_id','uuid']],kessho_list_studio_legacy_mappings_v3:[['after_legacy_entry_id','uuid'],['limit_count','int']],kessho_studio_journey_ready_v3:[],kessho_save_studio_journey_v3:[['request','jsonb']],kessho_get_studio_journey_v3:[['entry_id','uuid'],['version_id','uuid']],kessho_resolve_studio_journey_session_v3:[['entry_id','uuid'],['version_id','uuid']],kessho_list_studio_journeys_v3:[['after_entry_id','uuid'],['include_trashed','bool'],['limit_count','int']],kessho_lookup_studio_journey_v3:[['filter_name','text']],kessho_list_studio_journey_history_v3:[['entry_id','uuid'],['before_revision','int'],['limit_count','int']],kessho_mutate_studio_journey_v3:[['request','jsonb']],kessho_pin_journey_targets_and_trash_scene_v3:[['request','jsonb']],kessho_get_studio_scene_journey_usage_v3:[['scene_entry_id','uuid']],kessho_lookup_studio_entry_v3:[['filter_level','smallint'],['filter_scope','text'],['filter_name','text']],kessho_get_studio_storage_stats_v3:[],kessho_get_studio_entry_usage_v3:[['entry_id','uuid'],['after_version_id','uuid'],['limit_count','int']],kessho_get_studio_library_snapshot_v3:[],kessho_import_studio_library_v3:[['request','jsonb']],kessho_save_studio_graph_v3:[['request','jsonb']],kessho_mutate_studio_entry_v3:[['request','jsonb']],kessho_get_studio_manifest_v3:[['entry_id','uuid'],['version_id','uuid']],kessho_get_studio_bodies_v3:[['entry_id','uuid'],['version_id','uuid'],['hashes','text[]']],kessho_list_studio_entries_v3:[['after_entry_id','uuid'],['filter_level','smallint'],['filter_scope','text'],['include_trashed','bool'],['limit_count','int']],kessho_list_studio_history_v3:[['entry_id','uuid'],['before_revision','int'],['limit_count','int']]};
  const sig=signatures[name];assert.ok(sig,name);const params=sig.map(([k,t])=>t==='jsonb'?JSON.stringify(args[k]):args[k]);
  let data=await one(`select public.${name}(${sig.map(([,t],i)=>`$${i+1}::${t}`).join(',')})`,params);
  if(loseReceipt&&name==='kessho_save_studio_graph_v3'){loseReceipt=false;return {data:null,error:{message:'simulated lost HTTP receipt after actual commit'}};}
  if(corruptBody&&name==='kessho_get_studio_bodies_v3'){corruptBody=false;data=data.slice(1);}
  return {data,error:null};
 }catch(e){return {data:null,error:{message:e.message,code:e.code}};}
};
const exact=(a,b)=>assert.equal(encodeExactPresetJson(a),encodeExactPresetJson(b));
const state=Object.fromEntries(Object.entries(extractCascade(DEFAULT_STATE,4,'global')).filter(([,v])=>v!==undefined));
Object.assign(state,{granularFormV1:createForm(),reverbCharacterV1:calibratedCharacter(4),delayStudioV1:fromState(DEFAULT_STATE),masterVolume:.43123456789,padOscAPitch:-0});
const identity={level:4,scope:'global',name:'Private Studio graph',tags:['exact']};const metadata={dualRanges:{padOscAPitch:{min:.12345671,max:.12345672}}};
try{
 for(const f of [base+'qa/DisposableActualSchema.sql',base+'00-prior-already-applied-R6.sql',base+'qa/PriorMaintenance.ObservedR5.sql',...ordered.order.map(row=>base+row.path)]) await db.exec(await get(f));
 const api=new StudioGraphPresetStoreV3({rpc});api.setOwner(A);await actor(A);assert.equal(await api.ready(),true);
 const first=await api.prepareSave({identity,data:state,metadata});loseReceipt=true;await assert.rejects(api.commitSave(first),/lost HTTP/);const saved=await api.commitSave(first);const savedAgain=await api.commitSave(first);exact(saved,savedAgain);
 assert.equal(saved.revision,1);const warm=await api.load(saved.entryId);exact(warm.resolved.data,state);exact(warm.resolved.metadata,metadata);assert.equal(calls.filter(c=>c.name==='kessho_get_studio_bodies_v3').length,0);
 const clone=await api.prepareSave({identity:{...identity,name:'Second scene'},data:state,metadata});assert.equal(clone.request.nodes.length,0);const second=await api.commitSave(clone);assert.notEqual(saved.entryId,second.entryId);
 const mix={...state,masterVolume:.4};const mixDraft=await api.prepareSave({identity,data:mix,metadata,previous:saved.entry});assert.equal(mixDraft.request.nodes.length,1);const changed=await api.commitSave(mixDraft);assert.equal(changed.revision,2);
 const stale=await api.prepareSave({identity,data:{...state,masterVolume:.5},metadata,previous:saved.entry});await assert.rejects(api.commitSave(stale),/conflict/i);
 const named=await api.commitSave(await api.prepareSave({identity:{level:1,scope:'reverbEngine',name:'Named standalone Character'},data:{reverbCharacterV1:calibratedCharacter(4)}}));
 const bindings=[{path:['reverb','reverbKit','reverbEngine'],sourceEntryId:named.entryId,sourceVersionId:named.versionId,mode:'detached',sourceName:'Named standalone Character'}];
 const leaf=await api.prepareSave({identity,data:{...mix,padOscAPitch:.000000001},metadata,previous:changed.entry,bindings});assert.equal(leaf.request.nodes.length,4);const edited=await api.commitSave(leaf);
 exact((await api.load(saved.entryId,saved.versionId)).resolved.data,state);exact((await api.load(second.entryId)).resolved.data,state);
 const cold=new StudioGraphPresetStoreV3({rpc});cold.setOwner(A);const start=calls.length;const loaded=await cold.load(saved.entryId,edited.versionId);exact(loaded.resolved.data,{...mix,padOscAPitch:.000000001});assert.equal(calls.slice(start).filter(c=>c.name==='kessho_get_studio_bodies_v3').length,1);
 const cold2=new StudioGraphPresetStoreV3({rpc});cold2.setOwner(A);corruptBody=true;await assert.rejects(cold2.load(saved.entryId),/incomplete body/);
 const trash=await api.mutate({operationId:crypto.randomUUID(),entryId:second.entryId,expectedEditToken:second.editToken,action:'trash',changes:{}});assert.ok(trash.trashedAt);assert.equal((await api.listPage()).length,2);assert.equal((await api.listPage({trashed:true})).length,3);
 const restored=await api.mutate({operationId:crypto.randomUUID(),entryId:second.entryId,expectedEditToken:trash.editToken,action:'restore',changes:{name:'Second restored'}});assert.equal(restored.entryId,second.entryId);exact((await api.load(restored.entryId)).resolved.data,state);
 assert.deepEqual((await api.history(saved.entryId)).versions.map(v=>v.revision),[3,2,1]);
 const namedTrashed=await api.mutate({operationId:crypto.randomUUID(),entryId:named.entryId,expectedEditToken:named.editToken,action:'trash',changes:{}});assert.ok(namedTrashed.trashedAt);
 const backup=await api.exportLibrary();assert.equal(backup.snapshot.entries.length,3);assert.equal(backup.snapshot.versions.length,5);assert.equal(backup.snapshot.bindings.length,1);
 assert.equal(backup.snapshot.entries.find(e=>e.entryId===named.entryId).trashedAt,namedTrashed.trashedAt);
 api.setOwner(B);await actor(B);await assert.rejects(api.load(saved.entryId),/entry unavailable/);await assert.rejects(api.commitSave(first),/session changed/);
 const badBackup=structuredClone(backup);badBackup.nodes.pop();await assert.rejects(api.prepareImport(badBackup),/backup file hash/);
 const imported=await api.prepareImport(backup);const receipt=await api.commitImport(imported);exact(await api.commitImport(imported),receipt);assert.equal(receipt.entryCount,3);assert.equal(receipt.versionCount,5);assert.equal(receipt.definitionCount,backup.nodes.length);
 const em=new Map(receipt.entryMap.map(m=>[m.originalEntryId,m.entryId])),vm=new Map(receipt.versionMap.map(m=>[m.originalVersionId,m.versionId]));
 const restoredHistory=await api.load(em.get(saved.entryId),vm.get(saved.versionId));exact(restoredHistory.resolved.data,state);
 const restoredCurrent=await api.load(em.get(saved.entryId),vm.get(edited.versionId));exact(restoredCurrent.resolved.data,{...mix,padOscAPitch:.000000001});assert.equal(restoredCurrent.bindings[0].sourceEntryId,em.get(named.entryId));assert.equal(restoredCurrent.bindings[0].sourceVersionId,vm.get(named.versionId));
 const restoredNamed=await api.load(em.get(named.entryId));assert.ok(restoredNamed.entry.trashedAt);exact(restoredNamed.resolved.data,{reverbCharacterV1:calibratedCharacter(4)});
 await assert.rejects(api.commitImport(await api.prepareImport(backup)),/duplicate|conflict/i);
 const own=await api.prepareSave({identity:{...identity,name:'Second owner independently retained scene'},data:state,metadata});assert.equal(own.request.nodes.length,0);const ownSaved=await api.commitSave(own);assert.notEqual(ownSaved.entryId,saved.entryId);
 const facade=new StudioV3PresetFacade(new StudioGraphPresetStoreV3({rpc}));facade.setOwner(B);const commands=new PresetCommandService(facade);
 const sourceData={...state,delayStudioV1:JSON.stringify(fromState(DEFAULT_STATE)),masterVolume:.43123456781};
 const created=await commands.save({type:'state',scope:'global',name:'Actual app command scene',data:sourceData,metadata:{dualRanges:{masterVolume:{min:.01,max:.99}}},tags:['ordinary']});assert.equal(created.version,1);assert.ok(created.entry.id.startsWith('studio-v3:'));exact(getVersionData(created.entry),sourceData);
 const updated=await commands.save({type:'state',scope:'global',name:'Actual app command scene',data:{...sourceData,masterVolume:.43123456782},expectedVersion:1});assert.equal(updated.version,2);exact(getVersionData(updated.entry),{...sourceData,masterVolume:.43123456782});
 const prior=await facade.loadById(created.entry.id,1);exact(getVersionData(prior),sourceData);
 const renamed=await facade.rename('state','Actual app command scene','Renamed exact scene','global',{description:'same atomic listing edit',tags:['renamed']});assert.equal(renamed.id,created.entry.id);assert.equal(renamed.description,'same atomic listing edit');assert.deepEqual(renamed.tags,['renamed']);assert.equal(renamed.currentVersion,2);
 const summaries=await facade.list('state','global');assert.equal(summaries.find(s=>s.id===created.entry.id).versionCount,2);
 const usage=await facade.getStorageUsed();assert.ok(usage.bytes>0&&usage.count>0);
 const file=JSON.parse(await (await facade.exportAll()).text());assert.equal(file.format,'kessho-library-backup-v3');assert.ok(file.snapshot.versions.length>=7);
 console.log('ACTUAL ordinary application PresetCommandService + private V3 facade: exact authored state string document, sub-micro second version, stable namespaced ID, history, atomic rename metadata, indexed list/stats, full backup PASS.');
 const journeys=new StudioJourneyStoreV3({rpc},facade.api);journeys.setOwner(B);assert.equal(await journeys.ready(),true);
 const secondApp=await commands.save({type:'state',scope:'global',name:'Journey held other',data:{...sourceData,masterVolume:.2}});const config=createDiamondJourney([statePresetEntryToSavedPreset(renamed),statePresetEntryToSavedPreset(secondApp.entry)]);const live=config.nodes.find(n=>n.position==='top');live.sceneBinding={...live.sceneBinding,mode:'followLatest',versionId:null};
 const journeyPort={load:(type,name,scope,revision)=>type==='journey'?journeys.load(name,revision):facade.load(type,name,scope,revision),loadById:(id,revision)=>id.startsWith('studio-journey-v3:')?journeys.loadById(id,revision):facade.loadById(id,revision),save:entry=>entry.type==='journey'?journeys.save(entry):facade.save(entry),updateMetadata:(type,name,meta,scope,options)=>type==='journey'?journeys.updateMetadata(name,meta,options):facade.updateMetadata(type,name,meta,scope,options),loadStudioSceneVersion:(id,v)=>facade.loadStudioSceneVersion(id,v),resolveStudioJourneySession:(id,v)=>journeys.resolveSession(id,v)};
 const made=await persistJourneyPreset(journeyPort,'Actual pinned Journey',config);assert.ok(made.entry.id.startsWith('studio-journey-v3:'));const current=made.entry.versions.find(v=>v.v===made.entry.currentVersion);const savedConfig=current.studioJourneyConfig;assert.equal(savedConfig.nodes.find(n=>n.position==='left').sceneBinding.mode,'pinned');assert.equal(savedConfig.nodes.find(n=>n.position==='top').sceneBinding.mode,'followLatest');
 const beforeStore=getPresetStore();setPresetStore(journeyPort);let originalSnapshot;try{originalSnapshot=await prepareJourneySceneSnapshot(savedConfig,()=>{throw new Error('must never use same-name fallback')});}finally{setPresetStore(beforeStore);}
 const firstLiveNode=savedConfig.nodes.find(n=>n.position==='top');assert.equal(originalSnapshot.nodes.get(firstLiveNode.id).state.masterVolume,.2);
 const advanced=await commands.save({type:'state',scope:'global',name:'Journey held other',data:{...sourceData,masterVolume:.8},expectedVersion:1});
 assert.equal(originalSnapshot.nodes.get(firstLiveNode.id).state.masterVolume,.2,'already prepared Journey remains old exact scene');
 setPresetStore(journeyPort);let freshSnapshot;try{freshSnapshot=await prepareJourneySceneSnapshot(savedConfig,()=>{throw new Error('must never use same-name fallback')});}finally{setPresetStore(beforeStore);}assert.equal(freshSnapshot.nodes.get(firstLiveNode.id).state.masterVolume,.8,'a new live session resolves latest once');
 const sceneId=advanced.entry.id.slice(10),usageRows=await journeys.sceneUsage(sceneId);assert.equal(usageRows.length,1);await journeys.pinAndTrash(sceneId,advanced.entry.updatedAtRevision,usageRows.map(({entry})=>({entryId:entry.entryId,expectedHeadVersionId:entry.headVersionId,expectedEditToken:entry.editToken})));
 const pinned=await journeys.load('Actual pinned Journey');assert.equal(pinned.currentVersion,2);const pinnedCurrent=pinned.versions.find(v=>v.v===2);assert.equal(pinnedCurrent.studioJourneyConfig.nodes.find(n=>n.position==='top').sceneBinding.mode,'pinned');assert.equal(pinned.versions.find(v=>v.v===1).studioJourneyConfig.nodes.find(n=>n.position==='top').sceneBinding.mode,'followLatest');
 console.log('ACTUAL ordinary Journey save/recall through private SQL: default pinned, explicit live, exact session snapshot stable through later scene edit, next session latest, atomic all-Journey pin+Trash retains old graph and scene bytes PASS.');
 // Full archive is exported by the ordinary routing store, not a graph-only shortcut.
 const legacyPort={setUserId(){},list:async()=>[],load:async()=>null,loadById:async()=>null,lookupStableIdForRead:async()=>null};
 const route=new StudioPrivateRoutingStore(facade,legacyPort,journeys);route.setUserId(B);
 const full=JSON.parse(await (await route.exportAll()).text());assert.equal(full.format,'kessho-full-studio-library-backup-v1');assert.equal(full.snapshot.journeys.entries.length,1);assert.equal(full.snapshot.journeys.versions.length,2);assert.equal(full.snapshot.journeys.bindings.length,4);assert.ok(full.snapshot.graph.versions.length>=9);
 await assert.rejects(facade.api.exportLibrary(),/Journey history exists/);
 const total=await route.getStorageUsed();const onlyGraph=await facade.getStorageUsed();assert.ok(total.bytes>onlyGraph.bytes&&total.count>onlyGraph.count);
 const snapshotBefore=await route.loadById(made.entry.id,1);assert.ok(snapshotBefore);
 await actor(C);route.setUserId(C);await assert.rejects(route.loadById(made.entry.id),/unavailable/);
 const damaged=structuredClone(full),binding=damaged.snapshot.journeys.bindings[0];binding.capturedRootHash='0'.repeat(64);const {fileHash:unused,...damagedPayload}=damaged;damaged.fileHash=await hashExactPresetJson(damagedPayload);
 await assert.rejects(facade.api.prepareFullImport(damaged),/scene version mismatch/);
 const preparedFull=await facade.api.prepareFullImport(full),fullReceipt=await facade.api.commitFullImport(preparedFull);exact(await facade.api.commitFullImport(preparedFull),fullReceipt);
 assert.equal(fullReceipt.journeyVersionCount,2);assert.equal(fullReceipt.journeyEntryCount,1);const restoredJourneyId=fullReceipt.journeyEntryMap[0].entryId;
 const restoredJourney=await route.loadById('studio-journey-v3:'+restoredJourneyId);assert.equal(restoredJourney.currentVersion,2);
 const archiveAgain=JSON.parse(await (await route.exportAll()).text());const importedHistory=archiveAgain.snapshot.journeys.versions;assert.equal(importedHistory.length,2);
 const entryMap=new Map(fullReceipt.graph.entryMap.map(m=>[m.originalEntryId,m.entryId])), versionMap=new Map(fullReceipt.graph.versionMap.map(m=>[m.originalVersionId,m.versionId])),journeyVersionMap=new Map(fullReceipt.journeyVersionMap.map(m=>[m.originalVersionId,m.versionId]));
 for(const old of full.snapshot.journeys.bindings){const row=archiveAgain.snapshot.journeys.bindings.find(b=>b.journeyVersionId===journeyVersionMap.get(old.journeyVersionId)&&b.slot===old.slot);assert.equal(row.entryId,entryMap.get(old.entryId));assert.equal(row.capturedVersionId,versionMap.get(old.capturedVersionId));assert.equal(row.versionId,old.versionId===null?null:versionMap.get(old.versionId));assert.equal(row.capturedRootHash,old.capturedRootHash);assert.equal(row.mode,old.mode);}
 exact(archiveAgain.snapshot.journeys.documents,full.snapshot.journeys.documents);
 await assert.rejects(facade.api.commitFullImport(await facade.api.prepareFullImport(full)),/duplicate|conflict/i);
 assert.ok((await route.list('journey')).some(e=>e.id==='studio-journey-v3:'+restoredJourneyId));assert.equal((await route.getStorageUsed()).count,total.count);
 await actor(B);route.setUserId(B);const intact=JSON.parse(await (await route.exportAll()).text());exact(intact.snapshot.graph.entries,full.snapshot.graph.entries);exact(intact.snapshot.journeys,full.snapshot.journeys);exact(intact.nodes,full.nodes);
 console.log('ACTUAL ordinary routing full Graph+Journey file: two complete Journey revisions, four exact remapped historical bindings, same raw documents, third owner restore, explicit graph-only refusal, collision/tamper rejection and source unchanged PASS.');
 const restoredHistorical=await route.restoreStudioVersion('studio-v3:'+em.get(saved.entryId),1);assert.equal(restoredHistorical.currentVersion,4);exact(getVersionData(restoredHistorical),state);
 const firstPage=await route.loadHistoryPage(restoredHistorical.id,null,2);assert.deepEqual(firstPage.versions.map(v=>v.v),[3,4]);const olderPage=await route.loadHistoryPage(restoredHistorical.id,3,2);assert.deepEqual(olderPage.versions.map(v=>v.v),[1,2]);exact(getVersionData(olderPage,1),state);
 const restoredWithBinding=await route.restoreStudioVersion(restoredHistorical.id,3);assert.equal(restoredWithBinding.currentVersion,5);const exactRestore=await facade.api.load(em.get(saved.entryId));assert.equal(exactRestore.version.rootHash,edited.rootHash);assert.equal(exactRestore.bindings[0].sourceEntryId,em.get(named.entryId));
 console.log('ACTUAL retained history page and new-revision restore: immutable original+exact historic root and named provenance PASS.');
 const renamedByRoute=await route.rename('state',restoredHistorical.name,'Stable listing rename','global',{description:'exact captured listing'});assert.equal(renamedByRoute.id,restoredHistorical.id);
 await assert.rejects(route.trashStudioEntry(renamedByRoute.id,restoredHistorical.updatedAtRevision),/conflict|changed/i);
 await route.trashStudioEntry(renamedByRoute.id,renamedByRoute.updatedAtRevision);const trashed=(await route.listStudioTrash()).find(e=>e.id===renamedByRoute.id);assert.ok(trashed);await route.restoreStudioTrash(trashed.id,trashed.editToken,{});assert.equal((await route.loadById(renamedByRoute.id)).id,renamedByRoute.id);
 console.log('ACTUAL exact listing rename/metadata token and stale Trash conflict, stable restore PASS.');
 console.log('ACTUAL V3 client + SQL: exact',Object.keys(state).length,'fields;',first.graph.nodes.length,'definitions; root-only 1, leaf edit 4; idempotent committed receipt, 2 owners, old history, private strict body, full 3-entry/5-version archived graph restore/provenance/trash and collision refusal PASS. '+sqlName);
}finally{await db.close();}
