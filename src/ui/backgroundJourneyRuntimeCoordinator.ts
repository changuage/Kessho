import type { CoreProductTelemetrySnapshot } from '../audio/coreProductTelemetry';
import { createCoreProductSnapshot } from '../audio/coreProductSnapshot';
import type { JourneyConfig } from '../audio/journeyTypes';
import type { ResolvedBackgroundJourneyNode } from '../audio/product/journey/compileBackgroundJourneyPlan';
import { canonicalizePresetParameterBehaviorMetadata } from '../presets/versionMetadataHelpers';
import {
  resolveBackgroundJourneyRuntimePhase,
  type BackgroundJourneyRuntimePhase,
} from '../audio/product/journey/reconcileBackgroundJourneyProjection';
import type { SavedPreset } from './state';
import { requiresForegroundStructuredMorph } from './foregroundStructuredMorph';
import type { DualSliderConfig } from './sliderSystem/dualConfigReducer';

export function resolveBackgroundJourneyNode(preset: SavedPreset): ResolvedBackgroundJourneyNode {
  const snapshot = createCoreProductSnapshot(preset.state as unknown as Record<string, unknown>);
  const dualSliderConfigs: Record<string, DualSliderConfig> = {};
  for (const [key, config] of Object.entries(preset.dualSliderConfigs ?? {})) {
    if (config) dualSliderConfigs[key] = config;
  }
  const behavior = canonicalizePresetParameterBehaviorMetadata({ ...preset, dualSliderConfigs });
  return {
    snapshot,
    phraseSeconds: snapshot.transport.phraseSeconds,
    // Delay frames require the foreground morph evaluator, just like range targets.
    modulationKeys: [...Object.keys(behavior.dualSliderConfigs ?? {}), ...(requiresForegroundStructuredMorph(preset.state) ? ['structured-fx-foreground'] : [])],
  };
}

export type BackgroundJourneyTelemetryProjection = {
  phase: BackgroundJourneyRuntimePhase;
  currentNodeId: string | null;
  nextNodeId: string | null;
  scheduleIndex: number | null;
  phraseProgress: number;
  morphProgress: number;
};

export type BackgroundJourneyMorphProjection = {
  presetA: SavedPreset;
  presetB: SavedPreset;
  position: number;
  direction: 'toA' | 'toB';
  morphPresetA: SavedPreset;
  morphPresetB: SavedPreset;
  morphSlotAName: string;
  morphSlotBName: string;
  morphPosition: number;
  morphDirection: 'toA' | 'toB';
};

export type BackgroundJourneyRuntimeVisibility = {
  documentVisible: boolean;
  runtimeProjectionActive: boolean;
};

type ScheduleTelemetryRead = (callback: () => void) => () => void;

export function requestAndReadBackgroundJourneyTelemetry(
  requestTelemetry: () => void,
  readTelemetry: () => CoreProductTelemetrySnapshot | null,
  scheduleRead: ScheduleTelemetryRead,
  onFreshTelemetry: (telemetry: CoreProductTelemetrySnapshot) => void,
  maxReads = 8,
  onSettled: () => void = () => undefined,
): () => void {
  const previousTelemetry = readTelemetry();
  let cancelled = false;
  let settled = false;
  let reads = 0;
  let cancelScheduledRead: (() => void) | null = null;
  const settle = (): void => {
    if (settled) return;
    settled = true;
    onSettled();
  };

  const readFreshTelemetry = (): void => {
    if (cancelled) return;
    const latestTelemetry = readTelemetry();
    if (latestTelemetry && latestTelemetry !== previousTelemetry) {
      cancelScheduledRead = null;
      onFreshTelemetry(latestTelemetry);
      settle();
      return;
    }
    reads += 1;
    if (reads >= Math.max(1, maxReads)) {
      cancelScheduledRead = null;
      settle();
      return;
    }
    cancelScheduledRead = scheduleRead(readFreshTelemetry);
  };

  requestTelemetry();
  cancelScheduledRead = scheduleRead(readFreshTelemetry);
  return () => {
    if (cancelled) return;
    cancelled = true;
    cancelScheduledRead?.();
    cancelScheduledRead = null;
    settle();
  };
}

export function projectBackgroundJourneyTelemetry(
  telemetry: Pick<CoreProductTelemetrySnapshot, 'journeySchedulePhase' | 'journeyScheduleRunning' | 'journeyCurrentNodeIndex' | 'journeyNextNodeIndex' | 'journeyScheduleIndex' | 'journeyHoldProgress' | 'journeyMorphProgress'>,
  playableNodes: JourneyConfig['nodes'],
): BackgroundJourneyTelemetryProjection {
  const current = playableNodes[telemetry.journeyCurrentNodeIndex ?? 0];
  const next = playableNodes[telemetry.journeyNextNodeIndex ?? 0];
  return {
    phase: resolveBackgroundJourneyRuntimePhase(telemetry),
    currentNodeId: current?.id ?? null,
    nextNodeId: next?.id ?? null,
    scheduleIndex: Number.isInteger(telemetry.journeyScheduleIndex) ? telemetry.journeyScheduleIndex! : null,
    phraseProgress: telemetry.journeyHoldProgress ?? 0,
    morphProgress: telemetry.journeyMorphProgress ?? 0,
  };
}

export function projectBackgroundJourneyMorph(
  telemetry: Pick<CoreProductTelemetrySnapshot, 'journeyCurrentNodeIndex' | 'journeyNextNodeIndex' | 'journeyScheduleIndex' | 'journeyTransitionCount' | 'journeyMorphProgress'>,
  playableNodes: JourneyConfig['nodes'],
  presets: ReadonlyMap<string, SavedPreset>,
): BackgroundJourneyMorphProjection | null {
  const currentNode = playableNodes[telemetry.journeyCurrentNodeIndex ?? -1];
  const nextNode = playableNodes[telemetry.journeyNextNodeIndex ?? -1];
  const currentPreset = currentNode ? presets.get(currentNode.id) : undefined;
  const nextPreset = nextNode ? presets.get(nextNode.id) : undefined;
  if (!currentPreset || !nextPreset) return null;

  const paritySource = Number.isInteger(telemetry.journeyTransitionCount)
    ? telemetry.journeyTransitionCount!
    : telemetry.journeyScheduleIndex ?? 0;
  const reverse = (Math.max(0, paritySource) & 1) === 1;
  const progress = Number.isFinite(telemetry.journeyMorphProgress)
    ? Math.max(0, Math.min(1, telemetry.journeyMorphProgress!))
    : 0;
  const presetA = reverse ? nextPreset : currentPreset;
  const presetB = reverse ? currentPreset : nextPreset;
  const position = (reverse ? 1 - progress : progress) * 100;
  const direction = reverse ? 'toA' : 'toB';

  return {
    presetA,
    presetB,
    position,
    direction,
    morphPresetA: presetA,
    morphPresetB: presetB,
    morphSlotAName: presetA.name,
    morphSlotBName: presetB.name,
    morphPosition: position,
    morphDirection: direction,
  };
}

export function shouldRefreshBackgroundJourneyTelemetry(
  previous: BackgroundJourneyRuntimeVisibility,
  current: BackgroundJourneyRuntimeVisibility,
): boolean {
  return current.documentVisible && current.runtimeProjectionActive &&
    (!previous.documentVisible || !previous.runtimeProjectionActive);
}
