import {
  calibratedCharacter,
  encodeCreativeFx,
  type CharacterState,
  type FormState,
} from '../../audio/coreProductCreativeFx';

export const characterVoices = [
  'Linen Plate',
  'Air Plate',
  'Halo Plate',
  'Quiet Hall',
  'Glass Hall',
  'Horizon Hall',
  'Deep Orbit',
  'Soft Rise',
  'Slow Bloom',
  'Inverse',
  'Tight Crest',
  'Short Reverse',
  'Lingering Reverse',
  'Nebula',
  'Endless Bloom',
  'Reverse Infinity',
  'Blooming Mist',
  'Half Reverse Hall',
];

// Compare the authored curves and pins at wire precision. Freeze is a performance latch.
function voiceKey(state: CharacterState) {
  const reverb = { ...state };
  delete reverb.freeze;
  return new Uint8Array(encodeCreativeFx({ reverb })).join(',');
}
const factoryKeys = new Map(characterVoices.map((_, id) => [voiceKey(calibratedCharacter(id)), id]));
export function characterVoiceId(state: CharacterState) {
  return factoryKeys.get(voiceKey(state)) ?? -1;
}

// Mirror mosaicTryLaunch's slot families and formLayerRate's layer families.
// A mixed Form can have several simultaneous rates even on a single voice.
const mosaicRates = [[2, 1], [0.5, 1], [2], [2, 0.5, 1, 4], [1, 1.49830708, 0.74915354, 2], [1]];
const layerRates = [
  [1, 2, 1, 2],
  [1, 0.5, 1, 0.5],
  [2, 2, 2, 2],
  [1, 2, 0.5, 4],
  [1, 1.49830708, 0.74915354, 2],
  [1, 1, 1, 1],
];

export function automaticSpeeds(state: FormState, voice: number, scan: number, pitch: number) {
  const layer = state.layers?.[voice];
  const local = state.form + (layer && layer.mask & 64 ? layer.offset : 0);
  const rates = new Set(local < 0.5 ? mosaicRates[state.variant]! : []);
  if (local > 0) {
    rates.add(Math.max(0.5, Math.min(4, layerRates[state.variant]![voice]! * scan * 2 ** (pitch / 12))));
  }
  const first = rates.values().next().value!;
  const labels = [...rates].sort((a, b) => a - b).map((v) => Number(v.toFixed(2)));
  return { first, multiple: rates.size > 1, label: labels.join(' / ') + '×' };
}
