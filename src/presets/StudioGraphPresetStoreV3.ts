/** Explicit private V3 backend. Never falls back to V2 or public writes. A
 * prepared request remains reusable with the same operation ID after an
 * uncertain HTTP outcome. Keep it with the editor draft until confirmation. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { PresetDataIntegrityError, PresetVersionConflictError } from './PresetStore';
import { planStudioGraph, resolveStudioGraph, decodeStudioDefinition, STUDIO_GRAPH_MAX_NODES, type StudioGraphIdentity, type StudioGraphBinding, type StudioEncodedNode, type StudioGraphPlan } from './studioGraphV3';
import { encodeExactPresetJson, exactPresetValuesEqual, hashExactPresetJson } from './presetExactEncoding';
import { decodeStudioJourney, verifyStudioJourneyBindings, type StudioJourneyEncodedV3, type StudioJourneyCapturedBindingV3 } from './studioJourneyV3';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HASH=/^[0-9a-f]{64}$/;
const object=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&UUID.test(x);
const hash=(x:unknown):x is string=>typeof x==='string'&&HASH.test(x);
const integer=(x:unknown):x is number=>typeof x==='number'&&Number.isInteger(x)&&x>0;
function invalid(reason:string):never {throw new PresetDataIntegrityError([`Studio V3 ${reason}`]);}
export interface StudioEntryV3 extends StudioGraphIdentity {
  entryId:string; name:string; metadata:Record<string,unknown>; headVersionId:string; headRevision:number; editToken:string;
  trashedAt:string|null; createdAt:string; updatedAt:string; visibility:'private';
}
export interface StudioVersionV3 extends StudioGraphIdentity {
  entryId:string;versionId:string;revision:number;parentVersionId:string|null;rootHash:string;note:string;createdAt:string;
}
export interface StudioSaveRequestV3 {
  operationId:string;entryId:string|null;expectedHeadVersionId:string|null;expectedEditToken:string|null;
  identity:StudioGraphIdentity & {name:string;[key:string]:unknown};rootHash:string;nodes:StudioEncodedNode[];bindings:StudioGraphBinding[];note:string;
}
export interface StudioPreparedSaveV3 {request:StudioSaveRequestV3;graph:StudioGraphPlan;expectedRevision:number;owner:string;generation:number}
export interface StudioSaveReceiptV3 {operationId:string;entryId:string;versionId:string;revision:number;editToken:string;rootHash:string;entry:StudioEntryV3;version:StudioVersionV3}
export interface StudioMutationRequestV3 {operationId:string;entryId:string;expectedEditToken:string;action:'rename'|'metadata'|'trash'|'restore';changes:Record<string,unknown>}
export type StudioLoadedBindingV3=StudioGraphBinding&{sourceHash:string;effectiveHash:string};
export interface StudioLoadedV3 {entry:StudioEntryV3;version:StudioVersionV3;graph:StudioGraphPlan;resolved:Awaited<ReturnType<typeof resolveStudioGraph>>;bindings:StudioLoadedBindingV3[]}
export interface StudioSnapshotBindingV3 extends StudioGraphBinding {
  versionId:string;sourceHash:string;effectiveHash:string;sourceName?:string;
}
export interface StudioLibrarySnapshotV3 {
  format:'kessho-library-snapshot-v3';snapshotAt:string;entries:StudioEntryV3[];versions:StudioVersionV3[];
  bindings:StudioSnapshotBindingV3[];requiredHashes:string[];witnesses:{hash:string;entryId:string;versionId:string}[];
  fingerprint:string;
}
export interface StudioLibraryBackupV3 {format:'kessho-library-backup-v3';snapshot:StudioLibrarySnapshotV3;nodes:StudioEncodedNode[];fileHash:string}
export interface StudioPreparedImportV3 {request:{operationId:string;snapshot:StudioLibrarySnapshotV3;nodes:StudioEncodedNode[];nameOverrides:{entryId:string;name:string}[]};owner:string;generation:number}
export interface StudioImportReceiptV3 {operationId:string;entryMap:{originalEntryId:string;entryId:string}[];versionMap:{originalVersionId:string;versionId:string}[];entryCount:number;versionCount:number;definitionCount:number}
function snapshotShape(x:unknown):StudioLibrarySnapshotV3 {
  if(!object(x)||x.format!=='kessho-library-snapshot-v3'||typeof x.snapshotAt!=='string'||!hash(x.fingerprint)||!Array.isArray(x.entries)||!Array.isArray(x.versions)||!Array.isArray(x.bindings)||!Array.isArray(x.requiredHashes)||!Array.isArray(x.witnesses)||!x.requiredHashes.every(hash)||new Set(x.requiredHashes).size!==x.requiredHashes.length)invalid('invalid consistent library snapshot');
  const entries=x.entries.map(entry),versions=x.versions.map(version),eids=new Set(entries.map(e=>e.entryId)),vids=new Set(versions.map(v=>v.versionId));
  if(eids.size!==entries.length||vids.size!==versions.length)invalid('duplicate snapshot identity');
  const byEntry=new Map<string,StudioVersionV3[]>();
  for(const v of versions){if(!eids.has(v.entryId))invalid('orphan snapshot version');let list=byEntry.get(v.entryId);if(!list){list=[];byEntry.set(v.entryId,list);}list.push(v);}
  for(const e of entries){const vv=(byEntry.get(e.entryId)??[]).sort((a,b)=>a.revision-b.revision);
    if(vv.length!==e.headRevision||vv[vv.length-1]?.versionId!==e.headVersionId)invalid('incomplete retained version history');
    for(let i=0;i<vv.length;i++){const v=vv[i]!;if(v.revision!==i+1||v.parentVersionId!==(vv[i-1]?.versionId??null)||v.level!==e.level||v.scope!==e.scope||!x.requiredHashes.includes(v.rootHash))invalid('invalid retained revision lineage');}
  }
  const witnessIds=new Set<string>();
  for(const w of x.witnesses){if(!object(w)||!hash(w.hash)||!x.requiredHashes.includes(w.hash)||witnessIds.has(w.hash)||!uuid(w.entryId)||!uuid(w.versionId)||!versions.some(v=>v.entryId===w.entryId&&v.versionId===w.versionId))invalid('invalid scoped body witness');witnessIds.add(w.hash);}
  if(witnessIds.size!==x.requiredHashes.length)invalid('missing body witness');
  return x as unknown as StudioLibrarySnapshotV3;
}
/** Full exact backup validation, including all historical roots and named
 * bindings; sharing-only exports are not accepted as a library restore. */
