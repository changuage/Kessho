import type { CoreProductSnapshot } from './coreProductSnapshot';
import type { ProductSequencerStepPositionCallback } from './product/ProductEngineTypes';
import { SYNTH_EUCLIDEAN_LANE_COUNT } from './sequencerLaneCounts';
import type { CoreProductAnchorWalkerVisualLaneState, CoreProductOrbitVisualLaneState, CoreProductTelemetrySnapshot } from './coreProductTelemetry';

type SequencerVisualKind = 'synth' | 'drum';

type PublishSequencerVisualsInput = {
  telemetry: CoreProductTelemetrySnapshot | null;
  snapshot: CoreProductSnapshot | null;
  state: Record<string, unknown> | null;
  overrides?: Record<string, unknown>;
  synthVisibleLaneCount: number;
  drumVisibleLaneCount: number;
  sampleRate: number;
  diagnostics?: {
    derivedVisualFallbackCount: number;
  };
  hasCallback?: (name: 'synthStepPosition' | 'drumStepPosition') => boolean;
  publish: (name: 'synthStepPosition' | 'drumStepPosition', ...values: Parameters<ProductSequencerStepPositionCallback>) => void;
};

type PublishSynthVisualStateInput<Name extends string, Lane> = {
  telemetry: CoreProductTelemetrySnapshot | null;
  visibleLaneCount: number;
  hasCallback: (name: Name) => boolean;
  publish: (name: Name, lanes: Array<Lane | null>) => void;
};
type PublishSynthOrbitVisualStateInput = PublishSynthVisualStateInput<'synthOrbitVisualState', CoreProductOrbitVisualLaneState>;
type PublishSynthAnchorWalkerVisualStateInput = PublishSynthVisualStateInput<'synthAnchorWalkerVisualState', CoreProductAnchorWalkerVisualLaneState>;

function zeroLaneValues(laneCount: number): number[] {
  const count = Math.max(0, Math.trunc(laneCount));
  const values = new Array<number>(count);
  for (let index = 0; index < count; index += 1) values[index] = 0;
  return values;
}

function visualFlag(input: PublishSequencerVisualsInput, key: string, fallback = false): boolean {
  const value = input.overrides && Object.prototype.hasOwnProperty.call(input.overrides, key)
    ? input.overrides[key] : input.state?.[key];
  return typeof value === 'boolean' ? value : fallback;
}

function visualPositionsFor(
  kind: SequencerVisualKind,
  input: PublishSequencerVisualsInput,
): { steps: number[]; hitCounts: number[]; candidateCounts?: number[] } {
  const bpm = input.snapshot?.transport.bpm ?? 120;
  const visibleLaneCount = kind === 'synth' ? input.synthVisibleLaneCount : input.drumVisibleLaneCount;
  const synth = kind === 'synth';
  const enabled = bpm > 0 && input.sampleRate > 0 && (synth
    ? visualFlag(input, 'synthEuclideanMasterEnabled')
    : visualFlag(input, 'drumEnabled') && visualFlag(input, 'drumEuclidMasterEnabled'));
  const steps = new Array<number>(visibleLaneCount);
  const hitCounts = new Array<number>(visibleLaneCount);
  const candidateCounts = kind === 'synth' ? zeroLaneValues(visibleLaneCount) : undefined;
  for (let laneIndex = 0; laneIndex < visibleLaneCount; laneIndex += 1) {
    if (!enabled || !visualFlag(input, `${kind}Euclid${laneIndex + 1}Enabled`, synth && laneIndex === 0)) {
      steps[laneIndex] = 0;
      hitCounts[laneIndex] = 0;
      continue;
    }
    const nativeStep = kind === 'synth'
      ? input.telemetry?.synthSequencerCurrentSteps?.[laneIndex]
      : input.telemetry?.drumSequencerCurrentSteps?.[laneIndex];
    if (typeof nativeStep === 'number' && Number.isFinite(nativeStep)) {
      steps[laneIndex] = Math.max(0, Math.floor(nativeStep));
    } else {
      input.diagnostics && (input.diagnostics.derivedVisualFallbackCount += 1);
      steps[laneIndex] = 0;
    }
    const candidates = input.telemetry?.synthSequencerCandidateCounts?.[laneIndex];
    if (candidateCounts && typeof candidates === 'number' && Number.isFinite(candidates)) {
      candidateCounts[laneIndex] = Math.max(0, Math.floor(candidates));
    }
    const nativeHitCount = kind === 'synth'
      ? input.telemetry?.synthSequencerHitCounts?.[laneIndex]
      : input.telemetry?.drumSequencerHitCounts?.[laneIndex];
    if (typeof nativeHitCount === 'number' && Number.isFinite(nativeHitCount)) {
      hitCounts[laneIndex] = Math.max(0, Math.floor(nativeHitCount));
      continue;
    }
    input.diagnostics && (input.diagnostics.derivedVisualFallbackCount += 1);
    hitCounts[laneIndex] = 0;
  }
  return { steps, hitCounts, candidateCounts };
}

