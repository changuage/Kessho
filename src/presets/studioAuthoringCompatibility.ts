/** Studio authoring is separate from historical recall, archive restoration,
 * and runtime compatibility. Never mutate the live or stored Original sound. */
import { validCharacter, validForm } from '../audio/coreProductCreativeFx';
import { readDelay } from '../audio/delayStudio.js';
import { materializeLegacyFxPower, normalizeFxRoutingGraphState } from '../audio/fxRoutingGraph';
import { DEFAULT_STATE } from '../ui/state';
import { PARAM_REGISTRY,parameterBehaviorScope } from './ParamRegistry';
import type { RoutingMuteGroupSourceId } from '../ui/routing/routingMuteGroups';
import type { SliderState } from '../ui/state';
import { canonicalizePresetScope } from './presetScopeAliases';
import type { PresetLevel, PresetVersionMetadata } from './types';

export const studioAuthoringEnabled = import.meta.env?.VITE_KESSHO_CREATIVE_FX_PREVIEW === 'true';
export const studioAuthoringFx = ['granular','reverb','delay','degrade'] as const;
export type StudioAuthoringFx = typeof studioAuthoringFx[number];
const labels: Record<StudioAuthoringFx,string> = {
  granular:'Granular (Form)', reverb:'Reverb (Character)', delay:'Delay A/B (Studio)', degrade:'Texture (Drift / Erosion)',
};
const modernTexture = new Set(['uncolored','reel','cassette','vhs','copies','digital']);
const powerKeys: Record<StudioAuthoringFx,readonly string[]> = {
  granular:['granularEnabled'], reverb:['reverbEnabled'], delay:['delayAEnabled','granularDelayEnabled'],
  degrade:['degradeEnabled','driftEnabled','erosionEnabled'],
};
// Only renderer-owned intrinsic scopes are omitted. ReverbKit/Spectral Freeze,
// the shared rack, source sends, mix and arrangement remain independently saved.
const intrinsicScopes: Record<StudioAuthoringFx,readonly string[]> = {
  granular:['granular','granularKit','granularVoice1','granularVoice2','granularVoice3','granularVoice4','granularLegacy','legacyGranular'],
  reverb:['reverb','reverbEngine'],
  delay:['delay','delayKit','leadDelay','echoLine','clockedSpace'],
  degrade:['degrade','degradeDrift','degradeErosion'],
};
const muteTargets:Record<StudioAuthoringFx,readonly RoutingMuteGroupSourceId[]>={granular:['granular'],reverb:['reverb'],delay:['delayAOut','delayBOut'],degrade:['degrade']};
const legacyGranularChildren = new Set(intrinsicScopes.granular.filter(s=>s!=='granular'));
// Historical source cascades copied global Delay A audition controls into
// Synth/Drums. Studio Delay A/B has an independent authoring owner; save
// source sounds without those controls (even while Original playback runs).
const delayTimingExtras=new Set(['drumDelayNoteL','drumDelayNoteR']);
function standaloneSource(type:PresetLevel,scope:string|undefined):boolean {
  const canonical=canonicalizePresetScope(scope)??scope;
  return type==='source'&&(canonical==='synth'||canonical==='drums');
}
function standaloneDelayKey(key:string,behavior=false):boolean {
  const owner=behavior?parameterBehaviorScope(key):PARAM_REGISTRY[key]?.scope;
  return delayTimingExtras.has(key)||owner==='leadDelay';
}

