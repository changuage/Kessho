/** The V2 detail RPC provides current target rows, not their complete
 * historical revision closure. Explicitly refuse unverifiable historical
 * reads instead of pretending the current child is the original sound. */
import {getPresetChildSpecs,type PresetV2Row,type PresetVersionV2Row,type PresetVersionRefV2Row,type PresetVersionContentRefV2Row} from './presetStorageV2';
import {isRoutingMuteGroupSceneRefSlotName,routingMuteGroupLegacySceneRefSlot,routingMuteGroupSceneRefSlot} from './routingMuteGroupPresetStorage';
import {canonicalizePresetScope} from './presetScopeAliases';
export interface LegacyHistoricalReadInput {
  preset:PresetV2Row;versions:PresetVersionV2Row[];refs:PresetVersionRefV2Row[];targetPresets:PresetV2Row[];contentRefs?:PresetVersionContentRefV2Row[];
}
export function findUnavailableLegacyReferenceSlots(bundle:LegacyHistoricalReadInput,targetVersionNo:number):string[]{
  const parent=bundle.preset;
  // Old Journey live references remain deliberately live. They are resolved
  // once at a session boundary, never reclassified as pinned music.
  if(parent.type==='journey')return [];
  const selected=bundle.versions.find(v=>v.version_no===targetVersionNo);if(!selected)return ['selected historical version'];
  const slots=new Set<string>(),targets=new Map(bundle.targetPresets.map(p=>[p.id,p]));
  const mergeable=new Set(getPresetChildSpecs(parent.type,canonicalizePresetScope(parent.scope)??undefined).map(s=>s.slot));
  const inspect=(v:PresetVersionV2Row)=>{
    const historical=v.version_no!==parent.latest_version_no;
    for(const ref of bundle.refs.filter(r=>r.version_id===v.id)){
      const routing=isRoutingMuteGroupSceneRefSlotName(ref.ref_slot);
      if(routing&&Array.from({length:8},(_,i)=>i).some(i=>ref.ref_slot===routingMuteGroupLegacySceneRefSlot(i)&&bundle.contentRefs?.some(r=>r.version_id===v.id&&r.ref_slot===routingMuteGroupSceneRefSlot(i))))continue;
      if(!routing&&!mergeable.has(ref.ref_slot))continue;
      // A genuine stored resolved body supplies the ordinary sound, but it
      // does not prove a separate legacy routing-scene payload.
      if(v.resolved_hash&&!routing)continue;
      const target=targets.get(ref.target_preset_id);
      const live=ref.follow_latest||ref.target_version_no===null;
      const exactCurrent=!live&&!!target&&ref.target_version_no===target.latest_version_no;
      if(historical&&live||!live&&!exactCurrent||!ref.follow_latest&&ref.target_version_no===null)slots.add(ref.ref_slot);
    }
  };
  let v:PresetVersionV2Row|undefined=selected;const visited=new Set<string>();
  while(v){if(visited.has(v.id)){slots.add('legacy patch lineage');break;}visited.add(v.id);inspect(v);
    if(v.resolved_hash||v.storage_mode!=='patch'||!v.patch_from_prev_hash)break;
    const prev=bundle.versions.find(p=>p.id===v!.parent_version_id);
    if(!prev||prev.version_no!==v.version_no-1){slots.add('legacy patch lineage');break;}v=prev;
  }
  return [...slots].sort();
}
