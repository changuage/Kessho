import { NATURE_SLOT_KEYS, migrateLegacyNatureSlotState } from '../../audio/natureSlots';
import { natureSampleDefinition } from '../../audio/natureSampleCatalog';
import { WATER_LAYER_ENABLED_BY_LEVEL, WATER_LAYER_LEVEL_KEYS } from '../../audio/waterLayerActivation';
import { INSECT_ENGINES, LAYER_LABELS } from '../../audio/waterPresets';
import { getCascadeKeys } from '../../presets/codec';
import type { SliderState } from '../state';

export type Key = keyof SliderState;
export type Field = {
  key: Key;
  label: string;
  format?: (x: number) => string;
  logarithmic?: boolean;
  max?: number;
};
export const percent = (x: number) => Math.round(x * 100) + '%';
const time = (x: number) => x.toFixed(1) + ' s';
const hz = (x: number) => Math.round(x) + ' Hz';
const rate = (x: number) => Number(x.toFixed(2)) + '×';
function field(key: Key, label: string, format = percent): Field {
  return { key, label, format, logarithmic: format === hz };
}
const waterFields: Record<string, Field[]> = {
  waterLayerHardDrops: [
    field('waterHardDropRate', 'Rate', rate),
    field('waterHardDropBaseFreq', 'Base frequency', hz),
    field('waterHardDropTone', 'Tone'),
    field('waterHardness', 'Hardness'),
    field('waterHardDropLPF', 'Low-pass', hz),
  ],
  waterLayerWaterDrops: [
    field('waterWaterDropRate', 'Rate', rate),
    field('waterDropSize', 'Drop size'),
    field('waterWaterDropBaseFreq', 'Base frequency', hz),
    field('waterWaterDropLPF', 'Low-pass', hz),
  ],
  waterLayerBubbling: [field('waterBubblingRate', 'Rate', rate), field('waterBubblingLPF', 'Low-pass', hz)],
  waterLayerChannels: [field('waterChannelsMorph', 'Stream / Wind'), field('waterChannelsSpeed', 'Speed')],
  waterLayerTurbulence: [field('waterGlassThickness', 'Glass')],
  waterLayerSurf: [
    field('waterSurfDuration', 'Duration', time),
    field('waterSurfInterval', 'Interval', time),
    field('waterSurfFoam', 'Foam'),
    field('waterSurfDepth', 'Depth'),
    field('waterSurfFoamBright', 'Foam brightness'),
    field('waterSurfProximity', 'Proximity'),
    field('waterSurfBody', 'Body frequency', hz),
    field('waterSurfSpray', 'Spray frequency', hz),
  ],
};
export const sharedWater = [
  field('waterIntensity', 'Intensity'),
  field('waterDistance', 'Distance'),
  field('waterDensityHardSend', 'Hard Drops'),
  field('waterDensityWaterSend', 'Water Drops'),
  field('waterDensityBubbleSend', 'Bubbling'),
  field('waterDensityFeedback', 'Feedback'),
  field('waterDensityTone', 'Tone', hz),
  field('waterDensityRing', 'Ring'),
  field('waterDensityWet', 'Return'),
];
export const families = [
  {
    name: 'Water',
    color: 'var(--blue)',
    master: 'waterEnabled',
    mix: ['waterLevel', 'waterReverbSend', 'waterDelayASend', 'waterDelayBSend', 'granularWaterSend'],
  },
  {
    name: 'Nature',
    color: 'var(--sage)',
    master: 'natureMasterEnabled',
    mix: ['natureLevel', 'natureReverbSend', 'natureDelayASend', 'natureDelayBSend', 'granularNatureSend'],
  },
  {
    name: 'Insects',
    color: 'var(--gold)',
    master: 'insectsMasterEnabled',
    mix: ['insectsSharedLevel', 'insectsReverbSend', 'insDelayASend', 'insDelayBSend', 'granularInsectsSend'],
  },
] as const satisfies readonly { name: string; color: string; master: Key; mix: readonly Key[] }[];
export type Group = 0 | 1 | 2;
export const groups = [
  [0, 1, 2, 3, 4, 5],
  [6, 7],
  [8, 9],
] as const;
// A view limit only. The engine, Patch, preset ABI and global mixer retain all four.
export const visibleNature = NATURE_SLOT_KEYS.slice(0, 2);
export function source(state: SliderState, i: number) {
  if (i < 0)
    return {
      name: 'Shared Water',
      g: 0 as const,
      enabled: 'waterEnabled' as const,
      level: 'waterLevel' as const,
      fields: sharedWater,
    };
  if (i < 6) {
    const k = WATER_LAYER_LEVEL_KEYS[i]!;
    const id = k.slice(10);
    const name = LAYER_LABELS[(id.charAt(0).toLowerCase() + id.slice(1)) as keyof typeof LAYER_LABELS];
    return {
      name,
      g: 0 as const,
      enabled: WATER_LAYER_ENABLED_BY_LEVEL[k],
      level: k,
      fields: waterFields[k]!,
    };
  }
  if (i < 8) {
    const slot = visibleNature[i - 6]!;
    const sample = natureSampleDefinition(state[slot.sampleIdKey], slot.slot);
    return {
      name: sample.displayName,
      g: 1 as const,
      enabled: slot.enabledKey,
      level: slot.levelKey,
      slot,
      sample,
      fields: [
        { ...field(slot.sliceDurationKey, 'Slice duration', time), max: sample.durationSeconds },
        field(slot.sliceDensityKey, 'Slice density'),
        field(slot.filterCutoffKey, 'Cutoff', hz),
        field(slot.filterResonanceKey, 'Resonance'),
      ],
    };
  }
  const p = i === 8 ? 'insects' : 'insects2';
  return {
    name: INSECT_ENGINES[state[`${p}Engine`]] ?? 'Insects',
    g: 2 as const,
    enabled: `${p}Enabled` as const,
    level: `${p}Level` as const,
    fields: [
      field(`${p}Density`, 'Density'),
      field(`${p}Temperature`, 'Temperature'),
      field(`${p}Distance`, 'Distance'),
      field(`${p}Proximity`, 'Proximity'),
      field(`${p}Antiphony`, 'Antiphony'),
      field(`${p}ClickRate`, 'Click rate'),
      field(`${p}Motion`, 'Motion'),
    ],
  };
}
export type Source = ReturnType<typeof source>;
export const filters = ['lowpass', 'bandpass', 'highpass', 'notch'] as const;
// Older Earth kits used fixed recording switches. Scope the
// composite editor explicitly so loading a kit never replaces unrelated FX.
export const kitKeys = [
  ...new Set([
    ...getCascadeKeys(2, 'earthKit'),
    ...families.flatMap((f) => [f.master, ...f.mix]),
    'insectsLevel',
    'insects2Level',
    ...NATURE_SLOT_KEYS.flatMap(({ slot, ...keys }) => Object.values(keys)),
  ]),
] as Key[];
export const earthKit = {
  customExtract: (state: SliderState) => Object.fromEntries(kitKeys.map((k) => [k, state[k]])),
  customApply: (state: SliderState, data: Record<string, unknown>): SliderState => {
    // Factory kits predate independent sample selection and the family gates.
    // Run migration only on those records, never on a partial modern edit.
    const legacy =
      data.natureMasterEnabled === undefined &&
      !NATURE_SLOT_KEYS.some((k) => k.enabledKey in data) &&
      ['oceanSampleEnabled', 'birdsEnabled', 'birds2Enabled', 'frogsEnabled'].some((k) => k in data);
    const values: Record<string, unknown> = legacy
      ? migrateLegacyNatureSlotState({ oceanSampleLevel: 0.5, ...data })
      : { ...data };
    if (
      values.insectsMasterEnabled === undefined &&
      ('insectsEnabled' in values || 'insects2Enabled' in values)
    ) {
      values.insectsMasterEnabled = Boolean(values.insectsEnabled || values.insects2Enabled);
    }
    return {
      ...state,
      ...Object.fromEntries(kitKeys.filter((k) => values[k] !== undefined).map((k) => [k, values[k]])),
    };
  },
};