type RendererStatus = 'studio'|'legacy'|'invalid';
const absent = (v:unknown)=>v==null;
function rendererStatus(fx:StudioAuthoringFx,state:Record<string,unknown>):RendererStatus {
  switch(fx){
    case 'granular': return validForm(state.granularFormV1)?'studio':absent(state.granularFormV1)?'legacy':'invalid';
    case 'reverb': return validCharacter(state.reverbCharacterV1)?'studio':absent(state.reverbCharacterV1)?'legacy':'invalid';
    case 'delay': return readDelay(state.delayStudioV1)?'studio':absent(state.delayStudioV1)?'legacy':'invalid';
    case 'degrade': return modernTexture.has(String(state.textureModel))?'studio':absent(state.textureModel)||state.textureModel==='legacy'?'legacy':'invalid';
  }
}
function scenePower(data:Record<string,unknown>):Record<string,unknown> {
  const state={...data}; materializeLegacyFxPower(state); return state;
}
function powered(fx:StudioAuthoringFx,state:Record<string,unknown>):boolean {
  const defaults=DEFAULT_STATE as unknown as Record<string,unknown>;
  return powerKeys[fx].some(k=>(typeof state[k]==='boolean'?state[k]:defaults[k])===true);
}
function componentFx(type:PresetLevel,scope:string|undefined):StudioAuthoringFx|undefined {
  if(type==='state'||type==='journey'||!scope)return undefined;
  const s=canonicalizePresetScope(scope)??scope;
  if(s==='reverbKit')return 'reverb';
  return studioAuthoringFx.find(fx=>intrinsicScopes[fx].includes(s));
}
/** UI preflight uses full live state. Extracted component data can carry only
 * its own marker; subordinate shared controls require verified live context. */
export function studioAuthoringIssues(type:PresetLevel,scope:string|undefined,data:Record<string,unknown>):string[] {
  if(type==='state'){
    const state=scenePower(data);
    return studioAuthoringFx.filter(fx=>rendererStatus(fx,state)==='invalid'||rendererStatus(fx,state)==='legacy'&&powered(fx,state)).map(fx=>labels[fx]);
  }
  const fx=componentFx(type,scope);if(!fx)return [];
  const s=canonicalizePresetScope(scope)??scope;
  // Old granular voice/kit records are not a Studio Form sound. Form is L3.
  if(fx==='granular'&&s&&legacyGranularChildren.has(s))return [labels[fx]];
  return rendererStatus(fx,data)==='studio'?[]:[labels[fx]];
}
export function studioAuthoringNotice(issues:readonly string[]):string {
  return 'Cannot save Original FX settings: '+issues.join(', ')+'. Set up the Studio version. For a full scene, you can instead turn off Original FX; invalid Studio settings must be replaced. Your draft and original preset are unchanged.';
}
export class StudioAuthoringCompatibilityError extends Error {
  readonly code='STUDIO_AUTHORING_COMPATIBILITY';
  constructor(readonly issues:readonly string[]){super(studioAuthoringNotice(issues));this.name='StudioAuthoringCompatibilityError';}
}
export function assertStudioAuthoringCompatible(type:PresetLevel,scope:string|undefined,data:Record<string,unknown>):void {
  const issues=studioAuthoringIssues(type,scope,data);if(issues.length)throw new StudioAuthoringCompatibilityError(issues);
}
export function omittedStudioAuthoringFx(type:PresetLevel,scope:string|undefined,data:Record<string,unknown>):StudioAuthoringFx[] {
  if(standaloneSource(type,scope))return Object.keys(data).some(key=>standaloneDelayKey(key))?['delay']:[];
  if(type!=='state')return [];
  const state=scenePower(data);
  return studioAuthoringFx.filter(fx=>rendererStatus(fx,state)==='legacy'&&!powered(fx,state));
}
export function studioAuthoringOmissions(type:PresetLevel,scope:string|undefined,data:Record<string,unknown>):string[] {
  return omittedStudioAuthoringFx(type,scope,data).map(fx=>labels[fx]);
}
function ownedByOmissions(key:string,omitted:readonly StudioAuthoringFx[],behavior=false):boolean {
  const owner=behavior?parameterBehaviorScope(key):PARAM_REGISTRY[key]?.scope;
  return (omitted.includes('delay')&&delayTimingExtras.has(key))||!!owner&&omitted.some(fx=>intrinsicScopes[fx].includes(owner));
}
/** Existing named lineage for omitted renderer branches must not resurrect
 * legacy settings. The independent Spectral Freeze descendant is retained. */
