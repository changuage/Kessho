import { createForm, type FormState } from '../../audio/coreProductCreativeFx';
import { applyCascade, extractCascade, getVersionData } from '../../presets/codec';
import type { PresetEntry } from '../../presets/types';
import { GRANULAR_PRESET_OPTIONS } from '../granular/granularPresets';
import { DEFAULT_STATE } from '../state';

// Explicit authored Form factory copies. Never convert an original preset at recall.
type Recipe = Pick<FormState, 'form' | 'variant' | 'timeMs' | 'activity' | 'repeats' | 'shape' | 'space' | 'filter'>;
const recipes: Record<string, Recipe> = {
  classic_cloud:   { form: .5,  variant: 5, timeMs: 125, activity: .58, repeats: .32, shape: .74, space: .38, filter: 0 },
  loop_forest:     { form: 1,   variant: 5, timeMs: 500, activity: .33, repeats: .44, shape: .68, space: .52, filter: -.24 },
  mosaic_a:        { form: 0,   variant: 0, timeMs: 125, activity: .58, repeats: .48, shape: .50, space: .38, filter: .04 },
  mosaic_b:        { form: 0,   variant: 1, timeMs: 180, activity: .52, repeats: .54, shape: .55, space: .46, filter: -.28 },
  mosaic_c:        { form: 0,   variant: 2, timeMs: 105, activity: .65, repeats: .42, shape: .75, space: .55, filter: .22 },
  mosaic_d:        { form: 0,   variant: 3, timeMs: 150, activity: .62, repeats: .55, shape: .48, space: .62, filter: -.08 },
  tape_loop:       { form: 1,   variant: 5, timeMs: 320, activity: .27, repeats: .36, shape: .62, space: .31, filter: -.32 },
  microcosm:       { form: .72, variant: 5, timeMs: 360, activity: .58, repeats: .53, shape: .81, space: .82, filter: -.36 },
  microcosm_pulse: { form: .12, variant: 0, timeMs: 125, activity: .76, repeats: .58, shape: .27, space: .35, filter: .12 },
  mood_slip:       { form: .63, variant: 5, timeMs: 185, activity: .38, repeats: .64, shape: .68, space: .45, filter: -.17 },
  ambient_wash:    { form: .58, variant: 5, timeMs: 420, activity: .72, repeats: .46, shape: .86, space: .78, filter: -.26 },
  flux_cloud:      { form: .5,  variant: 5, timeMs: 205, activity: .87, repeats: .39, shape: .57, space: .54, filter: .08 },
  self_generating: { form: .8,  variant: 5, timeMs: 460, activity: .49, repeats: .68, shape: .78, space: .69, filter: -.38 },
  glitch_chop:     { form: .06, variant: 5, timeMs: 45,  activity: .95, repeats: .72, shape: .08, space: .14, filter: .24 },
  polyrhythm:      { form: .28, variant: 5, timeMs: 90,  activity: .82, repeats: .59, shape: .34, space: .32, filter: .02 },
};

export function createStudioFormFactoryCopy(entry: PresetEntry): PresetEntry | null {
  if (entry.type !== 'source' || (entry.scope ?? entry.source) !== 'granular' ||
      entry.library !== 'stock' || entry.author !== 'factory') return null;
  const stored = getVersionData(entry);
  if (!stored || 'granularFormV1' in stored) return null;
  const option = GRANULAR_PRESET_OPTIONS.find(item => item.name === entry.name);
  const recipe = option && recipes[option.id];
  if (!recipe) return null;

  // Fill missing voice fields consistently across successive recalls. Keep
  // global mix, sends and other engines out of this source preset.
  const data = extractCascade(applyCascade(DEFAULT_STATE, stored, 3, 'granular'), 3, 'granular');
  data.granularFormV1 = { ...createForm(), ...recipe };
  const selected=entry.versions.find(v=>v.v===entry.currentVersion)!;
  const name='Studio Form · '+entry.name;
  return { ...entry,id:undefined,remoteId:undefined,name,familyName:name,variantName:name,tags:[...new Set([...(entry.tags??[]),'studio','form'])],
    currentVersion:1,versions:[{...selected,v:1,id:undefined,note:'Authored Studio Form factory preset',data,_isDelta:false}] };
}
