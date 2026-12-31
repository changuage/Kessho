import type { JourneyConfig,JourneyNode } from '../audio/journeyTypes';
import type { SavedPreset } from '../ui/state';
import { getPresetStore, LocalStoragePresetStore, PresetDataIntegrityError,type IPresetStore } from './PresetStore';
import {encodeStudioJourney,freezeResolvedJourneyBindings,decodeStudioJourney} from './studioJourneyV3';
import {exactPresetValuesEqual} from './presetExactEncoding';
import { statePresetEntryToSavedPreset } from './statePresetRuntime';
import { loadPresetsFromFolder } from './bundledPresetLoader';
export interface JourneySceneSnapshot<T> {nodes:ReadonlyMap<string,T>;isCurrent:()=>boolean}
/** Resolve every filled node exactly once at session preparation. Playback
 * transitions consume this frozen data, never a later current-head lookup. */
export async function collectJourneySceneSnapshot<T>(config:JourneyConfig,resolve:(node:JourneyNode)=>Promise<T|null>,isCurrent:()=>boolean=()=>true):Promise<JourneySceneSnapshot<T>> {
  const active=config.nodes.filter(n=>n.position!=='center'&&n.presetId&&n.presetId!=='__CENTER__');
  if(!active.length)throw new PresetDataIntegrityError(['Journey has no filled scene']);
  const byRequest=new Map<string,Promise<T|null>>(),nodes=new Map<string,T>();
  for(const node of active){if(!isCurrent())throw new PresetDataIntegrityError(['Journey session changed']);
    const binding=node.sceneBinding;const key=binding?JSON.stringify([binding.entryId,binding.mode,binding.versionId]):JSON.stringify([node.presetId]);
    let pending=byRequest.get(key);if(!pending){pending=resolve(node);byRequest.set(key,pending);}const preset=await pending;
    if(!isCurrent())throw new PresetDataIntegrityError(['Journey session changed']);
    if(!preset)throw new PresetDataIntegrityError([`Journey scene unavailable: ${node.presetName}`]);
    // Distinct node copies avoid any UI editing one endpoint aliasing another.
    nodes.set(node.id,structuredClone(preset));
  }
  return {nodes,isCurrent};
}
export async function prepareJourneySceneSnapshot(config:JourneyConfig,resolveLegacyName:(name:string)=>Promise<SavedPreset|null>,store:IPresetStore=getPresetStore(),loadLocalBundles:()=>Promise<readonly SavedPreset[]>=loadPresetsFromFolder):Promise<JourneySceneSnapshot<SavedPreset>> {
  const isCurrent=()=>getPresetStore()===store;
  // The actual device library loads bundled scenes directly from shipped files,
  // not through localStorage. Resolve their stable identity exactly once per
  // session; a missing cloud/private ID must never fall back to local stock.
  let localBundles:Promise<readonly SavedPreset[]>|undefined;
  // Saved, unedited Journey: server resolves every follow-latest target in
  // one statement snapshot. Dirty editor drafts remain explicit draft refs.
  let exactBySlot:Map<string,{entryId:string;versionId:string;rootHash:string}>|null=null;
  if(config.studioJourneyRef&&store.resolveStudioJourneySession){
    const {document}=await encodeStudioJourney(config),ref=config.studioJourneyRef;
    const saved=await store.resolveStudioJourneySession(ref.entryId,ref.versionId);if(!isCurrent())throw new PresetDataIntegrityError(['Journey session changed']);
    const intent=config.nodes.filter(n=>n.sceneBinding).map(n=>({slot:`node:${n.position}`,entryId:n.sceneBinding!.entryId,mode:n.sceneBinding!.mode,versionId:n.sceneBinding!.versionId})).sort((a,b)=>a.slot.localeCompare(b.slot));
    if(saved.document.hash===document.hash&&exactPresetValuesEqual(intent,[...saved.bindings].sort((a,b)=>a.slot.localeCompare(b.slot)))){
      freezeResolvedJourneyBindings(await decodeStudioJourney(saved.document),saved.bindings,saved.resolvedBindings);
      exactBySlot=new Map(saved.resolvedBindings.map(b=>[b.slot,{entryId:b.entryId,versionId:b.versionId,rootHash:b.rootHash}]));
    }
  }
  return collectJourneySceneSnapshot(config,async node=>{
    const resolved=exactBySlot?.get(`node:${node.position}`);
    if(exactBySlot&&!resolved)throw new PresetDataIntegrityError(['Required exact Journey scene binding missing']);
    if(resolved){if(!store.loadStudioSceneVersion)throw new PresetDataIntegrityError(['Exact scene backend unavailable']);const entry=await store.loadStudioSceneVersion(resolved.entryId,resolved.versionId);if(!entry)throw new PresetDataIntegrityError(['Exact resolved scene unavailable']);const v3=(entry as typeof entry&{studioGraphV3?:{rootHash?:string}}).studioGraphV3;
      if(v3?.rootHash!==resolved.rootHash)throw new PresetDataIntegrityError(['Resolved scene definition hash mismatch']);const preset=statePresetEntryToSavedPreset(entry);if(preset?.studioVersionId!==resolved.versionId)throw new PresetDataIntegrityError(['Resolved scene version mismatch']);return preset;}

    const binding=node.sceneBinding;
    if(binding){if(!store.loadStudioSceneVersion)throw new PresetDataIntegrityError(['Exact private scene backend unavailable']);
      const entry=await store.loadStudioSceneVersion(binding.entryId,binding.mode==='pinned'?binding.versionId:null);
      if(!entry)return null;const preset=statePresetEntryToSavedPreset(entry);if(binding.mode==='pinned'&&binding.versionId&&preset?.studioVersionId!==binding.versionId)throw new PresetDataIntegrityError(['Pinned Journey scene revision mismatch']);return preset;}
    // A legacy configuration with a stable saved ID never falls back to
    // another preset sharing the name. Historical name-only Journey entries
    // retain their intentional live selection, resolved at this session only.
    if(node.presetId!==node.presetName){
      const entry=await store.loadById(node.presetId);
      if(entry)return statePresetEntryToSavedPreset(entry);
      if(!(store instanceof LocalStoragePresetStore)||node.presetId.startsWith('studio-v3:'))return null;
      const matches=(await (localBundles??=loadLocalBundles())).filter(p=>p.id===node.presetId);
      return matches.length===1&&matches[0]?.source==='bundled'&&!matches[0].deferred?matches[0]:null;
    }
    const fresh=await store.load('state',node.presetName,'global');
    return fresh?statePresetEntryToSavedPreset(fresh):resolveLegacyName(node.presetName);
  },isCurrent);
}
