import { studioPrompt } from '../shared/studioPrompt';
import { DEFAULT_STATE } from '../state';
import { getVersionData } from '../../presets/codec';
// Earth preset and slider controller. EarthStudio owns layout and focus.
import { useCallback, useEffect, useMemo, useState } from 'react';
import '../cutPaper/earthPatchExact.css';
import { DualSlider } from '../DualSlider';
import type { SliderMode, SliderState } from '../state';
import { QUANTIZATION } from '../state';
import type { EarthTextureDebugState } from '../../audio/engineSharedTypes';
import { usePresets } from '../../presets/usePresets';
import { PresetDropdown } from '../../presets/PresetDropdown';
import type { PresetEntry } from '../../presets/types';
import {
  INSECT_ENGINES,
  INSECT_ENGINE_DEFAULTS,
  WATER_MORPH_PARAM_KEYS,
  WATER_PRESETS,
  getStockWaterPresetIdByName,
  getWaterPresetDualRanges,
  getWaterPresetOptions,
  getWaterPresetSliderModes,
  morphWaterPresets,
  setUserWaterPresets,
  upsertUserWaterPreset,
} from '../../audio/waterPresets';
import {
  EarthDualSliderRenderer,
  EarthPresetOption,
  EarthDualSliderOptions,
} from './components/EarthControls';
import { EarthStudio } from './EarthStudio';
import { earthKit, kitKeys } from './earthStudioModel';
import './earthStudio.css';
import type { SliderRuntimeRendererProps } from '../sliderSystem';

export interface EarthPageProps {
  state: SliderState;
  onParamChange: (key: keyof SliderState, value: number) => void;
  onSelectChange: <K extends keyof SliderState>(key: K, value: SliderState[K]) => void;
  onStateChange?: React.Dispatch<React.SetStateAction<SliderState>>;
  sliderProps: (paramKey: keyof SliderState) => SliderRuntimeRendererProps<keyof SliderState>;
  sliderModes?: Record<string, SliderMode>;
  dualSliderRanges?: Record<string, { min: number; max: number }>;
  dualSliderConfigs?: React.ComponentProps<typeof PresetDropdown>['dualSliderConfigs'];
  onDualStateChange?: React.ComponentProps<typeof PresetDropdown>['onDualStateChange'];
  isRunning: boolean;
  getEarthTextureDebugState: () => EarthTextureDebugState;
  textureDebugAvailable?: boolean;
}

type QuantizationRange = { min: number; max: number; step: number };

function quantize(key: string, v: number): number {
  const q = (QUANTIZATION as Record<string, QuantizationRange>)[key];
  if (!q) return v;
  const clamped = Math.max(q.min, Math.min(q.max, v));
  return q.min + Math.round((clamped - q.min) / q.step) * q.step;
}

const WATER_PRESET_DUAL_KEYS: readonly (keyof SliderState)[] = [
  'waterMorph',
  ...WATER_MORPH_PARAM_KEYS,
] as const;

const INSECTS1_PARAM_KEYS: readonly (keyof SliderState)[] = [
  'insectsEngine',
  'insectsDensity',
  'insectsTemperature',
  'insectsDistance',
  'insectsProximity',
  'insectsAntiphony',
  'insectsClickRate',
  'insectsMotion',
] as const;

const INSECTS2_PARAM_KEYS: readonly (keyof SliderState)[] = [
  'insects2Engine',
  'insects2Density',
  'insects2Temperature',
  'insects2Distance',
  'insects2Proximity',
  'insects2Antiphony',
  'insects2ClickRate',
  'insects2Motion',
] as const;

const INSECTS1_DUAL_KEYS = INSECTS1_PARAM_KEYS.slice(1);
const INSECTS2_DUAL_KEYS = INSECTS2_PARAM_KEYS.slice(1);

