import { applyDelay, fromState, readDelay } from '../../audio/delayStudio.js';
import { applyCascade, extractCascade } from '../../presets/codec';
import type { UsePresetsOptions } from '../../presets/usePresets';
import type { SliderState } from '../state';

export const creativeDelayPresetOptions: UsePresetsOptions = {
  // A delay preset is deliberately independent of the Patch matrix, tempo
  // and all source sends. The full scene additionally stores those values.
  customExtract: state => readDelay(state.delayStudioV1)
    ? { delayStudioV1: state.delayStudioV1 }
    : extractCascade(state, 3, 'delay'),
  customApply: (state, data) => {
    if (data.delayStudioV1 != null) {
      const doc = readDelay(data.delayStudioV1);
      return doc ? applyDelay(state, doc) : state;
    }
    // A legacy full Delay preset explicitly recalls the Original renderer.
    // Never implicitly convert it into the new independent Delay A/B engine.
    return applyCascade(state, data, 3, 'delay');
  },
};

/** Renderer choice is explicit and stored by the existing document, not a local tab. */
export function changeDelayRenderer(state: SliderState, mode: 'original' | 'studio'): SliderState {
  const active = readDelay(state.delayStudioV1);
  if (mode === 'studio') return active ? state : applyDelay(state, fromState(state));
  if (!active && state.delayStudioV1 === undefined) return state;
  const next = { ...state };
  delete next.delayStudioV1;
  return next;
}
