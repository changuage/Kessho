import { calibratedCharacter, createForm, validCharacter, validForm } from '../../audio/coreProductCreativeFx';
import { fromState } from '../../audio/delayStudio.js';
import { isFxRoutingNodeActive } from '../../audio/fxRoutingGraph';
import type { SliderState } from '../state';

export const studioOnly = import.meta.env?.VITE_KESSHO_CREATIVE_FX_PREVIEW === 'true';
export const studioReturns = ['granular','reverb','degrade'] as const;
export type StudioReturn = typeof studioReturns[number];

export interface StudioSetup {
  busy: boolean;
  running: boolean;
  prepare: (node: StudioReturn) => void;
}

export function newStudioSession(state: SliderState): SliderState {
  // A genuinely fresh Studio must be playable without silently loading a
  // different composition on first Play. Keep any already-authored clock,
  // Random lane or continuous Earth source intact; the desktop Init patch
  // otherwise has Pad 1 on but no generator to play it.
  const seededPad = state.padEnabled && !state.synthEuclideanMasterEnabled && !state.drumEuclidMasterEnabled &&
    !state.waterEnabled && !state.natureMasterEnabled && !state.insectsMasterEnabled &&
    state.synthSequencerFaces.slots.every(slot => slot.mode === 'euclid');
  const initial = seededPad ? {
    ...state,
    synthEuclid1Enabled: false,
    synthEuclid2Enabled: true,
    synthEuclid2Source: 'pad1' as const,
    synthEuclid2RandomMode: 'chords' as const,
    synthSequencerFaces: { ...state.synthSequencerFaces,
      slots: state.synthSequencerFaces.slots.map((slot,i)=>i===1?{...slot,mode:'random' as const}:slot) },
  } : state;
  return {
    ...initial,
    granularFormV1: createForm(),
    reverbCharacterV1: calibratedCharacter(4),
    textureModel: 'uncolored',
    delayStudioV1: JSON.stringify(fromState(state)),
  };
}

// A stored legacy delay has a working Studio representation via fromState.
// Only Drift and Erosion depend on the texture renderer, not the rest of the rack.
export function needsStudio(state: SliderState, node: string): node is StudioReturn {
  switch (node) {
    case 'granular': return isFxRoutingNodeActive(state,node) && !validForm(state.granularFormV1);
    case 'reverb': return isFxRoutingNodeActive(state,node) && !validCharacter(state.reverbCharacterV1);
    case 'degrade': return !!(state.driftEnabled || state.erosionEnabled) && state.textureModel === 'legacy';
    default: return false;
  }
}
