import { creativeFxEqual } from './coreProductCreativeFx';
import type { CoreProductEvent } from './coreProductEvents';
import { KESSHO_PRODUCT_EVENT_IDS } from './generated/kesshoProductEvents';
import { SYNTH_EUCLIDEAN_LANE_COUNT } from './sequencerLaneCounts';
import { CORE_PRODUCT_SOURCE_IDS, CORE_PRODUCT_SOUNDSCAPE_MODULE_PARAM_TARGET_BASE, CORE_PRODUCT_SOUNDSCAPE_TEXTURE_ASSET_ID_PARAM_OFFSET, CORE_PRODUCT_SOUNDSCAPE_TEXTURE_ENABLED_PARAM_OFFSET, CORE_PRODUCT_SOUNDSCAPE_TEXTURE_PARAM_TARGET_BASE, createCoreProductHarmonyControlClearManualIntentEvent, createCoreProductHarmonyControlSetManualIntentEvent, createCoreProductHarmonyTimingEvent, createCoreProductHarmonySequenceSetEnabledEvent, createCoreProductHarmonySequenceSetStepEvent, createCoreProductJourneyStateEvent, createCoreProductParamEvent, createCoreProductSequencerLaneParamEvent, createCoreProductSourceOverrideCommitEvent, createCoreProductSourceOverrideSlotEvent, createCoreProductSourcePresetEvent, createCoreProductTransportTransitionEvent } from './coreProductEvents';
import { usesLegacyGranularRuntimeSeed, type CoreProductSnapshot } from './coreProductSnapshot';
import {
  appendCoreProductSourcePresetEndpointDiffs,
  canApplyCoreProductSourcePresetEndpointIdDiff,
  coreProductSourcePresetEndpointIdsChanged,
  isPadOrLeadEndpointSource,
} from './CoreProductRuntimeAdapterSourcePresets';
import type { CoreProductTelemetrySnapshot } from './coreProductTelemetry';
import { KESSHO_PRODUCT_PARAM_IDS, KESSHO_PRODUCT_PARAMS } from './generated/kesshoProductParams';
import { KESSHO_PRODUCT_DRUM_PARAM_COUNT, KESSHO_PRODUCT_LEAD_PARAM_COUNT, KESSHO_PRODUCT_PAD_PARAM_COUNT } from './generated/kesshoProductSchema';
import { HARMONY_QUALITY_IDS, type HarmonyChordQuality } from './CoreProductHarmonyControl';
import { appendSequencerModeConfigDiffs } from './CoreProductRuntimeAdapterSequencerFaces';
import { SEQUENCER_MODE_IDS } from './coreProductSequencerFaceSnapshot';
import type { CoreProductSequencerClockRejoinMask } from './CoreProductHostSequencerClock';
import { coreProductSequencerAudibilityFlags } from './sequencerResumeQuantization';
import { SOUNDSCAPE_TEXTURE_PARAM_START, SOUNDSCAPE_TEXTURE_PARAM_STRIDE, SOUNDSCAPE_TEXTURE_SLOT_COUNT } from './coreProductSoundscapesSnapshot';

export const MAX_SNAPSHOT_DIFF_EVENTS = 1024;
// InitialStartDelaySeconds flags in KesshoProductEvents.h
const CORE_PRODUCT_JOIN_FLAGS = { grid: 1 << 3, bar: 1 << 4 } as const;

export type SnapshotReloadReason =
  | 'none' | 'initial-snapshot' | 'runtime-start' | 'runtime-bootstrap' | 'manual-sample-asset' | 'explicit-reset-request' | 'asset-reference-change' | 'asset-reference-level-change' | 'soundscape-param-change' | 'harmony-mode-change' | 'source-structure-change' | 'pad-override-change' | 'lead-override-change' | 'drum-override-change' | 'sequencer-structure-change' | 'dirty-diff-event-budget' | 'product-patch';

type SequencerKind = 'synth' | 'drum';
type ProductSourceSnapshot = CoreProductSnapshot['sources'][number];
type ProductLaneSnapshot = CoreProductSnapshot['synthLanes'][number];
type SnapshotScalar = number | boolean;

export type CoreProductSnapshotDiffOptions = {
  forwardRngDiffs?: boolean;
  sequencerClockRejoinMask?: CoreProductSequencerClockRejoinMask;
};

export type CoreProductSnapshotDiffResult = { applied: true; events: CoreProductEvent[]; synthPartOrder?: number[] } | { applied: false; reason: SnapshotReloadReason };

// Only an exact permutation can carry live clocks and bank state. An inserted
// or replaced part still needs the ordinary snapshot path.
function synthPartMove(before: ProductLaneSnapshot[], after: ProductLaneSnapshot[]) {
  if (before.length !== after.length || before.length > SYNTH_EUCLIDEAN_LANE_COUNT ||
      before.every((lane, i) => lane.random?.partId === after[i]?.random?.partId)) return;
  const ids = before.map(lane => lane.random?.partId);
  if (ids.some(id => !id) || new Set(ids).size !== ids.length) return;
  const order = after.map(lane => ids.indexOf(lane.random?.partId));
  if (order.includes(-1) || new Set(order).size !== ids.length) return;
  const lanes = before.slice();
  const events: CoreProductEvent[] = [];
  for (const [to, from] of order.entries()) {
    const position = lanes.indexOf(before[from]!);
    if (to === position) continue;
    events.push({ eventKind: KESSHO_PRODUCT_EVENT_IDS.SwapSynthParts, index: to, paramId: position });
    [lanes[to], lanes[position]] = [lanes[position]!, lanes[to]!];
  }
  return { order, lanes, events };
}

export function shouldForwardCoreProductRngDiffs(latestSliderState: Record<string, unknown> | null, latestTelemetry: CoreProductTelemetrySnapshot | null): boolean {
  if (!latestSliderState) return false;
  if (Object.prototype.hasOwnProperty.call(latestSliderState, 'rngSeed')) return true;
  if (Object.prototype.hasOwnProperty.call(latestSliderState, 'rngState')) return true;
  if (usesLegacyGranularRuntimeSeed(latestSliderState)) return true;
  return !latestTelemetry && Object.prototype.hasOwnProperty.call(latestSliderState, 'seed');
}

