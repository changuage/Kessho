/** IPresetStore adapter for the explicitly enabled, owner-private V3 library.
 * V3 identities are namespaced in UI/file references. Never reinterpret one
 * as a same-name V2 entry or silently upgrade an old Journey. */
import type { IPresetStore } from './PresetStore';
import { PresetDataIntegrityError, PresetMetadataConflictError, PresetVersionConflictError } from './PresetStore';
import { StudioGraphPresetStoreV3, type StudioEntryV3, type StudioLoadedV3, type StudioLoadedBindingV3, type StudioPreparedSaveV3 } from './StudioGraphPresetStoreV3';
import type { StudioGraphBinding, StudioGraphPlan, StudioGraphIdentity } from './studioGraphV3';
import { resolveStudioGraph,decodeStudioDefinition } from './studioGraphV3';
import type { PresetEntry,PresetVersion,PresetLevel,PresetSummary,PresetMetadataPatch,PresetMetadataUpdateOptions,PresetRenameIdentity,PresetReferenceCandidate } from './types';
import { getVersionData } from './codec';
import { extractPresetVersionMetadata,getPresetScope,normalizePresetSummary } from './presetUtils';
import { canonicalizePresetScope,getPresetScopeReadCandidates } from './presetScopeAliases';
import { decodeCurrentPresetEntry } from './currentPresetSchema';
import { encodeExactPresetJson,exactPresetValuesEqual } from './presetExactEncoding';
import { studioAuthoringOmitsBinding } from './studioAuthoringCompatibility';

