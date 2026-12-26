import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { normalizeSequencerSwing } from '../audio/sequencerSwing';
import { mergeRuntimeValues } from './runtimeValueState';
import { emitVisualizerPulse } from './visualizer/visualizerSignals';
import type { LaneDirection, TrigCondition } from '../audio/drumSeqTypes';
import { DRUM_EUCLIDEAN_LANE_COUNT, SYNTH_EUCLIDEAN_LANE_COUNT } from '../audio/sequencerLaneCounts';
import { normalizeSubLaneStates, type PitchSettings, type StepOverrides, type SubLaneKind, type SubLaneState } from './sequencer/useEuclideanSequencer';

import { createEvolvedLaneInbox, createSequencerHomeCaptureFence, type EvolvedOverrideDelivery, type EvolvedSubLanePatch, type SequencerHomeCaptureRequest } from './sequencer/evolvedLaneInbox';

type EvolvedRangeOverride = { min: number; max: number };

type EvolveOverrideCallback = (laneIndex: number, overrides: unknown) => void;
type SynthNoteRangeCallback = (laneIndex: number, noteMin: number, noteMax: number) => void;

type UseRuntimeEvolveOverrideCallbacksOptions = {
  activeTab: string;
  createDefaultPitchSettings: (laneCount?: number) => PitchSettings[];
  drumStepOverridesRef: MutableRefObject<StepOverrides | undefined>;
  drumSubLaneStatesRef: MutableRefObject<Record<SubLaneKind, SubLaneState>[] | undefined>;
  drumSwingsRef: MutableRefObject<number[] | undefined>;
  drumPitchSettingsRef: MutableRefObject<PitchSettings[] | undefined>;
  synthStepOverridesRef: MutableRefObject<StepOverrides | undefined>;
  synthSubLaneStatesRef: MutableRefObject<Record<SubLaneKind, SubLaneState>[] | undefined>;
  synthSwingsRef: MutableRefObject<number[] | undefined>;
  synthPitchSettingsRef: MutableRefObject<PitchSettings[] | undefined>;
  setDrumEvolveOverridesChangedCallback: (callback: EvolveOverrideCallback | null) => void;
  setSynthEvolveOverridesChangedCallback: (callback: EvolveOverrideCallback | null) => void;
  setSynthNoteRangeEvolvedCallback: (callback: SynthNoteRangeCallback | null) => void;
};

type RuntimeEvolveOverrideState = {
  drumEvolvedOverrides: EvolvedOverrideDelivery | undefined;
  synthEvolvedOverrides: EvolvedOverrideDelivery | undefined;
  beginDrumHomeCapture: (laneIndex: number) => SequencerHomeCaptureRequest;
  beginSynthHomeCapture: (laneIndex: number) => SequencerHomeCaptureRequest;
};