class CoreProductRuntimeAdapter {
  buildSnapshotDiff(previous: CoreProductSnapshot, next: CoreProductSnapshot, options: CoreProductSnapshotDiffOptions = {}, sceneBoundary = false): CoreProductSnapshotDiffResult {
    if (!creativeFxEqual(previous.creativeFx, next.creativeFx)) return { applied: false, reason: 'product-patch' };
    const move = synthPartMove(previous.synthLanes, next.synthLanes);
    if (move) previous = { ...previous, synthLanes: move.lanes };
    if (!this.canApplySnapshotDiff(previous, next, sceneBoundary)) {
      return { applied: false, reason: this.classifySnapshotReloadReason(previous, next) };
    }

    const events: CoreProductEvent[] = move?.events ?? [];
    this.appendTransportDiffs(events, previous, next);
    this.appendHarmonyDiffs(events, previous, next, sceneBoundary);
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.HarmonyVoicingSpread,
      previous.harmony.voicingSpread, next.harmony.voicingSpread);
    this.appendJourneyDiffs(events, previous, next);
    this.appendSourceParamDiffs(events, previous.sources, next.sources);
    this.appendSoundscapeParamDiffs(events, previous, next);
    appendCoreProductSourcePresetEndpointDiffs(events, previous.sources, next.sources);
    this.appendSourceOverrideDiffs(events, previous.sources, next.sources);
    this.appendSequencerLaneDiffs(events, 'synth', previous.synthLanes, next.synthLanes, options.sequencerClockRejoinMask?.synth ?? 0);
    this.appendSequencerLaneDiffs(events, 'drum', previous.drumLanes, next.drumLanes, options.sequencerClockRejoinMask?.drum ?? 0);
    const runningBpmTransition = previous.transport.running && next.transport.running && this.valuesDiffer(previous.transport.bpm, next.transport.bpm);
    this.appendFxRoutingMasterDiffs(events, previous, next, runningBpmTransition);
    this.appendEvolutionDiffs(events, previous, next);
    this.appendRngDiffs(events, previous, next, options.forwardRngDiffs === true);

