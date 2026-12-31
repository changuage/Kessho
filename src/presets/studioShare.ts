/** A share file is one independent playable authored revision. It is not a
 * library backup and carries no mutable named source/owner identities. */
import type {PresetEntry,PresetVersion} from './types';
import {getVersionData,applyCascade} from './codec';
import {decodeCurrentPresetEntry} from './currentPresetSchema';
import {getPresetChildSpecs} from './presetStorageV2';
import {DEFAULT_STATE} from '../ui/state';
import {PresetDataIntegrityError} from './PresetStore';
import {encodeExactPresetJson,hashExactPresetJson} from './presetExactEncoding';
const object=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(o:object,k:string)=>Object.prototype.hasOwnProperty.call(o,k);
function held(s:string):never {throw new PresetDataIntegrityError([s]);}
function clean(x:unknown):unknown {
  if(Array.isArray(x))return x.map(v=>clean(v));
  if(object(x))return Object.fromEntries(Object.entries(x).filter(([,v])=>v!==undefined).map(([k,v])=>[k,clean(v)]));
  return x;
}
export interface StudioShareFile {kesshoPreset:true;formatVersion:3;format:'kessho-studio-share-v1';encoded:string;hash:string}
export function independentStudioShareCopy(entry:PresetEntry,name=entry.name):PresetEntry{
  if(entry.type==='journey')held('A Journey needs its exact scene graph. Use a full Private Studio backup, not a single sound share file.');
  if(entry.recoveryWarnings?.length)held('An incomplete recovery preview cannot become a playable share copy.');
  const selected=entry.versions.find(v=>v.v===entry.currentVersion),data=selected&&getVersionData(entry,selected.v);if(!selected||!data)held('Selected authored revision is unavailable.');
  if(selected.refs&&Object.keys(selected.refs).length){
    // Historical files can retain named references whose current database
    // target now has different sound. Never resolve a reference by name.
    // Only detach a reference whose complete authored data is in THIS file.
    const scope=entry.scope??entry.engine??entry.source,specs=getPresetChildSpecs(entry.type,scope);
    const level=entry.type==='state'?4:entry.type==='source'?3:entry.type==='kit'?2:1;
    const materialized=applyCascade(DEFAULT_STATE,data,level,scope);
    for(const slot of Object.keys(selected.refs)){
      const spec=specs.find(c=>c.slot===slot);if(!spec)held('Archived source slot is not independently resolved: '+slot);
      const required=Object.entries(spec.extract(materialized,selected)).filter(([,v])=>v!==undefined).map(([k])=>k);
      if(!required.length||required.some(k=>!own(data,k)))held('Archived source snapshot is incomplete: '+slot+'. Original file is unchanged.');
    }
  }
  const {id:_versionId,v:_revision,_isDelta:_delta,refs:_refs,data:_oldData,...metadata}=selected;void _versionId;void _revision;void _delta;void _refs;void _oldData;
  const version={...metadata,v:1,data:structuredClone(data),_isDelta:false} as PresetVersion;
  // No backend owner/remote IDs, listing edit token, hidden source identity,
  // or alternate source-version pointers leave this share envelope.
  const result={type:entry.type,scope:entry.scope,engine:entry.engine,source:entry.source,name:name.trim(),author:'user',library:'user',visibility:'private',creator:entry.creator,description:entry.description,tags:entry.tags,createdAt:entry.createdAt,updatedAt:entry.updatedAt,currentVersion:1,versions:[version]};
  return decodeCurrentPresetEntry(clean(result));
}
export async function makeStudioShareFile(entry:PresetEntry):Promise<StudioShareFile>{
  const copy=independentStudioShareCopy(entry);
  return {kesshoPreset:true,formatVersion:3,format:'kessho-studio-share-v1',encoded:encodeExactPresetJson(copy),hash:await hashExactPresetJson(copy)};
}
export async function readStudioShareFile(value:unknown):Promise<PresetEntry>{
  if(!object(value)||value.kesshoPreset!==true||value.formatVersion!==3||value.format!=='kessho-studio-share-v1'||typeof value.encoded!=='string'||typeof value.hash!=='string')held('Invalid independent Studio share envelope.');
  let raw:unknown;try{raw=JSON.parse(value.encoded);}catch{held('Invalid exact Studio share body.');}
  if(encodeExactPresetJson(raw)!==value.encoded||await hashExactPresetJson(raw)!==value.hash)held('Studio share body hash mismatch.');
  const entry=decodeCurrentPresetEntry(raw);
  if(entry.id||entry.remoteId||entry.updatedAtRevision||entry.versions.length!==1||entry.currentVersion!==1||entry.versions[0]!.refs||entry.versions[0]!.id||entry.visibility!=='private'||entry.author!=='user')held('Share file must be a single detached private copy.');
  return independentStudioShareCopy(entry);
}
