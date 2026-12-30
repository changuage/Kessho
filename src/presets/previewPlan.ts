import { applyEuclideanPatternToDrumLaneState, applyEuclideanPatternToSynthLaneState, EUCLIDEAN_PATTERN_SYNTH_VARIATION_KEY } from './euclideanPatternBank';
import { DEFAULT_STATE, type SliderState } from '../ui/state';
import { CORE_PRODUCT_SOURCE_IDS, createCoreProductDrumTriggerEvent, createCoreProductManualNoteEvent, createCoreProductStartEvent, type CoreProductEvent } from '../audio/coreProductEvents';
import { drumVoiceIndex } from '../audio/CoreProductHostRuntimeGuards';
import { validCharacter, validForm } from '../audio/coreProductCreativeFx';

// A pattern stores a lane, not the transport and instruments required to hear it.
// Use lane one in a private scene so unrelated live lanes never accompany it.
export function patternPreview(base: SliderState, data: Record<string, unknown>, kind: 'synth'|'drum') {
  if (kind === 'drum') {
    const state = applyEuclideanPatternToDrumLaneState(base, data, 0);
    return {...state, padEnabled:false, drumEnabled:true, drumLevel:.72,
      drumEuclidMasterEnabled:true, drumEuclid1Enabled:true, drumEuclid1TargetKick:true};
  }
  if (EUCLIDEAN_PATTERN_SYNTH_VARIATION_KEY in data) {
    throw new Error('This variation needs its original synth lane to play.');
  }
  const state = applyEuclideanPatternToSynthLaneState(base, data, 0);
  return {...state, padEnabled:false, leadEnabled:true, lead1Level:.6, synthEuclideanMasterEnabled:true,
    synthEuclid1Enabled:true, synthEuclid1Source:'lead1' as const};
}