    if (events.length > MAX_SNAPSHOT_DIFF_EVENTS) {
      return { applied: false, reason: 'dirty-diff-event-budget' };
    }
    return move ? { applied: true, events, synthPartOrder: move.order } : { applied: true, events };
  }

  private classifySnapshotReloadReason(previous: CoreProductSnapshot, next: CoreProductSnapshot): SnapshotReloadReason {
    const soundscapeFadeCanCoverAssetRemoval = this.soundscapeFadeCanCoverAssetRemoval(previous, next);
    const canonicalSoundscapePatch = this.canonicalSoundscapePatch(previous, next);
    if (!soundscapeFadeCanCoverAssetRemoval && !canonicalSoundscapePatch && this.assetRefsChanged(previous.assetRefs, next.assetRefs)) return 'asset-reference-change';
    if (!soundscapeFadeCanCoverAssetRemoval && !canonicalSoundscapePatch && this.assetRefLevelsChanged(previous.assetRefLevels, next.assetRefLevels)) return 'asset-reference-level-change';
    if (!this.canApplySoundscapeParamDiff(previous, next)) return 'soundscape-param-change';
    if (previous.harmony.scaleMode !== next.harmony.scaleMode) return 'harmony-mode-change';
    if (previous.harmony.chordMode !== next.harmony.chordMode) return 'harmony-mode-change';
    if (previous.harmony.voicingMode !== next.harmony.voicingMode) return 'harmony-mode-change';
    if (previous.sources.length !== next.sources.length) return 'source-structure-change';
    for (let index = 0; index < next.sources.length; index += 1) {
      const previousSource = previous.sources[index];
      const nextSource = next.sources[index];
      if (!previousSource || !nextSource) return 'source-structure-change';
      if (previousSource.sourceId !== nextSource.sourceId) return 'source-structure-change';
      if (previousSource.assetId !== nextSource.assetId && !(canonicalSoundscapePatch && nextSource.sourceId === CORE_PRODUCT_SOURCE_IDS.soundscape)) return 'source-structure-change';
      if (this.legacyExactBridgeFieldsPresent(previousSource) || this.legacyExactBridgeFieldsPresent(nextSource)) return 'source-structure-change';
      if (this.sourcePresetEndpointBodyChanged(previousSource, nextSource)) return 'source-structure-change';
      if (
        coreProductSourcePresetEndpointIdsChanged(previousSource, nextSource) &&
        !canApplyCoreProductSourcePresetEndpointIdDiff(previousSource, nextSource)
      ) return 'source-structure-change';
      const soundscapeFadeCanCoverPatchRemoval =
        soundscapeFadeCanCoverAssetRemoval && nextSource.sourceId === CORE_PRODUCT_SOURCE_IDS.soundscape;
      if (!soundscapeFadeCanCoverPatchRemoval) {
        if (this.padOverrideChanged(previousSource, nextSource)) return 'pad-override-change';
        if (this.leadOverrideChanged(previousSource, nextSource)) return 'lead-override-change';
        if (this.drumOverrideChanged(previousSource, nextSource)) return 'drum-override-change';
      }
    }
    if (!this.canApplyLaneDiffs(previous.synthLanes, next.synthLanes)) return 'sequencer-structure-change';
    if (!this.canApplyLaneDiffs(previous.drumLanes, next.drumLanes)) return 'sequencer-structure-change';
    return 'product-patch';
  }

  private canApplySnapshotDiff(previous: CoreProductSnapshot, next: CoreProductSnapshot, sceneBoundary: boolean): boolean {
    const soundscapeFadeCanCoverAssetRemoval = this.soundscapeFadeCanCoverAssetRemoval(previous, next);
    const canonicalSoundscapePatch = this.canonicalSoundscapePatch(previous, next);
    if (!soundscapeFadeCanCoverAssetRemoval && !canonicalSoundscapePatch && this.assetRefsChanged(previous.assetRefs, next.assetRefs)) return false;
    if (!soundscapeFadeCanCoverAssetRemoval && !canonicalSoundscapePatch && this.assetRefLevelsChanged(previous.assetRefLevels, next.assetRefLevels)) return false;
    if (!this.canApplySoundscapeParamDiff(previous, next)) return false;
    if (!sceneBoundary && previous.harmony.scaleMode !== next.harmony.scaleMode) return false;
    if (previous.harmony.chordMode !== next.harmony.chordMode) return false;
    if (previous.harmony.voicingMode !== next.harmony.voicingMode) return false;
    // Live edits need an atomic snapshot. Prepared scenes stage complete
    // canonical banks separately and validate both before adoption.
    if (!sceneBoundary && this.harmonyAuthorityFieldsChanged(previous.harmony, next.harmony)) return false;
    if (previous.sources.length !== next.sources.length) return false;
    for (let index = 0; index < next.sources.length; index += 1) {
      const previousSource = previous.sources[index];
      const nextSource = next.sources[index];
      if (!previousSource || !nextSource) return false;
      if (previousSource.sourceId !== nextSource.sourceId) return false;
      if (previousSource.assetId !== nextSource.assetId && !(canonicalSoundscapePatch && nextSource.sourceId === CORE_PRODUCT_SOURCE_IDS.soundscape)) return false;
      if (this.legacyExactBridgeFieldsPresent(previousSource) || this.legacyExactBridgeFieldsPresent(nextSource)) return false;
      // A prepared scene applies the whole endpoint and override block before
      // the next sample. Individual live edits still require a body reload.
      const canRebuild = sceneBoundary && this.canApplySourceOverrideDiff(previousSource, nextSource);
      if (!canRebuild && this.sourcePresetEndpointBodyChanged(previousSource, nextSource)) return false;
      if (
        coreProductSourcePresetEndpointIdsChanged(previousSource, nextSource) &&
        !canApplyCoreProductSourcePresetEndpointIdDiff(previousSource, nextSource)
      ) return false;
      const soundscapeFadeCanCoverPatchRemoval =
        soundscapeFadeCanCoverAssetRemoval && nextSource.sourceId === CORE_PRODUCT_SOURCE_IDS.soundscape;
      if (!canRebuild && !soundscapeFadeCanCoverPatchRemoval) {
        if (this.padOverrideChanged(previousSource, nextSource)) return false;
        if (this.leadOverrideChanged(previousSource, nextSource)) return false;
        if (this.drumOverrideChanged(previousSource, nextSource)) return false;
      }
    }
    return this.canApplyLaneDiffs(previous.synthLanes, next.synthLanes) &&
      this.canApplyLaneDiffs(previous.drumLanes, next.drumLanes);
  }

  private legacyExactBridgeFieldsPresent(source: ProductSourceSnapshot): boolean {
    const sourceShape = source as unknown as Record<string, unknown>;
    return Object.prototype.hasOwnProperty.call(sourceShape, 'exactPadParamCount') ||
      Object.prototype.hasOwnProperty.call(sourceShape, 'exactPadParams') ||
      Object.prototype.hasOwnProperty.call(sourceShape, 'exactLeadParamCount') ||
      Object.prototype.hasOwnProperty.call(sourceShape, 'exactLeadParams') ||
      Object.prototype.hasOwnProperty.call(sourceShape, 'exactDrumParamCount') ||
      Object.prototype.hasOwnProperty.call(sourceShape, 'exactDrumParams');
  }

  private sourcePresetEndpointBodyChanged(previous: ProductSourceSnapshot, next: ProductSourceSnapshot): boolean {
    if (previous.sourceId !== next.sourceId) return false;
    if (isPadOrLeadEndpointSource(next.sourceId)) {
      return (previous.sourcePresetAId ?? 0) !== (next.sourcePresetAId ?? 0) ||
        (previous.sourcePresetBId ?? 0) !== (next.sourcePresetBId ?? 0);
    }
    if (next.sourceId !== CORE_PRODUCT_SOURCE_IDS.drum) return false;
    return this.u32ArrayChanged(previous.drumVoicePresetAIds, next.drumVoicePresetAIds) ||
      this.u32ArrayChanged(previous.drumVoicePresetBIds, next.drumVoicePresetBIds);
  }

  private u32ArrayChanged(previous: readonly number[] | undefined, next: readonly number[] | undefined): boolean {
    const length = Math.max(previous?.length ?? 0, next?.length ?? 0);
    for (let index = 0; index < length; index += 1) {
      if ((previous?.[index] ?? 0) !== (next?.[index] ?? 0)) return true;
    }
    return false;
  }

  private padOverrideChanged(previous: ProductSourceSnapshot, next: ProductSourceSnapshot): boolean {
    const padSource =
      previous.sourceId === CORE_PRODUCT_SOURCE_IDS.pad1 ||
      previous.sourceId === CORE_PRODUCT_SOURCE_IDS.pad2 ||
      next.sourceId === CORE_PRODUCT_SOURCE_IDS.pad1 ||
      next.sourceId === CORE_PRODUCT_SOURCE_IDS.pad2;
    if (!padSource) return false;
    if (previous.padOverrideCount !== next.padOverrideCount) return true;
    for (let slot = 0; slot < next.padOverrideCount; slot += 1) {
      if ((previous.padOverrideIndices[slot] ?? 0) !== (next.padOverrideIndices[slot] ?? 0)) return true;
      if (this.valuesDiffer(previous.padOverrideValues[slot] ?? 0, next.padOverrideValues[slot] ?? 0)) return true;
    }
    return false;
  }

  private leadOverrideChanged(previous: ProductSourceSnapshot, next: ProductSourceSnapshot): boolean {
    const leadSource =
      previous.sourceId === CORE_PRODUCT_SOURCE_IDS.lead1 ||
      previous.sourceId === CORE_PRODUCT_SOURCE_IDS.lead2 ||
      next.sourceId === CORE_PRODUCT_SOURCE_IDS.lead1 ||
      next.sourceId === CORE_PRODUCT_SOURCE_IDS.lead2;
    if (!leadSource) return false;
    if (previous.leadOverrideCount !== next.leadOverrideCount) return true;
    for (let slot = 0; slot < next.leadOverrideCount; slot += 1) {
      if ((previous.leadOverrideIndices[slot] ?? 0) !== (next.leadOverrideIndices[slot] ?? 0)) return true;
      if (this.valuesDiffer(previous.leadOverrideValues[slot] ?? 0, next.leadOverrideValues[slot] ?? 0)) return true;
    }
    return false;
  }

  private drumOverrideChanged(previous: ProductSourceSnapshot, next: ProductSourceSnapshot): boolean {
    if (previous.sourceId !== CORE_PRODUCT_SOURCE_IDS.drum && next.sourceId !== CORE_PRODUCT_SOURCE_IDS.drum) return false;
    if (previous.drumOverrideCount !== next.drumOverrideCount) return true;
    for (let slot = 0; slot < next.drumOverrideCount; slot += 1) {
      if ((previous.drumOverrideIndices[slot] ?? 0) !== (next.drumOverrideIndices[slot] ?? 0)) return true;
      if (this.valuesDiffer(previous.drumOverrideValues[slot] ?? 0, next.drumOverrideValues[slot] ?? 0)) return true;
    }
    return false;
  }

  private canApplySourceOverrideDiff(previous: ProductSourceSnapshot, next: ProductSourceSnapshot): boolean {
    if (previous.sourceId !== next.sourceId) return false;
    switch (next.sourceId) {
      case CORE_PRODUCT_SOURCE_IDS.pad1:
      case CORE_PRODUCT_SOURCE_IDS.pad2:
        return next.sourcePresetAId > 0 &&
          next.sourcePresetBId > 0 &&
          this.overrideBlockValid(next.padOverrideCount, next.padOverrideIndices, next.padOverrideValues, KESSHO_PRODUCT_PAD_PARAM_COUNT);
      case CORE_PRODUCT_SOURCE_IDS.lead1:
      case CORE_PRODUCT_SOURCE_IDS.lead2:
        return next.sourcePresetAId > 0 &&
          next.sourcePresetBId > 0 &&
          this.overrideBlockValid(next.leadOverrideCount, next.leadOverrideIndices, next.leadOverrideValues, KESSHO_PRODUCT_LEAD_PARAM_COUNT);
      case CORE_PRODUCT_SOURCE_IDS.drum:
        return next.presetId > 0 &&
          this.overrideBlockValid(next.drumOverrideCount, next.drumOverrideIndices, next.drumOverrideValues, KESSHO_PRODUCT_DRUM_PARAM_COUNT);
      default:
        return false;
    }
  }

  private overrideBlockValid(count: number, indices: readonly number[], values: readonly number[], paramCount: number): boolean {
    if (!Number.isInteger(count) || count < 0 || count > paramCount) return false;
    for (let slot = 0; slot < count; slot += 1) {
      const paramIndex = indices[slot];
      const value = values[slot];
      if (typeof paramIndex !== 'number' || !Number.isInteger(paramIndex) || paramIndex < 0 || paramIndex >= paramCount) return false;
      if (typeof value !== 'number' || !Number.isFinite(value)) return false;
    }
    return true;
  }

  private soundscapeFadeCanCoverAssetRemoval(previous: CoreProductSnapshot, next: CoreProductSnapshot): boolean {
    if (!this.assetRefsChanged(previous.assetRefs, next.assetRefs)) return false;
    const previousSoundscape = previous.sources.find((source) => source.sourceId === CORE_PRODUCT_SOURCE_IDS.soundscape);
    const nextSoundscape = next.sources.find((source) => source.sourceId === CORE_PRODUCT_SOURCE_IDS.soundscape);
    if (!previousSoundscape?.enabled || nextSoundscape?.enabled) return false;
    const previousRefs = new Set(previous.assetRefs.filter((assetId) => assetId > 0));
    const nextRefs = new Set(next.assetRefs.filter((assetId) => assetId > 0));
    return nextRefs.size === 0 || [...nextRefs].every((assetId) => previousRefs.has(assetId));
  }

  private canApplyLaneDiffs(previous: ProductLaneSnapshot[], next: ProductLaneSnapshot[]): boolean {
    if (previous.length !== next.length) return false;
    for (let index = 0; index < next.length; index += 1) {
      const previousLane = previous[index];
      const nextLane = next[index];
      if (!previousLane || !nextLane) return false;
      if (previousLane.phraseReset !== nextLane.phraseReset) return false;
      if (previousLane.manualStepMaskLow !== nextLane.manualStepMaskLow) return false;
      if (previousLane.manualStepMaskHigh !== nextLane.manualStepMaskHigh) return false;
      // A part id seeds the lane's random stream; it has no live param, so a
      // change reloads the snapshot.
      if ((previousLane.random?.partId ?? 0) !== (nextLane.random?.partId ?? 0)) return false;
    }
    return true;
  }

  private appendTransportDiffs(
    events: CoreProductEvent[],
    previous: CoreProductSnapshot,
    next: CoreProductSnapshot,
  ): void {
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.TransportRunning, previous.transport.running, next.transport.running);
    const timingChanged =
      this.valuesDiffer(previous.transport.bpm, next.transport.bpm) ||
      previous.transport.beatsPerBar !== next.transport.beatsPerBar ||
      previous.transport.barsPerPhrase !== next.transport.barsPerPhrase ||
      this.valuesDiffer(previous.transport.phraseSeconds, next.transport.phraseSeconds);
    if (timingChanged) {
      events.push(createCoreProductTransportTransitionEvent({
        bpm: next.transport.bpm,
        beatsPerBar: next.transport.beatsPerBar,
        barsPerPhrase: next.transport.barsPerPhrase,
        phraseSeconds: next.transport.phraseSeconds,
      }));
    } else {
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.TransportBpm, previous.transport.bpm, next.transport.bpm);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.TransportBeatsPerBar, previous.transport.beatsPerBar, next.transport.beatsPerBar);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.TransportBarsPerPhrase, previous.transport.barsPerPhrase, next.transport.barsPerPhrase);
    }
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.TransportSwing, previous.transport.swing, next.transport.swing);
  }

  private appendHarmonyDiffs(
    events: CoreProductEvent[],
    previous: CoreProductSnapshot,
    next: CoreProductSnapshot,
    sceneBoundary: boolean,
  ): void {
    if (this.valuesDiffer(previous.harmony.phraseLengthSeconds, next.harmony.phraseLengthSeconds) ||
        this.valuesDiffer(previous.harmony.chordIntervalSeconds, next.harmony.chordIntervalSeconds) ||
        this.valuesDiffer(previous.harmony.progressionPhraseSeconds, next.harmony.progressionPhraseSeconds) ||
        previous.harmony.syncPolicy !== next.harmony.syncPolicy) {
      events.push(createCoreProductHarmonyTimingEvent(next.harmony));
    }
    const before = previous.harmony;
    const after = next.harmony;
    const resetKey = before.cofEnabled !== after.cofEnabled || before.cofHomeRoot !== after.cofHomeRoot ||
      before.cofCurrentStep !== after.cofCurrentStep;
    if (resetKey || before.cofDriftRate !== after.cofDriftRate || before.cofDriftRange !== after.cofDriftRange ||
        before.cofDriftDirection !== after.cofDriftDirection) {
      events.push({
        eventKind: KESSHO_PRODUCT_EVENT_IDS.SetHarmonyKeyMotion,
        targetId: after.cofDriftDirection,
        flags: Number(after.cofEnabled) | (resetKey ? 2 : 0),
        value: after.cofHomeRoot, value2: after.cofDriftRate, value3: after.cofDriftRange, value4: after.cofCurrentStep,
      });
    }
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.HarmonyRootMidi, previous.harmony.rootMidi, next.harmony.rootMidi);
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.HarmonyScaleId, previous.harmony.scaleId, next.harmony.scaleId);
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.HarmonyTension, previous.harmony.tension, next.harmony.tension);
    // A prepared bank resolves its own current step on the running clock.
    // Sending a legacy preview here would also truncate event indices at 8.
    if (sceneBoundary && (before.canonicalProgressionEnabled || after.canonicalProgressionEnabled)) return;
    if (this.harmonyPoolFrameChanged(previous.harmony, next.harmony)) {
      if (next.harmony.activeSource === 3) {
        events.push(createCoreProductHarmonyControlSetManualIntentEvent({
          degree: next.harmony.resolvedHarmonyFrame.degree,
          quality: this.harmonyQuality(next.harmony.resolvedHarmonyFrame.quality),
          strength: next.harmony.manualControl.strength,
        }));
      } else if (next.harmony.activeSource === 1 && next.harmony.activeStepIndex >= 0) {
        events.push(createCoreProductHarmonySequenceSetEnabledEvent(next.harmony.progression.enabled));
        events.push(createCoreProductHarmonySequenceSetStepEvent(next.harmony.activeStepIndex, {
          degree: next.harmony.resolvedHarmonyFrame.degree,
          quality: this.harmonyQuality(next.harmony.resolvedHarmonyFrame.quality),
          strength: next.harmony.manualControl.strength,
        }));
      } else if (previous.harmony.activeSource !== 0) {
        events.push(createCoreProductHarmonyControlClearManualIntentEvent());
      }
    }
  }

  private harmonyPoolFrameChanged(previous: CoreProductSnapshot['harmony'], next: CoreProductSnapshot['harmony']): boolean {
    if (previous.activeSource !== next.activeSource) return true;
    if (previous.activeStepIndex !== next.activeStepIndex) return true;
    if (previous.notePoolCount !== next.notePoolCount) return true;
    if (previous.nextNotePoolCount !== next.nextNotePoolCount) return true;
    for (let index = 0; index < 8; index += 1) {
      if ((previous.notePoolMidi[index] ?? 0) !== (next.notePoolMidi[index] ?? 0)) return true;
      if ((previous.nextNotePoolMidi[index] ?? 0) !== (next.nextNotePoolMidi[index] ?? 0)) return true;
    }
    return false;
  }

  private harmonyAuthorityFieldsChanged(previous: CoreProductSnapshot['harmony'], next: CoreProductSnapshot['harmony']): boolean {
    const scalarKeys = [
      'canonicalProgressionEnabled', 'canonicalProgressionEventCount',
      'canonicalProgressionCurrentEvent', 'canonicalProgressionBarsPerPhrase',
    ] as const;
    const arrayKeys = [
      'canonicalProgressionSource', 'canonicalProgressionDurationUnit',
      'canonicalProgressionDurationValue',
    ] as const;
    if (
      JSON.stringify([previous.canonicalProgressionChord, previous.canonicalProgressionNoteCount, previous.canonicalProgressionNotes]) !==
      JSON.stringify([next.canonicalProgressionChord, next.canonicalProgressionNoteCount, next.canonicalProgressionNotes])
    ) return true;
    const previousShape = previous as unknown as Record<string, unknown>;
    const nextShape = next as unknown as Record<string, unknown>;
    for (const key of scalarKeys) {
      if (previousShape[key] !== nextShape[key]) return true;
    }
    for (const key of arrayKeys) {
      const previousValues = Array.isArray(previousShape[key]) ? previousShape[key] as unknown[] : [];
      const nextValues = Array.isArray(nextShape[key]) ? nextShape[key] as unknown[] : [];
      if (previousValues.length !== nextValues.length) return true;
      for (let index = 0; index < nextValues.length; index += 1) {
        if (previousValues[index] !== nextValues[index]) return true;
      }
    }
    return false;
  }

  private harmonyQuality(quality: string): HarmonyChordQuality {
    return Object.prototype.hasOwnProperty.call(HARMONY_QUALITY_IDS, quality)
      ? quality as HarmonyChordQuality
      : 'auto';
  }

  private appendJourneyDiffs(
    events: CoreProductEvent[],
    previous: CoreProductSnapshot,
    next: CoreProductSnapshot,
  ): void {
    if (
      previous.journey.enabled !== next.journey.enabled ||
      this.valuesDiffer(previous.journey.morphPhase, next.journey.morphPhase) ||
      this.valuesDiffer(previous.journey.morphRateBars, next.journey.morphRateBars)
    ) {
      events.push(createCoreProductJourneyStateEvent(
        next.journey.enabled,
        next.journey.morphPhase,
        next.journey.morphRateBars,
      ));
    }
  }

  private appendSourceParamDiffs(
    events: CoreProductEvent[],
    previousSources: ProductSourceSnapshot[],
    nextSources: ProductSourceSnapshot[],
  ): void {
    for (let index = 0; index < nextSources.length; index += 1) {
      const previous = previousSources[index];
      const next = nextSources[index];
      if (!previous || !next) continue;
      const targetId = next.sourceId;
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceEnabled, previous.enabled, next.enabled, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceLevel, previous.level, next.level, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceMorph, previous.morph, next.morph, targetId);
      if (
        previous.presetId !== next.presetId &&
        !isPadOrLeadEndpointSource(targetId)
      ) {
        events.push(createCoreProductSourcePresetEvent(targetId, next.presetId));
      }
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceDistance, previous.distance, next.distance, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceExpression, previous.expression, next.expression, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceDryGain, previous.dryGain, next.dryGain, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceReverbSend, previous.reverbSend, next.reverbSend, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceDelayASend, previous.delayASend, next.delayASend, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceDelayBSend, previous.delayBSend, next.delayBSend, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceGranularSend, previous.granularSend, next.granularSend, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceDegradeSend, previous.degradeSend, next.degradeSend, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceSpectralFreezeSend, previous.spectralFreezeSend, next.spectralFreezeSend, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceDiffuseSend, previous.diffuseSend, next.diffuseSend, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourcePostLpfHz, previous.postLpfHz, next.postLpfHz, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceStereoWidth, previous.stereoWidth, next.stereoWidth, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourcePostLpfKeyTracking, previous.postLpfKeyTracking, next.postLpfKeyTracking, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceLeadEnvelopeOverrideEnabled, previous.leadEnvelopeOverrideEnabled, next.leadEnvelopeOverrideEnabled, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceLeadAlgorithmPresetAEnabled, previous.leadAlgorithmPresetAEnabled, next.leadAlgorithmPresetAEnabled, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceLeadVibratoDepth, previous.leadVibratoDepth, next.leadVibratoDepth, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceLeadVibratoRate, previous.leadVibratoRate, next.leadVibratoRate, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceLeadGlide, previous.leadGlide, next.leadGlide, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceAttackSeconds, previous.attackSeconds, next.attackSeconds, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceDecaySeconds, previous.decaySeconds, next.decaySeconds, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceSustain, previous.sustain, next.sustain, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceHoldSeconds, previous.holdSeconds, next.holdSeconds, targetId);
      this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceReleaseSeconds, previous.releaseSeconds, next.releaseSeconds, targetId);
      this.appendSampleSourceParamDiffs(events, previous, next, targetId);
    }
  }

  private appendSampleSourceParamDiffs(
    events: CoreProductEvent[],
    previous: ProductSourceSnapshot,
    next: ProductSourceSnapshot,
    targetId: number,
  ): void {
    if (targetId !== CORE_PRODUCT_SOURCE_IDS.sample1 && targetId !== CORE_PRODUCT_SOURCE_IDS.sample2) return;
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceSampleLibraryId, previous.sampleLibraryId, next.sampleLibraryId, targetId);
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceSampleRoleId, previous.sampleRoleId, next.sampleRoleId, targetId);
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceSampleArticulationId, previous.sampleArticulationId, next.sampleArticulationId, targetId);
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceSampleSelectionMode, previous.sampleSelectionMode, next.sampleSelectionMode, targetId);
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceSampleDynamicMode, previous.sampleDynamicMode, next.sampleDynamicMode, targetId);
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceSampleFixedDynamicId, previous.sampleFixedDynamicId, next.sampleFixedDynamicId, targetId);
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceSampleLoopEnabled, previous.sampleLoopEnabled, next.sampleLoopEnabled, targetId);
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceSampleMaxVoices, previous.sampleMaxVoices, next.sampleMaxVoices, targetId);
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceSampleVariantMode, previous.sampleVariantMode, next.sampleVariantMode, targetId);
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.SourceSampleDynamicsBus, previous.sampleDynamicsBus, next.sampleDynamicsBus, targetId);
  }

  private appendSourceOverrideDiffs(events: CoreProductEvent[], previousSources: ProductSourceSnapshot[], nextSources: ProductSourceSnapshot[]): void {
    for (let sourceIndex = 0; sourceIndex < nextSources.length; sourceIndex += 1) {
      const previous = previousSources[sourceIndex];
      const next = nextSources[sourceIndex];
      if (!previous || !next || !this.canApplySourceOverrideDiff(previous, next)) continue;
      const endpointChanged = coreProductSourcePresetEndpointIdsChanged(previous, next);
      const morphAnchor = endpointChanged ? next.morph : undefined;
      // Changing a preset clears its old overrides even if the two presets
      // happen to use the same sparse values.
      if (this.padOverrideChanged(previous, next) || (endpointChanged && next.padOverrideCount > 0)) {
        this.appendOverrideBlockEvents(events, next.sourceId, next.padOverrideCount, next.padOverrideIndices, next.padOverrideValues, morphAnchor);
      }
      if (this.leadOverrideChanged(previous, next) || (endpointChanged && next.leadOverrideCount > 0)) {
        this.appendOverrideBlockEvents(events, next.sourceId, next.leadOverrideCount, next.leadOverrideIndices, next.leadOverrideValues, morphAnchor);
      }
      if (this.drumOverrideChanged(previous, next)) {
        this.appendOverrideBlockEvents(events, next.sourceId, next.drumOverrideCount, next.drumOverrideIndices, next.drumOverrideValues);
      }
    }
  }

  private appendOverrideBlockEvents(
    events: CoreProductEvent[],
    sourceId: number,
    overrideCount: number,
    overrideIndices: readonly number[],
    overrideValues: readonly number[],
    morphAnchor?: number,
  ): void {
    for (let slot = 0; slot < overrideCount; slot += 1) {
      events.push(createCoreProductSourceOverrideSlotEvent(
        sourceId,
        slot,
        overrideIndices[slot] ?? 0,
        overrideValues[slot] ?? 0,
      ));
    }
    events.push(createCoreProductSourceOverrideCommitEvent(sourceId, overrideCount, morphAnchor));
  }

  private appendSequencerLaneDiffs(events: CoreProductEvent[], sequencer: SequencerKind, previousLanes: ProductLaneSnapshot[], nextLanes: ProductLaneSnapshot[], clockRejoinMask: number): void {
    for (let laneIndex = 0; laneIndex < nextLanes.length; laneIndex += 1) {
      const previous = previousLanes[laneIndex];
      const next = nextLanes[laneIndex];
      if (!previous || !next) continue;
      if (sequencer === 'drum') {
        appendDrumBytes(events, laneIndex, KESSHO_PRODUCT_EVENT_IDS.SetDrumKitSteps, previous.kitSteps, next.kitSteps);
        appendDrumBytes(events, laneIndex, KESSHO_PRODUCT_EVENT_IDS.SetGrooveProgram, previous.grooveProgram, next.grooveProgram);
      }
      const nextInitialDelay = next.initialStartDelaySeconds ?? -1;
      // A wall-clock sample is taken for the entire snapshot. Only the
      // requested lanes should consume that sample and reset their phase.
      const clocked = next.sequencerMode === SEQUENCER_MODE_IDS.euclid ||
        (next.sequencerMode === SEQUENCER_MODE_IDS.anchorWalker && next.anchorWalker.triggerMode !== 0);
      const laneClockRejoin = (clockRejoinMask & (1 << laneIndex)) !== 0;
      if (clocked && (previous.barReset !== next.barReset || (next.enabled && (laneClockRejoin || !previous.enabled)))) {
        events.push(createCoreProductSequencerLaneParamEvent(
          sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneInitialStartDelaySeconds,
          nextInitialDelay, next.barReset ? CORE_PRODUCT_JOIN_FLAGS.bar : CORE_PRODUCT_JOIN_FLAGS.grid,
        ));
      }
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneEnabled, previous.enabled, next.enabled);
      if (previous.muted !== next.muted) {
        events.push(createCoreProductSequencerLaneParamEvent(
          sequencer,
          laneIndex,
          KESSHO_PRODUCT_PARAM_IDS.SequencerLaneMuted,
          next.muted ? 1 : 0,
          next.muted ? 0 : coreProductSequencerAudibilityFlags(next.resumeQuantization),
        ));
      }
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneTargetSource, previous.targetSourceId, next.targetSourceId);
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneStepCount, previous.stepCount, next.stepCount);
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneFillCount, previous.fillCount, next.fillCount);
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneRotation, previous.rotation, next.rotation);
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneClockDivision, previous.clockDivision, next.clockDivision);
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneTempoMultiplier, previous.tempoMultiplier, next.tempoMultiplier);
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneSwing, previous.swing, next.swing);
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneProbability, previous.probability, next.probability);
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneRatchet, previous.ratchet, next.ratchet);
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneTrigCondition, previous.trigCondition, next.trigCondition);
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneMidiNote, previous.midiNote, next.midiNote);
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneVelocity, previous.velocity, next.velocity);
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneHoldSeconds, previous.holdSeconds, next.holdSeconds);
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneMorph, previous.morph, next.morph);
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneDistance, previous.distance, next.distance);
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneExpression, previous.expression, next.expression);
      this.appendLaneParamDiff(events, sequencer, laneIndex, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneSeed, previous.seed, next.seed);
      appendSequencerModeConfigDiffs(events, sequencer, laneIndex, previous, next);
    }
  }

  private appendFxRoutingMasterDiffs(
    events: CoreProductEvent[],
    previous: CoreProductSnapshot,
    next: CoreProductSnapshot,
    deferTempoSyncedDelayTimes: boolean,
  ): void {
    const nodeCount = next.routing.fxEdgeMask.length;
    const edgeEnabled = (routing: CoreProductSnapshot['routing'], from: number, to: number) =>
      ((routing.fxEdgeMask[from] ?? 0) & (1 << to)) !== 0;
    for (let from = 0; from < nodeCount; from += 1) {
      for (let to = 0; to < nodeCount; to += 1) {
        if (edgeEnabled(previous.routing, from, to) && !edgeEnabled(next.routing, from, to)) {
          this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.RoutingFxRouteEnabled, 1, 0, from * nodeCount + to);
        }
      }
    }
    for (let from = 0; from < nodeCount; from += 1) {
      for (let to = 0; to < nodeCount; to += 1) {
        const edge = from * nodeCount + to;
        this.appendParamDiff(
          events,
          KESSHO_PRODUCT_PARAM_IDS.RoutingFxRouteAmount,
          previous.routing.fxRouteAmount[edge] ?? 0,
          next.routing.fxRouteAmount[edge] ?? 0,
          edge,
        );
        const previousMode = previous.routing.fxRouteMode[edge] ?? 0;
        const nextMode = next.routing.fxRouteMode[edge] ?? 0;
        this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.RoutingFxRouteMode, previousMode, nextMode, edge);
        // A fixed send uses Amount only. Reposting its redundant bounds
        // resets the DSP's effective gain and defeats the existing send ramp.
        if (nextMode !== 0) {
          const min = next.routing.fxRouteMin[edge] ?? 0;
          const max = next.routing.fxRouteMax[edge] ?? 0;
          if (previousMode === 0) {
            // Fixed sends do not maintain the unused wire bounds. Send both
            // defining values when entering a variable route.
            events.push(createCoreProductParamEvent(KESSHO_PRODUCT_PARAM_IDS.RoutingFxRouteMin, min, edge));
            events.push(createCoreProductParamEvent(KESSHO_PRODUCT_PARAM_IDS.RoutingFxRouteMax, max, edge));
          } else {
            this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.RoutingFxRouteMin,
              previous.routing.fxRouteMin[edge] ?? 0, min, edge);
            this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.RoutingFxRouteMax,
              previous.routing.fxRouteMax[edge] ?? 0, max, edge);
          }
        }
      }
    }
    for (let from = 0; from < nodeCount; from += 1) {
      for (let to = 0; to < nodeCount; to += 1) {
        if (!edgeEnabled(previous.routing, from, to) && edgeEnabled(next.routing, from, to)) {
          this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.RoutingFxRouteEnabled, 0, 1, from * nodeCount + to);
        }
      }
    }
    for (const param of KESSHO_PRODUCT_PARAMS) {
      if (!param.path.startsWith('fx.') && !param.path.startsWith('routing.') && !param.path.startsWith('master.')) continue;
      if (param.path.includes('*')) continue;
      if (param.id === KESSHO_PRODUCT_PARAM_IDS.RoutingFxRouteAmount ||
          param.id === KESSHO_PRODUCT_PARAM_IDS.RoutingFxRouteEnabled ||
          param.id === KESSHO_PRODUCT_PARAM_IDS.RoutingFxRouteMode ||
          param.id === KESSHO_PRODUCT_PARAM_IDS.RoutingFxRouteMin ||
          param.id === KESSHO_PRODUCT_PARAM_IDS.RoutingFxRouteMax) continue;
      if (deferTempoSyncedDelayTimes && (
        param.id === KESSHO_PRODUCT_PARAM_IDS.FxDelayATimeLeftMs ||
        param.id === KESSHO_PRODUCT_PARAM_IDS.FxDelayATimeRightMs ||
        param.id === KESSHO_PRODUCT_PARAM_IDS.FxDelayBBaseTimeMs
      )) continue;
      this.appendParamDiff(
        events,
        param.id,
        this.snapshotRuntimeParamValue(previous, param.path),
        this.snapshotRuntimeParamValue(next, param.path),
      );
    }
  }

  private snapshotRuntimeParamValue(snapshot: CoreProductSnapshot, path: string): SnapshotScalar {
    if (path.startsWith('fx.')) return this.fxRuntimeParamValue(snapshot.fx, path.slice(3));
    if (path.startsWith('routing.')) return this.requiredSnapshotScalar(snapshot.routing, this.flattenRuntimePath(path.slice(8)), path);
    if (path.startsWith('master.')) return this.requiredSnapshotScalar(snapshot.master, path.slice(7), path);
    throw new Error(`Unsupported Product Core runtime diff path ${path}`);
  }

  private fxRuntimeParamValue(fx: CoreProductSnapshot['fx'], path: string): SnapshotScalar {
    const voiceMatch = /^granular\.voices\.(\d+)\.(.+)$/.exec(path);
    if (voiceMatch) {
      return this.requiredSnapshotScalar(fx.granularVoices[Number(voiceMatch[1])], voiceMatch[2]!, `fx.${path}`);
    }
    const tapeHeadMatch = /^delayB\.tapeHead([1-4])(Level|Pan)$/.exec(path);
    if (tapeHeadMatch) {
      const index = Number(tapeHeadMatch[1]) - 1;
      return tapeHeadMatch[2] === 'Level'
        ? fx.delayBTapeHeadLevels[index] ?? 0
        : fx.delayBTapeHeadPans[index] ?? 0.5;
    }
    const sidechainTargetMatch = /^sidechain\.targets\.(pad1|pad2|lead1|lead2|piano|granular|delayA|delayB|reverb)$/.exec(path);
    if (sidechainTargetMatch) {
      const key = `sidechain${this.capitalized(sidechainTargetMatch[1]!)}Target`;
      return this.requiredSnapshotScalar(fx, key, `fx.${path}`);
    }
    const dynamicsDegradeChildMatch = /^dynamics\.degrade\.(drift|erosion)\.(.+)$/.exec(path);
    if (dynamicsDegradeChildMatch) {
      const [, child, field] = dynamicsDegradeChildMatch;
      const key = `dynamics${this.capitalized(child!)}${this.capitalized(field!)}`;
      return this.requiredSnapshotScalar(fx, key, `fx.${path}`);
    }
    return this.requiredSnapshotScalar(fx, this.flattenRuntimePath(path), `fx.${path}`);
  }

  private requiredSnapshotScalar(container: unknown, key: string, path: string): SnapshotScalar {
    const value = (container as Record<string, unknown> | undefined)?.[key];
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    throw new Error(`Core Product snapshot path ${path} is missing scalar field ${key}`);
  }

  private flattenRuntimePath(path: string): string {
    return path.split('.').map((part, index) => index === 0 ? part : this.capitalized(part)).join('');
  }

  private capitalized(value: string): string {
    return value.length > 0 ? `${value.charAt(0).toUpperCase()}${value.slice(1)}` : value;
  }

  private appendEvolutionDiffs(
    events: CoreProductEvent[],
    previous: CoreProductSnapshot,
    next: CoreProductSnapshot,
  ): void {
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.EvolutionAmount, previous.evolution.amount, next.evolution.amount);
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.EvolutionState, previous.evolution.state, next.evolution.state);
  }

  private appendRngDiffs(events: CoreProductEvent[], previous: CoreProductSnapshot, next: CoreProductSnapshot, forwardRngDiffs: boolean): void {
    if (!forwardRngDiffs) return;
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.RngSeed, previous.rng.seed, next.rng.seed);
    this.appendParamDiff(events, KESSHO_PRODUCT_PARAM_IDS.RngState, previous.rng.state, next.rng.state);
  }

  private appendParamDiff(
    events: CoreProductEvent[],
    paramId: number,
    previous: SnapshotScalar,
    next: SnapshotScalar,
    targetId = 0,
    index = 0,
  ): void {
    if (!this.valuesDiffer(previous, next)) return;
    events.push(createCoreProductParamEvent(paramId, this.eventValue(next), targetId, index));
  }

  private appendLaneParamDiff(
    events: CoreProductEvent[],
    sequencer: SequencerKind,
    laneIndex: number,
    paramId: number,
    previous: SnapshotScalar,
    next: SnapshotScalar,
  ): void {
    if (!this.valuesDiffer(previous, next)) return;
    events.push(createCoreProductSequencerLaneParamEvent(sequencer, laneIndex, paramId, this.eventValue(next)));
  }

  private assetRefsChanged(previous: number[], next: number[]): boolean {
    if (previous.length !== next.length) return true;
    for (let index = 0; index < next.length; index += 1) {
      if (previous[index] !== next[index]) return true;
    }
    return false;
  }

  private assetRefLevelsChanged(previous: number[], next: number[]): boolean {
    if (previous.length !== next.length) return true;
    for (let index = 0; index < next.length; index += 1) {
      if (this.valuesDiffer(previous[index] ?? 0, next[index] ?? 0)) return true;
    }
    return false;
  }

  private canApplySoundscapeParamDiff(previous: CoreProductSnapshot, next: CoreProductSnapshot): boolean {
    const previousSoundscape = previous.soundscape;
    const nextSoundscape = next.soundscape;
    if (!previousSoundscape && !nextSoundscape) return true;
    if (!previousSoundscape || !nextSoundscape) return false;
    return previousSoundscape.textureParamCount === nextSoundscape.textureParamCount &&
      previousSoundscape.moduleParamCount === nextSoundscape.moduleParamCount &&
      previousSoundscape.textureParams.length >= nextSoundscape.textureParamCount &&
      nextSoundscape.textureParams.length >= nextSoundscape.textureParamCount &&
      previousSoundscape.moduleParams.length >= nextSoundscape.moduleParamCount &&
      nextSoundscape.moduleParams.length >= nextSoundscape.moduleParamCount;
  }

  private canonicalSoundscapePatch(previous: CoreProductSnapshot, next: CoreProductSnapshot): boolean {
    const canonicalAssetIds = new Set<number>();
    for (const snapshot of [previous, next]) {
      const params = snapshot.soundscape?.textureParams;
      if (!params) continue;
      for (let slot = 0; slot < SOUNDSCAPE_TEXTURE_SLOT_COUNT; slot += 1) {
        const offset = SOUNDSCAPE_TEXTURE_PARAM_START + slot * SOUNDSCAPE_TEXTURE_PARAM_STRIDE;
        if ((params[offset + CORE_PRODUCT_SOUNDSCAPE_TEXTURE_ENABLED_PARAM_OFFSET] ?? 0) < 0.5) continue;
        const assetId = Math.round(params[offset + CORE_PRODUCT_SOUNDSCAPE_TEXTURE_ASSET_ID_PARAM_OFFSET] ?? 0);
        if (assetId > 0) canonicalAssetIds.add(assetId);
      }
    }
    const refs = [...previous.assetRefs, ...next.assetRefs].filter((assetId) => assetId > 0);
    return refs.length > 0 && refs.every((assetId) => canonicalAssetIds.has(assetId));
  }

  private appendSoundscapeParamDiffs(
    events: CoreProductEvent[],
    previous: CoreProductSnapshot,
    next: CoreProductSnapshot,
  ): void {
    const previousSoundscape = previous.soundscape;
    const nextSoundscape = next.soundscape;
    if (!previousSoundscape || !nextSoundscape) return;
    for (let index = 0; index < nextSoundscape.textureParamCount; index += 1) {
      this.appendParamDiff(
        events,
        KESSHO_PRODUCT_PARAM_IDS.SourceLevel,
        previousSoundscape.textureParams[index] ?? 0,
        nextSoundscape.textureParams[index] ?? 0,
        CORE_PRODUCT_SOUNDSCAPE_TEXTURE_PARAM_TARGET_BASE + index,
      );
    }
    for (let index = 0; index < nextSoundscape.moduleParamCount; index += 1) {
      this.appendParamDiff(
        events,
        KESSHO_PRODUCT_PARAM_IDS.SourceLevel,
        previousSoundscape.moduleParams[index] ?? 0,
        nextSoundscape.moduleParams[index] ?? 0,
        CORE_PRODUCT_SOUNDSCAPE_MODULE_PARAM_TARGET_BASE + index,
      );
    }
  }

  private valuesDiffer(previous: SnapshotScalar, next: SnapshotScalar): boolean {
    if (typeof previous === 'boolean' || typeof next === 'boolean') {
      return previous !== next;
    }
    return Math.abs(previous - next) > 0.000001;
  }

  private eventValue(value: SnapshotScalar): number {
    return value === true ? 1 : value === false ? 0 : value;
  }
}

