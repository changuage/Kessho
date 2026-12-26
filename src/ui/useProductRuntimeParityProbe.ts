import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import {
  CORE_PRODUCT_STEP_TOGGLE_FLAGS,
  CORE_PRODUCT_STEP_VALUE_FIELDS,
  CORE_PRODUCT_SUBLANE_DIRECTIONS,
  CORE_PRODUCT_SOURCE_IDS,
  createCoreProductSynthArpCommitEvent,
  createCoreProductSynthArpConfigEvent,
  createCoreProductSynthArpStepEvent,
  createCoreProductSequencerLaneParamEvent,
  createCoreProductSequencerStepEvent,
  createCoreProductSequencerStepValueEvent,
  createCoreProductSequencerSubLaneConfigEvent,
} from '../audio/coreProductEvents';
import { KESSHO_PRODUCT_PARAM_IDS } from '../audio/generated/kesshoProductParams';
import { KESSHO_PRODUCT_EVENT_IDS } from '../audio/generated/kesshoProductEvents';
import type { ProductEnginePort } from '../audio/product/ProductEnginePort';
import { productEngine } from '../audio/product/ProductEngineProxy';
import type { SliderMode, SliderState } from './state';
import {
  getRuntimeSliderDebugState,
  getRuntimeSliderFlashing,
  getRuntimeSliderPosition,
} from './runtimeSliderState';

type ActiveTab = 'global' | 'visualizer' | 'synth' | 'drums' | 'reverb' | 'granular' | 'earth' | 'delay' | 'texture' | 'routing';

type ProductRuntimeParityProbeOptions = {
  enabled: boolean;
  runtime?: ProductEnginePort;
  productRuntimeSupportsRangeKey: (key: string) => boolean;
  setActiveTab: Dispatch<SetStateAction<ActiveTab>>;
  setDualSliderRanges: Dispatch<SetStateAction<Partial<Record<keyof SliderState, { min: number; max: number }>>>>;
  setSliderModes: Dispatch<SetStateAction<Record<string, SliderMode>>>;
  setState: Dispatch<SetStateAction<SliderState>>;
  setUiMode: Dispatch<SetStateAction<'snowflake' | 'advanced' | 'journey'>>;
  stateRef: MutableRefObject<SliderState>;
  normalizeStatePatch?: (previous: SliderState, next: SliderState) => SliderState;
};

function waitForProbeUiCommit(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => window.setTimeout(resolve, 50)));
  });
}

function waitForTelemetryResponse(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 75);
  });
}

const PRODUCT_RUNTIME_TELEMETRY_PROBE_SELECTOR = 'product-runtime-telemetry-probe';

function publishProductRuntimeTelemetryProbe(
  output: HTMLOutputElement,
  runtime: ProductEnginePort,
): void {
  const productState = runtime.getProductState();
  if (productState.isRunning) runtime.requestTelemetryOnce();
  const telemetry = runtime.getTelemetry();
  const diagnostics = runtime.getDiagnostics();
  output.textContent = JSON.stringify({
    audioContextAvailable: typeof window.AudioContext === 'function',
    audioWorkletNodeAvailable: typeof window.AudioWorkletNode === 'function',
    runtimeStartupPhase: document.documentElement.dataset.coreProductRuntimePhase ?? null,
    runtimeStartupError: document.documentElement.dataset.coreProductRuntimeError ?? null,
    audioPrime: document.documentElement.dataset.coreProductAudioPrime ?? null,
    userActivation: document.documentElement.dataset.coreProductUserActivation ?? null,
    audioContextState: document.documentElement.dataset.coreProductAudioContextState ?? null,
    stateRunning: productState.isRunning,
    running: telemetry?.transportRunning === true,
    synthStep: telemetry?.synthSequencerCurrentSteps?.[0] ?? null,
    synthHitCount: telemetry?.synthSequencerHitCounts?.[0] ?? null,
    phraseSeconds: telemetry?.transportPhraseSeconds ?? null,
    transitionPending: telemetry?.transportTransitionPending === true,
    pendingPhraseSeconds: telemetry?.transportPendingPhraseSeconds ?? null,
    transitionRevision: telemetry?.transportTransitionRevision ?? 0,
    lastRejectedLifecycleTransitionReason: diagnostics.lastRejectedLifecycleTransitionReason,
  });
}

