import { getMorphedRootNote } from './CircleOfFifths';
import { useCallback, useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { isAtEndpoint0, isAtEndpoint1 } from '../audio/morphUtils';
import type { DualSliderRange } from './DualSlider';
import { dualSliderConfigsEqual, type DualSliderConfig } from './sliderSystem/dualConfigReducer';
import type { ProductRuntimeParamUpdateOptions } from './useProductRuntimePresetSurface';
import type { SliderMode, SliderState } from './state';
import { collectMorphEndpointStates } from './morphEndpointAssets';
import { prepareSpectralFreezeCaptureForMorph } from './spectralFreezeGesture';
import { USER_PREFERENCE_KEYS } from './presetUtils';
import type { JourneyConfig,JourneyNode } from '../audio/journeyTypes';
import type { JourneySceneSnapshot } from '../presets/journeySceneSnapshot';

type JourneyMorphCoFViz = {
  isMorphing: boolean;
  startRoot: number;
  effectiveRoot: number;
  targetRoot: number;
  cofStep: number;
  totalSteps: number;
} | null;

type JourneyMorphPreset = {
  name: string;
  state: Partial<SliderState>;
};

type JourneyMorphResult = {
  state: SliderState;
  dualModes: Record<string, SliderMode>;
  dualRanges: Partial<Record<keyof SliderState, DualSliderRange>>;
  dualConfigs: Record<string, DualSliderConfig>;
  morphCoFInfo?: NonNullable<JourneyMorphCoFViz> | null;
};

type UseJourneyMorphRuntimeSurfaceOptions<TPreset extends JourneyMorphPreset> = {
  journeyPresetARef: MutableRefObject<TPreset | null>;
  journeyPresetBRef: MutableRefObject<TPreset | null>;
  journeyLastAppliedStateRef: MutableRefObject<SliderState | null>;
  journeyLastDualModesRef: MutableRefObject<Record<string, SliderMode>>;
  journeyLastDualRangesRef: MutableRefObject<Partial<Record<keyof SliderState, DualSliderRange>>>;
  journeyLastDualConfigsRef: MutableRefObject<Record<string, DualSliderConfig>>;
  journeyLastMorphPositionRef: MutableRefObject<number | null>;
  journeyLastMorphCoFVizRef: MutableRefObject<JourneyMorphCoFViz>;
  setState: Dispatch<SetStateAction<SliderState>>;
  dualConfigs: Record<string, DualSliderConfig | undefined>;
  setDualSliderConfigs: (configs: Record<string, DualSliderConfig>) => void;
  setMorphPresetA: Dispatch<SetStateAction<TPreset | null>>;
  setMorphPresetB: Dispatch<SetStateAction<TPreset | null>>;
  setMorphSlotAName: Dispatch<SetStateAction<string>>;
  setMorphSlotBName: Dispatch<SetStateAction<string>>;
  setMorphPosition: Dispatch<SetStateAction<number>>;
  setMorphCoFViz: Dispatch<SetStateAction<JourneyMorphCoFViz>>;
  setStatePresetName: Dispatch<SetStateAction<string>>;
  stateRef: MutableRefObject<SliderState>;
  journeyMorphDirectionRef: MutableRefObject<'toB' | 'toA'>;
  phraseLength: number | undefined;
  currentCofStep: number;
  effectiveRoot?: number;
  paused?: boolean;
  resolveSavedPresetByName: (presetName: string) => Promise<TPreset | null>;
  prepareJourneySnapshot?: (config:JourneyConfig)=>Promise<JourneySceneSnapshot<TPreset>>;
  handleLoadPresetFromList: (
    preset: TPreset,
    options: {
      forceApply: boolean;
      morphPositionOverride: number;
      skipJourneyOverridePrompt: boolean;
      isCurrent?: () => boolean;
    },
  ) => Promise<boolean>;
  lastAppliedPresetLoadRef: MutableRefObject<{
    preset: TPreset;
    state: SliderState;
  } | null>;
  prepareMorphSceneAssets: (states: readonly Record<string, unknown>[]) => Promise<void>;
  startJourneyPlayback: (state: SliderState, title: string, isCurrent?: () => boolean) => Promise<void>;
  lerpPresets: (
    presetA: TPreset,
    presetB: TPreset,
    t: number,
    currentCofStep?: number,
    capturedStartRoot?: number,
    direction?: 'toA' | 'toB',
  ) => JourneyMorphResult;
  scheduleProductRuntimeParamUpdate: (nextState: SliderState, options?: ProductRuntimeParamUpdateOptions) => void;
  startJourneyMorphClock: (callback: (now: number) => void) => void;
  stopJourneyMorphClock: () => void;
  setIsJourneyPlaying: Dispatch<SetStateAction<boolean>>;
  onPresetPoolLoad?: (preset: TPreset) => void;
};

type JourneyMorphRuntimeSurface = {
  applyJourneyDualSnapshot: (
    nextDualModes: Record<string, SliderMode>,
    nextDualRanges: Partial<Record<keyof SliderState, DualSliderRange>>,
    nextDualConfigs: Record<string, DualSliderConfig>,
  ) => void;
  commitJourneyRuntimeState: () => void;
  stopJourneyMorphPlayback: (commitRuntimeState?: boolean) => void;
  handleJourneyLoadPreset: (presetName: string, isCurrent: () => boolean,node?:JourneyNode,config?:JourneyConfig) => Promise<void>;
  handleJourneyMorphTo: (targetPresetName: string, durationPhrases: number, durationMs: number, getProgress: () => number,node?:JourneyNode) => Promise<void>;
};

export function continueJourneyRoot(startRoot: number, targetRoot: number, from: number, to: number, position: number) {
  const progress = from === to ? 1 : Math.max(0, Math.min(1, (position - from) / (to - from)));
  const { currentRoot: effectiveRoot, cofStep, totalSteps } = getMorphedRootNote(startRoot, targetRoot, 100 * progress);
  return { isMorphing: true, startRoot, targetRoot, effectiveRoot, cofStep, totalSteps };
}

export function useJourneyMorphRuntimeSurface<TPreset extends JourneyMorphPreset>({
  journeyPresetARef,
  journeyPresetBRef,
  journeyLastAppliedStateRef,
  journeyLastDualModesRef,
  journeyLastDualRangesRef,
  journeyLastDualConfigsRef,
  journeyLastMorphPositionRef,
  journeyLastMorphCoFVizRef,
  setState,
  dualConfigs,
  setDualSliderConfigs,
  setMorphPresetA,
  setMorphPresetB,
  setMorphSlotAName,
  setMorphSlotBName,
  setMorphPosition,
  setMorphCoFViz,
  setStatePresetName,
  stateRef,
  journeyMorphDirectionRef,
  phraseLength,
  currentCofStep,
  effectiveRoot,
  paused = false,
  resolveSavedPresetByName,
  prepareJourneySnapshot,
  handleLoadPresetFromList,
  lastAppliedPresetLoadRef,
  prepareMorphSceneAssets,
  startJourneyPlayback,
  lerpPresets,
  scheduleProductRuntimeParamUpdate,
  startJourneyMorphClock,
  stopJourneyMorphClock,
  setIsJourneyPlaying,
  onPresetPoolLoad,
}: UseJourneyMorphRuntimeSurfaceOptions<TPreset>): JourneyMorphRuntimeSurface {
  const morphGenerationRef = useRef(0);
  const liveRoot = useRef(effectiveRoot);
  liveRoot.current = effectiveRoot;
  const pausedRef = useRef(paused);
  const resumeCount = useRef(0);
  useEffect(() => {
    if (pausedRef.current && !paused) resumeCount.current++;
    pausedRef.current = paused;
  }, [paused]);
  useEffect(() => () => {
    morphGenerationRef.current += 1;
    stopJourneyMorphClock();
  }, [stopJourneyMorphClock]);
  const dualConfigsRef = useRef(dualConfigs);
  dualConfigsRef.current = dualConfigs;
  const applyJourneyDualSnapshot = useCallback((
    nextDualModes: Record<string, SliderMode>,
    _nextDualRanges: Partial<Record<keyof SliderState, DualSliderRange>>,
    nextDualConfigs: Record<string, DualSliderConfig>,
  ) => {
    const next: Record<string, DualSliderConfig> = {};
    for (const [key, config] of Object.entries(dualConfigsRef.current)) {
      if (config && !(key in nextDualModes)) next[key] = config;
    }
    Object.assign(next, nextDualConfigs);
    const previous = dualConfigsRef.current;
    if (Object.keys(previous).length === Object.keys(next).length &&
        Object.entries(next).every(([key, config]) => dualSliderConfigsEqual(previous[key], config))) return;
    dualConfigsRef.current = next;
    setDualSliderConfigs(next);
  }, [setDualSliderConfigs]);

  const commitJourneyRuntimeState = useCallback(() => {
    const nextState = journeyLastAppliedStateRef.current;
    if (nextState) {
      setState(nextState);
    }
    applyJourneyDualSnapshot(
      journeyLastDualModesRef.current,
      journeyLastDualRangesRef.current,
      journeyLastDualConfigsRef.current,
    );
    if (journeyLastMorphPositionRef.current !== null) {
      setMorphPosition(journeyLastMorphPositionRef.current);
    }
    setMorphCoFViz(journeyLastMorphCoFVizRef.current);
  }, [
    applyJourneyDualSnapshot,
    journeyLastAppliedStateRef,
    journeyLastDualModesRef,
    journeyLastDualRangesRef,
    journeyLastDualConfigsRef,
    journeyLastMorphCoFVizRef,
    journeyLastMorphPositionRef,
    setMorphCoFViz,
    setMorphPosition,
    setState,
  ]);

  const stopJourneyMorphPlayback = useCallback(
    (commitRuntimeState = false) => {
      morphGenerationRef.current += 1;
      stopJourneyMorphClock();
      if (commitRuntimeState) {
        commitJourneyRuntimeState();
      }
    },
    [commitJourneyRuntimeState, stopJourneyMorphClock],
  );

  const sessionSnapshotRef=useRef<JourneySceneSnapshot<TPreset>|null>(null);
  const handleJourneyLoadPreset = useCallback(
    async (presetName: string, isCurrent: () => boolean,node?:JourneyNode,config?:JourneyConfig) => {
      sessionSnapshotRef.current=null;
      if(config&&node&&prepareJourneySnapshot){const snapshot=await prepareJourneySnapshot(config);if(!isCurrent())return;if(!snapshot.isCurrent())throw new Error('Authenticated Journey session changed');sessionSnapshotRef.current=snapshot;}
      const preset = node&&sessionSnapshotRef.current?structuredClone(sessionSnapshotRef.current.nodes.get(node.id)):await resolveSavedPresetByName(presetName);
      if (!isCurrent()) return;
      if (!preset) throw new Error(`Journey preset not found: ${presetName}`);

      console.log('[Journey] Loading preset:', presetName);

      setMorphPosition(0);
      setMorphPresetB(null);
      setMorphSlotBName('');
      journeyMorphDirectionRef.current = 'toB';

      const loaded = await handleLoadPresetFromList(preset, {
        forceApply: true,
        morphPositionOverride: 0,
        skipJourneyOverridePrompt: true,
        isCurrent,
      });
      if (!isCurrent()) return;
      if (!loaded) throw new Error(`Journey preset could not load: ${presetName}`);
      const appliedPresetLoad = lastAppliedPresetLoadRef.current;
      const startPreset = appliedPresetLoad?.preset ?? preset;
      const startState = appliedPresetLoad?.state ?? stateRef.current;
      setStatePresetName(startPreset.name);

      journeyPresetARef.current = startPreset;
      journeyPresetBRef.current = null;
      journeyLastAppliedStateRef.current = startState;
      journeyLastDualModesRef.current = {};
      journeyLastDualRangesRef.current = {};
      journeyLastDualConfigsRef.current = {};
      journeyLastMorphPositionRef.current = 0;
      journeyLastMorphCoFVizRef.current = null;

      await startJourneyPlayback(startState, startPreset.name, isCurrent);
      if (isCurrent()) {
        journeyLastAppliedStateRef.current = stateRef.current;
        setIsJourneyPlaying(true);
      }
    },
    [
      handleLoadPresetFromList,
      journeyLastAppliedStateRef,
      journeyLastDualModesRef,
      journeyLastDualRangesRef,
      journeyLastDualConfigsRef,
      journeyLastMorphCoFVizRef,
      journeyLastMorphPositionRef,
      journeyMorphDirectionRef,
      journeyPresetARef,
      journeyPresetBRef,
      lastAppliedPresetLoadRef,
      resolveSavedPresetByName,
      prepareJourneySnapshot,
      setIsJourneyPlaying,
      setMorphPosition,
      setMorphPresetB,
      setMorphSlotBName,
      setStatePresetName,
      startJourneyPlayback,
      stateRef,
    ],
  );

  const handleJourneyMorphTo = useCallback(
    async (targetPresetName: string, durationPhrases: number, durationMs: number, getProgress: () => number,node?:JourneyNode) => {
      stopJourneyMorphPlayback(false);
      const generation = morphGenerationRef.current;
      try {
        const snapshot=sessionSnapshotRef.current;
        if(snapshot&&!snapshot.isCurrent())throw new Error('Authenticated Journey session changed');
        const preset = node&&snapshot?structuredClone(snapshot.nodes.get(node.id)):await resolveSavedPresetByName(targetPresetName);
        if (!preset) throw new Error(`Journey target preset not found: ${targetPresetName}`);

        if (generation !== morphGenerationRef.current) return;
        await prepareMorphSceneAssets(collectMorphEndpointStates(preset, journeyMorphDirectionRef.current === 'toB' ? journeyPresetARef.current : journeyPresetBRef.current));
        if (generation !== morphGenerationRef.current) return;
        const direction = journeyMorphDirectionRef.current;
        console.log('[Journey] Morphing to:', targetPresetName, 'over', durationPhrases, 'phrases', 'direction:', direction);

        console.log('[Journey] Morph duration:', durationMs, 'ms (', durationPhrases, 'phrases x', phraseLength ?? 16, 's)');

        // Direction determines whether the target preset is staged into A or B.
        const startPosition = direction === 'toB' ? 0 : 100;
        const endPosition = direction === 'toB' ? 100 : 0;

        if (direction === 'toB') {
          journeyPresetBRef.current = preset;
          setMorphPresetB(preset);
          setMorphSlotBName(preset.name);
        } else {
          journeyPresetARef.current = preset;
          setMorphPresetA(preset);
          setMorphSlotAName(preset.name);
        }

        const animPresetA = journeyPresetARef.current;
        const animPresetB = journeyPresetBRef.current;

        if (!animPresetA || !animPresetB) {
          console.warn('[Journey] Missing preset for morph. A:', animPresetA?.name, 'B:', animPresetB?.name);
          return;
        }

        let departureRoot = liveRoot.current;
        let departurePosition = startPosition;
        let resumes = resumeCount.current;
        let lastUIUpdate = 0;
        let lastRuntimeUpdate = -Infinity;
        let lastPosition: number | null = null;

        const animateMorph = (now: number) => {
          if (generation !== morphGenerationRef.current || pausedRef.current) return;
          const progress = Math.max(0, Math.min(1, getProgress()));

          const eased = progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;
          const rawPosition = startPosition + (endPosition - startPosition) * eased;
          const newPosition = Math.round(rawPosition * 10) / 10;

          if (resumes !== resumeCount.current) {
            resumes = resumeCount.current;
            departureRoot = liveRoot.current ?? journeyLastAppliedStateRef.current?.rootNote;
            departurePosition = lastPosition ?? startPosition;
            lastPosition = null;
          }
          if (now - lastRuntimeUpdate < 33 && progress < 1) return;
          if (newPosition === lastPosition && progress < 1) return;
          const previousPosition = lastPosition;
          lastRuntimeUpdate = now;
          lastPosition = newPosition;

          const morphResult = lerpPresets(
            animPresetA,
            animPresetB,
            newPosition,
            currentCofStep,
            departureRoot,
            direction,
          );
          // Keep the original A/B weights. Only the remaining circle route
          // restarts from the effective key reached while paused.
          if (departurePosition !== startPosition && departureRoot !== undefined) {
            const target = preset.state.rootNote ?? morphResult.state.rootNote;
            const route = continueJourneyRoot(departureRoot, target, departurePosition, endPosition, newPosition);
            morphResult.state.rootNote = route.effectiveRoot;
            morphResult.morphCoFInfo = route;
          }

          const previousSound = journeyLastAppliedStateRef.current ?? stateRef.current;
          const stateWithPrefs = prepareSpectralFreezeCaptureForMorph(morphResult.state, previousSound);
          const currentState = stateRef.current;
          for (const key of USER_PREFERENCE_KEYS) {
            (stateWithPrefs as unknown as Record<string, unknown>)[key] = currentState[key];
          }

          const atEndpoint = isAtEndpoint0(newPosition, true) || isAtEndpoint1(newPosition, true);
          const nextMorphCoFViz = atEndpoint ? null : morphResult.morphCoFInfo || null;
          journeyLastAppliedStateRef.current = stateWithPrefs;
          journeyLastDualModesRef.current = morphResult.dualModes;
          journeyLastDualRangesRef.current = morphResult.dualRanges;
          journeyLastDualConfigsRef.current = morphResult.dualConfigs;
          journeyLastMorphPositionRef.current = newPosition;
          journeyLastMorphCoFVizRef.current = nextMorphCoFViz;

          const publishHarmony = previousPosition === null || progress >= 1 || (previousPosition < 50) !== (newPosition < 50) ||
            previousSound.scaleMode !== stateWithPrefs.scaleMode || previousSound.manualScale !== stateWithPrefs.manualScale;
          scheduleProductRuntimeParamUpdate(stateWithPrefs, {
            reason: 'journey-morph-change',
            ...(publishHarmony ? { immediate: true } : {}),
          });

          const isVisible = document.visibilityState === 'visible';
          const shouldUpdateUI = isVisible && (now - lastUIUpdate >= 66 || progress >= 1);
          if (shouldUpdateUI) {
            lastUIUpdate = now;
            setState(stateWithPrefs);
            applyJourneyDualSnapshot(morphResult.dualModes, morphResult.dualRanges, morphResult.dualConfigs);
            setMorphPosition(newPosition);
            setMorphCoFViz(nextMorphCoFViz);
          }

          if (progress >= 1) {
            commitJourneyRuntimeState();
            setStatePresetName(preset.name);
            onPresetPoolLoad?.(preset);
            journeyMorphDirectionRef.current = direction === 'toB' ? 'toA' : 'toB';
            stopJourneyMorphPlayback(false);
          }
        };

        startJourneyMorphClock(animateMorph);
      } catch (error) {
        if (generation !== morphGenerationRef.current) return;
        console.error('[Journey] Morph failed:', error);
        stopJourneyMorphPlayback(true);
        setIsJourneyPlaying(false);
        throw error;
      }
    },
    [
      applyJourneyDualSnapshot,
      prepareMorphSceneAssets,
      setIsJourneyPlaying,
      commitJourneyRuntimeState,
      currentCofStep,
      journeyLastAppliedStateRef,
      journeyLastDualModesRef,
      journeyLastDualRangesRef,
      journeyLastDualConfigsRef,
      journeyLastMorphCoFVizRef,
      journeyLastMorphPositionRef,
      journeyMorphDirectionRef,
      journeyPresetARef,
      journeyPresetBRef,
      lerpPresets,
      onPresetPoolLoad,
      phraseLength,
      resolveSavedPresetByName,
      scheduleProductRuntimeParamUpdate,
      setMorphCoFViz,
      setMorphPosition,
      setMorphPresetA,
      setMorphPresetB,
      setMorphSlotAName,
      setMorphSlotBName,
      setStatePresetName,
      startJourneyMorphClock,
      stateRef,
      stopJourneyMorphPlayback,
    ],
  );

  return {
    applyJourneyDualSnapshot,
    commitJourneyRuntimeState,
    stopJourneyMorphPlayback,
    handleJourneyLoadPreset,
    handleJourneyMorphTo,
  };
}