export function previewPlan(input: SliderState, scope: string) {
  const events: { at: number; event: CoreProductEvent }[] = [];
  const hit = (voice: string, at = 0) => events.push({at,event:createCoreProductDrumTriggerEvent(drumVoiceIndex(voice),.78)});
  const note = (source: 'pad1'|'pad2'|'lead1'|'lead2'|'sample1'|'sample2', duration = 950) =>
    events.push({at:0,event:createCoreProductManualNoteEvent(CORE_PRODUCT_SOURCE_IDS[source],60,.65,duration)});
  const state = {...input};
  if (['global','earthKit','euclideanPattern','journey'].includes(scope)) {
    events.push({at:0,event:createCoreProductStartEvent()});
    // Transport alone is silent on manual patches. Trigger only an enabled
    // instrument, leaving authored sequences and continuously sounding Earth alone.
    if (scope === 'global' || scope === 'journey') {
      const earth = state.waterEnabled || state.insectsMasterEnabled || state.natureMasterEnabled;
      if (!state.synthEuclideanMasterEnabled && !state.drumEuclidMasterEnabled && !earth) {
        if (state.padEnabled) note('pad1', 2600);
        else if (state.pad2Enabled) note('pad2', 2600);
        else if (state.leadEnabled) note('lead1', 1600);
        else if (state.lead2Enabled) note('lead2', 1600);
        else if (state.sample1Enabled) note('sample1', 1600);
        else if (state.sample2Enabled) note('sample2', 1600);
        else if (state.drumEnabled) { hit('kick'); hit('click', 375); hit('noise', 750); }
        else throw new Error('This state has no enabled sound sources.');
      }
    }
    return {state,events,duration:8000};
  }

  const delayScope = ['delay','echoLine','clockedSpace','delayKit'].includes(scope);
  const auditionDelayA = scope === 'echoLine' || (delayScope && scope !== 'clockedSpace' && input.delayAEnabled);
  const auditionDelayB = scope === 'clockedSpace' || (delayScope && scope !== 'echoLine' && input.granularDelayEnabled);
  Object.assign(state, {
    drumEnabled:false, padEnabled:false,pad2Enabled:false,leadEnabled:false,lead2Enabled:false,
    sample1Enabled:false,sample2Enabled:false,waterEnabled:false,insectsMasterEnabled:false,natureMasterEnabled:false,drumEuclidMasterEnabled:false,synthEuclideanMasterEnabled:false,
    drumReverbSend:0,drumDelayASend:0,drumDelayBSend:0,granularDrumSend:0,degradeDrumSend:0,
    pad1ReverbSend:0,pad1DelayASend:0,pad1DelayBSend:0,granularPad1Send:0,
    reverbEnabled:false, granularEnabled:false,
    delayAEnabled:auditionDelayA, granularDelayEnabled:auditionDelayB, drumDelayEnabled:false,
    delayStudioV1:scope==='delay' ? input.delayStudioV1 : undefined,
    masterVolume:.72,
  });
  if (scope === 'granular') {
    // Missing Form is an authored Original preset, not an invalid Studio document.
    if (input.granularFormV1 != null && !validForm(input.granularFormV1)) throw new Error('Invalid Studio Form settings in this preset.');
    Object.assign(state,{padEnabled:true,synthLevel:.44,granularEnabled:true,granularLevel:.9,granularPad1Send:1});
    if (!input.granularFormV1) {
      // A legacy preset can point at any fixed recorded slice, even in the
      // last part of the capture ring. The isolated stimulus must fill that
      // history rather than audition an empty buffer or change its selector.
      if (input.granularFreeze) throw new Error('Unfreeze Original Granular to preview: its saved preset contains no captured audio.');
      const bufferSeconds=Number.isFinite(input.granularBufferSeconds)?input.granularBufferSeconds:16;
      const captureMs = Math.max(1000, Math.min(32000, bufferSeconds*1000));
      Object.assign(state,{synthAttack:.03,synthDecay:.2,synthSustain:.75,synthRelease:.2});
      // Native manual Pad notes cap at 20s; imported 32s rings need a
      // second actual note to fill their remaining slices.
      note('pad1',Math.min(captureMs,20000));
      if(captureMs>20000)events.push({at:20000,event:createCoreProductManualNoteEvent(CORE_PRODUCT_SOURCE_IDS.pad1,60,.65,captureMs-20000)});
      return {state,events,duration:captureMs+3000};
    }
    note('pad1',2200);
  } else if (['lead1','lead2','pad1','pad2'].includes(scope)) {
    Object.assign(state,{[scope === 'pad1' ? 'padEnabled' : scope === 'lead1' ? 'leadEnabled' : scope+'Enabled']:true,
      [scope === 'pad1' ? 'synthLevel' : scope+'Level']:.6});
    note(scope as 'lead1'|'lead2'|'pad1'|'pad2');
  } else {
    Object.assign(state,{drumEnabled:true,drumLevel:.72});
    if (delayScope || scope === 'reverb') {
      // The exact same short wooden strike drives both effects, including their tails.
      Object.assign(state,{drumClickMode:'tonal',drumClickPitch:860,drumClickDecay:74,drumClickTone:.72,
        drumClickLevel:.85,drumClickDelaySend:1,drumClickPresetA:DEFAULT_STATE.drumClickPresetA,
        drumClickPresetB:DEFAULT_STATE.drumClickPresetA,drumClickMorph:0});
      if (scope === 'reverb') {
        // Original Reverb has no Character sidecar and must audition in its own renderer.
        if (input.reverbCharacterV1 != null && !validCharacter(input.reverbCharacterV1)) throw new Error('Invalid Studio Character settings in this preset.');
        Object.assign(state,{reverbEnabled:true,drumReverbSend:1,reverbLevel:.9});
      } else {
        Object.assign(state,{drumDelayASend:auditionDelayA?1:0,drumDelayBSend:auditionDelayB?1:0});
        // L2 Original crossfeeds are scoped scalar controls, not a Studio
        // routing edit. Preserve them in the private preview only.
        if (!state.delayStudioV1 && scope !== 'echoLine' && scope !== 'clockedSpace' &&
            (input.delayAToBSend>0 || input.delayBToASend>0)) {
          state.fxRoutingGraph={...state.fxRoutingGraph,legacyDelayBilateral:true};
        }
      }
      hit('click');
    } else if (/^drum(?!Kit)/.test(scope)) hit(scope.slice(4));
    else {
      // A processor preset contains neither its input nor the Patch routes.
      // Route the same transient/noise loop through the selected processor.
      if (scope==='degrade' || scope==='driftEnabled' || scope==='erosionEnabled') Object.assign(state,{
        degradeEnabled:true, degradeDrumSend:1, degradeLevel:.85,
        driftEnabled:scope==='driftEnabled'||input.driftEnabled,
        erosionEnabled:scope==='erosionEnabled'||input.erosionEnabled,
      });
      if (scope==='dynamicsSaturationEnabled') Object.assign(state,{
        dynamicsSaturationEnabled:true, degradeEnabled:true, driftEnabled:true, driftMode:'clean', driftDepth:0, driftMix:1,
        textureModel:'uncolored',degradeDrumSend:1, degradeLevel:.8,
        fxRoutingGraph:{version:1,edges:[{from:'degrade',to:'creativeSaturation',amount:1}]},
      });
      if (scope==='masterSaturationEnabled') state.masterSaturationEnabled=true;
      if (scope==='endCompEnabled') state.endCompEnabled=true;
      if (scope==='dynamicsEq1Enabled' || scope==='dynamicsEq2Enabled') state[scope]=true;
      if (scope==='dynamicsBus' || scope.startsWith('dynamicsEq')) {
        state.dynamicsBusEnabled=true;
        state.dynamicsDrumBus=state.dynamicsEq1Enabled?1:state.dynamicsEq2Enabled?2:0;
      }
      if (scope==='sidechainEnabled' || (scope==='dynamicsBus' && state.sidechainEnabled)) {
        Object.assign(state,{sidechainEnabled:true,dynamicsBusEnabled:true,padEnabled:true,
          dynamicsPad1Bus:3,sidechainPad1Target:1,synthLevel:.55});
        note('pad1',2600);
      }
      ['kick','noise','membrane','click','kick','noise','beepLo','click'].forEach((voice,i)=>hit(voice,i*275));
    }
  }
  return {state,events,duration:delayScope||scope==='reverb'?7500:5000};
}