export function studioAuthoringOmitsBinding(path:readonly string[],omitted:readonly StudioAuthoringFx[]):boolean {
  if(path.length===0)return false;
  if(omitted.includes('delay')&&(path[0]==='leadDelay'||((path[0]==='synth'||path[0]==='drums')&&path[1]==='leadDelay')))return true;
  if(omitted.includes('reverb')&&path[0]==='reverb')return !(path[1]==='reverbKit'&&path[2]==='spectralFreeze');
  return omitted.some(fx=>fx!=='reverb'&&path[0]===fx);
}
export function projectStudioAuthoringData(type:PresetLevel,scope:string|undefined,data:Record<string,unknown>,context?:Record<string,unknown>):{data:Record<string,unknown>;omitted:StudioAuthoringFx[]} {
  // The actual persisted renderer value, where owned, is authoritative. A
  // lower-level shared scalar control may instead need its UI renderer context.
  const fx=componentFx(type,scope),s=canonicalizePresetScope(scope)??scope;
  const ownsMarker=type==='state'||(fx==='granular'&&s==='granular')||(fx==='reverb'&&(s==='reverb'||s==='reverbEngine'))||(fx==='delay'&&s==='delay')||(fx==='degrade'&&s==='degrade');
  const check=ownsMarker||!context?data:{...context,...data};
  assertStudioAuthoringCompatible(type,scope,check);
  if(standaloneSource(type,scope)){
    const next=Object.fromEntries(Object.entries(data).filter(([key])=>!standaloneDelayKey(key)));
    // Signal sparse authoring to legacy V2 as well, even when already sparse.
    return {data:next,omitted:['delay']};
  }
  const omitted=omittedStudioAuthoringFx(type,scope,data);
  if(!omitted.length)return {data,omitted};
  const next={...data};
  // Explicit graph prevents old scalar inference from repowering an omitted
  // processor when completeCanonicalPresetState restores missing defaults.
  next.fxRoutingGraph=normalizeFxRoutingGraphState(data.fxRoutingGraph,scenePower(data));
  for(const key of Object.keys(next))if(ownedByOmissions(key,omitted))delete next[key];
  for(const fx of omitted)for(const key of powerKeys[fx])next[key]=false;
  // Disable the old coupling between omitted Delay B and other FX. This flag
  // is a safety boundary, not a migrated legacy sound value.
  if(omitted.includes('delay'))next.delayBGranularLinked=false;
  return {data:next,omitted};
}
export function projectStudioAuthoringMetadata(metadata:PresetVersionMetadata|undefined,omitted:readonly StudioAuthoringFx[],type:PresetLevel='state',scope?:string):PresetVersionMetadata|undefined {
  if(!metadata||!omitted.length)return metadata;
  const sourceOnly=standaloneSource(type,scope);
  const next={...metadata};
  for(const k of ['dualRanges','sliderModes','dualSliderConfigs'] as const){
    const map=metadata[k]; if(!map)continue;
    const filtered=Object.fromEntries(Object.entries(map).filter(([param])=>!(sourceOnly?standaloneDelayKey(param,true):ownedByOmissions(param,omitted,true))));
    if(Object.keys(filtered).length)Object.assign(next,{[k]:filtered});else delete next[k];
  }
  // A saved Patch mute/automation slot is another authored power source.
  // Keep the omitted Original return muted in every retained slot, while
  // preserving all unrelated routes, source membership and random settings.
  if(!sourceOnly&&metadata.routingMuteGroups){
    const deniedTargets=omitted.flatMap(fx=>muteTargets[fx]);
    const deniedKeys=omitted.flatMap(fx=>[...powerKeys[fx],...(fx==='granular'?['granularV1Enabled','granularV2Enabled','granularV3Enabled','granularV4Enabled']:[])]);
    next.routingMuteGroups={...metadata.routingMuteGroups,slots:metadata.routingMuteGroups.slots.map(slot=>{
      if(!slot)return slot;
      const mutedSourceIds=[...new Set([...slot.mutedSourceIds,...deniedTargets])].sort();
      const statePatch=slot.statePatch?{...slot.statePatch}:undefined;
      if(statePatch)for(const key of deniedKeys)statePatch[key as keyof SliderState]=false;
      return {...slot,mutedSourceIds,...(statePatch?{statePatch}:{})};
    })};
  }
  if(metadata.refs){
    const refs=Object.fromEntries(Object.entries(metadata.refs).filter(([slot])=>!studioAuthoringOmitsBinding(slot.split('/'),omitted)));
    if(Object.keys(refs).length)next.refs=refs;else delete next.refs;
  }
  return Object.keys(next).length?next:undefined;
}