export const STUDIO_V3_ID_PREFIX='studio-v3:';
export const isStudioV3Id=(id:unknown):id is string=>typeof id==='string'&&id.startsWith(STUDIO_V3_ID_PREFIX);
const wireId=(id:string)=>{if(!isStudioV3Id(id))throw new Error('An explicit V3 identity is required');return id.slice(STUDIO_V3_ID_PREFIX.length);};
const uiId=(id:string)=>STUDIO_V3_ID_PREFIX+id;
const levels={engine:1,kit:2,source:3,state:4} as const;
const names={1:'engine',2:'kit',3:'source',4:'state'} as const;
const identityFields=['creator','description','familyId','familyName','variantId','variantName','variantRank','rating','tags'] as const;
type AppV3Entry=PresetEntry&{studioGraphV3:{entry:StudioEntryV3;selectedVersionId:string;rootHash:string;bindings:StudioLoadedBindingV3[]}};
function fail(s:string):never {throw new PresetDataIntegrityError([s]);}
function level(type:PresetLevel):StudioGraphIdentity['level'] {if(type==='journey')fail('Legacy Journey requires its original backend until explicit exact Journey versioning is enabled');return levels[type];}
function metadataOf(e:PresetEntry):Record<string,unknown>{return Object.fromEntries(identityFields.flatMap(k=>e[k]!==undefined?[[k,e[k]]]:[]));}
function listing(e:StudioEntryV3):PresetEntry {
  const scope=canonicalizePresetScope(e.scope)??e.scope,type=names[e.level];
  // Only listing metadata is projected; versioned musical state is never
  // reconstructed from a listing or from app defaults.
  const meta=Object.fromEntries(identityFields.flatMap(k=>e.metadata[k]!==undefined&&e.metadata[k]!==null?[[k,e.metadata[k]]]:[]));
  return { ...meta,id:uiId(e.entryId),remoteId:uiId(e.entryId),name:e.name,type,scope,...(type==='engine'?{engine:scope}:{source:scope}),author:'user',library:'cloud',visibility:'private',createdAt:Date.parse(e.createdAt),updatedAt:Date.parse(e.updatedAt),updatedAtRevision:e.editToken,currentVersion:e.headRevision,versions:[]};
}
function summary(e:StudioEntryV3):PresetSummary {const app=listing(e);return {...normalizePresetSummary(app),versionCount:e.headRevision,updatedAtRevision:e.editToken};}
function project(x:StudioLoadedV3):AppV3Entry {
  const e=listing(x.entry),v:PresetVersion={...x.resolved.metadata,v:x.version.revision,id:x.version.versionId,timestamp:Date.parse(x.version.createdAt),note:x.version.note,data:x.resolved.data};
  const result={...e,currentVersion:v.v,versions:[v],studioGraphV3:{entry:x.entry,selectedVersionId:x.version.versionId,rootHash:x.version.rootHash,bindings:x.bindings}};
  return decodeCurrentPresetEntry(result) as AppV3Entry;
}
function v3State(entry:PresetEntry):AppV3Entry['studioGraphV3']|undefined {return (entry as Partial<AppV3Entry>).studioGraphV3;}
async function pathHash(graph:StudioGraphPlan,path:string[]):Promise<string>{const map=new Map(graph.nodes.map(n=>[n.hash,n]));let h=graph.rootHash;for(const slot of path){const node=map.get(h);if(!node)fail('Missing named definition');const d=await decodeStudioDefinition(node),dep=d.dependencies.find(x=>x.slot===slot);if(!dep)fail('Named source is not part of this sound graph');h=dep.hash;}return h;}
export class StudioV3PresetFacade implements IPresetStore {
  private pending=new Map<string,StudioPreparedSaveV3>();
  private owner:string|null=null;
  constructor(readonly api:StudioGraphPresetStoreV3){}
  setOwner(owner:string|null){if(this.owner!==owner){this.pending.clear();this.owner=owner;}this.api.setOwner(owner);}
  private async find(type:PresetLevel,name:string,scope?:string):Promise<StudioEntryV3|null>{
    const n=level(type),scopes=type==='state'?['global']:scope?getPresetScopeReadCandidates(scope):[];
    if(scopes.length){const matches=(await Promise.all(scopes.map(s=>this.api.lookup(n,s,name)))).filter((v):v is StudioEntryV3=>v!==null);if(matches.length>1)fail('Multiple matching immutable scope identities: choose by stable ID');return matches[0]??null;}
    let cursor:string|undefined;const matches:StudioEntryV3[]=[];
    for(;;){const page=await this.api.listPage({level:n,after:cursor});matches.push(...page.filter(e=>e.name.trim().toLowerCase()===name.trim().toLowerCase()));if(page.length<100)break;cursor=page[page.length-1]!.entryId;}
    if(matches.length>1)fail('Multiple matching immutable scope identities: choose by stable ID');return matches[0]??null;
  }
  private async resolveVersion(id:string,revision:number):Promise<string>{
    let before:number|null=revision+1;for(;;){const page=await this.api.history(id,before,100);const wanted=page.versions.find(v=>v.revision===revision);if(wanted)return wanted.versionId;if(!page.versions.length||page.versions[0]!.revision<revision)fail('Requested retained version unavailable');before=page.versions[page.versions.length-1]!.revision;}
  }
  async load(type:PresetLevel,name:string,scope?:string,version?:number):Promise<PresetEntry|null>{const e=await this.find(type,name,scope);if(!e)return null;return project(await this.api.load(e.entryId,version===undefined?e.headVersionId:await this.resolveVersion(e.entryId,version)));}
  async loadStudioSceneVersion(entryId:string,versionId:string|null):Promise<PresetEntry>{return this.loadExactVersion(entryId,versionId);}
  async loadExactVersion(entryId:string,versionId:string|null):Promise<PresetEntry>{return project(await this.api.load(entryId,versionId));}
  async loadById(id:string,version?:number):Promise<PresetEntry|null>{if(!isStudioV3Id(id))return null;const uid=wireId(id);return project(await this.api.load(uid,version===undefined?null:await this.resolveVersion(uid,version)));}
  async loadHistoryPage(id:string,before:number|null=null,limit=5):Promise<PresetEntry|null>{
    if(!isStudioV3Id(id))return null;const uid=wireId(id),h=await this.api.history(uid,before,limit);
    const revisions:PresetVersion[]=[];for(const v of h.versions){const loaded=await this.api.load(uid,v.versionId);if(loaded.version.revision!==v.revision||loaded.version.rootHash!==v.rootHash)fail('Historical page identity mismatch');revisions.push(project(loaded).versions[0]!);}
    return {...listing(h.entry),versions:revisions.sort((a,b)=>a.v-b.v)};
  }
  async restoreStudioVersion(id:string,revision:number):Promise<PresetEntry>{
    if(!isStudioV3Id(id))fail('Exact private Studio history required');const uid=wireId(id);const historical=await this.api.load(uid,await this.resolveVersion(uid,revision));const latest=await this.api.load(uid);
    const request=await this.api.prepareHistoricalRestore(historical,latest.entry);const receipt=await this.api.commitSave(request);
    const loaded=await this.api.load(receipt.entryId,receipt.versionId);if(loaded.version.rootHash!==historical.version.rootHash)fail('Restored version bytes differ');return project(loaded);
  }
  async list(type:PresetLevel,scope?:string):Promise<PresetSummary[]>{
    const n=level(type),scopes=(type==='state'?['global']:scope?getPresetScopeReadCandidates(scope):[undefined]);const found=new Map<string,StudioEntryV3>();
    for(const s of scopes){let cursor:string|undefined;for(;;){const page=await this.api.listPage({level:n,scope:s,after:cursor});for(const e of page)found.set(e.entryId,e);if(page.length<100)break;cursor=page[page.length-1]!.entryId;}}
    return [...found.values()].map(summary).sort((a,b)=>a.name.localeCompare(b.name));
  }
  async save(entry:PresetEntry,options?:import('./PresetStore').PresetStoreSaveOptions):Promise<PresetEntry>{
    const previous=v3State(entry);const data=getVersionData(entry,entry.currentVersion);if(!data||entry.recoveryWarnings?.length)fail('Cannot save an incomplete recovery preview');
    if(entry.visibility==='public'||entry.visibility==='featured')fail('Private V3 never falls back to public publication; Save Copy into the private library');
    const current=entry.versions.find(v=>v.v===entry.currentVersion);if(!current)fail('Requested authored revision unavailable');
    if(previous&&(previous.entry.headRevision!==entry.currentVersion-1||previous.selectedVersionId!==previous.entry.headVersionId))throw new PresetVersionConflictError('Reload the current exact head before overwriting a historical version; Save Copy retains it.');
    if(!previous&&(isStudioV3Id(entry.id)||isStudioV3Id(entry.remoteId)))throw new PresetVersionConflictError('Exact V3 edit token missing; reload the preset.');
    if(!previous&&(entry.currentVersion!==1||entry.versions.length!==1))fail('Use full-library import to retain all historical revisions; ordinary Save Copy is one revision');
    const levelNumber=level(entry.type),scope=previous?.entry.scope??(entry.type==='state'?'global':getPresetScope(entry,entry.type));if(!scope)fail('Unknown preset scope');
    const meta={...(extractPresetVersionMetadata(current)??{})};const refs=meta.refs;delete meta.refs;
    const deriveBindings=async(graph:StudioGraphPlan):Promise<StudioGraphBinding[]>=>{
      const bindings=new Map<string,{path:string[];sourceEntryId:string;sourceVersionId:string;sourceHash:string;sourceName?:string}>();
      // Existing exact historical source remains the provenance of an edit,
      // unless a fresh explicitly authored source reference replaces its path.
      for(const b of previous?.bindings??[])if(!studioAuthoringOmitsBinding(b.path,options?.studioAuthoringOmissions??[]))bindings.set(b.path.join('/'),b);
      if(refs)for(const [slot,ref] of Object.entries(refs)){
        if(ref.name.startsWith('__derived__/')||studioAuthoringOmitsBinding(slot.split('/'),options?.studioAuthoringOmissions??[]))continue;
        if(!isStudioV3Id(ref.id)||typeof ref.version!=='number')fail('Ordinary V3 named sources require explicit existing immutable V3 revisions; copy legacy sound bytes separately');
        const sourceId=wireId(ref.id),sourceVersionId=await this.resolveVersion(sourceId,ref.version);const source=await this.api.load(sourceId,sourceVersionId);
        bindings.set(slot,{path:slot.split('/'),sourceEntryId:sourceId,sourceVersionId,sourceHash:source.version.rootHash,sourceName:ref.name});
      }
      const out:StudioGraphBinding[]=[];
      for(const b of bindings.values()){const effective=await pathHash(graph,b.path);out.push({path:[...b.path],sourceEntryId:b.sourceEntryId,sourceVersionId:b.sourceVersionId,mode:effective===b.sourceHash?'exact':'detached',...(b.sourceName?{sourceName:b.sourceName}:{})});}
      return out;
    };
    const prepared=await this.api.prepareSave({identity:{level:levelNumber,scope,name:entry.name,...metadataOf(entry)},data,metadata:meta as Record<string,unknown>,deriveBindings,previous:previous?.entry,note:current.note});
    const {operationId:_,nodes:__,...intent}=prepared.request;void _;void __;
    const key=encodeExactPresetJson(intent);const old=this.pending.get(key);const request=old??prepared;this.pending.set(key,request);while(this.pending.size>16){const oldest=this.pending.keys().next().value;if(oldest===undefined)break;this.pending.delete(oldest);}
    const receipt=await this.api.commitSave(request);
    // Exact version ID, never a later current-head lookup, even if an
    // independent writer appends a different revision immediately afterward.
    const confirmed=await this.api.load(receipt.entryId,receipt.versionId);if(confirmed.version.rootHash!==request.graph.rootHash||!exactPresetValuesEqual((await resolveStudioGraph(request.graph)).data,confirmed.resolved.data))fail('Confirmed committed version does not match the saved draft');
    this.pending.delete(key);return project(confirmed);
  }
  async rename(type:PresetLevel,name:string,nextName:string,scope?:string,identity?:PresetRenameIdentity):Promise<PresetEntry|null>{const e=await this.find(type,name,scope);if(!e)return null;
    const changes={...Object.fromEntries(Object.entries(identity??{}).filter(([,v])=>v!==undefined)),name:nextName.trim()};
    const changed=await this.api.mutate({operationId:crypto.randomUUID(),entryId:e.entryId,expectedEditToken:e.editToken,action:'rename',changes});return project(await this.api.load(changed.entryId,changed.headVersionId));}

