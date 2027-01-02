import { productEngine } from '../../audio/product/ProductEngineProxy';
import type { EvolvedOverrideDelivery, SequencerHomeCaptureRequest } from '../sequencer/evolvedLaneInbox';
import { useSequencerPlaybackPositions } from '../sequencer/useSequencerPlaybackPositions';
import { usePerformanceSession } from '../performanceSession';
import { DrumLaneStack } from './DrumLaneStack';
import { DrumPitchEditor } from './DrumPitchEditor';
import { MAX_SEQUENCER_SWING } from '../../audio/sequencerSwing';
/**
 * DrumPage — Top-level layout for the Drums tab.
 * Uses the generic useEuclideanSequencer hook for all sequencer state.
 * Renders the prototype's two-panel layout:
 *   .container → .sound-panel + .sequencer-panel
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '../sequencer/sequencer.css';
import './drums.css';
import type { SerializedStepOverrides, SliderMode, SliderState } from '../state';
import type { SliderRendererProps, SliderRuntimeRendererProps } from '../sliderSystem';
import type { DrumVoiceType } from '../../audio/drumSynth';
import type { DrumStepOverrides } from '../../audio/drumSeqTypes';
import type { ClockDivision } from '../../audio/drumSeqTypes';
import {
  SCALES,
  clampMidiNote,
  scaleDegreeToSemitone,
  semitoneToScaleDegree,
} from '../../audio/drumSeqTypes';
import { getPresetNames as getDrumPresetNames } from '../../audio/drumPresets';
import { DRUM_VOICES as VOICE_CONFIG, DRUM_VOICE_ORDER } from '../../audio/drumVoiceConfig';
import { useEuclideanSequencer, type EvolveConfig, type PitchSettings, type StepOverrides, type SubLaneKind, type SubLaneState } from '../sequencer/useEuclideanSequencer';
import SequencerChainRail, {
  createSequencerChainUiRuntimeState,
  useSequencerChainUiPosition,
} from '../sequencer/SequencerChainRail';
import { nativeLiveOverdubReceipt, useLiveOverdubRecorder } from '../sequencer/useLiveOverdubRecorder';
import { stepOverridesForEngineSubLaneState } from '../sequencer/engineStepOverrides';
import { clampNudge } from '../sequencer/nudgeTiming';
import {
  drumPitchBaseMidiFromState,
  drumPitchBounds,
  drumPitchUiValuesToEngineOffsets,
  evolvedDrumPitchOffsetToUiValue,
} from '../sequencer/drumPitchSequencer';
import { normalizeSequencerPitchSettings } from '../../audio/sequencerPitchSettings';
import { SequencerTimingControls } from '../sequencer/SequencerTimingControls';
import { SequencerPartTiming } from '../sequencer/SequencerPartTiming';
import DrumPanel from './DrumPanel';
import NumberStepper from '../sliderSystem/NumberStepper';
import { DrumKitRows, recordKitVoice, type EditKit } from './DrumKitRows';
import { kitAt, kitTriggers, setKitStep, updateKit, storeFluxPrint, recallDrumVariation, type DrumKit, type DrumVariationLane } from './drumKits';
import { defaults, projectFlux, normalizeFlux } from './flux';
import { FluxPanel } from './FluxPanel';
import { FluxStrip } from './FluxFlower';
import type { SequencerVariationId } from '../sequencer/SequencerVariationRail';
import { TakeDestinationSelect } from '../sequencer/TakeDestinationSelect';
import { nextTakeDestination } from '../sequencer/takeDestination';
import { GroovePanel } from './GroovePanel';
import type { GrooveTakeController } from './useGrooveTake';
import { DEFAULT_GROOVE } from '../../audio/groove';
import { SequencerSlider } from '../sequencer/SequencerSlider';
import { SliderPrimitive } from '../sliderSystem';
import { SEQUENCER_SUB_LANE_COLORS } from '../../designSystem/colors';
import './paperDrums.css';
import SeqLane from '../sequencer/lanes/SeqLane';
import PartLaneStack from '../sequencer/PartLaneStack';
import {
  DRUM_LANE_ENABLED_KEYS,
  applySequencerTransportPlan,
  drumLaneEnableTouchedAfterPresetRestore,
  planDrumSequencerTransportToggle,
} from '../sequencer/sequencerTransportPolicy';
import { useSliderHelp } from '../SliderHelpOverlay';
import { isEditableShortcutTarget } from '../keyboard/keyboardTargets';
import { allowsArmedDrumAuditionShortcut } from './drumAuditionShortcut';
import { useKeyboardScope } from '../keyboard/useKeyboardScope';
import { useVisualFeatureToggle } from '../hooks/useVisualFeatureToggle';
import { serializeStepOverrides } from '../sequencer/stepOverrideSerialization';
import {
  applySequencePresetEvolveConfigs,
  applySequencePresetClockDivs,
  applySequencePresetLinked,
  applySequencePresetOverrides,
  applySequencePresetPitchSettings,
  applySequencePresetSubLaneStates,
  applySequencePresetSwings,
  copySequenceLaneForPreset,
  copySequenceLaneStateForPreset,
  type SerializedSequenceLanePresetState,
} from '../sequencer/sequencePresetLane';
import {
  clampEuclideanSubLaneSteps,
  clampEuclideanTriggerSteps,
  EUCLIDEAN_STEP_MAX,
} from '../sequencer/sequencerLimits';
import { PresetDropdown } from '../../presets/PresetDropdown';
import { SEQUENCER_LANE_COLORS } from '../../designSystem/colors';
import { DRUM_EUCLIDEAN_LANE_COUNT } from '../../audio/sequencerLaneCounts';
import {
  EUCLIDEAN_PATTERN_SEQUENCE_STATE_KEY,
  EUCLIDEAN_PATTERN_STEP_OVERRIDES_KEY,
  applyEuclideanPatternToDrumLaneState,
  extractEuclideanPatternLaneDataFromDrumState,
} from '../../presets/euclideanPatternBank';
import type { PresetEntry } from '../../presets/types';
import type { UsePresetsOptions } from '../../presets/usePresets';

function makeDrumLaneArray<T>(factory: (laneIndex: number) => T): T[] {
  return Array.from({ length: DRUM_EUCLIDEAN_LANE_COUNT }, (_, laneIndex) => factory(laneIndex));
}

const LANE_CONFIGS = makeDrumLaneArray((laneIndex) => ({
  color: SEQUENCER_LANE_COLORS[laneIndex] ?? SEQUENCER_LANE_COLORS[0],
  name: `Kit ${laneIndex + 1}`,
}));



// ── Keyboard shortcuts: A S D F G H J → voice triggers ──
const KEY_TO_VOICE: Record<string, DrumVoiceType> = {
  a: 'sub', s: 'kick', d: 'click', f: 'beepHi', g: 'beepLo', h: 'noise', j: 'membrane',
};

const DRUM_TARGET_SUFFIX_BY_VOICE: Record<DrumVoiceType, string> = {
  sub: 'Sub',
  kick: 'Kick',
  click: 'Click',
  beepHi: 'BeepHi',
  beepLo: 'BeepLo',
  noise: 'Noise',
  membrane: 'Membrane',
};

function drumTargetParamForVoice(voice: DrumVoiceType): string {
  return `Target${DRUM_TARGET_SUFFIX_BY_VOICE[voice]}`;
}

function drumStepOverridesForEngineState(
  overrides: StepOverrides,
  subLaneStates: Record<SubLaneKind, SubLaneState>[],
  pitchSettings: PitchSettings[],
  baseState: SliderState,
): DrumStepOverrides {
  const convertedPitch = overrides.pitch.map((offsets, laneIdx) => {
    if (!offsets || !subLaneStates[laneIdx]?.pitch?.enabled) return null;
    const baseMidi = drumPitchBaseMidiFromState(baseState, laneIdx);
    return drumPitchUiValuesToEngineOffsets(
      offsets,
      pitchSettings[laneIdx],
      baseMidi,
    );
  });
  const expressionRanges = subLaneStates.map((laneState) => {
    const lane = laneState.expression;
    return lane.enabled && lane.valueMode === 'range'
      ? { min: Math.min(lane.rangeMin ?? 0.75, lane.rangeMax ?? 1), max: Math.max(lane.rangeMin ?? 0.75, lane.rangeMax ?? 1) }
      : null;
  });
  const morphRanges = subLaneStates.map((laneState) => {
    const lane = laneState.morph;
    return lane.enabled && lane.valueMode === 'range'
      ? { min: Math.min(lane.rangeMin ?? 0, lane.rangeMax ?? 1), max: Math.max(lane.rangeMin ?? 0, lane.rangeMax ?? 1) }
      : null;
  });
  const distanceRanges = subLaneStates.map((laneState) => {
    const lane = laneState.distance;
    return lane.enabled && lane.valueMode === 'range'
      ? { min: Math.min(lane.rangeMin ?? 0, lane.rangeMax ?? 1), max: Math.max(lane.rangeMin ?? 0, lane.rangeMax ?? 1) }
      : null;
  });
  return stepOverridesForEngineSubLaneState({
    ...overrides,
    pitch: convertedPitch,
    expressionRanges,
    morphRanges,
    distanceRanges,
  }, subLaneStates) as DrumStepOverrides;
}

type DrumKeyboardLane = 'trigger' | 'pitch' | 'expression' | 'morph' | 'distance' | 'nudge';
const DRUM_KEYBOARD_LANES: readonly DrumKeyboardLane[] = ['trigger', 'pitch', 'expression', 'morph', 'distance', 'nudge'] as const;

function makeDefaultKeyboardLaneSteps(): Record<DrumKeyboardLane, number[]> {
  return {
    trigger: makeDrumLaneArray(() => 0),
    pitch: makeDrumLaneArray(() => 0),
    expression: makeDrumLaneArray(() => 0),
    morph: makeDrumLaneArray(() => 0),
    distance: makeDrumLaneArray(() => 0),
    nudge: makeDrumLaneArray(() => 0),
  };
}

function convertDrumPitchValuesForMode(
  values: readonly number[],
  settings: PitchSettings,
  nextMode: PitchSettings['mode'],
): number[] {
  if (settings.mode === nextMode || settings.mode === 'noteRange' || nextMode === 'noteRange') {
    return values.map((value) => Math.round(value));
  }
  const intervals = SCALES[settings.scale] || SCALES.Major || [0, 2, 4, 5, 7, 9, 11];
  if (nextMode === 'notes') {
    return values.map((degree) => clampMidiNote(settings.root + scaleDegreeToSemitone(degree, intervals)));
  }
  return values.map((midi) => semitoneToScaleDegree(clampMidiNote(midi) - settings.root, intervals));
}

function getDrumKeyboardLane(openLane: string): DrumKeyboardLane {
  if (openLane === 'pitch' || openLane === 'expression' || openLane === 'morph' || openLane === 'distance' || openLane === 'nudge') return openLane;
  return 'trigger';
}

export interface DrumPageProps {
  grooveTake: GrooveTakeController;
  setEvolveTriggerCallback: (callback: ((laneIndex: number) => void) | null) => void;
  resetEvolveHome: (laneIdx: number) => void;
  diceLane?: (laneIdx: number, intensity: number) => void;
  initialEvolveConfigs?: EvolveConfig[];
  state: SliderState;
  isMobile: boolean;
  isRunning: boolean;
  expandedPanels: Set<string>;
  onParamChange: (key: keyof SliderState, value: number) => void;
  onSelectChange: (key: keyof SliderState, value: SliderState[keyof SliderState]) => void;
  onStateChange: React.Dispatch<React.SetStateAction<SliderState>>;
  onRequestPlaybackStart?: (statePatch?: Partial<SliderState>) => Promise<boolean>;
  drumLaneEnableTouchedRef?: React.MutableRefObject<boolean>;
  togglePanel: (id: string) => void;
  sliderProps: (paramKey: keyof SliderState) => SliderRuntimeRendererProps<keyof SliderState>;
  sliderModes?: Record<string, SliderMode>;
  dualSliderRanges?: Record<string, { min: number; max: number }>;
  onDualStateChange?: (
    relevantKeys: string[],
    dualRanges?: Record<string, { min: number; max: number }>,
    sliderModes?: Record<string, SliderMode>,
  ) => void;
  triggerVoice: (voice: DrumVoiceType) => void;
  previewTriggerVoice?: (voice: DrumVoiceType, externalState: SliderState, velocity?: number) => void;
  getAnalyserNode?: (voice: DrumVoiceType) => AnalyserNode | undefined;
  preloadAudioEngine?: () => Promise<unknown>;
  setStepPositionCallback: (callback: ((steps: number[], hitCounts: number[]) => void) | null) => void;
  setTriggerCallback: (callback: ((voice: string, velocity: number) => void) | null) => void;
  captureEvolveHome?: (laneIdx: number, pitchState?: SubLaneState | null, request?: SequencerHomeCaptureRequest) => void;
  beginHomeCapture?: (laneIndex: number) => SequencerHomeCaptureRequest;
  SliderComponent: React.ComponentType<SliderRendererProps<keyof SliderState>>;
  /** Called when evolve configs change, so parent can sync to audio engine */
  onEvolveConfigsChange?: (configs: EvolveConfig[]) => void;
  /** Preset version counter for triggering UI reset on preset load */
  presetVersion?: number;
  /** Called when step overrides change, so parent can sync to audio engine */
  onStepOverridesChange?: (overrides: DrumStepOverrides, subLaneStates?: Record<SubLaneKind, SubLaneState>[], laneIndices?: readonly number[]) => void;
  /** Called with unconverted UI step overrides for preset round trips */
  onRawStepOverridesChange?: (overrides: StepOverrides) => void;
  /** Initial step overrides to restore across tab switches */
  initialStepOverrides?: StepOverrides;
  /** Initial sub-lane states to restore across tab switches */
  initialSubLaneStates?: Record<SubLaneKind, SubLaneState>[];
  /** Called when sub-lane states change, so parent can persist across tab switches */
  onSubLaneStatesChange?: (states: Record<SubLaneKind, SubLaneState>[], live?: Record<SubLaneKind, SubLaneState>[]) => void;
  /** Initial pitch mode/root/scale settings to restore across tab switches */
  initialPitchSettings?: PitchSettings[];
  /** Called when pitch settings change, so parent can persist across tab switches */
  onPitchSettingsChange?: (settings: PitchSettings[], live?: PitchSettings[]) => void;
  /** Evolved step overrides pushed from audio engine (for visual sync) */
  evolvedOverrides?: EvolvedOverrideDelivery;
  /** Called when per-lane clock divisions change */
  onClockDivsChange?: (divs: ClockDivision[]) => void;
  initialClockDivs?: ClockDivision[];
  /** Called when per-lane swing amounts change */
  onSwingsChange?: (swings: number[]) => void;
  initialSwings?: number[];
  onLinkedChange?: (linked: boolean[]) => void;
  initialLinked?: boolean[];

}