const runtimeAdapter = new CoreProductRuntimeAdapter();

export function buildCoreProductSnapshotDiff(previous: CoreProductSnapshot, next: CoreProductSnapshot, options: CoreProductSnapshotDiffOptions = {}): CoreProductSnapshotDiffResult {
  return runtimeAdapter.buildSnapshotDiff(previous, next, options);
}

export function buildCoreProductSceneDiff(previous: CoreProductSnapshot, next: CoreProductSnapshot): CoreProductSnapshotDiffResult {
  return runtimeAdapter.buildSnapshotDiff(previous, next, {}, true);
}

// Four exact uint16 values per event. Clear trailing records when reducing
// a take so switching back to a longer variation can't resurrect old hits.
function appendDrumBytes(events: CoreProductEvent[], targetId: number, eventKind: CoreProductEvent['eventKind'],
  before?: Uint8Array, after?: Uint8Array) {
  if (before === after) return;
  const length = Math.max(before?.length ?? 0, after?.length ?? 0);
  const pair = (step: number) => (after?.[step] ?? 0) | ((after?.[step + 1] ?? 0) << 8);
  for (let step = 0; step < length; ++step) {
    if ((before?.[step] ?? 0) === (after?.[step] ?? 0)) continue;
    const i = step & ~7;
    events.push({ eventKind, targetId, index: i / 8,
      value: pair(i), value2: pair(i + 2), value3: pair(i + 4), value4: pair(i + 6) });
    step = i + 7;
  }
}
