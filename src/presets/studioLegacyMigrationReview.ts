/** Read-only classification of exact retained V2 rows. Never reconstruct an
 * unknown historical target from its latest mutable listing. This is a gate
 * for migration staging, not authorization to change the original database. */
import type { PresetV2Row,PresetVersionV2Row,PresetVersionRefV2Row,PresetVersionContentRefV2Row } from './presetStorageV2';
import { hashCanonicalContent } from './contentCanonicalization';
import { hashExactPresetJson } from './presetExactEncoding';
export interface LegacyPresetSnapshot {
  presets:PresetV2Row[];versions:PresetVersionV2Row[];refs:PresetVersionRefV2Row[];
  contentRefs:PresetVersionContentRefV2Row[];payloads:{hash:string;payload:unknown;payload_kind:string}[];
}
export type LegacyVersionClassification='exact-pinned-graph'|'current-follow-latest-at-snapshot'|'materialized-sound-unresolved-provenance'|'ambiguous-historical-reference'|'missing-required-data';
export interface LegacyVersionReview {
  entryId:string;versionId:string;revision:number;ownerKey:string;classification:LegacyVersionClassification;
  reasons:string[];originalRowHash:string;requiredHashes:string[];resolvedTargets:{slot:string;entryId:string;versionId:string;mode:'exact'|'observed-current'}[];
  eligibleForAutomaticPrivateMigration:boolean;
}
export interface LegacyMigrationReview {snapshotHash:string;counts:{presets:number;versions:number;refs:number;contentRefs:number;payloads:number};versions:LegacyVersionReview[]}
const hex=/^[0-9a-f]{64}$/;
function uniqueMap<T>(rows:T[],key:(r:T)=>string):Map<string,T>{const map=new Map<string,T>();for(const row of rows){const id=key(row);if(!id||map.has(id))throw new Error('Duplicate or missing legacy row identity');map.set(id,row);}return map;}
export async function reviewLegacyPresetSnapshot(snapshot:LegacyPresetSnapshot):Promise<LegacyMigrationReview>{
  const entries=uniqueMap(snapshot.presets,r=>r.id),versions=uniqueMap(snapshot.versions,r=>r.id),payloads=uniqueMap(snapshot.payloads,r=>r.hash);
  const rv=uniqueMap(snapshot.versions,r=>`${r.preset_id}:${r.version_no}`);
  uniqueMap(snapshot.refs,r=>`${r.version_id}:${r.ref_slot}`);uniqueMap(snapshot.contentRefs,r=>`${r.version_id}:${r.ref_slot}`);
  const badPayloads=new Set<string>();for(const p of payloads.values())if(!hex.test(p.hash)||await hashCanonicalContent(p.payload)!==p.hash)badPayloads.add(p.hash);
  const refsByVersion=new Map<string,PresetVersionRefV2Row[]>(),contentByVersion=new Map<string,PresetVersionContentRefV2Row[]>();
  for(const ref of snapshot.refs){if(!versions.has(ref.version_id))throw new Error('Orphan legacy named-reference record');const rr=refsByVersion.get(ref.version_id)??[];rr.push(ref);refsByVersion.set(ref.version_id,rr);}
  for(const ref of snapshot.contentRefs){if(!versions.has(ref.version_id))throw new Error('Orphan legacy content-reference record');const rr=contentByVersion.get(ref.version_id)??[];rr.push(ref);contentByVersion.set(ref.version_id,rr);}
  type Walk={missing:string[];ambiguous:string[];current:string[];required:Set<string>;targets:LegacyVersionReview['resolvedTargets']};
  const walk=(version:PresetVersionV2Row,stack:Set<string>,rootHistorical:boolean):Walk=>{
    const out:Walk={missing:[],ambiguous:[],current:[],required:new Set(),targets:[]};
    const parent=entries.get(version.preset_id);if(!parent){out.missing.push('missing parent listing');return out;}
    if(stack.has(version.id)){out.missing.push('cycle in retained graph');return out;}const next=new Set([...stack,version.id]);
    const need=(hash:string|null,slot:string)=>{if(!hash)return;out.required.add(hash);if(!payloads.has(hash)||badPayloads.has(hash))out.missing.push(`unavailable or invalid ${slot} payload`);};
    const merge=(child:Walk,slot:string)=>{out.missing.push(...child.missing.map(x=>slot+': '+x));out.ambiguous.push(...child.ambiguous.map(x=>slot+': '+x));out.current.push(...child.current.map(x=>slot+': '+x));for(const h of child.required)out.required.add(h);};
    need(version.resolved_hash,'resolved');need(version.override_hash,'override');need(version.metadata_hash,'metadata');need(version.patch_from_prev_hash,'patch');
    const content=contentByVersion.get(version.id)??[];for(const ref of content)need(ref.content_hash,`content ${ref.ref_slot}`);
    // Never silently substitute a later parent/child. Patch-only history must
    // have a genuine immutable earlier base in the same listing.
    if(!version.resolved_hash&&version.storage_mode==='patch'){
      const p=version.parent_version_id?versions.get(version.parent_version_id):undefined;
      if(!p||p.preset_id!==version.preset_id||p.version_no>=version.version_no||!version.patch_from_prev_hash)out.missing.push('missing exact patch ancestor');else merge(walk(p,next,rootHistorical),'patch ancestor');
    }
    const refs=refsByVersion.get(version.id)??[];
    if(!version.resolved_hash&&!version.override_hash&&!version.patch_from_prev_hash&&!refs.length&&!content.length)out.missing.push('no retained authored sound body');
    for(const ref of refs){need(ref.override_hash,`named override ${ref.ref_slot}`);const target=entries.get(ref.target_preset_id);if(!target){out.missing.push(`missing named target ${ref.ref_slot}`);continue;}
      if(!ref.follow_latest&&ref.target_version_no!==null){const v=rv.get(`${target.id}:${ref.target_version_no}`);if(!v){out.missing.push(`missing exact child revision ${ref.ref_slot}`);continue;}out.targets.push({slot:ref.ref_slot,entryId:target.id,versionId:v.id,mode:'exact'});merge(walk(v,next,rootHistorical||v.id!==target.latest_version_id),ref.ref_slot);continue;}
      if(rootHistorical||version.id!==parent.latest_version_id){out.ambiguous.push(`historical live reference ${ref.ref_slot} has no authored target revision`);continue;}
      // Current V2 playback deliberately follows latest. Snapshot the actually
      // observed target ID and classify as current-only evidence, never
      // retroactively label it the historical authored target.
      const v=target.latest_version_id?versions.get(target.latest_version_id):undefined;
      if(!v||v.preset_id!==target.id||v.version_no!==target.latest_version_no){out.missing.push(`current named target missing ${ref.ref_slot}`);continue;}
      out.current.push(`current live reference ${ref.ref_slot} observed at snapshot`);out.targets.push({slot:ref.ref_slot,entryId:target.id,versionId:v.id,mode:'observed-current'});merge(walk(v,next,false),ref.ref_slot);
    }
    return out;
  };
  const result:LegacyVersionReview[]=[];
  for(const row of snapshot.versions){const parent=entries.get(row.preset_id);if(!parent)throw new Error('Orphan legacy version record');const history=row.id!==parent.latest_version_id;const found=walk(row,new Set(),history);
    const classification:LegacyVersionClassification=found.missing.length?'missing-required-data':found.ambiguous.length?(row.resolved_hash&&!badPayloads.has(row.resolved_hash)&&payloads.has(row.resolved_hash)?'materialized-sound-unresolved-provenance':'ambiguous-historical-reference'):found.current.length?'current-follow-latest-at-snapshot':'exact-pinned-graph';
    const reasons=[...found.missing,...found.ambiguous,...found.current];
    const owned=parent.visibility==='private'&&parent.owner_user_id!==null&&parent.owner_key===`user:${parent.owner_user_id}`;
    // This structural result is necessary but never sufficient: app/native
    // exact parity, complete retained version maps and an independent restore
    // proof are separate mandatory gates. No public catalog owner guessing.
    result.push({entryId:parent.id,versionId:row.id,revision:row.version_no,ownerKey:parent.owner_key,classification,reasons,requiredHashes:[...found.required].sort(),resolvedTargets:found.targets,originalRowHash:await hashExactPresetJson({entry:parent,version:row,refs:refsByVersion.get(row.id)??[],contentRefs:contentByVersion.get(row.id)??[]}),eligibleForAutomaticPrivateMigration:owned&&classification==='exact-pinned-graph'});
  }
  return {snapshotHash:await hashExactPresetJson(snapshot),counts:{presets:entries.size,versions:versions.size,refs:snapshot.refs.length,contentRefs:snapshot.contentRefs.length,payloads:payloads.size},versions:result};
}