const DrumPage: React.FC<DrumPageProps> = (props) => {
  const Slider = props.SliderComponent;
  const {
    state,
    isMobile,
    isRunning,
    expandedPanels,
    onParamChange,
    onSelectChange,
    onRequestPlaybackStart,
    drumLaneEnableTouchedRef: sharedDrumLaneEnableTouchedRef,
    togglePanel,
    sliderProps,
    sliderModes,
    dualSliderRanges,
    onDualStateChange,
    triggerVoice,
    previewTriggerVoice,
    getAnalyserNode,
    preloadAudioEngine,
    setStepPositionCallback,
    setTriggerCallback,
    captureEvolveHome,
    SliderComponent,
    onEvolveConfigsChange,
    onStepOverridesChange,
    onRawStepOverridesChange,
    initialStepOverrides,
    initialSubLaneStates,
    onSubLaneStatesChange,
    initialPitchSettings,
    onPitchSettingsChange,
    onClockDivsChange,
    initialClockDivs,
    onSwingsChange,
    initialSwings,
    onLinkedChange,
    initialLinked,
  } = props;
  const onStateChange = props.onStateChange;
  const evolvedOverrides = props.evolvedOverrides;
  const { grooveTake, resetEvolveHome, diceLane, initialEvolveConfigs } = props;
  const [diceIntensity, setDiceIntensity] = useState(0.5);
  const [evolveFlashing, setEvolveFlashing] = useState<boolean[]>(()=>makeDrumLaneArray(()=>false));
  const evolveTimers=useRef<Array<number|null>>(makeDrumLaneArray(()=>null));
  useEffect(()=>{
    props.setEvolveTriggerCallback(i=>{
      if (document.visibilityState!=='visible'||i<0||i>=DRUM_EUCLIDEAN_LANE_COUNT)return;
      setEvolveFlashing(prev=>prev.map((v,j)=>j===i?true:v));
      const prev=evolveTimers.current[i];if(prev)window.clearTimeout(prev);
      evolveTimers.current[i]=window.setTimeout(()=>{setEvolveFlashing(prev=>prev.map((v,j)=>j===i?false:v));evolveTimers.current[i]=null},180);
    });
    return ()=>{props.setEvolveTriggerCallback(null);evolveTimers.current.forEach(timer=>{if(timer)window.clearTimeout(timer)});};
  },[props.setEvolveTriggerCallback]);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const presetVersion = props.presetVersion;

  const { announceHelp } = useSliderHelp();
  const drumLiveVizToggle = useVisualFeatureToggle(
    'kessho.visualizers.drumLiveCapture.enabled',
    false,
  );

  const [keyboardLaneSteps, setKeyboardLaneSteps] = useState<Record<DrumKeyboardLane, number[]>>(() => makeDefaultKeyboardLaneSteps());
  const [showLibrary, setShowLibrary] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [triggerStampReady, setTriggerStampReady] = useState(false);
  const [triggerStampMode, setTriggerStampMode] = useState(false);
  const [triggerStampPickSource, setTriggerStampPickSource] = useState(false);
  const [triggerStampSummary, setTriggerStampSummary] = useState('');
  const { playheads, hitCounts } = useSequencerPlaybackPositions(
    'drum', setStepPositionCallback, isRunning && state.drumEnabled && state.drumEuclidMasterEnabled,
  );
  const leftShiftHeldRef = useRef(false);
  const zHeldRef = useRef(false);
  const localDrumLaneEnableTouchedRef = useRef(false);
  const drumLaneEnableTouchedRef = sharedDrumLaneEnableTouchedRef ?? localDrumLaneEnableTouchedRef;
  const previousPresetVersionRef = useRef(presetVersion);
  const auditionVoice = useCallback((voice: DrumVoiceType) => {
    if (!isRunning && !state.drumEnabled && state.drumLevel === 0 && previewTriggerVoice) {
      previewTriggerVoice(voice, { ...state, drumLevel: 0.35 }, 0.84);
    } else triggerVoice(voice);
  }, [isRunning, state, previewTriggerVoice, triggerVoice]);
  const triggerVoiceRef = useRef(auditionVoice);
  triggerVoiceRef.current = auditionVoice;

  const bindHelp = useCallback((helpKey: string, options: { label?: string } = {}) => ({
    onMouseEnter: () => announceHelp(helpKey, options),
    onPointerDown: () => announceHelp(helpKey, options),
    onFocus: () => announceHelp(helpKey, options),
  }), [announceHelp]);

  // ── Shared Euclidean pattern bank ──
  const [euclidPresetNames, setEuclidPresetNames] = useState<Array<string | undefined>>(() => makeDrumLaneArray(() => undefined));
  const [kitPresetName, setKitPresetName] = useState<string | undefined>();
  const setEuclidPresetNameForLane = useCallback((laneIdx: number, name: string | undefined) => {
    setEuclidPresetNames(prev => prev.map((value, index) => (index === laneIdx ? name : value)));
  }, []);
  const handleKitPresetLoad = useCallback((entry: PresetEntry, _data: Record<string, unknown>) => {
    setKitPresetName(entry.name);
  }, []);
  // ── Reusable sequencer hook ──
  const drumCursor = usePerformanceSession()?.drums;
  const seq = useEuclideanSequencer({
    initialPartIndex: drumCursor?.index,
    state,
    onParamChange,
    onSelectChange,
    prefix: 'drum',
    laneCount: DRUM_EUCLIDEAN_LANE_COUNT,
    lanes: LANE_CONFIGS,
    playheads,
    hitCounts,
    evolveFlashing,
    initialStepOverrides,
    initialSubLaneStates,
    initialPitchSettings,
    initialEvolveConfigs,
    initialClockDivs,
    initialSwings,
    initialLinked,
    resetKey: presetVersion,
  });

  React.useLayoutEffect(() => {
    if (drumCursor) drumCursor.index = seq.activeTab;
  }, [drumCursor, seq.activeTab]);

  const auditionDrumPresetPreview = useCallback((voice: DrumVoiceType, previewState: SliderState) => {
    previewTriggerVoice?.(voice, previewState, 0.84);
  }, [previewTriggerVoice]);

  const setDrumPitchMode = useCallback((laneIdx: number, mode: PitchSettings['mode'], scale?: PitchSettings['scale']) => {
    const baseMidi = drumPitchBaseMidiFromState(state, laneIdx);
    const currentSettings = seq.pitchSettings[laneIdx] ?? { mode: 'semitones' as const, root: baseMidi, scale: 'Chromatic' as const };
    if (currentSettings.mode !== mode) {
      seq.setStepOverrides((previous) => ({
        ...previous,
        pitch: previous.pitch.map((values, index) => (
          index === laneIdx && values
            ? convertDrumPitchValuesForMode(values, scale ? {...currentSettings, scale} : currentSettings, mode)
            : values
        )),
      }));
    }
    seq.setPitchSettings((previous) => previous.map((settings, index) => (
      index === laneIdx ? { ...settings, mode, scale: scale ?? settings.scale } : settings
    )));
  }, [seq, state]);

  const drumChainRuntimeState = React.useMemo(
    () => createSequencerChainUiRuntimeState('drum', state as unknown as Record<string, unknown>, seq.clockDivs),
    [state, seq.clockDivs],
  );
  const drumChainPosition = useSequencerChainUiPosition({
    kind: 'drum',
    state: drumChainRuntimeState,
    chain: state.drumSequencerChain,
    running: isRunning,
  });
  const setDrumSequencerChain = useCallback(
    (chain: SliderState['drumSequencerChain']) => {
      onSelectChange('drumSequencerChain', chain);
    },
    [onSelectChange],
  );

  const drumEuclideanPatternOptions = React.useMemo<UsePresetsOptions[]>(() => LANE_CONFIGS.map((_, laneIdx) => ({
    customExtract: (currentState) => {
      const stepOverrides = serializeStepOverrides(copySequenceLaneForPreset(seq.stepOverrides, laneIdx));
      const sequenceState = copySequenceLaneStateForPreset({
        laneIdx,
        subLaneStates: seq.subLaneStates,
        clockDivs: seq.clockDivs,
        swings: seq.swings,
        linked: seq.linked,
        evolveConfigs: seq.evolveConfigs,
        pitchSettings: seq.pitchSettings,
      });
      const kit = currentState.drumKits[laneIdx];
      return {
        ...extractEuclideanPatternLaneDataFromDrumState(currentState, laneIdx),
        ...(kit?.mode==='flux' ? { drumFluxSettings: kit.flux } : {}),
        ...(stepOverrides ? { [EUCLIDEAN_PATTERN_STEP_OVERRIDES_KEY]: stepOverrides } : {}),
        [EUCLIDEAN_PATTERN_SEQUENCE_STATE_KEY]: sequenceState,
      };
    },
    customApply: (currentState, data) => {
      const next = applyEuclideanPatternToDrumLaneState(currentState, data, laneIdx);
      const raw = data.drumFluxSettings;
      const flux = raw && typeof raw==='object' ? normalizeFlux(raw) : undefined;
      return {...next, drumKits:updateKit(currentState.drumKits,laneIdx,kit=>flux ? {...kit,mode:'flux',flux} : kit.mode==='flux' ? {...kit,mode:undefined} : kit)};
    },
  })), [seq.clockDivs, seq.evolveConfigs, seq.linked, seq.pitchSettings, seq.stepOverrides, seq.subLaneStates, seq.swings]);

  const pendingSequenceHomeCaptureRef = useRef(new Map<number, SequencerHomeCaptureRequest | undefined>());
  const sequenceLoadCallbackGuardUntilRef = useRef<number[]>(Array.from({ length: LANE_CONFIGS.length }, () => 0));
  const pendingSequenceResetHomeRef = useRef(new Set<number>());
  const sequencePitchHomeRef = useRef<(PitchSettings | null)[]>(makeDrumLaneArray(() => null));
  const sequenceSubLaneHomeRef = useRef<(Record<SubLaneKind, SubLaneState> | null)[]>(makeDrumLaneArray(() => null));
  const [sequenceHomeCaptureVersion, setSequenceHomeCaptureVersion] = useState(0);
  const handleEuclidSequenceLoad = useCallback((laneIdx: number, entry: PresetEntry, data: Record<string, unknown>) => {
    pendingSequenceResetHomeRef.current.delete(laneIdx);
    // Product uses an actual lane capture receipt; reference-only playback
    // does not expose that receipt and keeps its narrow legacy guard.
    const request = props.beginHomeCapture?.(laneIdx);
    sequenceLoadCallbackGuardUntilRef.current[laneIdx] = request ? 0 : performance.now() + 10000;
    setEuclidPresetNameForLane(laneIdx, entry.name);
    const stepOverrides = data[EUCLIDEAN_PATTERN_STEP_OVERRIDES_KEY] as SerializedStepOverrides | undefined;
    const sequenceState = data[EUCLIDEAN_PATTERN_SEQUENCE_STATE_KEY] as SerializedSequenceLanePresetState | undefined;
    seq.setStepOverrides((current) => applySequencePresetOverrides(current, stepOverrides ?? {}, laneIdx));
    seq.setSubLaneStates((current) => {
      const next = applySequencePresetSubLaneStates(current, sequenceState, laneIdx, stepOverrides);
      sequenceSubLaneHomeRef.current[laneIdx] = next[laneIdx] ?? null;
      return next;
    });
    seq.setClockDivs((current) => applySequencePresetClockDivs(current, sequenceState, laneIdx));
    seq.setSwings((current) => applySequencePresetSwings(current, sequenceState, laneIdx));
    seq.setLinked((current) => applySequencePresetLinked(current, sequenceState, laneIdx));
    seq.setEvolveConfigs(current => applySequencePresetEvolveConfigs(current, sequenceState, laneIdx, "drum"));
    const nextPitchSettings = applySequencePresetPitchSettings(seq.pitchSettings, sequenceState, laneIdx);
    seq.setPitchSettings(nextPitchSettings);
    sequencePitchHomeRef.current[laneIdx] = nextPitchSettings[laneIdx] ?? null;
    pendingSequenceHomeCaptureRef.current.set(laneIdx, request);
    setSequenceHomeCaptureVersion((version) => version + 1);
  }, [props.beginHomeCapture, seq, setEuclidPresetNameForLane]);

  const renderSequencePresetControl = useCallback((laneIdx: number) => (
    <div className="seq-sequence-preset-control" onClick={(e) => e.stopPropagation()}>
      <span className="seq-sequence-preset-label">Sequence</span>
      <PresetDropdown
        key={`drum-sequence-${laneIdx}`}
        level="engine"
        scope="euclideanPattern" patternKind="drum"
        state={state}
        currentName={euclidPresetNames[laneIdx]}
        onLoad={(entry: PresetEntry, data: Record<string, unknown>) => handleEuclidSequenceLoad(laneIdx, entry, data)}
        onStateChange={onStateChange}
        presetOptions={drumEuclideanPatternOptions[laneIdx]}
        showSaveButton
        saveButtonLabel="Save Sequence"
        saveDialogTitle="Save Sequence"
        defaultSaveName={`${LANE_CONFIGS[laneIdx]?.name ?? `Seq ${laneIdx + 1}`} Sequence`}
        showFileButtons={false}
        compact
        className="seq-sequence-preset-dropdown"
      />
    </div>
  ), [drumEuclideanPatternOptions, euclidPresetNames, handleEuclidSequenceLoad, onStateChange, state]);

  const handleResetEvolveHome = (laneIdx: number) => {
    sequenceLoadCallbackGuardUntilRef.current[laneIdx] = 0;
    pendingSequenceResetHomeRef.current.add(laneIdx);
    resetEvolveHome(laneIdx);
  };
  const handleDiceEvolveLane = (laneIdx: number, intensity: number) => {
    sequenceLoadCallbackGuardUntilRef.current[laneIdx] = 0;
    diceLane?.(laneIdx, intensity);
  };

  // Sync evolve configs to audio engine when they change
  const evolveConfigsRef = useRef(seq.evolveConfigs);
  useEffect(() => {
    if (evolveConfigsRef.current !== seq.evolveConfigs) {
      evolveConfigsRef.current = seq.evolveConfigs;
      onEvolveConfigsChange?.(seq.evolveConfigs);
    }
  }, [seq.evolveConfigs, onEvolveConfigsChange]);

  // Merge evolved overrides from audio engine into visualizer state
  useEffect(() => {
    for (const { laneIndex, data, swing, subLaneStates } of evolvedOverrides?.drain() ?? []) {
      if (performance.now() < (sequenceLoadCallbackGuardUntilRef.current[laneIndex] ?? 0)) continue;
      const restoredPitchSettings = data.pitchSettings?.[laneIndex]
        ? normalizeSequencerPitchSettings(data.pitchSettings[laneIndex], seq.pitchSettings[laneIndex]) as PitchSettings
        : null;
      // The Product host captures a genuinely accepted manual Dice as the new
      // Reset home. Keep the corresponding authored UI configuration, rather
      // than restoring an older loaded preset's disabled lanes or pitch mode.
      if (data.manualDiceHome === true) {
        const authored = seq.subLaneStates[laneIndex];
        if (authored) sequenceSubLaneHomeRef.current[laneIndex] = Object.fromEntries(
          Object.entries(authored).map(([key, value]) => [key, { ...value }]),
        ) as Record<SubLaneKind, SubLaneState>;
        const pitchHome = restoredPitchSettings ?? seq.pitchSettings[laneIndex];
        if (pitchHome) sequencePitchHomeRef.current[laneIndex] = { ...pitchHome };
      }
      const restoreSequenceHome = data.manualDiceHome !== true && pendingSequenceResetHomeRef.current.delete(laneIndex);
      const effectiveRestoredPitchSettings = restoreSequenceHome
        ? sequencePitchHomeRef.current[laneIndex] ?? restoredPitchSettings
        : restoredPitchSettings;
      const sequenceHome = sequenceSubLaneHomeRef.current[laneIndex];
      const effectiveSubLaneStates = sequenceHome
        ? Object.fromEntries(Object.entries(sequenceHome).map(([key, value]) => [
            key,
            { ...((subLaneStates as Record<string, Partial<SubLaneState>> | undefined)?.[key] ?? {}), ...value },
          ])) as Partial<Record<SubLaneKind, Partial<SubLaneState>>>
        : subLaneStates;
      if (effectiveRestoredPitchSettings && restoreSequenceHome) {
        seq.setPitchSettings(prev => prev.map((settings, index) => (index === laneIndex ? effectiveRestoredPitchSettings : settings)));
      }
      if (typeof swing === 'number' && Number.isFinite(swing)) {
        seq.setSwings(prev => prev.map((value, index) => (index === laneIndex ? swing : value)));
      }
      if (restoreSequenceHome && effectiveSubLaneStates && typeof effectiveSubLaneStates === 'object') {
        seq.setSubLaneStates(prev => prev.map((laneState, index) => (
          index === laneIndex
            ? {
                ...laneState,
                ...Object.fromEntries(Object.entries(effectiveSubLaneStates).map(([key, patch]) => [
                  key,
                  { ...laneState[key as SubLaneKind], ...(patch ?? {}) },
                ])) as Record<SubLaneKind, SubLaneState>,
              }
            : laneState
        )));
      }
      seq.setStepOverrides(prev => {
        const next = { ...prev };
        if (data.triggerToggles?.[laneIndex] != null) {
          const arr = [...prev.triggerToggles];
          arr[laneIndex] = new Map(data.triggerToggles[laneIndex]);
          next.triggerToggles = arr;
        }
        const keys = ['probability', 'ratchet', 'trigCondition', 'expression', 'pitch', 'morph', 'distance', 'nudge', 'slice', 'reverse'] as const;
        for (const key of keys) {
          if (data[key] && data[key]![laneIndex] != null) {
            const arr = [...prev[key]];
            const values = data[key]![laneIndex];
            arr[laneIndex] = key === 'pitch' && Array.isArray(values)
              ? (values as number[]).map((value) => evolvedDrumPitchOffsetToUiValue(value, restoredPitchSettings ?? seq.pitchSettings[laneIndex], drumPitchBaseMidiFromState(state, laneIndex)))
              : values;
            (next as Record<string, unknown>)[key] = arr;
          }
        }
        const rangeKeys = ['expressionRanges', 'morphRanges', 'distanceRanges'] as const;
        for (const key of rangeKeys) {
          if (data[key]?.[laneIndex] != null) {
            const arr = [...(prev[key] ?? makeDrumLaneArray(() => null))];
            arr[laneIndex] = data[key]![laneIndex];
            (next as Record<string, unknown>)[key] = arr;
          }
        }
        const directionKeys = ['expressionDirection', 'pitchDirection', 'morphDirection', 'distanceDirection', 'nudgeDirection', 'sliceDirection', 'reverseDirection'] as const;
        for (const key of directionKeys) {
          if (data[key]?.[laneIndex] != null) {
            const arr = [...prev[key]];
            arr[laneIndex] = data[key]![laneIndex] ?? null;
            next[key] = arr;
          }
        }
        return next;
      });
      if (!sequenceHome) {
        seq.setSubLaneStates(prev => prev.map((laneState, index) => {
          if (index !== laneIndex) return laneState;
          const nextLane = { ...laneState };
          const lengthFields = {
            expression: data.expression?.[laneIndex]?.length,
            pitch: data.pitch?.[laneIndex]?.length,
            morph: data.morph?.[laneIndex]?.length,
            distance: data.distance?.[laneIndex]?.length,
            nudge: data.nudge?.[laneIndex]?.length,
            slice: data.slice?.[laneIndex]?.length,
            reverse: data.reverse?.[laneIndex]?.length,
          } as const;
          const directionFields = {
            expression: data.expressionDirection?.[laneIndex],
            pitch: data.pitchDirection?.[laneIndex],
            morph: data.morphDirection?.[laneIndex],
            distance: data.distanceDirection?.[laneIndex],
            nudge: data.nudgeDirection?.[laneIndex],
            slice: data.sliceDirection?.[laneIndex],
            reverse: data.reverseDirection?.[laneIndex],
          } as const;
          for (const lane of ['expression', 'pitch', 'morph', 'distance', 'nudge', 'slice', 'reverse'] as const) {
            const steps = lengthFields[lane];
            const direction = directionFields[lane];
            if (steps == null && direction == null) continue;
            nextLane[lane] = {
              ...nextLane[lane],
              ...(typeof steps === 'number' ? { steps } : {}),
              ...(direction ? { direction } : {}),
            };
          }
          return nextLane;
        }));
      }
    }
  }, [evolvedOverrides, seq, state]);

  const routes = seq.sequencerModels.map(model => DRUM_VOICE_ORDER.filter(v => model.sources[v]));
  const assigned = routes.reduce((mask, voices, i) => voices.length ? mask | (1 << i) : mask, 0);
  const firstAssigned = routes.findIndex(voices => voices.length);
  const firstFree = routes.findIndex(voices => !voices.length);
  const hasSelection = Boolean(routes[seq.activeTab]?.length);
  const [cycles,setCycles] = useState<number[]>([]);
  const lastHeads = useRef<number[]>([]);
  useEffect(() => {
    const previous = lastHeads.current;
    lastHeads.current = seq.playheads;
    if (!isRunning || !state.drumEuclidMasterEnabled) return;
    const wrapped = state.drumKits.map((kit,i) => Boolean(assigned & (1 << i)) && kit.mode === 'flux' && kit.flux?.y && !kit.flux.frozen
      && (seq.playheads[i] ?? -1) >= 0 && (seq.playheads[i] ?? 0) < (previous[i] ?? -1));
    if (wrapped.some(Boolean)) setCycles(old=>wrapped.map((advance,i)=>(old[i]??0)+(advance?1:0)));
  },[assigned,seq.playheads,state.drumKits,isRunning,state.drumEuclidMasterEnabled]);
  useEffect(()=>setCycles([]),[presetVersion]);
  // Other sound controls change frequently. A pitch base is the only sound
  // input to the drum lane projection.
  const pitchBases = seq.sequencerModels.map((_,i)=>drumPitchBaseMidiFromState(state,i)).join(',');
  const live = useMemo(()=>projectFlux(state,seq.stepOverrides,seq.subLaneStates,seq.pitchSettings,cycles,undefined,assigned),
    [assigned,state.drumKits,pitchBases,seq.stepOverrides,seq.subLaneStates,seq.pitchSettings,cycles]);
  const engineLaneSignaturesRef = useRef<string[]>([]);
  useEffect(()=>{onRawStepOverridesChange?.(seq.stepOverrides)},[seq.stepOverrides,onRawStepOverridesChange]);
  useEffect(() => {
    const signatures = live.lanes.map((sub,i)=>JSON.stringify([
      state.drumKits[i]?.mode,serializeStepOverrides(copySequenceLaneForPreset(live.overrides,i)),sub,live.pitch[i],drumPitchBaseMidiFromState(state,i),
    ]));
    const changed = signatures.flatMap((sign,i)=>engineLaneSignaturesRef.current[i]!==sign?[i]:[]);
    if (!changed.length) return;
    engineLaneSignaturesRef.current=signatures;
    onSubLaneStatesChange?.(seq.subLaneStates,live.lanes);
    onPitchSettingsChange?.(seq.pitchSettings,live.pitch);
    onStepOverridesChange?.(drumStepOverridesForEngineState(live.overrides,live.lanes,live.pitch,state),live.lanes,changed);
  },[live,seq.subLaneStates,seq.pitchSettings,onSubLaneStatesChange,onPitchSettingsChange,onStepOverridesChange]);

  // Sync per-lane clock divisions to audio engine
  const clockDivsRef = useRef(seq.clockDivs);
  useEffect(() => {
    if (clockDivsRef.current !== seq.clockDivs) {
      clockDivsRef.current = seq.clockDivs;
      onClockDivsChange?.(seq.clockDivs);
    }
  }, [seq.clockDivs, onClockDivsChange]);

  // Sync per-lane swing amounts to audio engine
  const swingsRef = useRef(seq.swings);
  useEffect(() => {
    if (swingsRef.current !== seq.swings) {
      swingsRef.current = seq.swings;
      onSwingsChange?.(seq.swings);
    }
  }, [seq.swings, onSwingsChange]);

  const linkedRef = useRef(seq.linked);
  useEffect(() => {
    if (linkedRef.current !== seq.linked) {
      linkedRef.current = seq.linked;
      onLinkedChange?.(seq.linked);
    }
  }, [seq.linked, onLinkedChange]);

  useEffect(() => {
    for (const [laneIndex, request] of pendingSequenceHomeCaptureRef.current) {
      if (captureEvolveHome) captureEvolveHome(laneIndex, sequenceSubLaneHomeRef.current[laneIndex]?.pitch ?? null, request);
      else request?.cancel();
      pendingSequenceResetHomeRef.current.delete(laneIndex);
    }
    pendingSequenceHomeCaptureRef.current.clear();
  }, [sequenceHomeCaptureVersion, captureEvolveHome]);

  const activeSeq = seq.activeSeq;
  const editKit = useCallback<EditKit>((index, change) => {
    onStateChange(previous => {
      const current = kitAt(previous.drumKits, index);
      const next = change(current);
      return next === current ? previous
        : { ...previous, drumKits: updateKit(previous.drumKits, index, () => next) };
    });
  }, [onStateChange]);
  const activeKit = kitAt(state.drumKits, seq.activeTab);
  const fluxActive = activeKit.mode === 'flux';
  const grooveActive = activeKit.mode === 'groove';
  const [focus,setFocus] = useState<{index:number;voice:DrumVoiceType}>();
  useEffect(() => {
    if (!hasSelection && firstAssigned >= 0) seq.setActiveTab(firstAssigned);
  }, [hasSelection, firstAssigned, seq.setActiveTab]);

  function assignVoice(index: number, next: DrumVoiceType | '') {
    const prefix = 'drumEuclid' + (index + 1);
    const patch: Partial<SliderState> = {};
    for (const v of DRUM_VOICE_ORDER) {
      Object.assign(patch, { [prefix + drumTargetParamForVoice(v)]: v === next });
    }
    if (!next || !routes[index]?.length) {
      Object.assign(patch, { [prefix + 'Enabled']: !!next, [prefix + 'Solo']: false });
    }
    onStateChange(prev => ({ ...prev, ...patch }));
    if (next) {
      // Keep relative drum offsets neutral when the underlying voice changes.
      const base = drumPitchBaseMidiFromState(state,index);
      const target = drumPitchBaseMidiFromState({...state,...patch},index);
      seq.setPitchSettings(old => old.map((settings,j) =>
        j === index && settings.mode === 'semitones' && settings.root === base
          ? {...settings,root:target} : settings));
      selectPart(index);
    }
  }
  const voice = focus?.index===seq.activeTab ? focus.voice : routes[seq.activeTab]?.[0] ?? 'kick';
  const selectPart = useCallback((index:number)=>{setFocus(undefined);seq.setActiveTab(index);},[seq.setActiveTab]);
  const [fluxTake,setFluxTake] = useState<{lane:number; kit:DrumKit; before:DrumVariationLane; printed:DrumVariationLane; target:SequencerVariationId}>();
  const [fluxUndo,setFluxUndo] = useState<{lane:number; kit:DrumKit; after:DrumKit; before:DrumVariationLane; printed:DrumVariationLane; accepted?:string}>();
  const [fluxNotice,setFluxNotice] = useState('');
  const [pitchHeight,setPitchHeight] = useState(false);
  useEffect(() => {setFluxTake(undefined);setFluxUndo(undefined);setFluxNotice('')}, [presetVersion]);
  const captureLane = (i:number, take?: ReturnType<typeof projectFlux>): DrumVariationLane => {
    const trigger=seq.sequencerModels[i]!.trigger;
    const prefix='drumEuclid'+(i+1);
    const f=state.drumKits[i]?.flux;
    const shape=take&&f?{preset:'custom',steps:f.steps,hits:f.hits,rotation:f.rotation}
      : {preset:String(state[prefix+'Preset' as keyof SliderState]),steps:Number(state[(prefix+'Steps') as keyof SliderState]??trigger.steps),hits:Number(state[(prefix+'Hits') as keyof SliderState]??trigger.hits),rotation:Number(state[(prefix+'Rotation') as keyof SliderState]??trigger.rotation)};
    return {shape, overrides:serializeStepOverrides(copySequenceLaneForPreset(take?.overrides ?? seq.stepOverrides,i))??{},
      sequence:copySequenceLaneStateForPreset({laneIdx:i,subLaneStates:take?.lanes??seq.subLaneStates,
        pitchSettings:take?.pitch??seq.pitchSettings,clockDivs:seq.clockDivs,swings:seq.swings,
        linked:take?seq.linked.map((v,j)=>j===i?false:v):seq.linked,evolveConfigs:seq.evolveConfigs})};
  };
  useEffect(()=>{
    if(fluxUndo&&!fluxUndo.accepted&&state.drumKits[fluxUndo.lane]===fluxUndo.after) {
      setFluxUndo({...fluxUndo,accepted:JSON.stringify(captureLane(fluxUndo.lane))});
    }
  },[fluxUndo,state.drumKits,seq.stepOverrides,seq.subLaneStates,seq.pitchSettings]);
  const applyLane = (i:number, saved:DrumVariationLane) => {
    seq.setTriggerShapeParams(i,saved.shape);
    seq.setStepOverrides(prev=>applySequencePresetOverrides(prev,saved.overrides,i));
    seq.setSubLaneStates(prev=>applySequencePresetSubLaneStates(prev,saved.sequence,i,saved.overrides));
    seq.setPitchSettings(prev=>applySequencePresetPitchSettings(prev,saved.sequence,i));
    seq.setLinked(prev=>applySequencePresetLinked(prev,saved.sequence,i));
    seq.setClockDivs(prev=>applySequencePresetClockDivs(prev,saved.sequence,i));
    seq.setSwings(prev=>applySequencePresetSwings(prev,saved.sequence,i));
    seq.setEvolveConfigs(prev=>applySequencePresetEvolveConfigs(prev,saved.sequence,i,'drum'));
    seq.setOpenLane('trigger');
  };
  const printFlux = () => {
    const i=seq.activeTab;
    if (fluxTake || activeKit.mode!=='flux') return;
    const take=projectFlux(state,seq.stepOverrides,seq.subLaneStates,seq.pitchSettings,cycles,i);
    setFluxNotice('');
    setFluxTake({lane:i,kit:activeKit,before:captureLane(i),printed:captureLane(i,take),
      target:nextTakeDestination(activeKit.variations,activeKit.selected)});
  };
  const keepFlux = () => {
    if (!fluxTake) return;
    const t=fluxTake;
    if (state.drumKits[t.lane] !== t.kit || JSON.stringify(captureLane(t.lane))!==JSON.stringify(t.before)) {
      setFluxNotice('The lane changed. Cancel and prepare a new print.'); return;
    }
    const after=storeFluxPrint(t.kit,t.target,t.before,t.printed);
    applyLane(t.lane,t.printed);
    editKit(t.lane, kit=>kit===t.kit?after:kit);
    setFluxUndo({...t,after});setFluxTake(undefined);setFluxNotice('');
  };
  const undoFlux = () => {
    if (!fluxUndo) return;
    const t=fluxUndo;
    if (state.drumKits[t.lane]!==t.after || JSON.stringify(captureLane(t.lane))!==(t.accepted??JSON.stringify(t.printed))) {
      setFluxNotice('The printed lane changed. Undo is no longer available.'); setFluxUndo(undefined);return;
    }
    applyLane(t.lane,t.before);editKit(t.lane,kit=>kit===t.after?t.kit:kit);setFluxUndo(undefined);setFluxNotice('');
  };
  const selectVariation = (i:number,target:SequencerVariationId) => {
    const kit=kitAt(state.drumKits,i);
    const recalled=recallDrumVariation(kit,target,captureLane(i));
    if(recalled.lane) applyLane(i,recalled.lane);
    editKit(i,prev=>prev===kit?recalled.kit:prev);
  };
  function choosePlayer(index: number, mode: 'groove' | 'flux' | undefined) {
    if (grooveTake.busy || fluxTake) return;
    if (kitAt(state.drumKits, index).mode === 'groove' && mode !== 'groove') grooveTake.clearLoop(index);
    selectPart(index);
    const { steps, hits, rotation } = seq.sequencerModels[index]!.trigger;
    editKit(index, kit => {
      if (kit.mode === mode) return kit;
      if (!mode) return { ...kit, mode: undefined };
      if (mode === 'groove') return { ...kit, mode, groove: kit.groove ?? DEFAULT_GROOVE };
      return { ...kit, mode: 'flux', flux: kit.flux ?? { ...defaults, seed: index + 1, steps, hits, rotation } };
    });
  }
  const triggerSourceIsEuclidean = (activeSeq.trigger.sourceOrigin ?? 'euclidean') === 'euclidean';
  const triggerSourceModeLabel = triggerSourceIsEuclidean ? 'Euclid' : 'Manual';
  const activeKeyboardLane = getDrumKeyboardLane(seq.openLane);
  const activeKeyboardStep = keyboardLaneSteps[activeKeyboardLane][seq.activeTab] ?? 0;
  const activeTriggerKeyboardStep = keyboardLaneSteps.trigger[seq.activeTab] ?? 0;
  const drumLaneEnabledSignature = DRUM_LANE_ENABLED_KEYS.map((key) => (state[key] ? '1' : '0')).join('');
  const anyDrumLaneEnabled = DRUM_LANE_ENABLED_KEYS.some((key) => Boolean(state[key]));

  useEffect(() => {
    if (presetVersion === undefined || Object.is(previousPresetVersionRef.current, presetVersion)) return;
    previousPresetVersionRef.current = presetVersion;
    drumLaneEnableTouchedRef.current = drumLaneEnableTouchedAfterPresetRestore({
      anyLaneEnabled: anyDrumLaneEnabled,
    });
  }, [anyDrumLaneEnabled, presetVersion]);

  const toggleDrumLaneMute = useCallback((laneIdx: number) => {
    drumLaneEnableTouchedRef.current = true;
    seq.toggleMute(laneIdx);
  }, [seq]);

  const formatDrumTriggerStampSummary = useCallback((step: number) => {
    const laneState = seq.subLaneStates[seq.activeTab];
    const labels = [
      laneState?.pitch.enabled ? 'P' : '',
      laneState?.expression.enabled ? 'E' : '',
      laneState?.morph.enabled ? 'M' : '',
      laneState?.distance.enabled ? 'D' : '',
      laneState?.nudge.enabled ? 'N' : '',
    ].filter(Boolean);
    return `Trig ${step + 1}${labels.length ? ` + ${labels.join(' ')}` : ''}`;
  }, [seq.activeTab, seq.subLaneStates]);

  const copyDrumTriggerStampAtStep = useCallback((step: number) => {
    const copied = seq.copyLinkedTriggerCell(seq.activeTab, step);
    if (copied) {
      setTriggerStampReady(true);
      setTriggerStampMode(true);
      setTriggerStampPickSource(false);
      setTriggerStampSummary(formatDrumTriggerStampSummary(step));
    }
    return copied;
  }, [formatDrumTriggerStampSummary, seq]);


  const beginDrumTriggerStampSourcePick = useCallback(() => {
    setShowGrid(true);
    setTriggerStampPickSource(true);
    setTriggerStampMode(false);
    setTriggerStampSummary('Select source trigger');
  }, []);

  const pasteActiveDrumTriggerStamp = useCallback(() => {
    if (!triggerStampReady) return false;
    return seq.pasteLinkedTriggerCell(seq.activeTab, activeTriggerKeyboardStep);
  }, [activeTriggerKeyboardStep, seq, triggerStampReady]);

  const pasteDrumTriggerStampAtStep = useCallback((step: number) => {
    if (!triggerStampReady) return false;
    return seq.pasteLinkedTriggerCell(seq.activeTab, step);
  }, [seq, triggerStampReady]);

  useEffect(() => {
    if (!triggerStampMode && !triggerStampPickSource) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('.seq-step-cell, .seq-step-select-btn, .seq-trigger-clip-btn')) return;
      setTriggerStampMode(false);
      setTriggerStampPickSource(false);
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    return () => window.removeEventListener('pointerdown', handlePointerDown, true);
  }, [triggerStampMode, triggerStampPickSource]);

  const getDrumKeyboardLaneStepCount = useCallback((laneIdx: number, lane: DrumKeyboardLane) => {
    if (lane === 'trigger') return seq.sequencerModels[laneIdx]?.trigger.steps ?? 0;
    return seq.subLaneStates[laneIdx]?.[lane]?.steps ?? 0;
  }, [seq.sequencerModels, seq.subLaneStates]);

  const selectDrumKeyboardStep = useCallback((laneIdx: number, lane: DrumKeyboardLane, step: number) => {
    const stepCount = getDrumKeyboardLaneStepCount(laneIdx, lane);
    if (stepCount <= 0) return;
    const normalizedStep = ((step % stepCount) + stepCount) % stepCount;
    seq.setActiveTab(laneIdx);
    setKeyboardLaneSteps((prev) => ({
      ...prev,
      [lane]: prev[lane].map((current, index) => index === laneIdx ? normalizedStep : current),
    }));
  }, [getDrumKeyboardLaneStepCount, seq]);

  const moveDrumKeyboardStep = useCallback((laneIdx: number, lane: DrumKeyboardLane, direction: 1 | -1) => {
    const stepCount = getDrumKeyboardLaneStepCount(laneIdx, lane);
    if (stepCount <= 0) return;
    const currentStep = keyboardLaneSteps[lane][laneIdx] ?? 0;
    selectDrumKeyboardStep(laneIdx, lane, currentStep + direction);
  }, [getDrumKeyboardLaneStepCount, keyboardLaneSteps, selectDrumKeyboardStep]);

  useEffect(() => {
    setKeyboardLaneSteps((prev) => {
      const next = makeDefaultKeyboardLaneSteps();
      DRUM_KEYBOARD_LANES.forEach((lane) => {
        next[lane] = makeDrumLaneArray((laneIdx) => {
          const step = prev[lane][laneIdx] ?? 0;
          const stepCount = getDrumKeyboardLaneStepCount(laneIdx, lane);
          if (stepCount <= 0) return 0;
          if (!Number.isFinite(step) || step < 0 || step >= stepCount) return 0;
          return step;
        });
      });
      return next;
    });
  }, [getDrumKeyboardLaneStepCount]);

  const cycleDrumKeyboardLane = useCallback((direction: 1 | -1) => {
    const currentLane = getDrumKeyboardLane(seq.openLane);
    const currentIndex = DRUM_KEYBOARD_LANES.indexOf(currentLane);
    const nextLane = DRUM_KEYBOARD_LANES[(currentIndex + direction + DRUM_KEYBOARD_LANES.length) % DRUM_KEYBOARD_LANES.length] ?? 'trigger';
    seq.setOpenLane(nextLane);
  }, [seq.openLane, seq.setOpenLane]);

  const cycleDrumKeyboardSequencer = useCallback((direction: 1 | -1) => {
    for (let offset = 1; offset <= LANE_CONFIGS.length; offset++) {
      const index = (seq.activeTab + direction * offset + LANE_CONFIGS.length) % LANE_CONFIGS.length;
      if (assigned & (1 << index)) {
        seq.setActiveTab(index);
        return;
      }
    }
  }, [assigned, seq]);

  const adjustDrumKeyboardLaneSteps = useCallback((direction: 1 | -1) => {
    if (activeKeyboardLane === 'trigger') {
      const currentSteps = seq.sequencerModels[seq.activeTab]?.trigger.steps ?? 16;
      const nextSteps = clampEuclideanTriggerSteps(currentSteps + direction, currentSteps);
      if (nextSteps === currentSteps) return;
      seq.setParam(seq.activeTab, 'Steps', nextSteps);
      selectDrumKeyboardStep(seq.activeTab, 'trigger', Math.min(activeKeyboardStep, nextSteps - 1));
      return;
    }

    if (activeKeyboardLane === 'nudge') return;

    const currentSteps = seq.subLaneStates[seq.activeTab]?.[activeKeyboardLane]?.steps ?? 0;
    const nextSteps = clampEuclideanSubLaneSteps(currentSteps + direction, currentSteps);
    if (nextSteps === currentSteps) return;
    seq.setSubLaneSteps(seq.activeTab, activeKeyboardLane, nextSteps);
    selectDrumKeyboardStep(seq.activeTab, activeKeyboardLane, Math.min(activeKeyboardStep, nextSteps - 1));
  }, [activeKeyboardLane, activeKeyboardStep, selectDrumKeyboardStep, seq]);

  const toggleDrumKeyboardLane = useCallback(() => {
    if (activeKeyboardLane === 'trigger') {
      seq.toggleTriggerStep(seq.activeTab, activeKeyboardStep);
      return;
    }
    seq.toggleSubLaneEnabled(seq.activeTab, activeKeyboardLane);
  }, [activeKeyboardLane, activeKeyboardStep, seq]);

  const adjustDrumKeyboardLaneValue = useCallback((direction: 1 | -1, coarse: boolean) => {
    if (activeKeyboardLane === 'trigger') {
      const current = activeSeq.trigger.probability[activeKeyboardStep] ?? 1;
      const delta = coarse ? 0.2 : 0.05;
      const next = Math.max(0, Math.min(1, Math.round((current + direction * delta) * 20) / 20));
      seq.setStepProbability(seq.activeTab, activeKeyboardStep, next);
      return;
    }

    if (activeKeyboardLane === 'pitch') {
      const current = seq.stepOverrides.pitch[seq.activeTab]?.[activeKeyboardStep]
        ?? activeSeq.pitch.offsets[activeKeyboardStep % Math.max(1, activeSeq.pitch.offsets.length)]
        ?? 0;
      const delta = coarse ? 4 : 1;
      const { low, high } = drumPitchBounds(activeSeq.pitch, drumPitchBaseMidiFromState(state,seq.activeTab));
      seq.changeStepValue(seq.activeTab, 'pitch', activeKeyboardStep, Math.min(high,Math.max(low,current + direction * delta)));
      return;
    }

    if (activeKeyboardLane === 'expression') {
      const current = seq.stepOverrides.expression[seq.activeTab]?.[activeKeyboardStep]
        ?? activeSeq.expression.velocities[activeKeyboardStep % Math.max(1, activeSeq.expression.velocities.length)]
        ?? 1;
      const delta = coarse ? 0.2 : 0.05;
      const next = Math.max(0, Math.min(1, Math.round((current + direction * delta) * 20) / 20));
      seq.changeStepValue(seq.activeTab, 'expression', activeKeyboardStep, next);
      return;
    }

    if (activeKeyboardLane === 'morph') {
      const current = seq.stepOverrides.morph[seq.activeTab]?.[activeKeyboardStep]
        ?? activeSeq.morph.values[activeKeyboardStep % Math.max(1, activeSeq.morph.values.length)]
        ?? 0.5;
      const delta = coarse ? 0.1 : 0.025;
      const next = Math.max(0, Math.min(1, Math.round((current + direction * delta) * 40) / 40));
      seq.changeStepValue(seq.activeTab, 'morph', activeKeyboardStep, next);
      return;
    }

    if (activeKeyboardLane === 'nudge') {
      const current = seq.stepOverrides.nudge[seq.activeTab]?.[activeKeyboardStep]
        ?? activeSeq.nudge.values[activeKeyboardStep % Math.max(1, activeSeq.nudge.values.length)]
        ?? 0;
      const delta = coarse ? 0.2 : 0.05;
      const next = Math.round(clampNudge(current + direction * delta) * 20) / 20;
      seq.changeStepValue(seq.activeTab, 'nudge', activeKeyboardStep, next);
      return;
    }

    const current = seq.stepOverrides.distance[seq.activeTab]?.[activeKeyboardStep]
      ?? activeSeq.distance.values[activeKeyboardStep % Math.max(1, activeSeq.distance.values.length)]
      ?? 0;
    const delta = coarse ? 0.2 : 0.05;
    const next = Math.max(0, Math.min(1, Math.round((current + direction * delta) * 20) / 20));
    seq.changeStepValue(seq.activeTab, 'distance', activeKeyboardStep, next);
  }, [activeKeyboardLane, activeKeyboardStep, activeSeq, seq, state]);

  // ── Keyboard shortcuts ──
  const toggleDrumSequencerTransport = useCallback(() => {
    if (!assigned && !state.drumEuclidMasterEnabled) return;
    const plan = planDrumSequencerTransportToggle(state, hasSelection ? seq.activeTab : firstAssigned, drumLaneEnableTouchedRef.current, isRunning);
    if (plan.starting && !state.drumEnabled && state.drumLevel === 0 && !drumLaneEnableTouchedRef.current) {
      plan.patch.drumLevel = 0.35;
    }
    applySequencerTransportPlan(plan, onSelectChange, !isRunning ? onRequestPlaybackStart : undefined);
  }, [
    assigned, hasSelection, firstAssigned,
    drumLaneEnableTouchedRef,
    isRunning,
    onRequestPlaybackStart,
    onSelectChange,
    seq.activeTab,
    state,
  ]);

  const startDrumPlaybackForOverdub = useCallback(async () => {
    const startPatch: Partial<SliderState> = { drumEuclidMasterEnabled: true };
    const activeLaneEnabledKey = DRUM_LANE_ENABLED_KEYS[seq.activeTab] ?? DRUM_LANE_ENABLED_KEYS[0];
    if (!state.drumEnabled) {
      if (state.drumLevel === 0) { onParamChange('drumLevel', 0.35); startPatch.drumLevel = 0.35; }
      onSelectChange('drumEnabled', true);
      startPatch.drumEnabled = true;
    }
    if (!Boolean(state[activeLaneEnabledKey])) {
      onSelectChange(activeLaneEnabledKey, true);
      startPatch[activeLaneEnabledKey] = true;
    }
    if (!state.drumEuclidMasterEnabled) {
      onSelectChange('drumEuclidMasterEnabled', true);
    }
    return isRunning || (await onRequestPlaybackStart?.(startPatch)) === true;
  }, [
    isRunning,
    onParamChange,
    state.drumLevel,
    onRequestPlaybackStart,
    onSelectChange,
    seq.activeTab,
    drumLaneEnabledSignature,
    state.drumEnabled,
    state.drumEuclidMasterEnabled,
  ]);

  const drumLiveOverdub = useLiveOverdubRecorder({
    owner: `${presetVersion}:${seq.activeTab}:${routes[seq.activeTab]?.join('+')}:${activeKit.mode}:${activeKit.selected}`,
    transportActive: isRunning && state.drumEnabled && state.drumEuclidMasterEnabled
      && Boolean(state[DRUM_LANE_ENABLED_KEYS[seq.activeTab]!]) && hasSelection && !fluxActive && !grooveActive,
    requestStart: startDrumPlaybackForOverdub,
    getReceipt: () => nativeLiveOverdubReceipt(productEngine.getTelemetry(), true, seq.activeTab),
    confirmTransportRunning: () => productEngine.getProductState().isRunning,
  });

  const recordDrumLiveOverdubVoice = useCallback((voice: DrumVoiceType) => {
    const laneIdx = seq.activeTab;
    const triggerStepCount = seq.sequencerModels[laneIdx]?.trigger.steps ?? 16;
    if (triggerStepCount <= 0) return;
    const targetStep = drumLiveOverdub.recordingStep();
    if (targetStep === null || targetStep >= triggerStepCount) return;

    const model = seq.activeSeq;
    editKit(laneIdx, kit => recordKitVoice(kit, model, targetStep, DRUM_VOICE_ORDER.indexOf(voice)));
    setKeyboardLaneSteps(prev => ({
      ...prev,
      trigger: prev.trigger.map((value, index) => index === laneIdx ? targetStep : value),
    }));
  }, [drumLiveOverdub.recordingStep, editKit, seq]);

  const performDrumVoice = useCallback((voice: DrumVoiceType) => {
    triggerVoiceRef.current(voice);
    if (hasSelection && !fluxActive && !grooveActive) recordDrumLiveOverdubVoice(voice);
  }, [hasSelection, fluxActive, grooveActive, recordDrumLiveOverdubVoice]);

  const toggleDrumLiveOverdub = useCallback(() => {
    if (drumLiveOverdub.isArmed) {
      drumLiveOverdub.stop();
      return;
    }
    seq.setOpenLane('trigger');
    drumLiveOverdub.start();
  }, [
    drumLiveOverdub.isArmed,
    drumLiveOverdub.start,
    drumLiveOverdub.stop,
    seq,
  ]);

  const drumLiveOverdubStatus = drumLiveOverdub.status === 'count-in'
    ? `Count ${drumLiveOverdub.countInRemaining}`
    : drumLiveOverdub.status === 'recording'
      ? 'Recording'
      : drumLiveOverdub.status === 'starting' ? 'Starting…' : 'Ready';

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.defaultPrevented) return;
    if (isEditableShortcutTarget(e.target) && !allowsArmedDrumAuditionShortcut(
      e, drumLiveOverdub.isArmed, Boolean(KEY_TO_VOICE[e.key?.toLowerCase()]),
    )) return;
    if (e.repeat) return;
    if ((!hasSelection || fluxActive || grooveActive) && e.code !== 'Space' && !KEY_TO_VOICE[e.key?.toLowerCase()]) return;

    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyC') {
      if (activeKeyboardLane === 'trigger') {
        e.preventDefault();
        beginDrumTriggerStampSourcePick();
      }
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyV') {
      if (activeKeyboardLane === 'trigger') {
        e.preventDefault();
        pasteActiveDrumTriggerStamp();
      }
      return;
    }
    if (e.code === 'Escape' && (triggerStampMode || triggerStampPickSource)) {
      e.preventDefault();
      setTriggerStampMode(false);
      setTriggerStampPickSource(false);
      return;
    }

    if (e.code === 'ShiftLeft') {
      leftShiftHeldRef.current = true;
      return;
    }
    if (e.shiftKey && e.code === 'KeyZ') {
      e.preventDefault();
      toggleDrumLaneMute(seq.activeTab);
      return;
    }
    if (e.shiftKey && e.code === 'KeyX') {
      e.preventDefault();
      seq.toggleSolo(seq.activeTab);
      return;
    }
    if (e.code === 'KeyX') {
      e.preventDefault();
      seq.toggleTriggerStep(seq.activeTab, activeTriggerKeyboardStep);
      return;
    }
    if (e.code === 'KeyZ') {
      zHeldRef.current = true;
      return;
    }

    if (e.code === 'Comma') {
      e.preventDefault();
      cycleDrumKeyboardSequencer(-1);
      return;
    }
    if (e.code === 'Period') {
      e.preventDefault();
      cycleDrumKeyboardSequencer(1);
      return;
    }
    if (e.code === 'Tab') {
      e.preventDefault();
      toggleDrumKeyboardLane();
      return;
    }

    if (leftShiftHeldRef.current && e.code === 'ArrowLeft') {
      e.preventDefault();
      cycleDrumKeyboardSequencer(-1);
      return;
    }
    if (leftShiftHeldRef.current && e.code === 'ArrowRight') {
      e.preventDefault();
      cycleDrumKeyboardSequencer(1);
      return;
    }
    if (leftShiftHeldRef.current && e.code === 'ArrowUp') {
      e.preventDefault();
      cycleDrumKeyboardLane(-1);
      return;
    }
    if (leftShiftHeldRef.current && e.code === 'ArrowDown') {
      e.preventDefault();
      cycleDrumKeyboardLane(1);
      return;
    }

    if (e.code === 'ArrowLeft') {
      e.preventDefault();
      if (zHeldRef.current) {
        adjustDrumKeyboardLaneSteps(-1);
        return;
      }
      moveDrumKeyboardStep(seq.activeTab, activeKeyboardLane, -1);
      return;
    }
    if (e.code === 'ArrowRight') {
      e.preventDefault();
      if (zHeldRef.current) {
        adjustDrumKeyboardLaneSteps(1);
        return;
      }
      moveDrumKeyboardStep(seq.activeTab, activeKeyboardLane, 1);
      return;
    }
    if (e.code === 'ArrowUp') {
      e.preventDefault();
      adjustDrumKeyboardLaneValue(1, !zHeldRef.current);
      return;
    }
    if (e.code === 'ArrowDown') {
      e.preventDefault();
      adjustDrumKeyboardLaneValue(-1, !zHeldRef.current);
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      toggleDrumSequencerTransport();
      return;
    }

    const voice = KEY_TO_VOICE[e.key?.toLowerCase()];
    if (!voice) return;
    e.preventDefault();
    performDrumVoice(voice);
  }, [
    hasSelection, fluxActive, grooveActive,
    activeKeyboardLane,
    adjustDrumKeyboardLaneValue,
    adjustDrumKeyboardLaneSteps,
    activeTriggerKeyboardStep,
    beginDrumTriggerStampSourcePick,
    cycleDrumKeyboardLane,
    cycleDrumKeyboardSequencer,
    drumLiveOverdub.isArmed,
    moveDrumKeyboardStep,
    performDrumVoice,
    seq.activeTab,
    pasteActiveDrumTriggerStamp,
    triggerStampPickSource,
    triggerStampMode,
    toggleDrumLaneMute,
    toggleDrumKeyboardLane,
    toggleDrumSequencerTransport,
  ]);

  const handleKeyUp = useCallback((e: KeyboardEvent) => {
    if (e.code === 'ShiftLeft') leftShiftHeldRef.current = false;
    if (e.code === 'KeyZ') zHeldRef.current = false;
  }, []);

  const handleKeyboardBlur = useCallback(() => {
    leftShiftHeldRef.current = false;
    zHeldRef.current = false;
  }, []);

  useKeyboardScope({
    priority: 50,
    onKeyDown: handleKeyDown,
    onKeyUp: handleKeyUp,
    onBlur: handleKeyboardBlur,
  });

  return (
    <div className="drum-root paper-drums">
      <div className="container">
        {/* ═══ SOUND PANEL (left, 460px) ═══ */}
        <div className="sound-panel">
          {/* ═══ Drums Source Identity ═══ */}
          <div className="drums-source-preset-bar fx-page-header fx-page-header--identity">
            <span className="drums-source-preset-label fx-page-title">Drums</span>
            <div className="fx-page-actions fx-page-actions--identity">
              <details className="drum-display">
                <summary>Display</summary>
                <div>
                  <label><input type="checkbox" checked={drumLiveVizToggle.enabled}
                    onChange={e=>drumLiveVizToggle.setEnabled(e.target.checked)}/>Live spectrogram</label>
                  <label><input type="checkbox" checked={state.drumMorphSliderAnimate}
                    onChange={e=>onSelectChange('drumMorphSliderAnimate',e.target.checked)}/>Animate morph sliders</label>
                </div>
              </details>
              <button
                aria-label="Drum engine"
                className={`drum-enable-btn${state.drumEnabled ? ' on' : ''}`}
                onClick={() => onSelectChange('drumEnabled', !state.drumEnabled)}
                title={state.drumEnabled ? 'Drum engine ON' : 'Drum engine OFF'}
                aria-pressed={Boolean(state.drumEnabled)}
                {...bindHelp('drumEngineEnable')}
              >
                {state.drumEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          <div className="drums-kit-preset-card fx-kit-preset-card">
            <span className="fx-kit-preset-title">Kit</span>
            <PresetDropdown
              level="kit"
              scope="drumKit"
              state={state}
              currentName={kitPresetName}
              onLoad={handleKitPresetLoad}
              onStateChange={onStateChange}
              sliderModes={sliderModes}
              dualSliderRanges={dualSliderRanges}
              onDualStateChange={onDualStateChange}
              compact
            />
          </div>

          {/* Master strip */}
          <div className="master-strip">
            <div className="master-item master-item--slider">
              <Slider
                label="Level"
                value={state.drumLevel as number}
                paramKey="drumLevel"
                onChange={onParamChange}
                format={(value: number) => String(Math.round(value * 100))}
                unit="%"
                {...sliderProps('drumLevel')}
              />
            </div>
            <div className="master-item master-item--slider">
              <Slider
                label="Reverb"
                value={state.drumReverbSend as number}
                paramKey="drumReverbSend"
                onChange={onParamChange}
                format={(value: number) => String(Math.round(value * 100))}
                unit="%"
                {...sliderProps('drumReverbSend')}
              />
            </div>
          </div>



          {/* Voice cards */}

          <div className="paper-voices">{DRUM_VOICE_ORDER.map(v=>
            <button type="button" key={v} aria-pressed={voice===v} onClick={()=>setFocus({index:seq.activeTab,voice:v})}>{VOICE_CONFIG[v].label}</button>)}</div>
          <div className="voice-cards">
            <DrumPanel
              state={state}
              isMobile={isMobile}
              expandedPanels={expandedPanels}
              togglePanel={togglePanel}
              onParamChange={onParamChange as (key: keyof SliderState, value: SliderState[keyof SliderState]) => void}
              sliderProps={sliderProps}
              getPresetNames={getDrumPresetNames}
              triggerVoice={performDrumVoice}
              onAuditionPresetPreview={auditionDrumPresetPreview}
              onStateChange={onStateChange}
              SliderComponent={SliderComponent}
              editingVoice={voice}
              setTriggerCallback={setTriggerCallback}
              getAnalyserNode={getAnalyserNode}
              preloadAudioEngine={preloadAudioEngine}
              liveCaptureEnabled={drumLiveVizToggle.enabled}
              sliderModes={sliderModes}
              dualSliderRanges={dualSliderRanges}
              onDualStateChange={onDualStateChange}
            />
          </div>

        </div>

        {/* ═══ SEQUENCER PANEL (right, flex: 1) ═══ */}
        <div className="sequencer-panel">

          {/* Transport */}
          <div className="seq-transport">
            <button
              className={`seq-play-btn${isRunning && state.drumEuclidMasterEnabled ? ' playing' : ''}`}
              disabled={!assigned && !state.drumEuclidMasterEnabled}
              aria-label={isRunning && state.drumEuclidMasterEnabled ? 'Stop drums' : 'Play drums'}
              data-sequencer-transport="drums"
              onClick={toggleDrumSequencerTransport}
              {...bindHelp('drumSeqPlayToggle')}
            >
              {isRunning && state.drumEuclidMasterEnabled ? '■' : '▶'}
            </button>
            <div className={`live-overdub-controls${drumLiveOverdub.isArmed ? ' active' : ''}`}>
              <button
                type="button"
                className={`live-overdub-btn record${drumLiveOverdub.isArmed ? ' active' : ''}`}
                disabled={(!hasSelection || fluxActive || grooveActive) && !drumLiveOverdub.isArmed}
                onClick={toggleDrumLiveOverdub}
                aria-pressed={drumLiveOverdub.isArmed}
              >
                REC
              </button>
              <button
                type="button"
                title="Metronome during recording"
                className={`live-overdub-btn${drumLiveOverdub.metronomeEnabled ? ' active' : ''}`}
                onClick={drumLiveOverdub.toggleMetronome}
                aria-pressed={drumLiveOverdub.metronomeEnabled}
              >
                Metro
              </button>
              {drumLiveOverdub.isArmed && <span className="live-overdub-status">{drumLiveOverdubStatus}</span>}
              {drumLiveOverdub.error && <span className="live-overdub-status" role="alert">{drumLiveOverdub.error}</span>}
            </div>

            {firstFree >= 0 && <label className="route-picker add-route">＋ Add sequence
              <select aria-label="Add sequence" value=""
                onChange={e => assignVoice(firstFree, e.target.value as DrumVoiceType)}>
                <option disabled value="">Choose sound</option>
                {DRUM_VOICE_ORDER.map(v => <option key={v} value={v}>{VOICE_CONFIG[v].label}</option>)}
              </select>
            </label>}
          </div>
          <div className="paper-score" aria-label="Drum sequences">
            {seq.sequencerModels.map((model,i)=>{
              if (!routes[i]?.length) return null;
              const kit=kitAt(state.drumKits,i);
              const pattern=kit.mode==='groove' ? [] : kit.mode==='flux' ? live.overrides.triggerClips?.[i]?.basePattern ?? [] : kitTriggers(kit,model.trigger.pattern);
              const cells=live.phrases[i];
              const voices=routes[i]!;
              const source='drum'+DRUM_TARGET_SUFFIX_BY_VOICE[voices[0]!];
              const name=voices.map(v=>VOICE_CONFIG[v].label).join(' + ') || 'Unassigned';
              return <div key={i} className={`paper-row${seq.evolveFlashing[i]?' seq-evolve-flash':''}`} data-selected={seq.activeTab===i} data-muted={model.muted}
                style={{'--row-ink':['#b24829','#957026','#347260','#466b89','#895678','#916044'][i]} as React.CSSProperties}>
                <div className="row-assignment"><button className="row-name" aria-pressed={seq.activeTab===i} title={name} onClick={()=>selectPart(i)}>
                  <b>0{i+1}</b><span>{name}</span></button>
                  <label className="route-picker">▾
                    <select aria-label={'Sound for sequence '+(i+1)} value={voices.length === 1 ? voices[0] : 'layer'}
                      onChange={e => assignVoice(i, e.target.value as DrumVoiceType | '')}>
                      {voices.length > 1 && <option disabled value="layer">{name}</option>}
                      {DRUM_VOICE_ORDER.map(v => <option key={v} value={v}>{VOICE_CONFIG[v].label}</option>)}
                      <option value="">Unassign</option>
                    </select>
                  </label>
                </div>
                <div className="row-player" role="group" aria-label={'Sequence '+(i+1)+' player'}>
                  <button type="button" aria-pressed={!kit.mode} disabled={grooveTake.busy || !!fluxTake} onClick={() => choosePlayer(i, undefined)}>Steps</button>
                  <button type="button" aria-pressed={kit.mode === 'flux'} disabled={grooveTake.busy || !!fluxTake} onClick={() => choosePlayer(i, 'flux')}>Flux</button>
                  <button type="button" aria-pressed={kit.mode === 'groove'} disabled={grooveTake.busy || !!fluxTake} onClick={() => choosePlayer(i, 'groove')}>Groove</button>
                </div>
                {kit.mode==='flux' && cells ? <FluxStrip
                  cells={cells} index={i} selected={seq.activeTab===i} playhead={seq.playheads[i] ?? -1}
                  pitchHeight={seq.activeTab===i && pitchHeight} probability={Number(seq.getParam(i,'Probability'))}
                  voiceMorph={state[(source+'Morph') as keyof SliderState] as number}
                  voiceDistance={state[(source+'Distance') as keyof SliderState] as number}
                  timbre={!!kit.flux?.tone} select={selectPart}
                /> : <div className="flower-strip">{kit.mode==='groove' && <span>Groove generator</span>}{pattern.map((on,j)=>{
                  const pin=kit.variations[kit.selected]?.[j];
                  const hit=kit.mode || pin==null ? on : !!pin;
                  return <button type="button" className="flower" key={j} aria-label={'Seq '+(i+1)+' step '+(j+1)}
                    aria-pressed={hit} aria-current={seq.playheads[i]===j?'step':undefined}
                    onClick={()=>{
                      selectPart(i);
                      if (kit.mode) return;
                      if(pin!=null || kit.prints?.[kit.selected]) editKit(i,k=>setKitStep(k,j,hit?0:1<<DRUM_VOICE_ORDER.indexOf(voices[0]??'kick')));
                      else seq.toggleTriggerStep(i,j);
                    }}>{hit && <span className="step-square" aria-hidden="true"/>}</button>
                })}</div>}
                <button aria-pressed={model.muted} aria-label={'Mute '+(i+1)} onClick={()=>toggleDrumLaneMute(i)}>M</button>
                <button aria-pressed={model.solo} aria-label={'Solo '+(i+1)} onClick={()=>seq.toggleSolo(i)}>S</button>
              </div>;
            })}
          </div>
              {hasSelection && <>
              <div className={`seq-body${seq.evolveFlashing[seq.activeTab]?' seq-evolve-flash':''}`} style={{ '--sc': activeSeq.color } as React.CSSProperties}>

                <div className="paper-part-tools">
                  {!fluxActive && !grooveActive && <label>Variation <select aria-label="Drum variation" value={activeKit.selected}
                    onChange={event=>selectVariation(seq.activeTab,event.target.value as SequencerVariationId)}>
                    {(['A','B','C','D'] as const).map(id=><option key={id} value={id}>{id} · {activeKit.variations[id]?'used':'empty'}</option>)}
                  </select></label>}
                  {!fluxActive && !grooveActive && (
                <div className="drum-rhythm">
                      <div className="seq-source-mode-toggle" aria-label="Trigger pattern source">
                        <button
                          type="button"
                          className={`seq-source-mode-button ${triggerSourceIsEuclidean ? 'euclid' : 'step'}`}
                          title={`Switch to ${triggerSourceIsEuclidean ? 'Manual' : 'Euclid'}`}
                          onClick={() => seq.setTriggerClipEuclideanEnabled(seq.activeTab, !triggerSourceIsEuclidean)}
                        >
                          {triggerSourceModeLabel}
                        </button>
                      </div>
                      <NumberStepper
                        value={activeSeq.trigger.steps}
                        min={2}
                        max={EUCLIDEAN_STEP_MAX}
                        label="Steps"
                        shapeByDrag
                        onChange={(v) => seq.setParam(seq.activeTab, 'Steps', v)}
                      />
                      {activeSeq.trigger.sourceOrigin && activeSeq.trigger.sourceOrigin !== 'euclidean' ? (
                        <span
                          className="seq-ov-readonly-hits"
                          title="This is a fixed step pattern. Switch to Euclid to edit hit density."
                        >
                          Hits {activeSeq.trigger.hits}
                        </span>
                      ) : (
                        <NumberStepper
                          value={activeSeq.trigger.hits}
                          min={0}
                          max={activeSeq.trigger.steps}
                          label="Hits"
                          onChange={(v) => seq.setParam(seq.activeTab, 'Hits', v)}
                        />
                      )}
                      <div className="seq-rotation-control">
                        <button aria-label="Rotate left" onClick={() => seq.rotateSequence(seq.activeTab, -1)}>←</button>
                        <span className="seq-rotation-val">{activeSeq.trigger.rotation}</span>
                        <button aria-label="Rotate right" onClick={() => seq.rotateSequence(seq.activeTab, 1)}>→</button>
                      </div>
                </div>
                  )}
                  <div className="drum-mix">
                  <NumberStepper label="Level" min={0} max={100} value={Math.round(Number(seq.getParam(seq.activeTab,'Level'))*100)}
                    onChange={v=>seq.setParam(seq.activeTab,'Level',v/100)} />
                  <SequencerTimingControls kind="drum" laneIndex={seq.activeTab} showSwing={false}
                    clock={seq.clockDivs[seq.activeTab]} swing={seq.swings[seq.activeTab]}
                    onClock={div => seq.setClockDiv(seq.activeTab, div)}
                    onSwing={value => seq.setSwing(seq.activeTab, value)}
                    clockHelp={bindHelp('drumSeqClockSelect')} />
                  <NumberStepper label="Swing" min={0} max={MAX_SEQUENCER_SWING*100}
                    value={Math.round((seq.swings[seq.activeTab] ?? 0)*100)}
                    displayValue={Math.round((seq.swings[seq.activeTab] ?? 0)*100)+'%'}
                    onChange={v=>seq.setSwing(seq.activeTab,v/100)} />
                  </div>

                </div>
                {grooveActive ? <GroovePanel key={seq.activeTab} index={seq.activeTab}
                  groove={activeKit.groove ?? DEFAULT_GROOVE} playhead={seq.playheads[seq.activeTab] ?? -1}
                  onChange={groove => editKit(seq.activeTab, kit => ({...kit, groove}))}
                  {...grooveTake.controls(seq.activeTab, isRunning && !!state.drumEuclidMasterEnabled && !activeSeq.muted)} />
                  : fluxActive ? <FluxPanel assigned={assigned} key={seq.activeTab} kits={state.drumKits} index={seq.activeTab} select={selectPart}
                  update={patch=>editKit(seq.activeTab,kit=>({...kit,flux:{...(kit.flux??defaults),...patch,...(patch.frozen?{frozenCycle:cycles[seq.activeTab]??0}:{})}}))}
                  print={printFlux}>
                    <button type="button" className="flux-height" aria-pressed={pitchHeight}
                      title="Switch flower height between velocity and pitch" onClick={()=>setPitchHeight(v=>!v)}>
                      <strong>Flower height</strong> {pitchHeight ? 'Pitch' : 'Velocity'} ⇅
                    </button>
                    <NumberStepper label="Chance" min={0} max={100}
                      value={Math.round(Number(seq.getParam(seq.activeTab,'Probability'))*100)}
                      onChange={v=>seq.setParam(seq.activeTab,'Probability',v/100)} />
                    {(['hits','steps'] as const).map(key=><NumberStepper key={key} label={key==='hits'?'Hits':'Steps'}
                      min={key==='hits'?0:2} max={key==='hits'?activeKit.flux!.steps:32} value={activeKit.flux![key]}
                      onChange={v=>editKit(seq.activeTab,kit=>({...kit,flux:normalizeFlux({...kit.flux,[key]:v})}))}/>)}
                    <p className="flux-key">Bud color shows morph · Multiple buds show ratchets · Hollow rings show skipped hits</p>
                </FluxPanel> : <>
                <details className="paper-evolution"><summary>Evolution</summary>
                  <button className="seq-evolve-btn" aria-pressed={!!seq.evolveConfigs[seq.activeTab]?.enabled} onClick={() => seq.setEvolveConfigs(prev => prev.map((cfg, i) => i===seq.activeTab?{...cfg,enabled:!cfg.enabled}:cfg))}>Evolve</button>
                {/* Evolution panel */}
                <div className={`seq-evolve-panel${seq.evolveConfigs[seq.activeTab]?.enabled ? ' open' : ''}`}>
                  <div className="seq-evolve-row">
                    <NumberStepper
                      value={seq.evolveConfigs[seq.activeTab]?.everyBars ?? 4}
                      min={1}
                      max={32}
                      label="Every"
                      onChange={(v) => {
                        seq.setEvolveConfigs(prev => prev.map((cfg, idx) => (
                          idx === seq.activeTab ? { ...cfg, everyBars: v } : cfg
                        )));
                      }}
                    />
                    <span className="seq-drag-num-label">bars</span>
                    <div className="seq-evolve-zone-wrap">
                      <SequencerSlider
                          label="Evolution" min={0} max={100} step={5}
                          format={value => value + '%'}
                          value={Math.round((seq.evolveConfigs[seq.activeTab]?.evolution ?? 0.25) * 100)}
                          onChange={value => {
                            const evolution = value / 100;
                            seq.setEvolveConfigs(prev => prev.map((cfg, idx) => {
                              if (idx !== seq.activeTab) return cfg;
                              const pct = evolution * 100;
                              const methods = {
                                rotateDrift: true,
                                swingDrift: true,
                                probDrift: pct > 30,
                                ghostNotes: pct > 60,
                                ratchetSpray: pct > 60,
                                hitDrift: pct > 80,
                                pitchWalk: pct > 80,
                                valueDrift: true,
                                valueScramble: pct > 40,
                                valueWiden: pct > 60,
                                subLaneLengthDrift: pct > 50,
                                subLaneDirectionFlip: pct > 80,
                              };
                              return { ...cfg, evolution, methods };
                            }));
                          }}
                        />
                      {(() => {
                        const pct = Math.round((seq.evolveConfigs[seq.activeTab]?.evolution ?? 0.25) * 100);
                        return (
                          <div className="seq-evolve-methods">
                            <span className="seq-evolve-method on">Rotate</span>
                            <span className="seq-evolve-method on">Swing</span>
                            <span className="seq-evolve-method on">Drift</span>
                            <span className={`seq-evolve-method${pct > 30 ? ' on-t' : ''}`}>Probability</span>
                            <span className={`seq-evolve-method${pct > 40 ? ' on-t' : ''}`}>Scramble</span>
                            <span className={`seq-evolve-method${pct > 50 ? ' on-t' : ''}`}>Length</span>
                            <span className={`seq-evolve-method${pct > 60 ? ' on-t' : ''}`}>Ghosts</span>
                            <span className={`seq-evolve-method${pct > 60 ? ' on-t' : ''}`}>Ratchet</span>
                            <span className={`seq-evolve-method${pct > 60 ? ' on-t' : ''}`}>Widen</span>
                            <span className={`seq-evolve-method${pct > 80 ? ' on-t' : ''}`}>Hits</span>
                            <span className={`seq-evolve-method${pct > 80 ? ' on-t' : ''}`}>Pitch</span>
                            <span className={`seq-evolve-method${pct > 80 ? ' on-t' : ''}`}>Direction</span>
                          </div>
                        );
                      })()}
                    </div>
                    <button className="seq-evolve-reset" onClick={() => handleResetEvolveHome(seq.activeTab)}>Reset</button>
                    {diceLane && (
                      <span className="seq-dice-group">
                        <SliderPrimitive
                          className="seq-dice-slider"
                          label="Dice"
                          mode="single"
                          value={Math.round(diceIntensity * 100)}
                          hero={SEQUENCER_SUB_LANE_COLORS.expression}
                          variant="full"
                          density="compact"
                          displayValue={`${Math.round(diceIntensity * 100)}%`}
                          formatValue={(value) => `${Math.round(value)}%`}
                          onValueChange={(value) => setDiceIntensity(Math.round(value / 5) * 5 / 100)}
                          title={`Dice intensity: ${Math.round(diceIntensity * 100)}%`}
                        />
                        <button className="seq-evolve-dice" onClick={() => handleDiceEvolveLane(seq.activeTab, diceIntensity)} title={`Randomize lane (${Math.round(diceIntensity * 100)}%)`}>&#x1F3B2;</button>
                      </span>
                    )}
                  </div>
                  <button
                    className="seq-evolve-advanced-toggle"
                    onClick={() => setShowAdvanced(v => !v)}
                    {...bindHelp('drumSeqEvolveAdvanced')}
                  >
                    {showAdvanced ? '▾' : '▸'} Advanced
                  </button>
                  <div className={`seq-evolve-advanced-body${showAdvanced ? ' open' : ''}`}>
                    <div className="seq-evolve-advanced-row">
                      <label>Write Offset</label>
                      <span className="seq-evolve-mode-group">
                        <button
                          className={`seq-evolve-mode-btn${(seq.evolveConfigs[seq.activeTab]?.writeOffset ?? 'auto') === 'auto' ? ' active' : ''}`}
                          onClick={() => seq.setEvolveConfigs(prev => prev.map((cfg, idx) => idx === seq.activeTab ? { ...cfg, writeOffset: 'auto' } : cfg))}
                          {...bindHelp('drumSeqWriteOffsetAuto')}
                        >Auto</button>
                        <button
                          className={`seq-evolve-mode-btn${typeof (seq.evolveConfigs[seq.activeTab]?.writeOffset ?? 'auto') === 'number' ? ' active' : ''}`}
                          onClick={() => seq.setEvolveConfigs(prev => prev.map((cfg, idx) => idx === seq.activeTab ? { ...cfg, writeOffset: 0 } : cfg))}
                          {...bindHelp('drumSeqWriteOffsetManual')}
                        >Manual</button>
                      </span>
                      {typeof (seq.evolveConfigs[seq.activeTab]?.writeOffset ?? 'auto') === 'number' && (
                        <SequencerSlider
                          label="Write offset" min={0} max={Math.max(1, (activeSeq?.trigger?.steps ?? 16) - 1)} step={1}
                          value={seq.evolveConfigs[seq.activeTab]?.writeOffset as number}
                          onChange={writeOffset => seq.setEvolveConfigs(prev => prev.map((cfg, idx) => idx === seq.activeTab ? { ...cfg, writeOffset } : cfg))}
                        />
                      )}
                    </div>
                    <div className="seq-evolve-advanced-row">
                      <label>Mutation</label>
                      <span className="seq-evolve-mode-group">
                        <button
                          className={`seq-evolve-mode-btn${(seq.evolveConfigs[seq.activeTab]?.mutationMode ?? 'biased') === 'biased' ? ' active' : ''}`}
                          onClick={() => seq.setEvolveConfigs(prev => prev.map((cfg, idx) => idx === seq.activeTab ? { ...cfg, mutationMode: 'biased' } : cfg))}
                          {...bindHelp('drumSeqMutationBiased')}
                        >Biased</button>
                        <button
                          className={`seq-evolve-mode-btn${(seq.evolveConfigs[seq.activeTab]?.mutationMode ?? 'biased') === 'strict' ? ' active' : ''}`}
                          onClick={() => seq.setEvolveConfigs(prev => prev.map((cfg, idx) => idx === seq.activeTab ? { ...cfg, mutationMode: 'strict' } : cfg))}
                          {...bindHelp('drumSeqMutationStrict')}
                        >Strict</button>
                      </span>
                    </div>
                    <div className="seq-evolve-checks">
                      {Object.keys(seq.evolveConfigs[seq.activeTab]?.methods ?? {}).map((method) => (
                        <label key={method}>
                          <input
                            type="checkbox"
                            checked={!!seq.evolveConfigs[seq.activeTab]?.methods[method]}
                            onChange={() => {
                              seq.setEvolveConfigs(prev => prev.map((cfg, idx) => (
                                idx === seq.activeTab
                                  ? { ...cfg, methods: { ...cfg.methods, [method]: !cfg.methods[method] } }
                                  : cfg
                              )));
                            }}
                          />
                          {method}
                        </label>
                      ))}
                    </div>
                  </div>
                </div>


                  </details>
                <PartLaneStack key={seq.activeTab} Stack={DrumLaneStack} seq={seq}
                  onEnablePitch={() => {
                    const i = seq.activeTab;
                    if (seq.stepOverrides.pitch[i] == null) {
                      const root = drumPitchBaseMidiFromState(state, i);
                      seq.setPitchSettings(old => old.map((settings,j) => i === j
                        ? {mode:'semitones', root, scale:'Chromatic'} : settings));
                    }
                  }}
                  pitchEditor={<DrumPitchEditor seq={seq} base={drumPitchBaseMidiFromState(state,seq.activeTab)}
                    select={step=>selectDrumKeyboardStep(seq.activeTab,'pitch',step)}
                    onMode={(mode,scale)=>setDrumPitchMode(seq.activeTab,mode,scale)}/>} playhead={seq.playheads[seq.activeTab] ?? -1}
                  selectedStep={activeKeyboardStep}
                  keyboardStep={lane => lane === activeKeyboardLane ? activeKeyboardStep : null}
                  keyboardTargetLabel="⌖"
                  onSelectStep={(lane, step) => selectDrumKeyboardStep(seq.activeTab, getDrumKeyboardLane(lane), step)}
                  pitch={{
                    displayRoot: activeSeq.pitch.root,
                    displayScaleIntervals: SCALES[activeSeq.pitch.scale] ?? SCALES.Major,
                    onMode: mode => setDrumPitchMode(seq.activeTab, mode),
                  }}/>
                </>}
              </div>
            {grooveTake.notice(seq.activeTab)}
            {fluxTake?.lane===seq.activeTab && <section className="live-overdub-controls" aria-label="Review Flux print">
              <strong>Projected cycle · {fluxTake.printed.shape.steps} steps</strong>
              <TakeDestinationSelect target={fluxTake.target} variations={{...fluxTake.kit.prints,...fluxTake.kit.variations}}
                onChange={target=>setFluxTake({...fluxTake,target})}/>
              <button type="button" onClick={keepFlux}>{fluxTake.kit.variations[fluxTake.target]||fluxTake.kit.prints?.[fluxTake.target]?'Replace '+fluxTake.target:'Keep print'}</button>
              <button type="button" onClick={()=>{setFluxTake(undefined);setFluxNotice('')}}>Cancel</button>
            </section>}
            {fluxUndo?.lane===seq.activeTab && !fluxTake && <button type="button" onClick={undoFlux}>Undo Flux print</button>}
            {fluxNotice && <span role="alert">{fluxNotice}</span>}
            <div className="drum-extras">
                  <SequencerPartTiming state={state} kind="drum" laneIndex={seq.activeTab} onSelectChange={onSelectChange}>
                    {!fluxActive && !grooveActive && (
                      <button type="button" className="seq-link-btn" aria-pressed={seq.linked[seq.activeTab]}
                        onClick={() => seq.toggleLinked(seq.activeTab)} title="Link lane lengths to the trigger pattern">Link lengths</button>
                    )}
                  </SequencerPartTiming>
              <details className="paper-routing"><summary>Layer sounds</summary>
                <div className="drum-routes">
                  {DRUM_VOICE_ORDER.map((voice) => {
                    const isOn = Boolean(activeSeq.sources[voice as DrumVoiceType]);
                    const cfg = VOICE_CONFIG[voice];
                    return (
                      <button
                        key={voice}
                        className={`seq-source-toggle${isOn ? ' active' : ''}`}
                        style={{ '--vc': cfg.color } as React.CSSProperties}
                        onClick={() => isOn && routes[seq.activeTab]?.length === 1 ? assignVoice(seq.activeTab, '') : seq.setParamSelect(seq.activeTab, drumTargetParamForVoice(voice), !isOn as any)}
                        aria-pressed={isOn}
                        {...bindHelp('drumSeqSourceToggle', { label: cfg.label })}
                      >
                        {cfg.label}
                      </button>
                    );
                  })}

                </div>
              </details>
              {!fluxActive && !grooveActive && <details open={showGrid} onToggle={e=>setShowGrid(e.currentTarget.open)}>
                <summary>Voice grid</summary>
                {showGrid && <>
                      <button
                        type="button"
                        className={`seq-trigger-clip-btn${triggerStampPickSource ? ' on' : ''}`}
                        onClick={beginDrumTriggerStampSourcePick}
                      >
                        Copy
                      </button>
                      {(triggerStampPickSource || triggerStampMode) && triggerStampSummary ? (
                        <span className="seq-trigger-stamp-pill">
                          {triggerStampSummary}
                        </span>
                      ) : null}
                  <DrumKitRows kit={kitAt(state.drumKits, seq.activeTab)} model={activeSeq}
                    playhead={seq.playheads[seq.activeTab] ?? -1} edit={editKit} onSelectVariation={id=>selectVariation(seq.activeTab,id)} />
                  <SeqLane
                    sequencer={activeSeq}
                    lane="trigger"
                    color={activeSeq.color}
                    playhead={seq.playheads[seq.activeTab] ?? 0}
                    hitCount={seq.hitCounts[seq.activeTab] ?? 0}
                    selectedStep={activeKeyboardLane === 'trigger' ? activeKeyboardStep : null}
                    selectedStepLabel="⌖"
                    onToggleTriggerStep={(step) => {
                      if (triggerStampPickSource) {
                        if (activeSeq.trigger.pattern[step] === true) copyDrumTriggerStampAtStep(step);
                        return;
                      }
                      if (triggerStampMode && pasteDrumTriggerStampAtStep(step)) return;
                      seq.toggleTriggerStep(seq.activeTab, step);
                    }}
                    onSelectStep={(step) => selectDrumKeyboardStep(seq.activeTab, 'trigger', step)}
                    onSetProbability={(step, value) => seq.setStepProbability(seq.activeTab, step, value)}
                    onResetProbability={(step) => seq.resetStepProbability(seq.activeTab, step)}
                    onCycleRatchet={(step) => seq.cycleStepRatchet(seq.activeTab, step)}
                    onCycleTrigCondition={(step) => seq.cycleTrigCondition(seq.activeTab, step)}
                  />
                </>}
              </details>}
            <details className="paper-library" onToggle={e=>setShowLibrary(e.currentTarget.open)}><summary>Sequences</summary>
              {showLibrary && <div className="seq-sequence-preset-row">{renderSequencePresetControl(seq.activeTab)}</div>}
            </details>
            <details><summary>Chain</summary>
              <SequencerChainRail
                chain={state.drumSequencerChain}
                lanes={seq.sequencerModels.map((model) => ({ name: model.name, color: model.color }))}
                selectedLaneIndex={seq.activeTab}
                activeEntryIndex={drumChainPosition?.activeEntryIndex ?? null}
                onChange={setDrumSequencerChain}
                onSelectLane={(index) => seq.setActiveTab(index)}
              />
            </details>
            </div>
              </>}
        </div>
      </div>
    </div>
  );
};

export default DrumPage;