export function publishCoreProductSequencerVisuals(input: PublishSequencerVisualsInput): void {
  const publishSynth = input.hasCallback?.('synthStepPosition') ?? true;
  const publishDrum = input.hasCallback?.('drumStepPosition') ?? true;
  if (!publishSynth && !publishDrum) return;
  if (!input.telemetry?.transportRunning) {
    if (publishSynth) input.publish('synthStepPosition',
      zeroLaneValues(input.synthVisibleLaneCount), zeroLaneValues(input.synthVisibleLaneCount),
      zeroLaneValues(input.synthVisibleLaneCount), zeroLaneValues(input.synthVisibleLaneCount));
    if (publishDrum) input.publish('drumStepPosition', zeroLaneValues(input.drumVisibleLaneCount), zeroLaneValues(input.drumVisibleLaneCount));
    return;
  }
  if (publishSynth) {
    const synth = visualPositionsFor('synth', input);
    const packed = input.telemetry.synthVariationAttackSteps;
    const attacks = packed == null ? undefined : synth.hitCounts.map((hits, lane) =>
      hits > 0 && lane < SYNTH_EUCLIDEAN_LANE_COUNT ? (packed >>> (5 * lane)) & 31 : -1);
    input.publish('synthStepPosition', synth.steps, synth.hitCounts, input.telemetry.synthArpCurrentSteps, synth.candidateCounts, attacks);
  }
  if (publishDrum) {
    const drum = visualPositionsFor('drum', input);
    input.publish('drumStepPosition', drum.steps, drum.hitCounts);
  }
}

function currentSynthVisualState<VisualLane>(lanes: Array<VisualLane | null> | undefined, visibleLaneCount: number): Array<VisualLane | null> {
  return Array.from({ length: visibleLaneCount }, (_, laneIndex) => lanes?.[laneIndex] ?? null);
}

export function currentCoreProductSynthOrbitVisualState(telemetry: CoreProductTelemetrySnapshot | null, visibleLaneCount: number): Array<CoreProductOrbitVisualLaneState | null> { return currentSynthVisualState(telemetry?.synthOrbitVisualLanes, visibleLaneCount); }
export function publishCoreProductSynthOrbitVisualState(input: PublishSynthOrbitVisualStateInput): void {
  if (!input.hasCallback('synthOrbitVisualState')) return;
  input.publish('synthOrbitVisualState', currentCoreProductSynthOrbitVisualState(input.telemetry, input.visibleLaneCount));
}

export function currentCoreProductSynthAnchorWalkerVisualState(telemetry: CoreProductTelemetrySnapshot | null, visibleLaneCount: number): Array<CoreProductAnchorWalkerVisualLaneState | null> { return currentSynthVisualState(telemetry?.synthAnchorWalkerVisualLanes, visibleLaneCount); }
export function publishCoreProductSynthAnchorWalkerVisualState(input: PublishSynthAnchorWalkerVisualStateInput): void {
  if (!input.hasCallback('synthAnchorWalkerVisualState')) return;
  input.publish('synthAnchorWalkerVisualState', currentCoreProductSynthAnchorWalkerVisualState(input.telemetry, input.visibleLaneCount));
}