export async function validateStudioLibraryBackup(value:unknown):Promise<StudioLibraryBackupV3> {
  if(!object(value)||value.format!=='kessho-library-backup-v3'||!Array.isArray(value.nodes)||!hash(value.fileHash))invalid('invalid library backup envelope');
  const snapshot=snapshotShape(value.snapshot);const rawNodes=value.nodes;
  if(await hashExactPresetJson({format:value.format,snapshot:value.snapshot,nodes:rawNodes})!==value.fileHash)invalid('backup file hash mismatch');
  const byHash=new Map<string,StudioEncodedNode>(),defs=new Map<string,Awaited<ReturnType<typeof decodeStudioDefinition>>>();
  for(const node of rawNodes){if(!object(node)||!hash(node.hash)||typeof node.encoded!=='string'||byHash.has(node.hash)||!snapshot.requiredHashes.includes(node.hash))invalid('invalid backup body');const n={hash:node.hash,encoded:node.encoded};byHash.set(n.hash,n);defs.set(n.hash,await decodeStudioDefinition(n));}
  if(byHash.size!==snapshot.requiredHashes.length)invalid('incomplete backup bodies');
  const closureByVersion=new Map<string,Set<string>>(),used=new Set<string>();
  for(const v of snapshot.versions){const closure=new Set<string>();const visit=(h:string)=>{if(closure.has(h))return;const d=defs.get(h);if(!d)invalid('missing backup dependency');closure.add(h);used.add(h);for(const dep of d.dependencies)visit(dep.hash);};visit(v.rootHash);closureByVersion.set(v.versionId,closure);
    const resolved=await resolveStudioGraph({rootHash:v.rootHash,nodes:[...closure].map(h=>byHash.get(h)!)});
    if(resolved.identity.level!==v.level||resolved.identity.scope!==v.scope)invalid('backup root scope mismatch');
  }
  if(used.size!==byHash.size)invalid('unreachable backup body');
  for(const w of snapshot.witnesses)if(!closureByVersion.get(w.versionId)?.has(w.hash))invalid('body witness does not authorize actual closure');
  const versionMap=new Map(snapshot.versions.map(v=>[v.versionId,v]));const keys=new Set<string>();
  for(const b of snapshot.bindings){if(!object(b)||!uuid(b.versionId)||!uuid(b.sourceEntryId)||!uuid(b.sourceVersionId)||!hash(b.sourceHash)||!hash(b.effectiveHash)||!Array.isArray(b.path)||b.path.length<1||b.path.length>3||!b.path.every(p=>typeof p==='string')||!['exact','detached'].includes(String(b.mode)))invalid('invalid historical binding');
    const owner=versionMap.get(b.versionId),source=versionMap.get(b.sourceVersionId);if(!owner||!source||source.entryId!==b.sourceEntryId||source.rootHash!==b.sourceHash)invalid('missing historical source revision');
    const key=b.versionId+':'+encodeExactPresetJson(b.path);if(keys.has(key))invalid('duplicate historical binding');keys.add(key);
    let h=owner.rootHash;for(const slot of b.path){const dep=defs.get(h)?.dependencies.find(d=>d.slot===slot);if(!dep)invalid('historical binding path missing');h=dep.hash;}
    const target=defs.get(h);if(h!==b.effectiveHash||!target||target.level!==source.level||target.scope!==source.scope||(b.mode==='exact'&&h!==source.rootHash))invalid('historical source binding mismatch');
  }
  return value as unknown as StudioLibraryBackupV3;
}
export interface StudioArchiveJourneyEntryV3 extends Omit<StudioEntryV3,'level'|'scope'> {level:5;scope:'journey'}
export interface StudioArchiveJourneyVersionV3 {entryId:string;versionId:string;revision:number;parentVersionId:string|null;documentHash:string;bindingFingerprint:string;note:string;createdAt:string}
export interface StudioFullLibrarySnapshotV3 {
  format:'kessho-full-studio-library-snapshot-v1';snapshotAt:string;graph:StudioLibrarySnapshotV3;
  journeys:{entries:StudioArchiveJourneyEntryV3[];versions:StudioArchiveJourneyVersionV3[];documents:StudioJourneyEncodedV3[];bindings:(StudioJourneyCapturedBindingV3&{journeyVersionId:string})[]};fingerprint:string;
}
export interface StudioFullLibraryBackupV3 {format:'kessho-full-studio-library-backup-v1';snapshot:StudioFullLibrarySnapshotV3;nodes:StudioEncodedNode[];fileHash:string}
type RestoreName={entryId:string;name:string};
export interface StudioPreparedFullImportV3 {request:{operationId:string;snapshot:StudioFullLibrarySnapshotV3;nodes:StudioEncodedNode[];nameOverrides:RestoreName[];journeyNameOverrides:RestoreName[]};owner:string;generation:number}
export interface StudioFullImportReceiptV3 {operationId:string;graph:Omit<StudioImportReceiptV3,'operationId'>&{operationId:string|null};journeyEntryMap:StudioImportReceiptV3['entryMap'];journeyVersionMap:StudioImportReceiptV3['versionMap'];journeyEntryCount:number;journeyVersionCount:number;journeyDocumentCount:number}
function fullSnapshotShape(x:unknown):StudioFullLibrarySnapshotV3 {
  if(!object(x)||x.format!=='kessho-full-studio-library-snapshot-v1'||typeof x.snapshotAt!=='string'||!hash(x.fingerprint)||!object(x.journeys))invalid('invalid full library snapshot');
  snapshotShape(x.graph);
  const j=x.journeys;
  if(!Array.isArray(j.entries)||!Array.isArray(j.versions)||!Array.isArray(j.documents)||!Array.isArray(j.bindings)||j.entries.length>1000||j.versions.length>10000||j.documents.length>10000||j.bindings.length>40000)invalid('invalid full Journey arrays');
  return x as unknown as StudioFullLibrarySnapshotV3;
}
export async function validateStudioFullLibraryBackup(value:unknown):Promise<StudioFullLibraryBackupV3> {
  if(!object(value)||value.format!=='kessho-full-studio-library-backup-v1'||!Array.isArray(value.nodes)||!hash(value.fileHash))invalid('invalid full library backup envelope');
  if(await hashExactPresetJson({format:value.format,snapshot:value.snapshot,nodes:value.nodes})!==value.fileHash)invalid('full backup file hash mismatch');
  const snapshot=fullSnapshotShape(value.snapshot), j=snapshot.journeys;
  const g={format:'kessho-library-backup-v3' as const,snapshot:snapshot.graph,nodes:value.nodes};
  await validateStudioLibraryBackup({...g,fileHash:await hashExactPresetJson(g)});
  const docs=new Map<string,Awaited<ReturnType<typeof decodeStudioJourney>>>();
  for(const d of j.documents){if(!object(d)||!hash(d.hash)||typeof d.encoded!=='string'||docs.has(d.hash))invalid('duplicate or invalid Journey document');docs.set(d.hash,await decodeStudioJourney(d));}
  const entries=new Map<string,StudioArchiveJourneyEntryV3>(),versions=new Map<string,StudioArchiveJourneyVersionV3>(),byEntry=new Map<string,StudioArchiveJourneyVersionV3[]>();
  for(const e of j.entries){if(!object(e)||e.level!==5||e.scope!=='journey'||e.visibility!=='private'||!uuid(e.entryId)||entries.has(e.entryId)||!uuid(e.headVersionId)||!uuid(e.editToken)||!integer(e.headRevision)||!object(e.metadata)||typeof e.name!=='string'||typeof e.createdAt!=='string'||typeof e.updatedAt!=='string'||(e.trashedAt!==null&&typeof e.trashedAt!=='string'))invalid('invalid archived Journey entry');entries.set(e.entryId,e);}
  const used=new Set<string>();
  for(const v of j.versions){if(!object(v)||!uuid(v.versionId)||versions.has(v.versionId)||!uuid(v.entryId)||!entries.has(v.entryId)||!integer(v.revision)||(v.parentVersionId!==null&&!uuid(v.parentVersionId))||!hash(v.documentHash)||!docs.has(v.documentHash)||!hash(v.bindingFingerprint)||typeof v.note!=='string'||typeof v.createdAt!=='string')invalid('invalid archived Journey version');versions.set(v.versionId,v);used.add(v.documentHash);const list=byEntry.get(v.entryId)??[];list.push(v);byEntry.set(v.entryId,list);}
  if(used.size!==docs.size)invalid('unreachable Journey document');
  for(const e of entries.values()){const list=(byEntry.get(e.entryId)??[]).sort((a,b)=>a.revision-b.revision);if(list.length!==e.headRevision||list[list.length-1]?.versionId!==e.headVersionId)invalid('incomplete Journey history');for(let i=0;i<list.length;i++)if(list[i]!.revision!==i+1||list[i]!.parentVersionId!==(list[i-1]?.versionId??null))invalid('invalid archived Journey version lineage');}
  const scenes=new Map(snapshot.graph.entries.map(e=>[e.entryId,e])),sceneVersions=new Map(snapshot.graph.versions.map(v=>[v.versionId,v])),byVersion=new Map<string,StudioJourneyCapturedBindingV3[]>();
  for(const b of j.bindings){if(!object(b)||!uuid(b.journeyVersionId)||!uuid(b.entryId)||!uuid(b.capturedVersionId)||!hash(b.capturedRootHash)||typeof b.slot!=='string')invalid('invalid archived Journey scene binding');const v=versions.get(b.journeyVersionId),scene=scenes.get(b.entryId),source=sceneVersions.get(b.capturedVersionId);
    if(!v||!scene||scene.level!==4||scene.scope!=='global'||!source||source.entryId!==scene.entryId||source.rootHash!==b.capturedRootHash||(b.mode==='pinned'&&b.versionId!==b.capturedVersionId))invalid('archived Journey scene version mismatch');
    const e=entries.get(v.entryId)!;if(e.headVersionId===v.versionId&&e.trashedAt===null&&scene.trashedAt!==null&&b.mode==='followLatest')invalid('active archived Journey follows trashed scene');
    const list=byVersion.get(v.versionId)??[];list.push(b);byVersion.set(v.versionId,list);
  }
  for(const v of versions.values())verifyStudioJourneyBindings(docs.get(v.documentHash)!,byVersion.get(v.versionId)??[]);
  return value as unknown as StudioFullLibraryBackupV3;
}
function validateRestoreMap(rows:unknown,source:string[],oldKey:string,newKey:string):void {if(!Array.isArray(rows))invalid('restore receipt identity map absent');const src=new Set<string>(),dst=new Set<string>();for(const m of rows){if(!object(m)||!uuid(m[oldKey])||!uuid(m[newKey])||!source.includes(m[oldKey] as string)||src.has(m[oldKey] as string)||dst.has(m[newKey] as string)||m[oldKey]===m[newKey])invalid('restore receipt identity map mismatch');src.add(m[oldKey] as string);dst.add(m[newKey] as string);}if(src.size!==source.length)invalid('restore receipt incomplete');}
export interface StudioLegacyMappingV3 {legacyEntryId:string;v3EntryId:string;legacyHeadVersionId:string;v3HeadVersionId:string;writePath:'v3';versions:{legacyVersionId:string;legacyVersionNo:number;v3VersionId:string;definitionHash:string;classification:'verified'|'reconstructed'}[]}
function legacyMapping(value:unknown):StudioLegacyMappingV3 {if(!object(value)||!uuid(value.legacyEntryId)||!uuid(value.v3EntryId)||!uuid(value.legacyHeadVersionId)||!uuid(value.v3HeadVersionId)||value.writePath!=='v3'||!Array.isArray(value.versions)||value.versions.some(v=>!object(v)||!uuid(v.legacyVersionId)||!integer(v.legacyVersionNo)||!uuid(v.v3VersionId)||!hash(v.definitionHash)||!['verified','reconstructed'].includes(String(v.classification))))invalid('invalid activated legacy mapping');return value as unknown as StudioLegacyMappingV3;}
function identity(x:Record<string,unknown>):boolean {return [1,2,3,4].includes(x.level as number)&&typeof x.scope==='string'&&x.scope.length>0;}
function entry(x:unknown):StudioEntryV3 {
  if(!object(x)||!identity(x)||!uuid(x.entryId)||!uuid(x.headVersionId)||!uuid(x.editToken)||!integer(x.headRevision)||typeof x.name!=='string'||!object(x.metadata)||x.visibility!=='private'||(x.trashedAt!==null&&typeof x.trashedAt!=='string')||typeof x.createdAt!=='string'||typeof x.updatedAt!=='string') invalid('invalid private entry receipt');
  return x as unknown as StudioEntryV3;
}
function version(x:unknown):StudioVersionV3 {
  if(!object(x)||!identity(x)||!uuid(x.entryId)||!uuid(x.versionId)||!integer(x.revision)||!hash(x.rootHash)||(x.parentVersionId!==null&&!uuid(x.parentVersionId))||typeof x.note!=='string'||typeof x.createdAt!=='string') invalid('invalid revision receipt');
  return x as unknown as StudioVersionV3;
}
function freeze<T>(x:T):T {if(x&&typeof x==='object'){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;}
export class StudioGraphPresetStoreV3 {
  private owner:string|null=null;private generation=0;
  /** Per store/project and authenticated generation only. Never persistent. */
  private proven=new Map<string,StudioEncodedNode>();
  constructor(private readonly client:Pick<SupabaseClient,'rpc'>) {}
  setOwner(owner:string|null):void {if(owner!==null&&!uuid(owner))throw new Error('Authenticated private owner required');if(this.owner!==owner){this.owner=owner;this.generation++;this.proven.clear();}}
  private context(){if(!this.owner)throw new Error('Sign in before using the private Studio library');return {owner:this.owner,generation:this.generation};}
  private assert(c:{owner:string;generation:number}){if(this.owner!==c.owner||this.generation!==c.generation)invalid('authenticated session changed; keep your draft');}
  private async rpc(name:string,args:Record<string,unknown>,c=this.context()):Promise<unknown>{
    this.assert(c);const {data,error}=await this.client.rpc(name,args);this.assert(c);
    if(error){if(error.code==='40001'||/edit conflict|duplicate key/.test(error.message))throw new PresetVersionConflictError(error.message);throw new Error(`Studio V3 ${name}: ${error.message}`);}
    return data;
  }
  async ready():Promise<boolean>{return (await this.rpc('kessho_studio_graph_ready_v3',{}))===true;}
  private remember(node:StudioEncodedNode,c:{owner:string;generation:number}){this.assert(c);this.proven.set(node.hash,structuredClone(node));while(this.proven.size>256){const oldest=this.proven.keys().next().value;if(oldest===undefined)break;this.proven.delete(oldest);}}
  async prepareSave(input:{identity:StudioGraphIdentity&{name:string;[key:string]:unknown};data:Record<string,unknown>;metadata?:Record<string,unknown>;bindings?:StudioGraphBinding[];deriveBindings?:(graph:StudioGraphPlan)=>Promise<StudioGraphBinding[]>;previous?:StudioEntryV3;note?:string;operationId?:string}):Promise<StudioPreparedSaveV3>{
    const c=this.context();const graph=await planStudioGraph(input);this.assert(c);
    const operationId=input.operationId??crypto.randomUUID();if(!uuid(operationId))invalid('invalid operation ID');
    if(input.identity.visibility!==undefined&&input.identity.visibility!=='private')invalid('private only; create a separately authorized share copy');
    const previous=input.previous&&entry(input.previous);if(previous?.trashedAt)invalid('restore entry before editing');
    const resolved=await resolveStudioGraph(graph);this.assert(c);
    const bindings=input.deriveBindings?await input.deriveBindings(graph):input.bindings??[];this.assert(c);
    const request:StudioSaveRequestV3={operationId,entryId:previous?.entryId??null,expectedHeadVersionId:previous?.headVersionId??null,expectedEditToken:previous?.editToken??null,
      identity:{...input.identity,...resolved.identity,visibility:'private'},rootHash:graph.rootHash,nodes:graph.nodes.filter(n=>this.proven.get(n.hash)?.encoded!==n.encoded),bindings,note:input.note??''};
    // Freeze a separate, exact request snapshot so repeated submissions send
    // precisely the same operation and content, even if the UI draft changes.
    return freeze(structuredClone({request,graph,expectedRevision:(previous?.headRevision??0)+1,...c}));
  }
  /** Restore exact historic definition and provenance as a NEW current version.
   * The original history and latest CAS both remain authoritative. */
  async prepareHistoricalRestore(old:StudioLoadedV3,current:StudioEntryV3,operationId=crypto.randomUUID()):Promise<StudioPreparedSaveV3>{
    const c=this.context();if(old.entry.entryId!==current.entryId||old.version.entryId!==current.entryId||old.version.level!==current.level||old.version.scope!==current.scope||current.trashedAt!==null||!uuid(operationId))invalid('invalid retained revision restore');
    const graph=old.graph;const checked=await resolveStudioGraph(graph);this.assert(c);if(graph.rootHash!==old.version.rootHash||checked.identity.level!==current.level||checked.identity.scope!==current.scope)invalid('historical graph root mismatch');
    const bindings=old.bindings.map(({path,sourceEntryId,sourceVersionId,mode,sourceName})=>({path,sourceEntryId,sourceVersionId,mode,...(sourceName?{sourceName}:{})}));
    const request:StudioSaveRequestV3={operationId,entryId:current.entryId,expectedHeadVersionId:current.headVersionId,expectedEditToken:current.editToken,identity:{...current.metadata,level:current.level,scope:current.scope,name:current.name,visibility:'private'},rootHash:graph.rootHash,nodes:graph.nodes.filter(n=>this.proven.get(n.hash)?.encoded!==n.encoded),bindings,note:'Restored exact version '+old.version.revision};
    return freeze(structuredClone({request,graph,expectedRevision:current.headRevision+1,...c}));
  }
  async commitSave(prepared:StudioPreparedSaveV3):Promise<StudioSaveReceiptV3>{
    this.assert(prepared);const r=prepared.request;const response=await this.rpc('kessho_save_studio_graph_v3',{request:r},prepared);
    if(!object(response))invalid('missing save receipt');
    const e=entry(response.entry),v=version(response.version);
    if(response.operationId!==r.operationId||response.rootHash!==r.rootHash||response.entryId!==e.entryId||response.versionId!==v.versionId||response.revision!==prepared.expectedRevision||v.revision!==prepared.expectedRevision||v.rootHash!==r.rootHash||v.entryId!==e.entryId||e.headRevision!==v.revision||e.headVersionId!==v.versionId||response.editToken!==e.editToken||e.trashedAt!==null||v.note!==r.note||v.parentVersionId!==r.expectedHeadVersionId||(r.entryId!==null&&e.entryId!==r.entryId)||e.level!==r.identity.level||e.scope!==r.identity.scope||v.level!==e.level||v.scope!==e.scope||e.name!==r.identity.name)invalid('save receipt does not identify the requested version; preserve the draft and operation ID');
    // The verified success receipt is evidence that all graph nodes exist in
    // this owner's scope. No guessed cross-owner hash knowledge.
    for(const n of prepared.graph.nodes)this.remember(n,prepared);
    return response as unknown as StudioSaveReceiptV3;
  }
  async load(entryId:string,versionId:string|null=null):Promise<StudioLoadedV3>{
    const c=this.context();if(!uuid(entryId)||(versionId!==null&&!uuid(versionId)))invalid('invalid exact entry/version ID');
    const m=await this.rpc('kessho_get_studio_manifest_v3',{entry_id:entryId,version_id:versionId},c);
    if(!object(m)||!Array.isArray(m.requiredHashes)||!Array.isArray(m.definitions)||!Array.isArray(m.bindings)||!hash(m.rootHash))invalid('invalid manifest');
    const e=entry(m.entry),v=version(m.version);
    if(e.entryId!==entryId||v.entryId!==entryId||m.entryId!==entryId||m.versionId!==v.versionId||v.rootHash!==m.rootHash||(versionId!==null&&v.versionId!==versionId)||(versionId===null&&e.headVersionId!==v.versionId)||e.level!==v.level||e.scope!==v.scope)invalid('manifest revision identity mismatch');
    const required=m.requiredHashes;if(required.length===0||required.length>STUDIO_GRAPH_MAX_NODES||!required.every(hash)||new Set(required).size!==required.length||!required.includes(v.rootHash))invalid('invalid required hash closure');
    const descriptor=new Map<string,Record<string,unknown>>();
    for(const d of m.definitions){if(!object(d)||!hash(d.hash)||descriptor.has(d.hash)||!required.includes(d.hash))invalid('invalid manifest definition descriptor');descriptor.set(d.hash,d);}
    if(descriptor.size!==required.length)invalid('incomplete manifest');
    const nodes=new Map<string,StudioEncodedNode>();const missing:string[]=[];
    for(const h of required){const cached=this.proven.get(h);if(cached)nodes.set(h,structuredClone(cached));else missing.push(h);}
    for(let i=0;i<missing.length;i+=100){const batch=missing.slice(i,i+100),result=await this.rpc('kessho_get_studio_bodies_v3',{entry_id:entryId,version_id:v.versionId,hashes:batch},c);
      if(!Array.isArray(result)||result.length!==batch.length)invalid('incomplete body response');
      for(const row of result){if(!object(row)||!hash(row.hash)||typeof row.encoded!=='string'||!batch.includes(row.hash)||nodes.has(row.hash))invalid('unexpected body response');nodes.set(row.hash,{hash:row.hash,encoded:row.encoded});}
    }
    const graph={rootHash:v.rootHash,nodes:[...nodes.values()]};const resolved=await resolveStudioGraph(graph);this.assert(c);
    if(resolved.identity.level!==v.level||resolved.identity.scope!==v.scope)invalid('root definition scope mismatch');
    const defs=new Map<string,Awaited<ReturnType<typeof decodeStudioDefinition>>>();
    for(const n of graph.nodes){const d=await decodeStudioDefinition(n);const advertised=descriptor.get(n.hash)!;
      if(advertised.level!==d.level||advertised.scope!==d.scope||advertised.renderer!==d.renderer||!exactPresetValuesEqual(advertised.dependencies,d.dependencies)||!exactPresetValuesEqual(advertised.assets,d.assets))invalid('manifest and authoritative bytes disagree');defs.set(n.hash,d);}
    const paths=new Set<string>(); const bindings:StudioLoadedBindingV3[]=[];
    for(const binding of m.bindings){if(!object(binding)||!Array.isArray(binding.path)||binding.path.length<1||binding.path.length>3||!binding.path.every(x=>typeof x==='string')||!uuid(binding.sourceEntryId)||!uuid(binding.sourceVersionId)||!hash(binding.sourceHash)||!hash(binding.effectiveHash)||!['exact','detached'].includes(String(binding.mode)))invalid('invalid binding');
      const p=encodeExactPresetJson(binding.path);if(paths.has(p))invalid('duplicate binding path');paths.add(p);let current=v.rootHash;
      for(const slot of binding.path){const child=defs.get(current)?.dependencies.find(d=>d.slot===slot);if(!child)invalid('binding path unavailable');current=child.hash;}
      if(current!==binding.effectiveHash||(binding.mode==='exact'&&binding.sourceHash!==current))invalid('binding does not identify immutable effective definition');
      bindings.push({path:[...binding.path],sourceEntryId:binding.sourceEntryId,sourceVersionId:binding.sourceVersionId,mode:binding.mode as StudioGraphBinding['mode'],sourceHash:binding.sourceHash,effectiveHash:binding.effectiveHash,...(typeof binding.sourceName==='string'?{sourceName:binding.sourceName}:{})});
    }
    this.assert(c);for(const n of graph.nodes)this.remember(n,c);return {entry:e,version:v,graph,resolved,bindings};
  }
  async listPage(options:{after?:string;level?:StudioGraphIdentity['level'];scope?:string;trashed?:boolean;limit?:number}={}):Promise<StudioEntryV3[]>{
    const result=await this.rpc('kessho_list_studio_entries_v3',{after_entry_id:options.after??null,filter_level:options.level??null,filter_scope:options.scope??null,include_trashed:options.trashed??false,limit_count:options.limit??100});
    if(!Array.isArray(result))invalid('invalid listing page');const rows=result.map(entry);let last=options.after??'';
    for(const e of rows){if(e.entryId<=last||(!options.trashed&&e.trashedAt!==null)||(options.level!==undefined&&options.level!==e.level)||(options.scope!==undefined&&options.scope!==e.scope))invalid('listing cursor or identity mismatch');last=e.entryId;}return rows;
  }
  async history(entryId:string,before:number|null=null,limit=5):Promise<{entry:StudioEntryV3;versions:StudioVersionV3[]}>{
    const result=await this.rpc('kessho_list_studio_history_v3',{entry_id:entryId,before_revision:before,limit_count:limit});
    if(!object(result)||!Array.isArray(result.versions))invalid('invalid history');const e=entry(result.entry),versions=result.versions.map(version);
    const top=Math.min((before??e.headRevision+1)-1,e.headRevision);if(e.entryId!==entryId||versions.length!==Math.min(limit,Math.max(0,top)))invalid('incomplete retained history page');let prior=top+1;
    for(const v of versions){if(v.entryId!==entryId||v.revision!==prior-1||v.level!==e.level||v.scope!==e.scope)invalid('history revision mismatch');prior=v.revision;}return {entry:e,versions};
  }
  async mutate(request:StudioMutationRequestV3):Promise<StudioEntryV3>{
    const r=structuredClone(request);const result=await this.rpc('kessho_mutate_studio_entry_v3',{request:r});if(!object(result))invalid('missing mutation receipt');const e=entry(result.entry);
    if(result.operationId!==r.operationId||result.entryId!==r.entryId||e.entryId!==r.entryId||result.editToken!==e.editToken||result.versionId!==e.headVersionId||result.revision!==e.headRevision||(r.action==='trash'&&e.trashedAt===null)||(r.action==='restore'&&e.trashedAt!==null)||((r.action==='rename'||r.action==='restore')&&r.changes.name!==undefined&&e.name!==r.changes.name))invalid('mutation receipt mismatch');if(r.action==='metadata'||r.action==='rename'){for(const [k,v] of Object.entries(r.changes))if(k!=='name'&&!exactPresetValuesEqual(e.metadata[k],v))invalid('mutation metadata receipt mismatch');}return e;
  }
  private async snapshotNodes(snapshot:StudioLibrarySnapshotV3,c:{owner:string;generation:number}):Promise<StudioEncodedNode[]>{
    const groups=new Map<string,{entryId:string;versionId:string;hashes:string[]}>();
    for(const w of snapshot.witnesses){const k=w.entryId+':'+w.versionId;let g=groups.get(k);if(!g){g={entryId:w.entryId,versionId:w.versionId,hashes:[]};groups.set(k,g);}g.hashes.push(w.hash);}
    const nodes=new Map<string,StudioEncodedNode>();
    // Always use the snapshot's immutable witnesses: do not discover a
    // later current head or trust cached/private bytes outside this snapshot.
    for(const g of groups.values())for(let i=0;i<g.hashes.length;i+=100){const batch=g.hashes.slice(i,i+100);const rows=await this.rpc('kessho_get_studio_bodies_v3',{entry_id:g.entryId,version_id:g.versionId,hashes:batch},c);if(!Array.isArray(rows)||rows.length!==batch.length)invalid('incomplete snapshot body batch');
      for(const row of rows){if(!object(row)||!hash(row.hash)||typeof row.encoded!=='string'||!batch.includes(row.hash)||nodes.has(row.hash))invalid('unexpected snapshot body');nodes.set(row.hash,{hash:row.hash,encoded:row.encoded});}}
    this.assert(c);return [...nodes.values()].sort((a,b)=>a.hash<b.hash?-1:a.hash>b.hash?1:0);
  }
  async exportLibrary():Promise<StudioLibraryBackupV3>{
    const c=this.context();const snapshot=snapshotShape(await this.rpc('kessho_get_studio_library_snapshot_v3',{},c));
    const payload={format:'kessho-library-backup-v3' as const,snapshot,nodes:await this.snapshotNodes(snapshot,c)};
    const backup=await validateStudioLibraryBackup({...payload,fileHash:await hashExactPresetJson(payload)});this.assert(c);return backup;
  }
  async fullArchiveReady():Promise<boolean>{return (await this.rpc('kessho_studio_full_archive_ready_v3',{}))===true;}
  async exportFullLibrary():Promise<StudioFullLibraryBackupV3>{
    const c=this.context();const snapshot=fullSnapshotShape(await this.rpc('kessho_get_studio_full_library_snapshot_v3',{},c));
    const payload={format:'kessho-full-studio-library-backup-v1' as const,snapshot,nodes:await this.snapshotNodes(snapshot.graph,c)};
    const backup=await validateStudioFullLibraryBackup({...payload,fileHash:await hashExactPresetJson(payload)});this.assert(c);return backup;
  }
  async prepareFullImport(backup:unknown,nameOverrides:RestoreName[]=[],journeyNameOverrides:RestoreName[]=[],operationId=crypto.randomUUID()):Promise<StudioPreparedFullImportV3>{
    const c=this.context(),valid=await validateStudioFullLibraryBackup(backup);this.assert(c);
    const check=(names:RestoreName[],entries:{entryId:string}[])=>new Set(names.map(n=>n.entryId)).size===names.length&&names.every(n=>entries.some(e=>e.entryId===n.entryId)&&typeof n.name==='string'&&!!n.name.trim());
    if(!uuid(operationId)||!valid.snapshot.graph.entries.length&&!valid.snapshot.journeys.entries.length||!check(nameOverrides,valid.snapshot.graph.entries)||!check(journeyNameOverrides,valid.snapshot.journeys.entries))invalid('invalid explicit full archive restore intent');
    return freeze(structuredClone({request:{operationId,snapshot:valid.snapshot,nodes:valid.nodes,nameOverrides,journeyNameOverrides},...c}));
  }
  async commitFullImport(prepared:StudioPreparedFullImportV3):Promise<StudioFullImportReceiptV3>{
    this.assert(prepared);const r=prepared.request,response=await this.rpc('kessho_import_studio_full_library_v3',{request:r},prepared),g=r.snapshot.graph,j=r.snapshot.journeys;
    if(!object(response)||response.operationId!==r.operationId||!object(response.graph)||response.graph.entryCount!==g.entries.length||response.graph.versionCount!==g.versions.length||response.graph.definitionCount!==r.nodes.length||(g.entries.length?!uuid(response.graph.operationId):response.graph.operationId!==null)||response.journeyEntryCount!==j.entries.length||response.journeyVersionCount!==j.versions.length||response.journeyDocumentCount!==j.documents.length)invalid('full restore receipt count mismatch');
    validateRestoreMap(response.graph.entryMap,g.entries.map(e=>e.entryId),'originalEntryId','entryId');validateRestoreMap(response.graph.versionMap,g.versions.map(v=>v.versionId),'originalVersionId','versionId');
    validateRestoreMap(response.journeyEntryMap,j.entries.map(e=>e.entryId),'originalEntryId','entryId');validateRestoreMap(response.journeyVersionMap,j.versions.map(v=>v.versionId),'originalVersionId','versionId');
    for(const n of r.nodes)this.remember(n,prepared);return response as unknown as StudioFullImportReceiptV3;
  }
  async fullStorageStats():Promise<{bytes:number;count:number}>{
    const r=await this.rpc('kessho_get_studio_full_storage_stats_v3',{});const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
    if(!object(r)||!count(r.bytes)||!count(r.count)||!count(r.graphBytes)||!count(r.graphCount)||!count(r.journeyBytes)||!count(r.journeyCount)||r.bytes!==r.graphBytes+r.journeyBytes||r.count!==r.graphCount+r.journeyCount)invalid('full storage stats unavailable');return {bytes:r.bytes,count:r.count};
  }
  async prepareImport(backup:unknown,nameOverrides:{entryId:string;name:string}[]=[],operationId=crypto.randomUUID()):Promise<StudioPreparedImportV3>{
    const c=this.context();const validated=await validateStudioLibraryBackup(backup);this.assert(c);
    if(!validated.snapshot.entries.length)invalid('empty library backup has no entries to restore');
    if(!uuid(operationId)||new Set(nameOverrides.map(o=>o.entryId)).size!==nameOverrides.length||nameOverrides.some(o=>!validated.snapshot.entries.some(e=>e.entryId===o.entryId)||typeof o.name!=='string'||!o.name.trim()))invalid('invalid explicit restore name overrides');
    return freeze(structuredClone({request:{operationId,snapshot:validated.snapshot,nodes:validated.nodes,nameOverrides},...c}));
  }
  async commitImport(prepared:StudioPreparedImportV3):Promise<StudioImportReceiptV3>{
    this.assert(prepared);const r=prepared.request;const response=await this.rpc('kessho_import_studio_library_v3',{request:r},prepared);
    if(!object(response)||response.operationId!==r.operationId||response.entryCount!==r.snapshot.entries.length||response.versionCount!==r.snapshot.versions.length||response.definitionCount!==r.nodes.length||!Array.isArray(response.entryMap)||!Array.isArray(response.versionMap))invalid('restore receipt count mismatch');
    const validateMap=(rows:unknown[],source:string[],oldKey:string,newKey:string)=>{const src=new Set<string>(),dst=new Set<string>();for(const m of rows){if(!object(m)||!uuid(m[oldKey])||!uuid(m[newKey])||!source.includes(m[oldKey] as string)||src.has(m[oldKey] as string)||dst.has(m[newKey] as string)||m[oldKey]===m[newKey])invalid('restore receipt identity map mismatch');src.add(m[oldKey] as string);dst.add(m[newKey] as string);}if(src.size!==source.length)invalid('restore receipt incomplete');};
    validateMap(response.entryMap,r.snapshot.entries.map(e=>e.entryId),'originalEntryId','entryId');validateMap(response.versionMap,r.snapshot.versions.map(v=>v.versionId),'originalVersionId','versionId');
    for(const n of r.nodes)this.remember(n,prepared);return response as unknown as StudioImportReceiptV3;
  }

  async lookup(level:StudioGraphIdentity['level'],scope:string,name:string):Promise<StudioEntryV3|null>{
    const result=await this.rpc('kessho_lookup_studio_entry_v3',{filter_level:level,filter_scope:scope,filter_name:name});if(result===null)return null;const e=entry(result);
    if(e.level!==level||e.scope!==scope||e.name.trim().toLowerCase()!==name.trim().toLowerCase()||e.trashedAt!==null)invalid('lookup identity mismatch');return e;
  }
  async storageStats():Promise<{bytes:number;count:number}>{const result=await this.rpc('kessho_get_studio_storage_stats_v3',{});if(!object(result)||typeof result.bytes!=='number'||!Number.isSafeInteger(result.bytes)||result.bytes<0||typeof result.count!=='number'||!Number.isSafeInteger(result.count)||result.count<0)invalid('storage stats unavailable');return {bytes:result.bytes,count:result.count};}
  async usage(entryId:string,after:string|null=null,limit=100):Promise<{entryId:string;versionId:string;revision:number;name:string;isHead:boolean;trashedAt:string|null}[]>{
    const result=await this.rpc('kessho_get_studio_entry_usage_v3',{entry_id:entryId,after_version_id:after,limit_count:limit});if(!Array.isArray(result)||result.length>limit)invalid('invalid usage page');let cursor=after??'';
    for(const v of result){if(!object(v)||!uuid(v.entryId)||!uuid(v.versionId)||v.versionId<=cursor||!integer(v.revision)||typeof v.name!=='string'||typeof v.isHead!=='boolean'||(v.trashedAt!==null&&typeof v.trashedAt!=='string'))invalid('invalid usage row');cursor=v.versionId;}
    return result as {entryId:string;versionId:string;revision:number;name:string;isHead:boolean;trashedAt:string|null}[];
  }

  async migrationReady():Promise<boolean>{return (await this.rpc('kessho_studio_migration_ready_v3',{}))===true;}
  async legacyMapping(id:string):Promise<StudioLegacyMappingV3|null>{if(!uuid(id))invalid('invalid legacy stable ID');const row=await this.rpc('kessho_get_studio_legacy_mapping_v3',{legacy_entry_id:id});if(row===null)return null;const result=legacyMapping(row);if(result.legacyEntryId!==id)invalid('legacy mapping identity mismatch');return result;}
  async listLegacyMappings(after:string|null=null,limit=100):Promise<{legacyEntryId:string;v3EntryId:string}[]>{const result=await this.rpc('kessho_list_studio_legacy_mappings_v3',{after_legacy_entry_id:after,limit_count:limit});if(!Array.isArray(result)||result.length>limit)invalid('invalid legacy mapping page');let cursor=after??'';for(const m of result){if(!object(m)||!uuid(m.legacyEntryId)||!uuid(m.v3EntryId)||m.legacyEntryId<=cursor)invalid('invalid legacy map cursor');cursor=m.legacyEntryId;}return result as {legacyEntryId:string;v3EntryId:string}[];}

}
