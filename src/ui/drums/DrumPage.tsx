import type { EvolvedOverrideDelivery, SequencerHomeCaptureRequest } from '../sequencer/evolvedLaneInbox';
import { useSequencerPlaybackPositions } from '../sequencer/useSequencerPlaybackPositions';
import { PerformanceSwitch, usePerformanceSession } from '../performanceSession';
import { SequencerSlider } from '../sequencer/SequencerSlider';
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
import { useEuclideanSequencer, type EvolveConfig, type PitchSettings, type SequencerViewMode, type StepOverrides, type SubLaneKind, type SubLaneState } from '../sequencer/useEuclideanSequencer';
import SequencerChainRail, {
  createSequencerChainUiRuntimeState,
  useSequencerChainUiPosition,
} from '../sequencer/SequencerChainRail';
import { liveOverdubTargetStep, useLiveOverdubRecorder } from '../sequencer/useLiveOverdubRecorder';
import { stepOverridesForEngineSubLaneState } from '../sequencer/engineStepOverrides';
import { clampNudge } from '../sequencer/nudgeTiming';
import {
  drumPitchBaseMidiFromState,
  drumPitchUiValuesToEngineOffsets,
  evolvedDrumPitchOffsetToUiValue,
} from '../sequencer/drumPitchSequencer';
import { normalizeSequencerPitchSettings } from '../../audio/sequencerPitchSettings';
import { SequencerTimingControls } from '../sequencer/SequencerTimingControls';
import { SequencerPartTiming } from '../sequencer/SequencerPartTiming';
import DrumPanel from './DrumPanel';
import NumberStepper from '../sliderSystem/NumberStepper';
import { DrumKitRows, recordKitVoice } from './DrumKitRows';
import { kitAt, kitTriggers, setKitStep, updateKit } from './drumKits';
import { DEFAULT_GROOVE, type Groove } from '../../audio/groove';
import { GroovePanel } from './GroovePanel';
import type { GrooveTakeController } from './useGrooveTake';
import { defaults, projectFlux, normalizeFlux } from './flux';
import { FluxPanel } from './FluxPanel';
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
import { useKeyboardScope } from '../keyboard/useKeyboardScope';
import { useVisualFeatureToggle } from '../hooks/useVisualFeatureToggle';
import { SliderPrimitive } from '../sliderSystem';
import { serializeStepOverrides } from '../sequencer/stepOverrideSerialization';
import { shouldShowTriggerSourceBadge, triggerSourceDisplayLabel } from '../sequencer/triggerSourceLabel';
import {
  applySequencePresetClockDivs,
  applySequencePresetEvolveConfigs,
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
import { SEQUENCER_LANE_COLORS, SEQUENCER_SUB_LANE_COLORS } from '../../designSystem/colors';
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
  state: SliderState;
  isMobile: boolean;
  isRunning: boolean;
  expandedPanels: Set<string>;
  onParamChange: (key: keyof SliderState, value: number) => void;
  onSelectChange: (key: keyof SliderState, value: SliderState[keyof SliderState]) => void;
  onStateChange?: React.Dispatch<React.SetStateAction<SliderState>>;
  onRequestPlaybackStart?: (statePatch?: Partial<SliderState>) => void;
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
  setEvolveTriggerCallback: (callback: ((laneIndex: number) => void) | null) => void;
  setTriggerCallback: (callback: ((voice: string, velocity: number) => void) | null) => void;
  resetEvolveHome: (laneIdx: number) => void;
  captureEvolveHome?: (laneIdx: number, pitchState?: SubLaneState | null, request?: SequencerHomeCaptureRequest) => void;
  beginHomeCapture?: (laneIndex: number) => SequencerHomeCaptureRequest;
  diceLane?: (laneIdx: number, intensity: number) => void;
  SliderComponent: React.ComponentType<SliderRendererProps<keyof SliderState>>;
  /** Called when evolve configs change, so parent can sync to audio engine */
  onEvolveConfigsChange?: (configs: EvolveConfig[]) => void;
  /** Initial evolve configs to restore across tab switches / preset loads */
  initialEvolveConfigs?: EvolveConfig[];
  /** Preset version counter for triggering UI reset on preset load */
  presetVersion?: number;
  grooveTake: GrooveTakeController;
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
  /** Initial view mode to restore across tab switches */
  initialViewMode?: SequencerViewMode;
  /** Called when view mode changes so parent can persist it */
  onViewModeChange?: (mode: SequencerViewMode) => void;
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
    setEvolveTriggerCallback,
    setTriggerCallback,
    resetEvolveHome,
    captureEvolveHome,
    diceLane,
    SliderComponent,
    onEvolveConfigsChange,
    onStepOverridesChange,
    onRawStepOverridesChange,
    initialStepOverrides,
    initialSubLaneStates,
    onSubLaneStatesChange,
    initialPitchSettings,
    onPitchSettingsChange,
    initialViewMode,
    onViewModeChange,
    onClockDivsChange,
    initialClockDivs,
    onSwingsChange,
    initialSwings,
    onLinkedChange,
    initialLinked,
  } = props;
  const onStateChange = props.onStateChange;
  const evolvedOverrides = props.evolvedOverrides;
  const initialEvolveConfigs = props.initialEvolveConfigs;
  const presetVersion = props.presetVersion;

  const { announceHelp } = useSliderHelp();
  const drumLiveVizToggle = useVisualFeatureToggle(
    'kessho.visualizers.drumLiveCapture.enabled',
    false,
  );

  const [diceIntensity, setDiceIntensity] = useState(0.5);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [keyboardLaneSteps, setKeyboardLaneSteps] = useState<Record<DrumKeyboardLane, number[]>>(() => makeDefaultKeyboardLaneSteps());
  const [triggerStampReady, setTriggerStampReady] = useState(false);
  const [triggerStampMode, setTriggerStampMode] = useState(false);
  const [triggerStampPickSource, setTriggerStampPickSource] = useState(false);
  const [triggerStampSummary, setTriggerStampSummary] = useState('');
  const { playheads, hitCounts } = useSequencerPlaybackPositions(
    'drum', setStepPositionCallback, isRunning && state.drumEnabled && state.drumEuclidMasterEnabled,
  );
  const [evolveFlashing, setEvolveFlashing] = useState<boolean[]>(() => makeDrumLaneArray(() => false));
  const leftShiftHeldRef = useRef(false);
  const zHeldRef = useRef(false);
  const localDrumLaneEnableTouchedRef = useRef(false);
  const drumLaneEnableTouchedRef = sharedDrumLaneEnableTouchedRef ?? localDrumLaneEnableTouchedRef;
  const previousPresetVersionRef = useRef(presetVersion);
  const evolveFlashTimersRef = useRef<Array<number | null>>(makeDrumLaneArray(() => null));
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
    initialViewMode,
    initialStepOverrides,
    initialSubLaneStates,
    initialPitchSettings,
    initialClockDivs,
    initialSwings,
    initialLinked,
    initialEvolveConfigs,
    resetKey: presetVersion,
  });

  const auditionDrumPresetPreview = useCallback((voice: DrumVoiceType, previewState: SliderState) => {
    previewTriggerVoice?.(voice, previewState, 0.84);
  }, [previewTriggerVoice]);

  const setDrumPitchMode = useCallback((laneIdx: number, mode: PitchSettings['mode']) => {
    const baseMidi = drumPitchBaseMidiFromState(state, laneIdx);
    const currentSettings = seq.pitchSettings[laneIdx] ?? { mode: 'semitones' as const, root: baseMidi, scale: 'Chromatic' as const };
    if (currentSettings.mode !== mode) {
      seq.setStepOverrides((previous) => ({
        ...previous,
        pitch: previous.pitch.map((values, index) => (
          index === laneIdx && values
            ? convertDrumPitchValuesForMode(values, currentSettings, mode)
            : values
        )),
      }));
    }
    seq.setPitchSettings((previous) => previous.map((settings, index) => (
      index === laneIdx ? { ...settings, mode } : settings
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
  const pendingSequenceResetHomeRef = useRef(new Set<number>());
  const sequenceLoadCallbackGuardUntilRef = useRef<number[]>(Array.from({ length: LANE_CONFIGS.length }, () => 0));
  const sequenceSubLaneHomeRef = useRef<(Record<SubLaneKind, SubLaneState> | null)[]>(makeDrumLaneArray(() => null));
  const sequencePitchHomeRef = useRef<(PitchSettings | null)[]>(makeDrumLaneArray(() => null));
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
    seq.setEvolveConfigs((current) => applySequencePresetEvolveConfigs(current, sequenceState, laneIdx, 'drum'));
    const nextPitchSettings = applySequencePresetPitchSettings(seq.pitchSettings, sequenceState, laneIdx);
    sequencePitchHomeRef.current[laneIdx] = nextPitchSettings[laneIdx] ?? null;
    seq.setPitchSettings(nextPitchSettings);
    pendingSequenceHomeCaptureRef.current.set(laneIdx, request);
    setSequenceHomeCaptureVersion((version) => version + 1);
  }, [props.beginHomeCapture, seq, setEuclidPresetNameForLane]);

  const renderSequencePresetControl = useCallback((laneIdx: number) => (
    <div className="seq-sequence-preset-control" onClick={(e) => e.stopPropagation()}>
      <span className="seq-sequence-preset-label">Sequence</span>
      <PresetDropdown
        key={`drum-sequence-${laneIdx}`}
        level="engine"
        scope="euclideanPattern"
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

  const handleResetEvolveHome = useCallback((laneIdx: number) => {
    sequenceLoadCallbackGuardUntilRef.current[laneIdx] = 0;
    pendingSequenceResetHomeRef.current.add(laneIdx);
    resetEvolveHome(laneIdx);
  }, [resetEvolveHome]);
  const handleDiceEvolveLane = useCallback((laneIdx: number, intensity: number) => {
    sequenceLoadCallbackGuardUntilRef.current[laneIdx] = 0;
    diceLane?.(laneIdx, intensity);
  }, [diceLane]);

  const setSharedSequencerBpm = useCallback((bpm: number) => {
    onParamChange('sequencerMasterBPM' as keyof SliderState, bpm);
  }, [onParamChange]);

  // Notify parent when viewMode changes so it persists across tab switches
  useEffect(() => {
    onViewModeChange?.(seq.viewMode);
  }, [seq.viewMode, onViewModeChange]);

  useEffect(() => {
    setEvolveTriggerCallback((laneIndex: number) => {
      if (document.visibilityState !== 'visible') return;
      if (laneIndex < 0 || laneIndex >= DRUM_EUCLIDEAN_LANE_COUNT) return;
      setEvolveFlashing(prev => prev.map((value, index) => (index === laneIndex ? true : value)));

      const existingTimer = evolveFlashTimersRef.current[laneIndex];
      if (existingTimer) {
        window.clearTimeout(existingTimer);
      }

      evolveFlashTimersRef.current[laneIndex] = window.setTimeout(() => {
        setEvolveFlashing(prev => prev.map((value, index) => (index === laneIndex ? false : value)));
        evolveFlashTimersRef.current[laneIndex] = null;
      }, 180);
    });

    return () => {
      setEvolveTriggerCallback(null);
      evolveFlashTimersRef.current.forEach((timer, laneIndex) => {
        if (timer) {
          window.clearTimeout(timer);
          evolveFlashTimersRef.current[laneIndex] = null;
        }
      });
    };
  }, [setEvolveTriggerCallback]);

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
      const restoreSequenceHome = pendingSequenceResetHomeRef.current.delete(laneIndex);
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
  const { grooveTake } = props;
  const { editKit } = grooveTake;
  const activeKit = kitAt(state.drumKits, seq.activeTab);
  const updateGroove = useCallback((groove: Groove) => {
    editKit(seq.activeTab, kit => ({ ...kit, groove }));
  }, [editKit, seq.activeTab]);

  const fluxActive = activeKit.mode === 'flux';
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
    if (onStateChange) onStateChange(prev => ({ ...prev, ...patch }));
    else for (const [key, value] of Object.entries(patch)) onSelectChange(key as keyof SliderState, value);
    if (next) selectPart(index);
    else grooveTake.clearLoop(index);
  }
  const voice = focus?.index===seq.activeTab ? focus.voice : routes[seq.activeTab]?.[0] ?? 'kick';
  const selectPart = (index:number)=>{setFocus(undefined);seq.setActiveTab(index);};
  const printFlux = () => {
    const i=seq.activeTab;
    const take=projectFlux(state,seq.stepOverrides,seq.subLaneStates,seq.pitchSettings,cycles,i);
    const f=activeKit.flux!;
    seq.setTriggerShapeParams(i,{preset:'custom',steps:f.steps,hits:f.hits,rotation:f.rotation});
    seq.setStepOverrides(take.overrides);
    seq.setSubLaneStates(take.lanes);
    seq.setPitchSettings(take.pitch);
    seq.setLinked(old=>old.map((v,j)=>j===i?false:v));
    seq.setOpenLane('trigger');
    editKit(i,kit=>({...kit,mode:undefined,prints:{...kit.prints,[kit.selected]:undefined},
      variations:{...kit.variations,[kit.selected]:{}}}));
  };
  const grooveActive = activeKit.mode === 'groove';
  const drumPrint = activeKit.prints?.[activeKit.selected];
  const triggerSourceIsEuclidean = (activeSeq.trigger.sourceOrigin ?? 'euclidean') === 'euclidean';
  const triggerSourceModeLabel = triggerSourceIsEuclidean ? 'Euclid' : 'Step';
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
    seq.setViewMode('part');
  }, [seq.openLane, seq.setOpenLane, seq.setViewMode]);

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
      seq.changeStepValue(seq.activeTab, 'pitch', activeKeyboardStep, current + direction * delta);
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
  }, [activeKeyboardLane, activeKeyboardStep, activeSeq, seq]);

  // ── Keyboard shortcuts ──
  const toggleDrumSequencerTransport = useCallback(() => {
    if (!assigned && !state.drumEuclidMasterEnabled) return;
    const plan = planDrumSequencerTransportToggle(state, hasSelection ? seq.activeTab : firstAssigned, drumLaneEnableTouchedRef.current);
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

  const startDrumPlaybackForOverdub = useCallback(() => {
    const startPatch: Partial<SliderState> = { drumEuclidMasterEnabled: true };
    const activeLaneEnabledKey = DRUM_LANE_ENABLED_KEYS[seq.activeTab] ?? DRUM_LANE_ENABLED_KEYS[0];
    if (!state.drumEnabled) {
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
    onRequestPlaybackStart?.(startPatch);
  }, [
    onRequestPlaybackStart,
    onSelectChange,
    seq.activeTab,
    drumLaneEnabledSignature,
    state.drumEnabled,
    state.drumEuclidMasterEnabled,
  ]);

  const drumLiveOverdub = useLiveOverdubRecorder({
    bpm: Number(state.sequencerMasterBPM ?? state.drumEuclidBaseBPM ?? 120),
    onCountInComplete: startDrumPlaybackForOverdub,
  });

  const recordDrumLiveOverdubVoice = useCallback((voice: DrumVoiceType) => {
    const laneIdx = seq.activeTab;
    const triggerStepCount = seq.sequencerModels[laneIdx]?.trigger.steps ?? 16;
    if (triggerStepCount <= 0) return;
    const targetStep = liveOverdubTargetStep(seq.playheads[laneIdx], activeTriggerKeyboardStep, triggerStepCount);

    const model = seq.activeSeq;
    editKit(laneIdx, kit => recordKitVoice(kit, model, targetStep, DRUM_VOICE_ORDER.indexOf(voice)));
    setKeyboardLaneSteps(prev => ({
      ...prev,
      trigger: prev.trigger.map((value, index) => index === laneIdx ? targetStep : value),
    }));
    seq.setViewMode('part');
  }, [activeTriggerKeyboardStep, editKit, seq]);

  const toggleDrumLiveOverdub = useCallback(() => {
    if (drumLiveOverdub.isArmed) {
      drumLiveOverdub.stop();
      return;
    }
    seq.setViewMode('part');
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
      : 'Ready';

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.defaultPrevented) return;
    if (isEditableShortcutTarget(e.target)) return;
    if (e.repeat) return;
    if (!hasSelection && e.code !== 'Space' && !KEY_TO_VOICE[e.key?.toLowerCase()]) return;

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
    triggerVoiceRef.current(voice);
    if (drumLiveOverdub.isRecording) {
      recordDrumLiveOverdubVoice(voice);
    }
  }, [
    hasSelection,
    activeKeyboardLane,
    adjustDrumKeyboardLaneValue,
    adjustDrumKeyboardLaneSteps,
    activeTriggerKeyboardStep,
    beginDrumTriggerStampSourcePick,
    cycleDrumKeyboardLane,
    cycleDrumKeyboardSequencer,
    drumLiveOverdub.isRecording,
    moveDrumKeyboardStep,
    recordDrumLiveOverdubVoice,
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
            <span className="drums-source-preset-label fx-page-title">⋮⋮ Drums</span>
            <div className="fx-page-actions fx-page-actions--identity">
              <button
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
            <button
              className={`master-anim-btn${state.drumMorphSliderAnimate ? ' on' : ''}`}
              onClick={() => onSelectChange('drumMorphSliderAnimate', !state.drumMorphSliderAnimate)}
              title="Animate slider positions during morph"
            >
              {state.drumMorphSliderAnimate ? '⟳ Anim' : '⟳'}
            </button>
          </div>

          <div className="drum-live-viz-row">
            <button
              type="button"
              className={`drum-live-viz-toggle${drumLiveVizToggle.enabled ? ' on' : ''}`}
              aria-pressed={drumLiveVizToggle.enabled}
              onClick={() => drumLiveVizToggle.setEnabled(!drumLiveVizToggle.enabled)}
            >
              {drumLiveVizToggle.enabled ? 'Hide live spectrograms' : 'Show live spectrograms'}
            </button>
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
              triggerVoice={auditionVoice}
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
          <PerformanceSwitch page="drums" part={seq.activeTab} />
          {/* Transport */}
          <div className="seq-transport">
            <button
              className={`seq-play-btn${state.drumEuclidMasterEnabled ? ' playing' : ''}`}
              disabled={!assigned && !state.drumEuclidMasterEnabled}
              data-sequencer-transport="drums"
              onClick={toggleDrumSequencerTransport}
              {...bindHelp('drumSeqPlayToggle')}
            >
              {state.drumEuclidMasterEnabled ? '■' : '▶'}
            </button>
            <NumberStepper
              value={state.sequencerMasterBPM as number}
              min={40}
              max={300}
              label="BPM"
              onChange={setSharedSequencerBpm}
              shapeByDrag
            />
            <div className={`live-overdub-controls${drumLiveOverdub.isArmed ? ' active' : ''}`}>
              <button
                type="button"
                className={`live-overdub-btn record${drumLiveOverdub.isArmed ? ' active' : ''}`}
                disabled={!hasSelection && !drumLiveOverdub.isArmed}
                onClick={toggleDrumLiveOverdub}
                aria-pressed={drumLiveOverdub.isArmed}
              >
                REC
              </button>
              <button
                type="button"
                className={`live-overdub-btn${drumLiveOverdub.metronomeEnabled ? ' active' : ''}`}
                onClick={drumLiveOverdub.toggleMetronome}
                aria-pressed={drumLiveOverdub.metronomeEnabled}
              >
                Metro
              </button>
              <span className="live-overdub-status">{drumLiveOverdubStatus}</span>
            </div>

          </div>
          <div className="paper-score" aria-label="Drum sequences">
            {seq.sequencerModels.map((model,i)=>{
              if (!routes[i]?.length) return null;
              const kit=kitAt(state.drumKits,i);
              const pattern=kit.mode==='groove' ? [] : kit.mode==='flux' ? live.overrides.triggerClips?.[i]?.basePattern ?? [] : kitTriggers(kit,model.trigger.pattern);
              const voices=routes[i]!;
              const name=voices.map(v=>VOICE_CONFIG[v].label).join(' + ') || 'Unassigned';
              return <div key={i} className="paper-row" data-selected={seq.activeTab===i} data-muted={model.muted}
                style={{'--row-ink':['#b24829','#957026','#347260','#466b89','#895678','#916044'][i]} as React.CSSProperties}>
                <div className="row-assignment"><button className="row-name" aria-pressed={seq.activeTab===i} title={name} onClick={()=>selectPart(i)}>
                  <b>0{i+1}</b><span>{name}</span></button>
                  <label className="route-picker">▾
                    <select aria-label={'Sound for sequence '+(i+1)} value={voices.length === 1 ? voices[0] : 'layer'}
                      disabled={grooveTake.busy} onChange={e => assignVoice(i, e.target.value as DrumVoiceType | '')}>
                      {voices.length > 1 && <option disabled value="layer">{name}</option>}
                      {DRUM_VOICE_ORDER.map(v => <option key={v} value={v}>{VOICE_CONFIG[v].label}</option>)}
                      <option value="">Unassign</option>
                    </select>
                  </label>
                </div>
                <button className="row-mode" onClick={()=>selectPart(i)}>{kit.mode==='flux'?'Flux':kit.mode==='groove'?'Groove':'Steps'}</button>
                <div className="flower-strip">{kit.mode==='groove' && <button className="groove-summary" onClick={()=>selectPart(i)}>Density {Math.round((kit.groove?.density??1)*100)}%</button>}{pattern.map((on,j)=>{
                  const pin=kit.variations[kit.selected]?.[j];
                  const hit=kit.mode || pin==null ? on : !!pin;
                  return <button type="button" className="flower" key={j} aria-label={'Seq '+(i+1)+' step '+(j+1)}
                    aria-pressed={hit} aria-current={seq.playheads[i]===j?'step':undefined}
                    onClick={()=>{
                      selectPart(i);
                      if (kit.mode) return;
                      if(pin!=null || kit.prints?.[kit.selected]) editKit(i,k=>setKitStep(k,j,hit?0:1<<DRUM_VOICE_ORDER.indexOf(voices[0]??'kick')));
                      else seq.toggleTriggerStep(i,j);
                    }}>{hit && <svg viewBox="0 0 20 34" aria-hidden="true"><path d="M10 34Q8 21 11 8 M10 28L4 18L9 22 M10 24L16 14L10 19" stroke="currentColor" fill="currentColor"/><ellipse cx="11" cy="7" rx="4" ry="6" transform="rotate(27 11 7)"/></svg>}</button>
                })}</div>
                <button aria-pressed={model.muted} aria-label={'Mute '+(i+1)} onClick={()=>toggleDrumLaneMute(i)}>M</button>
                <button aria-pressed={model.solo} aria-label={'Solo '+(i+1)} onClick={()=>seq.toggleSolo(i)}>S</button>
              </div>;
            })}
            {firstFree >= 0 && <label className="route-picker add-route">＋ Add sequence
              <select aria-label="Add sequence" value="" disabled={grooveTake.busy}
                onChange={e => assignVoice(firstFree, e.target.value as DrumVoiceType)}>
                <option disabled value="">Choose sound</option>
                {DRUM_VOICE_ORDER.map(v => <option key={v} value={v}>{VOICE_CONFIG[v].label}</option>)}
              </select>
            </label>}
          </div>
              {hasSelection && <>
              <div className={`seq-body${seq.evolveFlashing[seq.activeTab] ? ' seq-evolve-flash' : ''}`} style={{ '--sc': activeSeq.color } as React.CSSProperties}>

                <div className="kit-players" role="group" aria-label="Kit player">
                  <button type="button" aria-pressed={!grooveActive && !fluxActive} disabled={grooveTake.busy}
                    onClick={() => {
                      grooveTake.clearLoop(seq.activeTab);
                      editKit(seq.activeTab, kit => ({ ...kit, mode: undefined }));
                    }}>Steps</button>

                  <button type="button" aria-pressed={fluxActive} disabled={grooveTake.busy} onClick={()=>{
                    grooveTake.clearLoop(seq.activeTab);
                    editKit(seq.activeTab,kit=>({...kit,mode:'flux',flux:kit.flux??{...defaults,seed:seq.activeTab+1,steps:activeSeq.trigger.steps,hits:activeSeq.trigger.hits,rotation:activeSeq.trigger.rotation}}));
                  }}>Flux</button>
                  <button type="button" aria-pressed={grooveActive} disabled={grooveTake.busy}
                    onClick={() => editKit(seq.activeTab, kit => ({ ...kit, mode: 'groove', groove: kit.groove ?? DEFAULT_GROOVE }))}>
                    {drumPrint && !grooveActive ? 'Return to Groove' : 'Groove'}</button>
                  <NumberStepper label="Level" min={0} max={100} value={Math.round(Number(seq.getParam(seq.activeTab,'Level'))*100)}
                    onChange={v=>seq.setParam(seq.activeTab,'Level',v/100)} />
                  <SequencerPartTiming state={state} kind="drum" laneIndex={seq.activeTab} onSelectChange={onSelectChange} />
                </div>
                {/* ── Source voice toggles + per-seq controls (inline) ── */}
                <details className="paper-routing"><summary>Routing &amp; clock · {activeSeq.clockDiv}</summary><div className="seq-sources">
                  {DRUM_VOICE_ORDER.map((voice) => {
                    const isOn = Boolean(activeSeq.sources[voice as DrumVoiceType]);
                    const cfg = VOICE_CONFIG[voice];
                    return (
                      <button
                        key={voice}
                        className={`seq-source-toggle${isOn ? ' active' : ''}`}
                        style={{ '--vc': cfg.color } as React.CSSProperties}
                        onClick={() => isOn && routes[seq.activeTab]?.length === 1 ? assignVoice(seq.activeTab, '') : seq.setParamSelect(seq.activeTab, drumTargetParamForVoice(voice), !isOn as any)}
                        title={cfg.label}
                        {...bindHelp('drumSeqSourceToggle', { label: cfg.label })}
                      >
                        {cfg.icon}
                      </button>
                    );
                  })}

                  {/* ── Per-seq controls: Clock / Swing / Link / Evolve (inline) ── */}
                  <div className="seq-per-controls">
                  <SequencerTimingControls
                    kind="drum"
                    key={seq.activeTab}
                    laneIndex={seq.activeTab}
                    clock={seq.clockDivs[seq.activeTab]}
                    swing={seq.swings[seq.activeTab]}
                    onClock={div => seq.setClockDiv(seq.activeTab, div)}
                    onSwing={value => seq.setSwing(seq.activeTab, value)}
                    clockHelp={bindHelp('drumSeqClockSelect')}
                  />
                  {!activeKit.mode && <><button
                    className={`seq-link-btn${seq.linked[seq.activeTab] ? ' on' : ''}`}
                    onClick={() => seq.toggleLinked(seq.activeTab)}
                    title={seq.linked[seq.activeTab] ? 'Sub-lanes linked to trigger steps' : 'Sub-lanes use independent step counts'}
                    {...bindHelp('drumSeqLink')}
                  >
                    Link
                  </button>
                  <button
                    className={`seq-evolve-btn${seq.evolveConfigs[seq.activeTab]?.enabled ? ' on' : ''}`}
                    onClick={() => {
                      seq.setEvolveConfigs(prev => prev.map((cfg, idx) => (
                        idx === seq.activeTab ? { ...cfg, enabled: !cfg.enabled } : cfg
                      )));
                    }}
                    {...bindHelp('drumSeqEvolve')}
                  >
                    Evolve
                  </button>
                  </>}
                  </div>{/* end seq-per-controls */}
                </div>{/* end seq-sources */}
                </details><div className="seq-sequence-preset-row">
                  {renderSequencePresetControl(seq.activeTab)}
                </div>


                {fluxActive ? <FluxPanel key={seq.activeTab} kits={state.drumKits} index={seq.activeTab} select={selectPart}
                  update={patch=>editKit(seq.activeTab,kit=>({...kit,flux:{...(kit.flux??defaults),...patch,...(patch.frozen?{frozenCycle:cycles[seq.activeTab]??0}:{})}}))}
                  print={printFlux}>
                    {(['hits','steps'] as const).map(key=><NumberStepper key={key} label={key==='hits'?'Hits':'Steps'}
                      min={key==='hits'?0:2} max={key==='hits'?activeKit.flux!.steps:32} value={activeKit.flux![key]}
                      onChange={v=>editKit(seq.activeTab,kit=>({...kit,flux:normalizeFlux({...kit.flux,[key]:v})}))}/>)}
                </FluxPanel> : grooveActive ? <GroovePanel key={seq.activeTab} index={seq.activeTab}
                  groove={activeKit.groove ?? DEFAULT_GROOVE} playhead={seq.playheads[seq.activeTab] ?? -1}
                  onChange={updateGroove}
                  {...grooveTake.controls(seq.activeTab, isRunning && !!state.drumEuclidMasterEnabled && !activeSeq.muted)} />
                  : drumPrint ? <DrumKitRows kit={activeKit} model={activeSeq} playhead={seq.playheads[seq.activeTab] ?? -1} edit={editKit} />
                  : <>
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

                <PartLaneStack seq={seq} playhead={seq.playheads[seq.activeTab] ?? -1}
                  selectedStep={activeKeyboardStep}
                  keyboardStep={lane => lane === activeKeyboardLane ? activeKeyboardStep : null}
                  keyboardTargetLabel="⌖"
                  onSelectStep={(lane, step) => selectDrumKeyboardStep(seq.activeTab, getDrumKeyboardLane(lane), step)}
                  pitch={{
                    displayRoot: activeSeq.pitch.root,
                    displayScaleIntervals: SCALES[activeSeq.pitch.scale] ?? SCALES.Major,
                    onMode: mode => setDrumPitchMode(seq.activeTab, mode),
                  }}>

                <div className="seq-trigger-always">
                  {/* Trigger lane header: Steps / Hits / Rotation */}
                  <div className="seq-lane-header">
                    <button
                      className={`seq-lane-enable-btn trigger-toggle${!activeSeq.muted ? ' on' : ''}`}
                      style={!activeSeq.muted ? { background: activeSeq.color, color: '#000' } as React.CSSProperties : undefined}
                      onClick={() => toggleDrumLaneMute(seq.activeTab)}
                    >
                      {activeSeq.muted ? 'Off' : 'On'}
                    </button>
                    <div className="seq-lane-controls">
                      {shouldShowTriggerSourceBadge(activeSeq.trigger.sourceOrigin, activeSeq.trigger.sourceDirty) && (
                        <span className={`seq-source-badge seq-source-badge--${activeSeq.trigger.sourceOrigin ?? 'euclidean'}`}>
                          {triggerSourceDisplayLabel(activeSeq.trigger.sourceLabel, activeSeq.trigger.sourceOrigin)}
                          {activeSeq.trigger.sourceDirty ? '*' : ''}
                        </span>
                      )}
                      <div className="seq-source-mode-toggle" aria-label="Trigger pattern source">
                        <button
                          type="button"
                          className={`seq-source-mode-button ${triggerSourceIsEuclidean ? 'euclid' : 'step'}`}
                          title={`Switch to ${triggerSourceIsEuclidean ? 'Step' : 'Euclid'}`}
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
                        <button onClick={() => seq.rotateSequence(seq.activeTab, -1)}>←</button>
                        <span className="seq-rotation-val">{activeSeq.trigger.rotation}</span>
                        <button onClick={() => seq.rotateSequence(seq.activeTab, 1)}>→</button>
                      </div>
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
                    </div>
                  </div>
                  <details><summary>Voice grid &amp; trigger tools</summary>
                  <DrumKitRows kit={kitAt(state.drumKits, seq.activeTab)} model={activeSeq}
                    playhead={seq.playheads[seq.activeTab] ?? -1} edit={editKit} />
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
                  </details>
                </div>

                </PartLaneStack>
                </>}
                {grooveTake.notice(seq.activeTab)}
              </div>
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
              </>}
        </div>
      </div>
    </div>
  );
};

export default DrumPage;