export default function EarthPage({
  state,
  onParamChange,
  onSelectChange,
  onStateChange,
  sliderProps,
  sliderModes,
  dualSliderRanges,
  dualSliderConfigs,
  onDualStateChange,
  isRunning,
  getEarthTextureDebugState,
  textureDebugAvailable = true,
}: EarthPageProps) {
  const [selectedWaterPreset, setSelectedWaterPreset] = useState(() => String(state.waterPreset));
  const [selectedInsects1Preset, setSelectedInsects1Preset] = useState(() => `stock:${state.insectsEngine}`);
  const [selectedInsects2Preset, setSelectedInsects2Preset] = useState(() => `stock:${state.insects2Engine}`);
  const [earthKitPresetName, setEarthKitPresetName] = useState<string | undefined>();
  const [waterLocalRatings, setWaterLocalRatings] = useState<Record<string, number>>({});
  const [insectsLocalRatings, setInsectsLocalRatings] = useState<Record<string, number>>({});
  const {
    presets: waterEnginePresets,
    save: saveWaterPreset,
    load: loadWaterPreset,
    refresh: refreshWaterPresets,
    updateMetadata: updateWaterPresetMetadata,
  } = usePresets('engine', 'water');
  const {
    presets: insects1EnginePresets,
    save: saveInsects1Preset,
    load: loadInsects1Preset,
    refresh: refreshInsects1Presets,
    updateMetadata: updateInsects1PresetMetadata,
  } = usePresets('engine', 'insects1');
  const {
    presets: insects2EnginePresets,
    save: saveInsects2Preset,
    load: loadInsects2Preset,
    refresh: refreshInsects2Presets,
    updateMetadata: updateInsects2PresetMetadata,
  } = usePresets('engine', 'insects2');

  useEffect(() => {
    setSelectedWaterPreset(String(state.waterPreset));
  }, [state.waterPreset]);

  useEffect(() => {
    setSelectedInsects1Preset(prev => (prev.startsWith('stock:') ? `stock:${state.insectsEngine}` : prev));
  }, [state.insectsEngine]);

  useEffect(() => {
    setSelectedInsects2Preset(prev => (prev.startsWith('stock:') ? `stock:${state.insects2Engine}` : prev));
  }, [state.insects2Engine]);

  useEffect(() => {
    let cancelled = false;

    const syncWaterRuntimePresets = async () => {
      const runtimePresets = await Promise.all(
        waterEnginePresets
          .map(async (preset) => {
            const entry = await loadWaterPreset(preset.name);
            if (!entry) return null;
            const version = entry.versions.find(v => v.v === entry.currentVersion)
              || entry.versions[entry.versions.length - 1];
            if (!version) return null;
            const data = Object.fromEntries(
              WATER_MORPH_PARAM_KEYS
                .map((key) => [key, version.data[key]])
                .filter(([, value]) => typeof value === 'number'),
            ) as Record<string, number>;
            const stockId = getStockWaterPresetIdByName(entry.name);
            const runtimeLibrary: 'user' | 'cloud' = entry.library === 'cloud' ? 'cloud' : 'user';

            return {
              sourceId: stockId != null
                ? `stock:${stockId}`
                : entry.id ?? entry.name,
              name: entry.name,
              library: runtimeLibrary,
              data,
              dualRanges: version.dualRanges,
              sliderModes: version.sliderModes as Record<string, SliderMode> | undefined,
            };
          }),
      );

      if (!cancelled) {
        setUserWaterPresets(runtimePresets.filter((preset): preset is NonNullable<typeof preset> => Boolean(preset)));
      }
    };

    syncWaterRuntimePresets().catch((error) => {
      console.warn('Failed to sync water L1 presets:', error);
      if (!cancelled) setUserWaterPresets([]);
    });

    return () => {
      cancelled = true;
    };
  }, [loadWaterPreset, waterEnginePresets]);

  const waterPresetOptions = useMemo<EarthPresetOption[]>(
    () => {
      const presetsByName = new Map(
        waterEnginePresets.map((preset) => [preset.name.trim().toLowerCase(), preset]),
      );
      return getWaterPresetOptions().map((option) => {
        const preset = presetsByName.get(option.name.trim().toLowerCase());
        const stockIndex = getStockWaterPresetIdByName(option.name);
        return {
          value: String(option.id),
          label: option.name,
          library: preset?.library ?? option.library,
          stockIndex: stockIndex ?? undefined,
          presetName: preset?.name,
          rating: waterLocalRatings[String(option.id)] ?? preset?.rating,
        };
      });
    },
    [waterEnginePresets, waterLocalRatings],
  );

  const insects1PresetOptions = useMemo<EarthPresetOption[]>(() => {
    const stockNames = new Set(INSECT_ENGINES.map((name) => name.trim().toLowerCase()));
    const presetsByName = new Map(
      insects1EnginePresets.map((preset) => [preset.name.trim().toLowerCase(), preset]),
    );
    const stock = INSECT_ENGINES.map((name, index) => {
      const preset = presetsByName.get(name.trim().toLowerCase());
      return {
        value: `stock:${index}`,
        label: name,
        library: preset?.library ?? 'stock',
        stockIndex: index,
        presetName: preset?.name,
        rating: insectsLocalRatings[`insects1:stock:${index}`] ?? preset?.rating,
      };
    });
    const custom = insects1EnginePresets
      .filter((preset) => !stockNames.has(preset.name.trim().toLowerCase()))
      .map((preset) => ({
        value: `${preset.library}:${preset.name}`,
        label: preset.name,
        library: preset.library,
        presetName: preset.name,
        rating: insectsLocalRatings[`insects1:${preset.library}:${preset.name}`] ?? preset.rating,
      }));
    return [...stock, ...custom];
  }, [insects1EnginePresets, insectsLocalRatings]);

  const insects2PresetOptions = useMemo<EarthPresetOption[]>(() => {
    const stockNames = new Set(INSECT_ENGINES.map((name) => name.trim().toLowerCase()));
    const presetsByName = new Map(
      insects2EnginePresets.map((preset) => [preset.name.trim().toLowerCase(), preset]),
    );
    const stock = INSECT_ENGINES.map((name, index) => {
      const preset = presetsByName.get(name.trim().toLowerCase());
      return {
        value: `stock:${index}`,
        label: name,
        library: preset?.library ?? 'stock',
        stockIndex: index,
        presetName: preset?.name,
        rating: insectsLocalRatings[`insects2:stock:${index}`] ?? preset?.rating,
      };
    });
    const custom = insects2EnginePresets
      .filter((preset) => !stockNames.has(preset.name.trim().toLowerCase()))
      .map((preset) => ({
        value: `${preset.library}:${preset.name}`,
        label: preset.name,
        library: preset.library,
        presetName: preset.name,
        rating: insectsLocalRatings[`insects2:${preset.library}:${preset.name}`] ?? preset.rating,
      }));
    return [...stock, ...custom];
  }, [insects2EnginePresets, insectsLocalRatings]);

  const handleWaterPresetRate = useCallback(async (option: EarthPresetOption, rating: number) => {
    setWaterLocalRatings(prev => ({ ...prev, [option.value]: rating }));
    try {
      let targetName = option.presetName;
      if (!targetName && option.stockIndex != null) {
        targetName = option.label;
        const presetData = morphWaterPresets(option.stockIndex, option.stockIndex, 0);
        await saveWaterPreset(
          targetName,
          {
            ...state,
            ...presetData,
            waterPreset: option.stockIndex,
            waterMorphA: option.stockIndex,
            waterMorphB: option.stockIndex,
            waterMorph: 0,
          },
          'Seeded from water preset for rating',
          ['water', 'nature'],
          undefined,
          { creator: 'Kessho' },
        );
        await refreshWaterPresets();
      }

      if (!targetName) return;
      await updateWaterPresetMetadata(targetName, { rating });
    } catch (ratingError) {
      console.warn('Failed to update water preset rating:', ratingError);
    }
  }, [morphWaterPresets, refreshWaterPresets, saveWaterPreset, state, updateWaterPresetMetadata]);

  const handleInsectsPresetRate = useCallback(async (scope: 'insects1' | 'insects2', option: EarthPresetOption, rating: number) => {
    setInsectsLocalRatings(prev => ({ ...prev, [`${scope}:${option.value}`]: rating }));
    try {
      const updatePresetMetadata = scope === 'insects1' ? updateInsects1PresetMetadata : updateInsects2PresetMetadata;
      let targetName = option.presetName;

      if (!targetName && option.stockIndex != null) {
        targetName = option.label;
        const defaults = INSECT_ENGINE_DEFAULTS[option.stockIndex];
        if (!defaults) return;
        const savePreset = scope === 'insects1' ? saveInsects1Preset : saveInsects2Preset;
        const refreshPresetList = scope === 'insects1' ? refreshInsects1Presets : refreshInsects2Presets;
        const seedState = scope === 'insects1'
          ? {
              ...state,
              insectsEngine: option.stockIndex,
              insectsDensity: defaults.density,
              insectsTemperature: defaults.temperature,
              insectsDistance: defaults.distance,
              insectsProximity: defaults.proximity,
              insectsAntiphony: defaults.antiphony,
              insectsClickRate: defaults.clickRate,
              insectsMotion: defaults.motion,
            }
          : {
              ...state,
              insects2Engine: option.stockIndex,
              insects2Density: defaults.density,
              insects2Temperature: defaults.temperature,
              insects2Distance: defaults.distance,
              insects2Proximity: defaults.proximity,
              insects2Antiphony: defaults.antiphony,
              insects2ClickRate: defaults.clickRate,
              insects2Motion: defaults.motion,
            };
        await savePreset(
          targetName,
          seedState,
          'Seeded from insects preset for rating',
          ['insects', 'nature'],
          undefined,
          { creator: 'Kessho' },
        );
        await refreshPresetList();
      }

      if (!targetName) return;
      await updatePresetMetadata(targetName, { rating });
    } catch (ratingError) {
      console.warn('Failed to update insects preset rating:', ratingError);
    }
  }, [
    refreshInsects1Presets,
    refreshInsects2Presets,
    saveInsects1Preset,
    saveInsects2Preset,
    state,
    updateInsects1PresetMetadata,
    updateInsects2PresetMetadata,
  ]);

  const applyNumericPresetData = useCallback((
    keys: readonly (keyof SliderState)[],
    data: Record<string, unknown>,
  ) => {
    for (const key of keys) {
      const value = data[key];
      if (typeof value === 'number') {
        onParamChange(key, value);
      }
    }
  }, [onParamChange]);

  const handleEarthKitPresetLoad = useCallback((entry: PresetEntry, _data: Record<string, unknown>) => {
    setEarthKitPresetName(entry.name);
  }, []);

  const collectPresetDualMetadata = useCallback((keys: readonly (keyof SliderState)[]) => {
    const scopedSliderModes: Record<string, SliderMode> = {};
    const dualRanges: Record<string, { min: number; max: number }> = {};
    const dualSliderConfigs: NonNullable<import('../../presets/types').PresetVersionMetadata['dualSliderConfigs']> = {};

    for (const key of keys) {
      const sp = sliderProps(key);
      if (sp.mode !== 'single') scopedSliderModes[key] = sp.mode;
      if (sp.dualRange) dualRanges[key] = sp.dualRange;
      if (sp.modulationConfig) dualSliderConfigs[key] = sp.modulationConfig;
    }

    return {
      sliderModes: Object.keys(scopedSliderModes).length > 0 ? scopedSliderModes : undefined,
      dualRanges: Object.keys(dualRanges).length > 0 ? dualRanges : undefined,
      dualSliderConfigs: Object.keys(dualSliderConfigs).length > 0 ? dualSliderConfigs : undefined,
    };
  }, [sliderProps]);

  const handleWaterPresetSelect = useCallback((value: string) => {
    const option = waterPresetOptions.find((entry) => entry.value === value);
    if (!option) return;
    setSelectedWaterPreset(option.value);
  }, [waterPresetOptions]);

  const handleWaterPresetLoad = useCallback((value: string, slot: 'A' | 'B') => {
    const option = waterPresetOptions.find((entry) => entry.value === value);
    if (!option) return;
    const presetId = Number(option.value);
    if (!Number.isFinite(presetId)) return;

    setSelectedWaterPreset(option.value);
    if (slot === 'A') {
      onSelectChange('waterMorphA', presetId as SliderState['waterMorphA']);
    } else {
      onSelectChange('waterMorphB', presetId as SliderState['waterMorphB']);
    }
    const currentMorph = Number(state.waterMorph);
    const slotIsActive = slot === 'A' ? currentMorph < 0.5 : currentMorph >= 0.5;
    if (slotIsActive) {
      onSelectChange('waterPreset', presetId as SliderState['waterPreset']);
      onDualStateChange?.(
        WATER_PRESET_DUAL_KEYS.map(String),
        getWaterPresetDualRanges(presetId),
        getWaterPresetSliderModes(presetId),
      );
    }
  }, [onDualStateChange, onSelectChange, state.waterMorph, waterPresetOptions]);

  const handleWaterPresetSave = useCallback(async () => {
    const currentId = Number(selectedWaterPreset);
    const currentOption = waterPresetOptions.find((option) => option.value === selectedWaterPreset);
    const defaultName = currentOption?.label || WATER_PRESETS[currentId] || 'Water Preset';

    const targetName = await studioPrompt('Name this Water preset',defaultName+' copy','Save copy',currentOption?.library==='user'?defaultName:undefined);
    if (!targetName) return;

    const metadata = collectPresetDualMetadata(WATER_PRESET_DUAL_KEYS);
    await saveWaterPreset(
      targetName,
      state,
      currentOption ? 'Updated from water preset loader' : 'Saved from water preset loader',
      undefined,
      metadata,
    );
    await refreshWaterPresets();

    const savedEntry = await loadWaterPreset(targetName);
    if (!savedEntry) return;
    const version = savedEntry.versions.find(v => v.v === savedEntry.currentVersion)
      || savedEntry.versions[savedEntry.versions.length - 1];
    if (!version) return;

    const data = Object.fromEntries(
      WATER_MORPH_PARAM_KEYS
        .map((key) => [key, version.data[key]])
        .filter(([, value]) => typeof value === 'number'),
    ) as Record<string, number>;
    const stockId = getStockWaterPresetIdByName(savedEntry.name);

    const savedId = upsertUserWaterPreset({
      sourceId: stockId != null
        ? `stock:${stockId}`
        : savedEntry.id ?? savedEntry.name,
      name: savedEntry.name,
      library: savedEntry.library === 'cloud' ? 'cloud' : 'user',
      data,
      dualRanges: version.dualRanges,
      sliderModes: version.sliderModes as Record<string, SliderMode> | undefined,
    });

    setSelectedWaterPreset(String(savedId));
  }, [
    collectPresetDualMetadata,
    loadWaterPreset,
    refreshWaterPresets,
    saveWaterPreset,
    selectedWaterPreset,
    state,
    waterPresetOptions,
  ]);

  const applyInsectsStockPreset = useCallback((scope: 'insects1' | 'insects2', stockIndex: number) => {
    const defaults = INSECT_ENGINE_DEFAULTS[stockIndex];
    if (!defaults) return;
    if (scope === 'insects1') {
      onParamChange('insectsEngine', stockIndex);
      onParamChange('insectsDensity', defaults.density);
      onParamChange('insectsTemperature', defaults.temperature);
      onParamChange('insectsDistance', defaults.distance);
      onParamChange('insectsProximity', defaults.proximity);
      onParamChange('insectsAntiphony', defaults.antiphony);
      onParamChange('insectsClickRate', defaults.clickRate);
      onParamChange('insectsMotion', defaults.motion);
      return;
    }
    onParamChange('insects2Engine', stockIndex);
    onParamChange('insects2Density', defaults.density);
    onParamChange('insects2Temperature', defaults.temperature);
    onParamChange('insects2Distance', defaults.distance);
    onParamChange('insects2Proximity', defaults.proximity);
    onParamChange('insects2Antiphony', defaults.antiphony);
    onParamChange('insects2ClickRate', defaults.clickRate);
    onParamChange('insects2Motion', defaults.motion);
  }, [onParamChange]);

  const previewInsects = async (second:boolean,value:string):Promise<SliderState> => {
    const option=(second?insects2PresetOptions:insects1PresetOptions).find(item=>item.value===value);
    const entry=option?.presetName && await (second?loadInsects2Preset:loadInsects1Preset)(option.presetName);
    const data=entry && getVersionData(entry);
    const next={...DEFAULT_STATE,padEnabled:false,insectsMasterEnabled:true,insectsEnabled:!second,insects2Enabled:second,
      insectsLevel:.7,insects2Level:.7};
    if(data)return {...next,...data};
    const prefix=second?'insects2':'insects';
    const defaults=option?.stockIndex!=null && INSECT_ENGINE_DEFAULTS[option.stockIndex];
    if(!defaults)throw new Error('Insects preset unavailable.');
    return {...next,[prefix+'Engine']:option?.stockIndex,...Object.fromEntries(Object.entries(defaults)
      .map(([k,v])=>[prefix+k.charAt(0).toUpperCase()+k.slice(1),v]))};
  };

  const handleInsectsPresetLoad = useCallback(async (scope: 'insects1' | 'insects2', value: string) => {
    const options = scope === 'insects1' ? insects1PresetOptions : insects2PresetOptions;
    const option = options.find((entry) => entry.value === value);
    if (!option) return;

    if (scope === 'insects1') setSelectedInsects1Preset(value);
    else setSelectedInsects2Preset(value);

    const loadPreset = scope === 'insects1' ? loadInsects1Preset : loadInsects2Preset;
    const entry = option.presetName ? await loadPreset(option.presetName) : null;
    if (entry) {
      const version = entry.versions.find(v => v.v === entry.currentVersion)
        || entry.versions[entry.versions.length - 1];
      if (!version) return;
      applyNumericPresetData(scope === 'insects1' ? INSECTS1_PARAM_KEYS : INSECTS2_PARAM_KEYS, version.data);
      onDualStateChange?.(
        (scope === 'insects1' ? INSECTS1_DUAL_KEYS : INSECTS2_DUAL_KEYS).map(String),
        version.dualRanges,
        version.sliderModes as Record<string, SliderMode> | undefined,
        version.dualSliderConfigs,
      );
      return;
    }

    if (option.stockIndex != null) {
      applyInsectsStockPreset(scope, option.stockIndex);
      onDualStateChange?.(
        (scope === 'insects1' ? INSECTS1_DUAL_KEYS : INSECTS2_DUAL_KEYS).map(String),
      );
    }
  }, [
    applyInsectsStockPreset,
    applyNumericPresetData,
    insects1PresetOptions,
    insects2PresetOptions,
    loadInsects1Preset,
    loadInsects2Preset,
    onDualStateChange,
  ]);

  const handleInsectsPresetSave = useCallback(async (scope: 'insects1' | 'insects2') => {
    const selectedValue = scope === 'insects1' ? selectedInsects1Preset : selectedInsects2Preset;
    const options = scope === 'insects1' ? insects1PresetOptions : insects2PresetOptions;
    const currentOption = options.find((option) => option.value === selectedValue);
    const defaultName = currentOption?.label || `${scope === 'insects1' ? 'Insects 1' : 'Insects 2'} Preset`;
    const targetName = await studioPrompt(`Name this ${scope === 'insects1' ? 'Insects 1' : 'Insects 2'} preset`,defaultName+' copy','Save copy',currentOption?.library==='user'?defaultName:undefined);
    if (!targetName) return;

    const savePreset = scope === 'insects1' ? saveInsects1Preset : saveInsects2Preset;
    const refreshPresetList = scope === 'insects1' ? refreshInsects1Presets : refreshInsects2Presets;
    const metadata = collectPresetDualMetadata(
      scope === 'insects1' ? INSECTS1_DUAL_KEYS : INSECTS2_DUAL_KEYS,
    );
    await savePreset(
      targetName,
      state,
      currentOption ? 'Updated from insects preset strip' : 'Saved from insects preset strip',
      undefined,
      metadata,
    );
    await refreshPresetList();

    const matchingStockIndex = INSECT_ENGINES.findIndex(
      (name) => name.trim().toLowerCase() === targetName.trim().toLowerCase(),
    );
    const selectedKey = matchingStockIndex >= 0 ? `stock:${matchingStockIndex}` : `user:${targetName}`;
    if (scope === 'insects1') setSelectedInsects1Preset(selectedKey);
    else setSelectedInsects2Preset(selectedKey);
  }, [
    collectPresetDualMetadata,
    insects1PresetOptions,
    insects2PresetOptions,
    refreshInsects1Presets,
    refreshInsects2Presets,
    saveInsects1Preset,
    saveInsects2Preset,
    selectedInsects1Preset,
    selectedInsects2Preset,
    state,
  ]);

  const ds = useCallback<EarthDualSliderRenderer>((
    key: keyof SliderState,
    label: string,
    fillColor: string,
    opts?: EarthDualSliderOptions,
  ) => {
    const sp = sliderProps(key);
    const q = (QUANTIZATION as Record<string, QuantizationRange>)[key as string];
    if (!q) return null;
    const max = opts?.max == null ? q.max : Math.max(q.min, Math.min(q.max, opts.max));
    const paramInfo = max === q.max ? q : { ...q, max };
    const boundedDualRange = sp.dualRange
      ? (() => {
          const min = Math.min(max, Math.max(q.min, sp.dualRange!.min));
          const rangeMax = Math.min(max, Math.max(q.min, sp.dualRange!.max));
          return { min: Math.min(min, rangeMax), max: Math.max(min, rangeMax) };
        })()
      : undefined;
    return (
      <DualSlider<keyof SliderState>
        label={label}
        value={state[key] as number}
        paramKey={key}
        paramInfo={paramInfo}
        quantizeFn={(_, v) => Math.min(max, quantize(key as string, v))}
        mode={sp.mode}
        dualRange={boundedDualRange}
        walkPosition={sp.walkPosition}
        isFlashing={sp.isFlashing}
        modulationConfig={sp.modulationConfig}
        shapeConfig={sp.shapeConfig}
        onChange={onParamChange}
        onCycleMode={sp.onCycleMode ?? (() => undefined)}
        onDualRangeChange={sp.onDualRangeChange ?? (() => undefined)}
        groupClassName="earth-slider-row"
        fillColor={fillColor}
        format={opts?.format}
        logarithmic={opts?.logarithmic}
      />
    );
  }, [onParamChange, sliderProps, state]);

  return (
    <EarthStudio
      state={state}
      ds={ds}
      sliderProps={sliderProps}
      isRunning={isRunning}
      onParamChange={onParamChange}
      onSelectChange={onSelectChange}
      getEarthTextureDebugState={getEarthTextureDebugState}
      textureDebugAvailable={textureDebugAvailable}
      water={{
        read:async value=>({...DEFAULT_STATE,...morphWaterPresets(Number(value),Number(value),0),
          padEnabled:false,waterEnabled:true,waterLevel:.8,waterMorphA:Number(value),waterMorphB:Number(value),waterMorph:0}),
        value: selectedWaterPreset,
        options: waterPresetOptions,
        load: handleWaterPresetLoad,
        select: handleWaterPresetSelect,
        save: handleWaterPresetSave,
        rate: handleWaterPresetRate,
      }}
      insects={[
        {
          read:value=>previewInsects(false,value),
          value: selectedInsects1Preset,
          options: insects1PresetOptions,
          load: value => handleInsectsPresetLoad('insects1', value),
          save: () => handleInsectsPresetSave('insects1'),
          rate: (option, rating) => handleInsectsPresetRate('insects1', option, rating),
        },
        {
          read:value=>previewInsects(true,value),
          value: selectedInsects2Preset,
          options: insects2PresetOptions,
          load: value => handleInsectsPresetLoad('insects2', value),
          save: () => handleInsectsPresetSave('insects2'),
          rate: (option, rating) => handleInsectsPresetRate('insects2', option, rating),
        },
      ]}
      kit={
        <PresetDropdown
          level="kit"
          scope="earthKit"
          presetOptions={earthKit}
          state={state}
          currentName={earthKitPresetName}
          onLoad={handleEarthKitPresetLoad}
          onStateChange={onStateChange}
          sliderModes={sliderModes}
          dualSliderRanges={dualSliderRanges}
          dualSliderConfigs={dualSliderConfigs}
          behaviorKeys={kitKeys}
          onDualStateChange={onDualStateChange}
          compact
        />
      }
    />
  );
}