declare global {
  interface Window {
    __kesshoProductRuntimeProbe?: {
      startState(options?: {
        statePatch?: Partial<SliderState>;
        activeTab?: ActiveTab;
      }): Promise<void>;
      applyStatePatch(options: {
        patch: Partial<SliderState>;
        activeTab?: ActiveTab;
      }): Promise<void>;
      readProductStateProbe(): {
        telemetry: ReturnType<ProductEnginePort['getTelemetry']>;
        diagnostics: ReturnType<ProductEnginePort['getDiagnostics']>;
      };
      configureRuntimeWalk(options: {
        key: string;
        range: { min: number; max: number };
        activeTab?: ActiveTab;
        statePatch?: Partial<SliderState>;
      }): Promise<void>;
      configureSampleHold(options: {
        key: string;
        range: { min: number; max: number };
        activeTab?: ActiveTab;
        statePatch?: Partial<SliderState>;
      }): Promise<void>;
      triggerSampleHoldNote(options?: {
        source?: 'pad1' | 'pad2' | 'lead1' | 'lead2' | 'sample1' | 'sample2';
        midi?: number;
        velocity?: number;
        durationMs?: number;
      }): Promise<void>;
      configureSynthMorphSubLane(options?: {
        laneIndex?: number;
        enabled?: boolean;
        values?: number[];
      }): Promise<void>;
      configureSynthArp(options?: {
        laneIndex?: number;
        length?: number;
        rate?: number;
        midiPattern?: number[];
      }): Promise<void>;
      configureSynthArpSequencer(options?: { laneIndex?: number }): Promise<void>;
      configureSynthLaneTiming(options?: {
        laneIndex?: number;
        clockDivision?: number;
        swing?: number;
        tempoMultiplier?: number;
      }): Promise<void>;
      readRuntimeWalkProbe(key: string): {
        position?: number;
        runtimeSliderDebug: ReturnType<typeof getRuntimeSliderDebugState>;
        productState: ReturnType<ProductEnginePort['getProductState']>;
        telemetry: ReturnType<ProductEnginePort['getTelemetry']>;
        diagnostics: ReturnType<ProductEnginePort['getDiagnostics']>;
      };
      readSampleHoldProbe(key: string): {
        position?: number;
        flashing: boolean;
        runtimeSliderDebug: ReturnType<typeof getRuntimeSliderDebugState>;
        telemetry: ReturnType<ProductEnginePort['getTelemetry']>;
        diagnostics: ReturnType<ProductEnginePort['getDiagnostics']>;
      };
    };
  }
}