  async updateMetadata(type:PresetLevel,name:string,metadata:PresetMetadataPatch,scope?:string,options?:PresetMetadataUpdateOptions):Promise<boolean>{const e=await this.find(type,name,scope);if(!e)return false;if(options?.targetId&&options.targetId!==uiId(e.entryId)||options?.expectedUpdatedAt&&options.expectedUpdatedAt!==e.editToken)throw new PresetMetadataConflictError();await this.api.mutate({operationId:crypto.randomUUID(),entryId:e.entryId,expectedEditToken:e.editToken,action:'metadata',changes:metadata as Record<string,unknown>});return true;}
  async delete(type:PresetLevel,name:string,scope?:string):Promise<void>{const e=await this.find(type,name,scope);if(!e)return;await this.api.mutate({operationId:crypto.randomUUID(),entryId:e.entryId,expectedEditToken:e.editToken,action:'trash',changes:{}});}
  async exists(type:PresetLevel,name:string,scope?:string):Promise<boolean>{return !!await this.find(type,name,scope);}
  async findReferences(type:PresetLevel,name:string):Promise<string[]>{const e=await this.find(type,name);if(!e)return [];return [...new Set((await this.findCurrentReferenceCandidates(type,uiId(e.entryId),name)).map(v=>v.name))];}
  async findCurrentReferenceCandidates(_type:PresetLevel,targetId:string|undefined,_targetName:string):Promise<PresetReferenceCandidate[]>{if(!isStudioV3Id(targetId))return [];let after:string|null=null;const out:PresetReferenceCandidate[]=[];for(;;){const page=await this.api.usage(wireId(targetId),after,100);for(const v of page)if(v.isHead&&v.trashedAt===null)out.push({id:uiId(v.entryId),name:v.name,currentVersion:v.revision});if(page.length<100)break;after=page[page.length-1]!.versionId;}return out;}
  getStorageUsed(){return this.api.storageStats();}
  async exportAll():Promise<Blob>{return new Blob([encodeExactPresetJson(await this.api.exportLibrary())],{type:'application/json'});}
  async importAll(json:string):Promise<number>{const prepared=await this.api.prepareImport(JSON.parse(json));return (await this.api.commitImport(prepared)).entryCount;}
}