const DEFAULT_SYNTH_EUCLIDEAN_SWINGS = Array.from({ length: SYNTH_EUCLIDEAN_LANE_COUNT }, () => 0);
const DEFAULT_DRUM_EUCLIDEAN_SWINGS = Array.from({ length: DRUM_EUCLIDEAN_LANE_COUNT }, () => 0);
const EVOLVED_SUBLANE_KEYS: SubLaneKind[] = ['pitch', 'expression', 'morph', 'distance', 'nudge'];
function normalizeEvolvedSubLanePatch(value: unknown): EvolvedSubLanePatch | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out: EvolvedSubLanePatch = {};
  for (const lane of EVOLVED_SUBLANE_KEYS) {
    const patch = (value as Record<string, unknown>)[lane];
    if (patch && typeof patch === 'object' && !Array.isArray(patch)) out[lane] = patch as Partial<SubLaneState>;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function emptyEvolvedRangeOverrides(laneCount: number = SYNTH_EUCLIDEAN_LANE_COUNT): (EvolvedRangeOverride | null)[] {
  return Array.from({ length: laneCount }, () => null);
}

function mergeEvolvedSubLanePatch(
  current: Record<SubLaneKind, SubLaneState>[] | undefined,
  laneIndex: number,
  patch: EvolvedSubLanePatch | undefined,
): Record<SubLaneKind, SubLaneState>[] | undefined {
  if (!patch) return current;
  const base = current ?? normalizeSubLaneStates(undefined, Math.max(4, laneIndex + 1));
  return base.map((laneState, index) => index === laneIndex
    ? {
        ...laneState,
        ...Object.fromEntries(Object.entries(patch).map(([key, value]) => [
          key,
          { ...laneState[key as SubLaneKind], ...(value ?? {}) },
        ])) as Record<SubLaneKind, SubLaneState>,
      }
    : laneState);
}

export function useRuntimeEvolveOverrideCallbacks({
  activeTab,
  createDefaultPitchSettings,
  drumStepOverridesRef,
  drumSubLaneStatesRef,
  drumSwingsRef,
  drumPitchSettingsRef,
  synthStepOverridesRef,
  synthSubLaneStatesRef,
  synthSwingsRef,
  synthPitchSettingsRef,
  setDrumEvolveOverridesChangedCallback,
  setSynthEvolveOverridesChangedCallback,
  setSynthNoteRangeEvolvedCallback,
}: UseRuntimeEvolveOverrideCallbacksOptions): RuntimeEvolveOverrideState {
  const [drumEvolvedOverrides, setDrumEvolvedOverrides] = useState<EvolvedOverrideDelivery | undefined>(undefined);
  const [synthEvolvedOverrides, setSynthEvolvedOverrides] = useState<EvolvedOverrideDelivery | undefined>(undefined);
  const drumEvolvedVersionRef = useRef(0);
  const synthEvolvedVersionRef = useRef(0);
  const [drumInbox] = useState(() => createEvolvedLaneInbox(DRUM_EUCLIDEAN_LANE_COUNT));
  const [synthInbox] = useState(() => createEvolvedLaneInbox(SYNTH_EUCLIDEAN_LANE_COUNT));
  const [drumHomeFence] = useState(() => createSequencerHomeCaptureFence(DRUM_EUCLIDEAN_LANE_COUNT));
  const [synthHomeFence] = useState(() => createSequencerHomeCaptureFence(SYNTH_EUCLIDEAN_LANE_COUNT));
  const beginDrumHomeCapture = useCallback((laneIndex: number) => {
    drumInbox.drop(laneIndex);
    return drumHomeFence.begin(laneIndex);
  }, [drumInbox, drumHomeFence]);
  const beginSynthHomeCapture = useCallback((laneIndex: number) => {
    synthInbox.drop(laneIndex);
    return synthHomeFence.begin(laneIndex);
  }, [synthInbox, synthHomeFence]);
  useEffect(() => {
    if (activeTab !== 'drums') drumInbox.clear();
    if (activeTab !== 'synth') synthInbox.clear();
  }, [activeTab, drumInbox, synthInbox]);

  useEffect(() => {
    setDrumEvolveOverridesChangedCallback((laneIndex, overrides) => {
      if (!Number.isInteger(laneIndex) || laneIndex < 0 || laneIndex >= DRUM_EUCLIDEAN_LANE_COUNT) return;
      const receipt = (overrides as { homeCaptureToken?: unknown } | null)?.homeCaptureToken;
      if (!drumHomeFence.acceptMutation(laneIndex, receipt)) return;
      drumEvolvedVersionRef.current += 1;
      const payload = overrides as Partial<StepOverrides> & { swing?: unknown; subLaneStates?: unknown; pitchSettings?: (PitchSettings | null)[] };
      const swing = typeof payload.swing === 'number' && Number.isFinite(payload.swing)
        ? normalizeSequencerSwing(payload.swing)
        : undefined;
      const subLaneStates = normalizeEvolvedSubLanePatch(payload.subLaneStates);
      if (swing !== undefined) {
        const nextSwings = [...(drumSwingsRef.current ?? DEFAULT_DRUM_EUCLIDEAN_SWINGS)];
        nextSwings[laneIndex] = swing;
        drumSwingsRef.current = nextSwings;
      }
      drumSubLaneStatesRef.current = mergeEvolvedSubLanePatch(drumSubLaneStatesRef.current, laneIndex, subLaneStates);
      if (payload.pitchSettings?.[laneIndex]) {
        const nextPitchSettings = [...(drumPitchSettingsRef.current ?? createDefaultPitchSettings(DRUM_EUCLIDEAN_LANE_COUNT))];
        nextPitchSettings[laneIndex] = payload.pitchSettings[laneIndex]!;
        drumPitchSettingsRef.current = nextPitchSettings;
      }
      if (drumStepOverridesRef.current) {
        const prev = drumStepOverridesRef.current;
        const next = { ...prev };
        if (payload.triggerToggles?.[laneIndex] != null) {
          const arr = [...prev.triggerToggles];
          arr[laneIndex] = new Map(payload.triggerToggles[laneIndex]);
          next.triggerToggles = arr;
        }
        const arrayKeys = ['probability', 'ratchet', 'trigCondition', 'expression', 'pitch', 'morph', 'distance', 'nudge', 'slice', 'reverse'] as const;
        for (const key of arrayKeys) {
          if (payload[key]?.[laneIndex] != null) {
            const arr = [...prev[key]];
            arr[laneIndex] = payload[key]![laneIndex] as never;
            (next as Record<string, unknown>)[key] = arr;
          }
        }
        const rangeKeys = ['expressionRanges', 'morphRanges', 'distanceRanges'] as const;
        for (const key of rangeKeys) {
          if (payload[key]?.[laneIndex] != null) {
            const arr = [...((prev[key] as (EvolvedRangeOverride | null)[] | undefined) ?? emptyEvolvedRangeOverrides(DRUM_EUCLIDEAN_LANE_COUNT))];
            arr[laneIndex] = payload[key]![laneIndex] as EvolvedRangeOverride;
            (next as Record<string, unknown>)[key] = arr;
          }
        }
        const directionKeys = ['expressionDirection', 'pitchDirection', 'morphDirection', 'distanceDirection', 'nudgeDirection', 'sliceDirection', 'reverseDirection'] as const;
        for (const key of directionKeys) {
          if (payload[key]?.[laneIndex] != null) {
            const arr = [...prev[key]];
            arr[laneIndex] = payload[key]![laneIndex] ?? null;
            (next as Record<string, unknown>)[key] = arr;
          }
        }
        drumStepOverridesRef.current = next;
      }
      if (activeTab === 'visualizer' && document.visibilityState === 'visible') {
        emitVisualizerPulse('drums', 0.2 + Math.min(0.24, laneIndex * 0.04));
        emitVisualizerPulse('sequencer', 0.16);
        return;
      }
      if (activeTab !== 'drums' || document.visibilityState !== 'visible') return;
      drumInbox.push({ laneIndex, version: drumEvolvedVersionRef.current, data: payload, ...(swing !== undefined ? { swing } : {}), ...(subLaneStates ? { subLaneStates } : {}) });
      setDrumEvolvedOverrides({ version: drumEvolvedVersionRef.current, drain: drumInbox.drain });
    });
    return () => {
      setDrumEvolveOverridesChangedCallback(null);
    };
  }, [
    activeTab,
    createDefaultPitchSettings,
    drumPitchSettingsRef,
    drumStepOverridesRef,
    drumSubLaneStatesRef,
    drumSwingsRef,
    drumInbox,
    drumHomeFence,
    setDrumEvolveOverridesChangedCallback,
  ]);

  useEffect(() => {
    setSynthEvolveOverridesChangedCallback((laneIndex, overrides) => {
      if (!Number.isInteger(laneIndex) || laneIndex < 0 || laneIndex >= SYNTH_EUCLIDEAN_LANE_COUNT) return;
      const receipt = (overrides as { homeCaptureToken?: unknown } | null)?.homeCaptureToken;
      if (!synthHomeFence.acceptMutation(laneIndex, receipt)) return;
      synthEvolvedVersionRef.current += 1;
      const payload = overrides as {
        triggerToggles?: Map<number, boolean>;
        expression?: number[] | null;
        morph?: number[] | null;
        distance?: number[] | null;
        nudge?: number[] | null;
        probability?: number[] | null;
        ratchet?: number[] | null;
        trigCondition?: TrigCondition[] | null;
        pitch?: number[] | null;
        expressionRanges?: EvolvedRangeOverride | null;
        morphRanges?: EvolvedRangeOverride | null;
        distanceRanges?: EvolvedRangeOverride | null;
        expressionDirection?: LaneDirection | null;
        pitchDirection?: LaneDirection | null;
        morphDirection?: LaneDirection | null;
        distanceDirection?: LaneDirection | null;
        nudgeDirection?: LaneDirection | null;
        swing?: unknown;
        subLaneStates?: unknown;
        pitchSettings?: (PitchSettings | null)[];
        manualDiceHome?: unknown;
      };
      const swing = typeof payload.swing === 'number' && Number.isFinite(payload.swing)
        ? normalizeSequencerSwing(payload.swing)
        : undefined;
      const subLaneStates = normalizeEvolvedSubLanePatch(payload.subLaneStates);
      if (swing !== undefined) {
        const nextSwings = [...(synthSwingsRef.current ?? DEFAULT_SYNTH_EUCLIDEAN_SWINGS)];
        nextSwings[laneIndex] = swing;
        synthSwingsRef.current = nextSwings;
      }
      synthSubLaneStatesRef.current = mergeEvolvedSubLanePatch(synthSubLaneStatesRef.current, laneIndex, subLaneStates);
      const data: Partial<StepOverrides> & { pitchSettings?: (PitchSettings | null)[]; manualDiceHome?: boolean } = {};
      if (payload.manualDiceHome === true) data.manualDiceHome = true;
      if (payload.pitchSettings?.[laneIndex]) {
        data.pitchSettings = payload.pitchSettings;
        const nextPitchSettings = [...(synthPitchSettingsRef.current ?? createDefaultPitchSettings(SYNTH_EUCLIDEAN_LANE_COUNT))];
        nextPitchSettings[laneIndex] = payload.pitchSettings[laneIndex]!;
        synthPitchSettingsRef.current = nextPitchSettings;
      }
      if (payload.triggerToggles != null) {
        const arr = Array.from({ length: SYNTH_EUCLIDEAN_LANE_COUNT }, () => new Map<number, boolean>());
        arr[laneIndex] = new Map(payload.triggerToggles);
        data.triggerToggles = arr;
      }
      const keys = ['expression', 'morph', 'distance', 'nudge', 'probability', 'ratchet'] as const;
      for (const key of keys) {
        if (payload[key] != null) {
          const arr: (number[] | null)[] = Array.from({ length: SYNTH_EUCLIDEAN_LANE_COUNT }, () => null);
          arr[laneIndex] = payload[key]!;
          data[key] = arr;
        }
      }
      if (payload.trigCondition != null) {
        const arr = Array.from({ length: SYNTH_EUCLIDEAN_LANE_COUNT }, () => null) as StepOverrides['trigCondition'];
        arr[laneIndex] = payload.trigCondition;
        data.trigCondition = arr;
      }
      if (payload.pitch != null) {
        const arr: (number[] | null)[] = Array.from({ length: SYNTH_EUCLIDEAN_LANE_COUNT }, () => null);
        arr[laneIndex] = payload.pitch;
        data.pitch = arr;
      }
      const rangeKeys = ['expressionRanges', 'morphRanges', 'distanceRanges'] as const;
      for (const key of rangeKeys) {
        if (payload[key] != null) {
          const arr = emptyEvolvedRangeOverrides();
          arr[laneIndex] = payload[key]!;
          (data as Record<string, unknown>)[key] = arr;
        }
      }
      const directionKeys = ['expressionDirection', 'pitchDirection', 'morphDirection', 'distanceDirection', 'nudgeDirection'] as const;
      for (const key of directionKeys) {
        if (payload[key] != null) {
          const arr = Array.from({ length: SYNTH_EUCLIDEAN_LANE_COUNT }, () => null) as StepOverrides[typeof key];
          arr[laneIndex] = payload[key]!;
          data[key] = arr;
        }
      }
      if (synthStepOverridesRef.current) {
        const prev = synthStepOverridesRef.current;
        const next = { ...prev };
        if (data.triggerToggles?.[laneIndex] != null) {
          const arr = [...prev.triggerToggles];
          arr[laneIndex] = new Map(data.triggerToggles[laneIndex]);
          next.triggerToggles = arr;
        }
        const mergeKeys = ['expression', 'morph', 'distance', 'nudge', 'probability', 'ratchet', 'trigCondition', 'pitch'] as const;
        for (const key of mergeKeys) {
          if (data[key] && data[key]![laneIndex] != null) {
            const arr = [...prev[key]];
            arr[laneIndex] = data[key]![laneIndex];
            (next as Record<string, unknown>)[key] = arr;
          }
        }
        for (const key of rangeKeys) {
          if (data[key]?.[laneIndex] != null) {
            const arr = [...((prev[key] as (EvolvedRangeOverride | null)[] | undefined) ?? emptyEvolvedRangeOverrides())];
            arr[laneIndex] = data[key]![laneIndex] as EvolvedRangeOverride;
            (next as Record<string, unknown>)[key] = arr;
          }
        }
        for (const key of directionKeys) {
          if (data[key]?.[laneIndex] != null) {
            const arr = [...prev[key]];
            arr[laneIndex] = data[key]![laneIndex] ?? null;
            (next as Record<string, unknown>)[key] = arr;
          }
        }
        synthStepOverridesRef.current = next;
      }
      if (activeTab === 'visualizer' && document.visibilityState === 'visible') {
        emitVisualizerPulse('synth', 0.2 + Math.min(0.24, laneIndex * 0.04));
        emitVisualizerPulse('sequencer', 0.16);
        return;
      }
      if (activeTab !== 'synth' || document.visibilityState !== 'visible') return;
      synthInbox.push({ laneIndex, version: synthEvolvedVersionRef.current, data, ...(swing !== undefined ? { swing } : {}), ...(subLaneStates ? { subLaneStates } : {}) });
      setSynthEvolvedOverrides({ version: synthEvolvedVersionRef.current, drain: synthInbox.drain });
    });
    return () => {
      setSynthEvolveOverridesChangedCallback(null);
    };
  }, [
    activeTab,
    createDefaultPitchSettings,
    setSynthEvolveOverridesChangedCallback,
    synthPitchSettingsRef,
    synthStepOverridesRef,
    synthSubLaneStatesRef,
    synthSwingsRef,
    synthInbox,
    synthHomeFence,
  ]);

  useEffect(() => {
    setSynthNoteRangeEvolvedCallback((laneIndex, noteMin, noteMax) => {
      if (synthHomeFence.pending(laneIndex)) return;
      mergeRuntimeValues({
        [`synthEuclid${laneIndex + 1}NoteMin`]: noteMin,
        [`synthEuclid${laneIndex + 1}NoteMax`]: noteMax,
      });
    });
    return () => {
      setSynthNoteRangeEvolvedCallback(null);
    };
  }, [setSynthNoteRangeEvolvedCallback, synthHomeFence]);

  return {
    drumEvolvedOverrides,
    synthEvolvedOverrides,
    beginDrumHomeCapture,
    beginSynthHomeCapture,
  };
}