export function useProductRuntimeParityProbe({
  enabled,
  runtime = productEngine,
  productRuntimeSupportsRangeKey,
  setActiveTab,
  setDualSliderRanges,
  setSliderModes,
  setState,
  setUiMode,
  stateRef,
  normalizeStatePatch,
}: ProductRuntimeParityProbeOptions): void {
  useEffect(() => {
    if (!enabled) return;
    runtime.setVisualTelemetryActive(true);
    const telemetryOutput = document.createElement('output');
    telemetryOutput.hidden = true;
    telemetryOutput.dataset.testid = PRODUCT_RUNTIME_TELEMETRY_PROBE_SELECTOR;
    document.body.append(telemetryOutput);
    publishProductRuntimeTelemetryProbe(telemetryOutput, runtime);
    const passiveProbe = new URLSearchParams(window.location.search).get('parityPassive') === '1';
    const telemetryTimer = passiveProbe ? null : window.setInterval(() => {
      publishProductRuntimeTelemetryProbe(telemetryOutput, runtime);
    }, 100);
    const configureRange = async (
      keyText: string,
      mode: SliderMode,
      range: { min: number; max: number },
      statePatch: Partial<SliderState> | undefined,
      activeTab: ActiveTab,
    ) => {
      const key = keyText as keyof SliderState;
      if (!productRuntimeSupportsRangeKey(keyText)) {
        throw new Error(`Product runtime does not support range key: ${keyText}`);
      }
      const nextState = stateWithPatch(statePatch);
      setUiMode('advanced');
      setActiveTab(activeTab);
      setSliderModes((prev) => ({ ...prev, [keyText]: mode }));
      setDualSliderRanges((prev) => ({ ...prev, [key]: range }));
      setState(nextState);
      await waitForProbeUiCommit();
      await runtime.start({ initialState: nextState as unknown as Record<string, unknown> });
      runtime.requestTelemetryOnce();
      await waitForTelemetryResponse();
    };

    const stateWithPatch = (patch: Partial<SliderState> | undefined): SliderState => {
      const previousState = stateRef.current;
      const patchedState = { ...previousState, ...(patch ?? {}) } as SliderState;
      return normalizeStatePatch?.(previousState, patchedState) ?? patchedState;
    };

    window.__kesshoProductRuntimeProbe = {
      async startState(options = {}) {
        const nextState = stateWithPatch(options.statePatch);
        setUiMode('advanced');
        setActiveTab(options.activeTab ?? 'synth');
        setState(nextState);
        await waitForProbeUiCommit();
        await runtime.start({ initialState: nextState as unknown as Record<string, unknown> });
        runtime.requestTelemetryOnce();
        await waitForTelemetryResponse();
      },
      async applyStatePatch(options) {
        const nextState = stateWithPatch(options.patch);
        setUiMode('advanced');
        if (options.activeTab) setActiveTab(options.activeTab);
        setState(nextState);
        await waitForProbeUiCommit();
      },
      readProductStateProbe() {
        runtime.requestTelemetryOnce();
        return {
          telemetry: runtime.getTelemetry(),
          diagnostics: runtime.getDiagnostics(),
        };
      },
      configureRuntimeWalk: (options) => configureRange(
        options.key,
        'walk',
        options.range,
        options.statePatch,
        options.activeTab ?? 'global',
      ),
      configureSampleHold: (options) => configureRange(
        options.key,
        'sampleHold',
        options.range,
        options.statePatch,
        options.activeTab ?? 'global',
      ),
      async triggerSampleHoldNote(options = {}) {
        await runtime.auditionSynthNote({
          source: options.source ?? 'pad1',
          midi: options.midi ?? 60,
          velocity: options.velocity ?? 0.9,
          durationMs: options.durationMs ?? 240,
        }, stateRef.current as unknown as Record<string, unknown>);
      },
      async configureSynthMorphSubLane(options = {}) {
        const laneIndex = Math.max(0, Math.min(15, Math.round(options.laneIndex ?? 0)));
        const enabled = options.enabled ?? true;
        const values = (options.values?.length ? options.values : [0.65, 0.65, 0.65, 0.65])
          .map((value) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0)))
          .slice(0, 64);
        runtime.enqueueEvents([
          createCoreProductSequencerSubLaneConfigEvent(
            'synth',
            laneIndex,
            CORE_PRODUCT_STEP_VALUE_FIELDS.morph,
            Math.max(1, values.length),
            CORE_PRODUCT_SUBLANE_DIRECTIONS.forward,
            true,
            enabled,
            CORE_PRODUCT_STEP_TOGGLE_FLAGS.subLaneEnabledState,
          ),
          ...values.map((value, step) =>
            createCoreProductSequencerStepValueEvent('synth', laneIndex, step, CORE_PRODUCT_STEP_VALUE_FIELDS.morph, value),
          ),
        ]);
        await waitForProbeUiCommit();
      },
      async configureSynthArp(options = {}) {
        const laneIndex = Math.max(0, Math.min(15, Math.round(options.laneIndex ?? 0)));
        const length = Math.max(1, Math.min(16, Math.round(options.length ?? 8)));
        const rate = Math.max(0.25, Math.min(4, typeof options.rate === 'number' && Number.isFinite(options.rate) ? options.rate : 1));
        const midiPattern = Array.from({ length: 16 }, (_, step) => {
          const midi = options.midiPattern?.[step];
          return typeof midi === 'number' && Number.isFinite(midi)
            ? Math.max(-1, Math.min(127, midi))
            : -1;
        });
        runtime.enqueueEvents([
          createCoreProductSynthArpConfigEvent(laneIndex, { enabled: true, length, rate }),
          ...midiPattern.map((midi, step) => createCoreProductSynthArpStepEvent(laneIndex, step, {
            midi,
            active: step < length && midi >= 0,
          })),
          createCoreProductSynthArpCommitEvent(laneIndex),
        ]);
        await waitForTelemetryResponse();
      },
      async configureSynthArpSequencer(options = {}) {
        const laneIndex = Math.max(0, Math.min(15, Math.round(options.laneIndex ?? 0)));
        runtime.enqueueEvents([
          { eventKind: KESSHO_PRODUCT_EVENT_IDS.SetSourceEnabled, targetId: CORE_PRODUCT_SOURCE_IDS.lead1, value: 1 },
          createCoreProductSequencerLaneParamEvent('synth', laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneEnabled, 1),
          createCoreProductSequencerLaneParamEvent('synth', laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneMuted, 0),
          createCoreProductSequencerLaneParamEvent('synth', laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneTargetSource, CORE_PRODUCT_SOURCE_IDS.lead1),
          createCoreProductSequencerLaneParamEvent('synth', laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneStepCount, 4),
          createCoreProductSequencerLaneParamEvent('synth', laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneFillCount, 1),
          createCoreProductSequencerLaneParamEvent('synth', laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneRotation, 0),
          createCoreProductSequencerLaneParamEvent('synth', laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneClockDivision, 16),
          createCoreProductSequencerLaneParamEvent('synth', laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneProbability, 1),
          createCoreProductSequencerLaneParamEvent('synth', laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneRatchet, 1),
          createCoreProductSequencerLaneParamEvent('synth', laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneMidiNote, 60),
          createCoreProductSequencerLaneParamEvent('synth', laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneVelocity, 1),
          createCoreProductSequencerLaneParamEvent('synth', laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneHoldSeconds, 0.1),
          ...Array.from({ length: 4 }, (_, step) => createCoreProductSequencerStepEvent('synth', laneIndex, step, step === 0)),
          { eventKind: KESSHO_PRODUCT_EVENT_IDS.ResetTransport },
        ]);
        await waitForTelemetryResponse();
      },
      async configureSynthLaneTiming(options = {}) {
        const laneIndex = Math.max(0, Math.min(15, Math.round(options.laneIndex ?? 0)));
        const events: ReturnType<typeof createCoreProductSequencerLaneParamEvent>[] = [];
        if (typeof options.clockDivision === 'number' && Number.isFinite(options.clockDivision)) {
          events.push(createCoreProductSequencerLaneParamEvent(
            'synth',
            laneIndex,
            KESSHO_PRODUCT_PARAM_IDS.SequencerLaneClockDivision,
            Math.max(1, Math.min(128, Math.round(options.clockDivision))),
          ));
        }
        if (typeof options.swing === 'number' && Number.isFinite(options.swing)) {
          events.push(createCoreProductSequencerLaneParamEvent(
            'synth',
            laneIndex,
            KESSHO_PRODUCT_PARAM_IDS.SequencerLaneSwing,
            Math.max(0, Math.min(0.75, options.swing)),
          ));
        }
        if (typeof options.tempoMultiplier === 'number' && Number.isFinite(options.tempoMultiplier)) {
          events.push(createCoreProductSequencerLaneParamEvent(
            'synth',
            laneIndex,
            KESSHO_PRODUCT_PARAM_IDS.SequencerLaneTempoMultiplier,
            Math.max(0.25, Math.min(12, options.tempoMultiplier)),
          ));
        }
        if (events.length > 0) runtime.enqueueEvents(events);
        await waitForTelemetryResponse();
      },
      readRuntimeWalkProbe(key) {
        runtime.requestTelemetryOnce();
        runtime.requestVisualTelemetryAfterRender();
        const telemetry = runtime.getTelemetry();
        const runtimePosition = telemetry?.productModulationDebug?.randomWalk.find(
          (entry) => entry.controlName === key,
        )?.normalizedPosition;
        return {
          // Inactive tabs intentionally have no runtime-slider subscribers, so
          // the UI store remains empty. Read Product Core's enriched telemetry
          // directly while retaining the store value for active-tab probes.
          position: runtimePosition ?? getRuntimeSliderPosition(key, 'walk'),
          runtimeSliderDebug: getRuntimeSliderDebugState(),
          productState: runtime.getProductState(),
          telemetry,
          diagnostics: runtime.getDiagnostics(),
        };
      },
      readSampleHoldProbe(key) {
        runtime.requestTelemetryOnce();
        runtime.requestVisualTelemetryAfterRender();
        return {
          position: getRuntimeSliderPosition(key, 'sampleHold'),
          flashing: getRuntimeSliderFlashing(key, 'sampleHold'),
          runtimeSliderDebug: getRuntimeSliderDebugState(),
          telemetry: runtime.getTelemetry(),
          diagnostics: runtime.getDiagnostics(),
        };
      },
    };
    return () => {
      if (telemetryTimer !== null) window.clearInterval(telemetryTimer);
      runtime.setVisualTelemetryActive(false);
      telemetryOutput.remove();
      delete window.__kesshoProductRuntimeProbe;
    };
  }, [
    enabled,
    productRuntimeSupportsRangeKey,
    runtime,
    setActiveTab,
    setDualSliderRanges,
    setSliderModes,
    setState,
    setUiMode,
    stateRef,
    normalizeStatePatch,
  ]);
}
