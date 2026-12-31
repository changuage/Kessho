import { studioNotice } from '../ui/shared/studioPrompt';
import { useCallback, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { isAtEndpoint0 } from '../audio/morphUtils';
import type { DualSliderRange } from './DualSlider';
import { applyPreset, type ApplyPresetOptions } from './presetUtils';
import type { SavedPreset, SliderMode, SliderState } from './state';
import { collectMorphEndpointStates } from './morphEndpointAssets';

type PresetEngineUpdateOptions = Pick<
  ApplyPresetOptions,
  'updateEngine' | 'resetCofDrift' | 'onUpdateEngine' | 'onResetCofDrift'
>;

type LoadPresetOptions = {
  forceApply?: boolean;
  morphPositionOverride?: number;
  skipFade?: boolean;
  skipJourneyOverridePrompt?: boolean;
  isCurrent?: () => boolean;
};

type UseSavedPresetLoadRuntimeSurfaceOptions<TPreset extends SavedPreset> = {
  state: SliderState;
  sliderModes: Record<string, SliderMode>;
  dualSliderRanges: Partial<Record<keyof SliderState, DualSliderRange>>;
  morphPresetB: TPreset | null;
  morphPosition: number;
  snowflakeActivated: boolean;
  setSnowflakeActivated: Dispatch<SetStateAction<boolean>>;
  hasLoadedPresetRef: MutableRefObject<boolean>;
  lastAppliedPresetLoadRef: MutableRefObject<{
    preset: TPreset;
    state: SliderState;
  } | null>;
  morphCapturedStateRef: MutableRefObject<SliderState | null>;
  morphCapturedDualRangesRef: MutableRefObject<Record<string, { min: number; max: number }> | null>;
  morphCapturedSliderModesRef: MutableRefObject<Record<string, SliderMode> | null>;
  setMorphPresetA: Dispatch<SetStateAction<TPreset | null>>;
  setMorphSlotAName: Dispatch<SetStateAction<string>>;
  setState: Dispatch<SetStateAction<SliderState>>;
  setStatePresetName: Dispatch<SetStateAction<string>>;
  resolveSavedPresetForLoad: (preset: TPreset) => Promise<TPreset | null>;
  fadeOutAndStopForPresetLoad: (preserveJourney?: boolean, isCurrent?: () => boolean) => Promise<void>;
  confirmOverrideArmedJourneyForStatePreset: (presetName: string) => Promise<boolean>;
  checkPresetCompatibility: (preset: TPreset) => string[];
  presetEngineUpdateOptions: PresetEngineUpdateOptions;
  syncCoreProductAppliedPreset: (nextState: SliderState) => void | Promise<void>;
  skipNextPresetLoadEngineSync: () => void;
  prepareMorphSceneAssets?: (states: readonly Record<string, unknown>[]) => Promise<void>;
  invalidateMorphInputs: () => void;
  applyDualRangesFromPreset: (
    dualRanges?: Record<string, { min: number; max: number }>,
    presetSliderModes?: Record<string, SliderMode>,
    presetDualConfigs?: SavedPreset['dualSliderConfigs'],
  ) => void;
  restoreEvolveConfigs: (preset: TPreset) => void;
  onPresetPoolLoad?: (preset: TPreset) => void;
  onRoutingMuteGroupsLoad?: (state: SavedPreset['routingMuteGroups']) => void;
};

type SavedPresetLoadRuntimeSurface<TPreset extends SavedPreset> = {
  handleLoadPresetFromList: (preset: TPreset, options?: LoadPresetOptions) => Promise<boolean>;
};

export function useSavedPresetLoadRuntimeSurface<TPreset extends SavedPreset>({
  state,
  sliderModes,
  dualSliderRanges,
  morphPresetB,
  morphPosition,
  snowflakeActivated,
  setSnowflakeActivated,
  hasLoadedPresetRef,
  lastAppliedPresetLoadRef,
  morphCapturedStateRef,
  morphCapturedDualRangesRef,
  morphCapturedSliderModesRef,
  setMorphPresetA,
  setMorphSlotAName,
  setState,
  setStatePresetName,
  resolveSavedPresetForLoad,
  fadeOutAndStopForPresetLoad,
  confirmOverrideArmedJourneyForStatePreset,
  checkPresetCompatibility,
  presetEngineUpdateOptions,
  syncCoreProductAppliedPreset,
  skipNextPresetLoadEngineSync,
  prepareMorphSceneAssets,
  invalidateMorphInputs,
  applyDualRangesFromPreset,
  restoreEvolveConfigs,
  onPresetPoolLoad,
  onRoutingMuteGroupsLoad,
}: UseSavedPresetLoadRuntimeSurfaceOptions<TPreset>): SavedPresetLoadRuntimeSurface<TPreset> {
  const captureCurrentMorphBasis = useCallback((): void => {
    morphCapturedStateRef.current = { ...state };
    const currentDualRanges: Record<string, { min: number; max: number }> = {};
    Object.keys(sliderModes).forEach((key) => {
      const range = dualSliderRanges[key as keyof SliderState];
      if (range) {
        currentDualRanges[key] = { min: range.min, max: range.max };
      }
    });
    morphCapturedDualRangesRef.current = currentDualRanges;
    morphCapturedSliderModesRef.current = { ...sliderModes };
  }, [
    dualSliderRanges,
    morphCapturedDualRangesRef,
    morphCapturedSliderModesRef,
    morphCapturedStateRef,
    sliderModes,
    state,
  ]);

  const warnAboutPresetCompatibility = useCallback((preset: TPreset): void => {
    const warnings = checkPresetCompatibility(preset);
    if (warnings.length === 0) return;
    console.warn('[Preset Compatibility]', warnings);
    setTimeout(() => {
      studioNotice(`⚠️ Preset Compatibility Notice:\n\n${warnings.join('\n')}`);
    }, 100);
  }, [checkPresetCompatibility]);

  const loadGenerationRef = useRef(0);
  const handleLoadPresetFromList = useCallback(
    async (preset: TPreset, options?: LoadPresetOptions): Promise<boolean> => {
      const generation = ++loadGenerationRef.current;
      const isCurrent = () => generation === loadGenerationRef.current && (options?.isCurrent?.() ?? true);
      // Resolve and validate authored state/assets before interrupting an active
      // performance, including the confirmation that would stop a Journey.
      if (!isCurrent()) return false;
      const resolvedPreset = await resolveSavedPresetForLoad(preset);
      if (!resolvedPreset || !isCurrent()) return false;
      await prepareMorphSceneAssets?.(collectMorphEndpointStates(resolvedPreset, options?.isCurrent ? null : morphPresetB));
      if (!isCurrent()) return false;
      if (!options?.skipJourneyOverridePrompt && !(await confirmOverrideArmedJourneyForStatePreset(resolvedPreset.name))) {
        return false;
      }
      if (!isCurrent()) return false;
      if (!options?.skipFade) {
        await fadeOutAndStopForPresetLoad(Boolean(options?.isCurrent), isCurrent);
        if (!isCurrent()) return false;
      }
      lastAppliedPresetLoadRef.current = null;

      invalidateMorphInputs();

      if (!snowflakeActivated) setSnowflakeActivated(true);
      hasLoadedPresetRef.current = true;

      captureCurrentMorphBasis();

      setMorphPresetA(resolvedPreset);
      setMorphSlotAName(resolvedPreset.name);
      warnAboutPresetCompatibility(resolvedPreset);

      const effectiveMorphPosition = options?.morphPositionOverride ?? morphPosition;
      const atEndpoint0 = isAtEndpoint0(effectiveMorphPosition, true);
      const shouldApplyPresetA = options?.forceApply || atEndpoint0 || !morphPresetB;

      if (shouldApplyPresetA) {
        const result = applyPreset(resolvedPreset, {
          loadMode: 'exact-as-saved',
          currentState: state,
          normalize: (current) => current,
          ...presetEngineUpdateOptions,
          updateEngine: false,
          resetCofDrift: false,
        });
        await syncCoreProductAppliedPreset(result.state);
        if (!isCurrent()) return false;
        skipNextPresetLoadEngineSync();
        setMorphPresetA(result.preset as TPreset);
        lastAppliedPresetLoadRef.current = {
          preset: result.preset as TPreset,
          state: result.state,
        };
        setState(result.state);
        setStatePresetName(resolvedPreset.name);
        onRoutingMuteGroupsLoad?.(result.preset.routingMuteGroups);
        applyDualRangesFromPreset(result.preset.dualRanges, result.preset.sliderModes, result.preset.dualSliderConfigs);
        restoreEvolveConfigs(result.preset as TPreset);
        onPresetPoolLoad?.(result.preset as TPreset);
      }

      return true;
    },
    [
      applyDualRangesFromPreset,
      captureCurrentMorphBasis,
      confirmOverrideArmedJourneyForStatePreset,
      fadeOutAndStopForPresetLoad,
      hasLoadedPresetRef,
      invalidateMorphInputs,
      lastAppliedPresetLoadRef,
      morphPosition,
      morphPresetB,
      onPresetPoolLoad,
      prepareMorphSceneAssets,
      presetEngineUpdateOptions,
      resolveSavedPresetForLoad,
      restoreEvolveConfigs,
      setMorphPresetA,
      setMorphSlotAName,
      setSnowflakeActivated,
      setState,
      setStatePresetName,
      syncCoreProductAppliedPreset,
      skipNextPresetLoadEngineSync,
      snowflakeActivated,
      state,
      onRoutingMuteGroupsLoad,
      warnAboutPresetCompatibility,
    ],
  );

  return { handleLoadPresetFromList };
}
