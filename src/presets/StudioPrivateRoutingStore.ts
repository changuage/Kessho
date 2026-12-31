/** Explicit V3 cutover adapter: new ordinary presets are private V3; retained
 * legacy rows are read-only unless an exact owner-authorized mapping exists.
 * No same-name fallback, no unmapped private/public mutation. */
import {encodeExactPresetJson} from './presetExactEncoding';
import type { IPresetStore,StudioTrashListing,PresetArchiveRestoreOptions } from './PresetStore';
import { PresetDataIntegrityError,PresetMetadataConflictError } from './PresetStore';
import { StudioV3PresetFacade,isStudioV3Id,STUDIO_V3_ID_PREFIX } from './StudioV3PresetFacade';
import type { PresetEntry,PresetLevel,PresetMetadataPatch,PresetMetadataUpdateOptions,PresetReferenceCandidate,PresetRenameIdentity,PresetSummary } from './types';
import {StudioJourneyStoreV3,isStudioJourneyId} from './StudioJourneyStoreV3';
import { SupabasePresetStore } from './SupabasePresetStore';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const idOf=(x:Pick<PresetEntry,'id'|'remoteId'>|null)=>x?.remoteId??x?.id;
function held(message:string):never {throw new PresetDataIntegrityError([message]);}
export class StudioPrivateRoutingStore implements IPresetStore {
  private sessionOwner:string|null=null;private generation=0;private readyGeneration=-1;
  private readyTask:{generation:number;promise:Promise<void>}|null=null;
  private mappingCache:{generation:number;expires:number;ids:Set<string>}|null=null;
  private mappingTask:{generation:number;promise:Promise<Set<string>>}|null=null;
  constructor(private readonly privateStore:StudioV3PresetFacade,private readonly legacy:SupabasePresetStore,private readonly journeys:StudioJourneyStoreV3){}
  setUserId(owner:string|null,anonymous=false){if(this.sessionOwner!==owner){this.sessionOwner=owner;this.generation++;this.readyGeneration=-1;this.readyTask=null;this.mappingCache=null;this.mappingTask=null;}this.privateStore.setOwner(owner);this.journeys.setOwner(owner);this.legacy.setUserId(owner,anonymous);}
  private assert(g:number){if(g!==this.generation)held('Authenticated preset session changed; retry in the current account');}
  private async ready():Promise<number>{
    const g=this.generation;if(!this.sessionOwner)held('Sign in before using the private Studio library');
    if(this.readyGeneration===g)return g;
    if(!this.readyTask||this.readyTask.generation!==g){
      const promise=(async()=>{if(!await this.privateStore.api.ready()||!await this.privateStore.api.migrationReady()||!await this.journeys.ready()||!await this.privateStore.api.fullArchiveReady())held('Verified private Studio migration capability unavailable; choose the device library explicitly');this.assert(g);this.readyGeneration=g;})();
      this.readyTask={generation:g,promise};
    }
    const task=this.readyTask;try{await task.promise;this.assert(g);return g;}finally{if(this.readyTask===task)this.readyTask=null;}
  }
  private async mappedLegacyIds(g:number):Promise<Set<string>>{
    if(this.mappingCache?.generation===g&&this.mappingCache.expires>Date.now())return this.mappingCache.ids;
    if(!this.mappingTask||this.mappingTask.generation!==g){
      const promise=(async()=>{let after:string|null=null;const ids=new Set<string>();for(;;){const page=await this.privateStore.api.listLegacyMappings(after,100);for(const m of page)ids.add(m.legacyEntryId);if(page.length<100)break;after=page[page.length-1]!.legacyEntryId;}this.assert(g);this.mappingCache={generation:g,expires:Date.now()+30000,ids};return ids;})();
      this.mappingTask={generation:g,promise};
    }
    const task=this.mappingTask;try{const ids=await task.promise;this.assert(g);return ids;}finally{if(this.mappingTask===task)this.mappingTask=null;}
  }
  private async remap(id:string,revision?:number):Promise<PresetEntry|null>{if(!UUID.test(id))return null;const map=await this.privateStore.api.legacyMapping(id);if(!map)return null;
    if(revision===undefined)return this.privateStore.loadExactVersion(map.v3EntryId,null);
    const version=map.versions.find(v=>v.legacyVersionNo===revision);if(!version)held('Exact migrated historical version is unavailable; original retained');return this.privateStore.loadExactVersion(map.v3EntryId,version.v3VersionId);}
  async loadStudioSceneVersion(entryId:string,versionId:string|null):Promise<PresetEntry>{const g=await this.ready();const result=await this.privateStore.loadExactVersion(entryId,versionId);this.assert(g);return result;}
  async loadById(id:string,revision?:number):Promise<PresetEntry|null>{const g=await this.ready();let result:PresetEntry|null;
    if(isStudioJourneyId(id))result=await this.journeys.loadById(id,revision);else if(isStudioV3Id(id))result=await this.privateStore.loadById(id,revision);else result=await this.remap(id,revision)??await this.legacy.loadById(id,revision);this.assert(g);return result;}
  async loadHistoryPage(id:string,before:number|null=null,limit=5):Promise<PresetEntry|null>{const g=await this.ready();let result:PresetEntry|null;
    if(isStudioJourneyId(id))result=await this.journeys.loadHistoryPage(id,before,limit);else if(isStudioV3Id(id))result=await this.privateStore.loadHistoryPage(id,before,limit);else {const map=UUID.test(id)?await this.privateStore.api.legacyMapping(id):null;if(map&&before!==null)held('Continue retained history by the mapped private Studio stable ID and its revision numbering');result=map?await this.privateStore.loadHistoryPage(mappedStudioId(map.v3EntryId),null,limit):await this.legacy.loadHistoryPage(id,before,limit);}
    this.assert(g);return result;}
  async restoreStudioVersion(id:string,revision:number):Promise<PresetEntry>{const g=await this.ready();if(!isStudioV3Id(id))held('Restore requires an explicit migrated private Studio identity');const result=await this.privateStore.restoreStudioVersion(id,revision);this.assert(g);return result;}
  async load(type:PresetLevel,name:string,scope?:string,revision?:number):Promise<PresetEntry|null>{const g=await this.ready();if(type==='journey'){const [current,old]=await Promise.all([this.journeys.load(name,revision),this.legacy.load(type,name,scope,revision)]);if(current&&old)held('More than one Journey has this name; choose its exact stable ID');this.assert(g);return current??old;}
    const [current,id]=await Promise.all([this.privateStore.load(type,name,scope,revision),this.legacy.lookupStableIdForRead(type,name,scope)]);
    const legacy=id?(await this.remap(id,revision)??await this.legacy.loadById(id,revision)):null;
    if(current&&legacy&&(idOf(current)!==idOf(legacy)||revision!==undefined&&current.versions.find(v=>v.v===current.currentVersion)?.id!==legacy.versions.find(v=>v.v===legacy.currentVersion)?.id))held('More than one exact listing or historical numbering matches this name; choose its stable ID');this.assert(g);return current??legacy;}
  async list(type:PresetLevel,scope?:string):Promise<PresetSummary[]>{const g=await this.ready();const old=await this.legacy.list(type,scope);if(type==='journey'){const current=await this.journeys.list();this.assert(g);return [...current,...old].sort((a,b)=>a.name.localeCompare(b.name));}
    const [current,mapped]=await Promise.all([this.privateStore.list(type,scope),this.mappedLegacyIds(g)]);
    this.assert(g);return [...current,...old.filter(p=>!mapped.has(p.remoteId??p.id??''))].sort((a,b)=>a.name.localeCompare(b.name));}
  async save(entry:PresetEntry,options?:import('./PresetStore').PresetStoreSaveOptions):Promise<void|PresetEntry>{const g=await this.ready();const old=idOf(entry);
    // Existing legacy Journey policy is preserved; new private Journeys use exact scene revisions.
    if(entry.type==='journey'){if(old&&UUID.test(old)&&!isStudioJourneyId(old))held('Original legacy Journey remains preserved read-only. Save Copy with private exact scenes.');const result=await this.journeys.save(entry);this.assert(g);return result;}
    if(old&&UUID.test(old)&&!isStudioV3Id(old))held('Legacy preset is preserved read-only. Save Copy with a new name, or use its verified migrated identity.');
    const result=await this.privateStore.save(entry,options);this.assert(g);return result;}
  private async writable(type:PresetLevel,name:string,scope?:string):Promise<PresetEntry|null>{const value=await this.load(type,name,scope);if(value&&!isStudioV3Id(idOf(value))&&!isStudioJourneyId(idOf(value)))held('Legacy listing is preserved read-only; use its verified migrated identity');return value;}
  private async mutateExact(id:string,expectedEditToken:string,action:'rename'|'metadata'|'trash',changes:Record<string,unknown>):Promise<PresetEntry|null>{
    const g=await this.ready();let result:PresetEntry|null=null;
    if(id.startsWith('studio-journey-v3:'))result=await this.journeys.mutateExact(id,expectedEditToken,action,changes);
    else if(id.startsWith(STUDIO_V3_ID_PREFIX)){const changed=await this.privateStore.api.mutate({operationId:crypto.randomUUID(),entryId:id.slice(STUDIO_V3_ID_PREFIX.length),expectedEditToken,action,changes});if(action!=='trash')result=await this.privateStore.loadExactVersion(changed.entryId,changed.headVersionId);}
    else held('Private exact listing identity required');this.assert(g);return result;
  }
  async rename(type:PresetLevel,name:string,nextName:string,scope?:string,identity?:PresetRenameIdentity):Promise<PresetEntry|null>{const e=await this.writable(type,name,scope);if(!e)return null;const id=idOf(e);if(!id||!e.updatedAtRevision)held('Exact listing revision missing');return this.mutateExact(id,e.updatedAtRevision,'rename',{...Object.fromEntries(Object.entries(identity??{}).filter(([,v])=>v!==undefined)),name:nextName.trim()});}
  async updateMetadata(type:PresetLevel,name:string,metadata:PresetMetadataPatch,scope?:string,options?:PresetMetadataUpdateOptions):Promise<boolean>{const e=options?.targetId?await this.loadById(options.targetId):await this.writable(type,name,scope);if(!e)return false;const id=idOf(e);if(!id||!e.updatedAtRevision||e.name!==name||e.type!==type||(options?.targetId&&options.targetId!==id)||(options?.expectedUpdatedAt&&options.expectedUpdatedAt!==e.updatedAtRevision))throw new PresetMetadataConflictError();await this.mutateExact(id,e.updatedAtRevision,'metadata',metadata as Record<string,unknown>);return true;}
  async trashStudioEntry(id:string,expectedEditToken:string):Promise<void>{await this.mutateExact(id,expectedEditToken,'trash',{});}
  async delete(type:PresetLevel,name:string,scope?:string):Promise<void>{const e=await this.writable(type,name,scope);if(e){const id=idOf(e);if(!id||!e.updatedAtRevision)held('Exact listing revision missing');await this.trashStudioEntry(id,e.updatedAtRevision);}}
  async exists(type:PresetLevel,name:string,scope?:string):Promise<boolean>{return !!await this.load(type,name,scope);}
  async findReferences(type:PresetLevel,name:string):Promise<string[]>{await this.ready();return [...new Set([...(type==='journey'?[]:await this.privateStore.findReferences(type,name)),...await this.legacy.findReferences(type,name)])];}
  async findCurrentReferenceCandidates(type:PresetLevel,targetId:string|undefined,targetName:string):Promise<PresetReferenceCandidate[]>{await this.ready();if(isStudioV3Id(targetId))return this.privateStore.findCurrentReferenceCandidates(type,targetId,targetName);return this.legacy.findCurrentReferenceCandidates(type,targetId,targetName);}
  async resolveStudioJourneySession(entryId:string,versionId:string){const g=await this.ready();const r=await this.journeys.resolveSession(entryId,versionId);this.assert(g);return r;}
  async getStudioSceneJourneyUsage(sceneEntryId:string){const g=await this.ready();const rows=await this.journeys.sceneUsage(sceneEntryId);this.assert(g);return rows.map(({entry,slots})=>({entryId:entry.entryId,name:entry.name,headVersionId:entry.headVersionId,editToken:entry.editToken,slots}));}
  async pinStudioJourneysAndTrashScene(sceneEntryId:string,expectedEditToken:string,journeys:{entryId:string;expectedHeadVersionId:string;expectedEditToken:string}[]){const g=await this.ready();await this.journeys.pinAndTrash(sceneEntryId,expectedEditToken,journeys);this.assert(g);}
  async listStudioTrash():Promise<StudioTrashListing[]>{
    const g=await this.ready(),out:StudioTrashListing[]=[];let after:string|undefined;
    for(;;){const page=await this.privateStore.api.listPage({after,trashed:true,limit:100});for(const e of page)if(e.trashedAt!==null)out.push({id:mappedStudioId(e.entryId),name:e.name,level:e.level,scope:e.scope,editToken:e.editToken,trashedAt:e.trashedAt});if(page.length<100)break;after=page[page.length-1]!.entryId;}
    for(const e of await this.journeys.listTrash())out.push({id:'studio-journey-v3:'+e.entryId,name:e.name,level:5,scope:'journey',editToken:e.editToken,trashedAt:e.trashedAt!});this.assert(g);return out.sort((a,b)=>a.name.localeCompare(b.name));}
  async restoreStudioTrash(id:string,expectedEditToken:string,options:{name?:string;pinTrashedTargets?:boolean}):Promise<void>{
    const g=await this.ready();if(id.startsWith('studio-journey-v3:'))await this.journeys.restore(id,options,expectedEditToken);else if(id.startsWith(STUDIO_V3_ID_PREFIX)){const changed=await this.privateStore.api.mutate({operationId:crypto.randomUUID(),entryId:id.slice(STUDIO_V3_ID_PREFIX.length),expectedEditToken,action:'restore',changes:options.name?{name:options.name}:{}});if(changed.trashedAt!==null)held('Exact Trash restore did not commit');}else held('Private exact Trash identity required');this.assert(g);}
  async getStorageUsed(){await this.ready();return this.privateStore.api.fullStorageStats();}
  async exportAll(){await this.ready();return new Blob([encodeExactPresetJson(await this.privateStore.api.exportFullLibrary())],{type:'application/json'});} // Owner-private V3 graph and Journey history, not the legacy admin backup.
  async importAll(json:string,options:PresetArchiveRestoreOptions={}){await this.ready();const value=JSON.parse(json);if(value?.format==='kessho-library-backup-v3'){const receipt=await this.privateStore.api.commitImport(await this.privateStore.api.prepareImport(value,options.nameOverrides));return receipt.entryCount;}const receipt=await this.privateStore.api.commitFullImport(await this.privateStore.api.prepareFullImport(value,options.nameOverrides,options.journeyNameOverrides));return receipt.graph.entryCount+receipt.journeyEntryCount;}
}
export function mappedStudioId(id:string){return STUDIO_V3_ID_PREFIX+id;}
