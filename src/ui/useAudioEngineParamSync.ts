import { useCallback, useEffect, useRef } from 'react';
import { productEngine } from '../audio/product/ProductEngineProxy';
import type { ProductSnapshotPatchReason } from '../audio/product/ProductEngineTypes';
import { commitProductControlPatchForProduct, commitVisibleSliderStateForProduct } from '../product-control';
import { collectChangedStatePatch } from './audioEngineStatePatch';
import type { SliderState } from './state';
import { isTransportClockStateKey } from './transportTimingPolicy';
import {
  createSpectralFreezeGestureEvents,
  isSpectralFreezeGesturePatch,
  isOnlySpectralFreezeGesturePatch,
} from './spectralFreezeGesture';

const CORE_PRODUCT_PARAM_UPDATE_INTERVAL_MS = 33;

function reportProductResolvedStateCommitFailure(error: unknown): void {
  console.warn('Product resolved-state commit failed:', error);
}

export type AudioEngineParamUpdateOptions = {
  immediate?: boolean;
  reason?: ProductSnapshotPatchReason;
  forceFullSnapshot?: boolean;
  triggerCritical?: boolean;
};

const FX_CONTROL_KEY_PATTERNS: readonly RegExp[] = [
  /^(reverb|delayA|delayB)([A-Z]|$)/,
  /^granular(?!Level$)([A-Z]|$)/,
  /^(dynamics|sidechain|drift|degrade|spectralFreeze|endComp)([A-Z]|$)/,
  /(ReverbSend|DelayASend|DelayBSend|GranularSend)$/,
];

const MORPH_CONTROL_KEY_PATTERNS: readonly RegExp[] = [
  /(Morph|Distance|Expression)$/,
  /(MorphAuto|MorphSpeed|MorphMode)$/,
  /^waterMorph[AB]?$/,
  /^waterChannelsMorph$/,
  /^insects2?Distance$/,
];

const TRANSPORT_CONTROL_KEY_PATTERNS: readonly RegExp[] = [
  /^transport(PrimaryClock|BarsPerPhrase|BeatsPerBar)$/,
  /^sequencerMasterBPM$/,
  /^(synth|drum)EuclidBaseBPM$/,
  /(ClockSource|JoinPolicy|SyncPolicy)$/,
];

const SEQUENCER_CONTROL_KEY_PATTERNS: readonly RegExp[] = [
  /^synthEuclidean/,
  /^synthEuclid[1-6]/,
  /^synthSequencerFaces$/,
  /^drumEuclid/,
  /^drumKits$/,
];

const SEQUENCER_TRANSPORT_TRIGGER_KEYS = new Set<string>([
  'synthEuclideanMasterEnabled',
  'drumEuclidMasterEnabled',
]);

const SEQUENCER_LANE_ENABLED_KEY_PATTERNS: readonly RegExp[] = [
  /^synthEuclid[1-6](Enabled|Solo)$/,
  /^drumEuclid[1-6](Enabled|Solo)$/,
];

const SEQUENCER_TARGET_KEY_PATTERNS: readonly RegExp[] = [
  /^synthEuclid[1-6]Source$/,
  /^drumEuclid[1-6]Target(Sub|Kick|Click|BeepHi|BeepLo|Noise|Membrane)$/,
];

const SOURCE_PRESET_DATA_RESOLVED_COMMIT_KEY_PATTERNS: readonly RegExp[] = [
  /^lead(?:1Preset[AB]|2Preset[CD])Data$/,
];

const SOURCE_PRESET_ENDPOINT_RESOLVED_COMMIT_KEYS = new Set<string>([
  'padPresetA',
  'padPresetB',
  'pad2PresetA',
  'pad2PresetB',
  'lead1PresetA',
  'lead1PresetB',
  'lead2PresetC',
  'lead2PresetD',
  'drumSubPresetA',
  'drumSubPresetB',
  'drumKickPresetA',
  'drumKickPresetB',
  'drumClickPresetA',
  'drumClickPresetB',
  'drumBeepHiPresetA',
  'drumBeepHiPresetB',
  'drumBeepLoPresetA',
  'drumBeepLoPresetB',
  'drumNoisePresetA',
  'drumNoisePresetB',
  'drumMembranePresetA',
  'drumMembranePresetB',
]);

const SAMPLE_SLOT_RESOLVED_COMMIT_SUFFIXES = [
  'Enabled',
  'LibraryKey',
  'Role',
  'Articulation',
  'SelectionMode',
  'DynamicMode',
  'FixedDynamic',
  'VariantMode',
  'LoopEnabled',
  'MaxVoices',
] as const;

function isFxControlPatchKey(key: string): boolean {
  return FX_CONTROL_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

function isMorphControlPatchKey(key: string): boolean {
  return MORPH_CONTROL_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

function isTransportControlPatchKey(key: string): boolean {
  return isTransportClockStateKey(key as keyof SliderState) ||
    TRANSPORT_CONTROL_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

function requiresTransportControlResolvedCommit(patch: Partial<SliderState>): boolean {
  return Object.keys(patch).some(isTransportControlPatchKey);
}

function isSequencerControlPatchKey(key: string): boolean {
  return SEQUENCER_CONTROL_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

function isSequencerTransportTriggerPatchKey(key: string): boolean {
  // Start/stop edits must cross the resolved-state barrier before triggering
  // audio. Timing drags are safe event diffs and stay on the 33 ms coalescing
  // path so rapid pointer motion cannot flood the audio thread.
  return SEQUENCER_TRANSPORT_TRIGGER_KEYS.has(key);
}

function isSequencerLaneEnabledPatchKey(key: string): boolean {
  return SEQUENCER_LANE_ENABLED_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

function isSequencerTargetPatchKey(key: string): boolean {
  return SEQUENCER_TARGET_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

function isSourceCoreResolvedCommitPatchKey(key: string): boolean {
  return SOURCE_PRESET_ENDPOINT_RESOLVED_COMMIT_KEYS.has(key) ||
    SOURCE_PRESET_DATA_RESOLVED_COMMIT_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

function isSampleSlotResolvedCommitPatchKey(key: string): boolean {
  return (key.startsWith('sample1') || key.startsWith('sample2')) &&
    SAMPLE_SLOT_RESOLVED_COMMIT_SUFFIXES.some((suffix) => key.endsWith(suffix));
}

function requiresSequencerTransportResolvedCommit(patch: Partial<SliderState>): boolean {
  return Object.keys(patch).some(isSequencerTransportTriggerPatchKey);
}

function requiresSequencerLaneEnabledResolvedCommit(patch: Partial<SliderState>): boolean {
  return Object.keys(patch).some(isSequencerLaneEnabledPatchKey);
}

function requiresSequencerTargetResolvedCommit(patch: Partial<SliderState>): boolean {
  return Object.keys(patch).some(isSequencerTargetPatchKey);
}

function requiresSequencerFaceResolvedCommit(patch: Partial<SliderState>): boolean {
  return Object.keys(patch).some((key) => key === 'synthSequencerFaces');
}

function requiresSourceCoreResolvedCommit(patch: Partial<SliderState>): boolean {
  return Object.keys(patch).some(isSourceCoreResolvedCommitPatchKey);
}

function requiresSampleSlotResolvedCommit(patch: Partial<SliderState>): boolean {
  return Object.keys(patch).some(isSampleSlotResolvedCommitPatchKey);
}

function requiresSourceCoreFullSnapshot(
  patch: Partial<SliderState>,
  reason: ProductSnapshotPatchReason,
  options?: AudioEngineParamUpdateOptions,
): boolean {
  if (options?.forceFullSnapshot === true) return true;
  if (reason === 'preset-load') return true;
  if (Object.keys(patch).some(isSourceCoreResolvedCommitPatchKey)) return true;
  return false;
}

function inferProductPatchReason(
  patch: Partial<SliderState>,
  explicitReason?: ProductSnapshotPatchReason,
): ProductSnapshotPatchReason {
  if (explicitReason) return explicitReason;
  const keys = Object.keys(patch);
  if (keys.length > 0 && keys.some(isSampleSlotResolvedCommitPatchKey)) return 'asset-reference-change';
  if (keys.length > 0 && keys.some(isSourceCoreResolvedCommitPatchKey)) return 'asset-reference-change';
  if (keys.length > 0 && keys.some(isMorphControlPatchKey)) return 'morph-control-change';
  if (keys.length > 0 && keys.some(isTransportControlPatchKey)) return 'transport-change';
  if (keys.length > 0 && keys.some(isSequencerControlPatchKey)) return 'sequencer-control-change';
  return keys.length > 0 && keys.some(isFxControlPatchKey) ? 'fx-control-change' : 'ui-control-change';
}

function requiresResolvedCommit(
  reason: ProductSnapshotPatchReason,
  patch: Partial<SliderState>,
  options?: AudioEngineParamUpdateOptions,
): boolean {
  return options?.triggerCritical === true
    || options?.immediate === true
    || options?.forceFullSnapshot === true
    || requiresSequencerTransportResolvedCommit(patch)
    || requiresTransportControlResolvedCommit(patch)
    || requiresSequencerLaneEnabledResolvedCommit(patch)
    || requiresSequencerTargetResolvedCommit(patch)
    || requiresSequencerFaceResolvedCommit(patch)
    || requiresSampleSlotResolvedCommit(patch)
    || requiresSourceCoreResolvedCommit(patch)
    || requiresSourceCoreFullSnapshot(patch, reason, options)
    || reason === 'preset-load';
}

function resolvedCommitTriggerCritical(
  reason: ProductSnapshotPatchReason,
  forceFullSnapshot: boolean,
  patch: Partial<SliderState>,
  options?: AudioEngineParamUpdateOptions,
): boolean {
  return options?.triggerCritical ?? (
    forceFullSnapshot ||
    requiresSequencerTransportResolvedCommit(patch) ||
    requiresTransportControlResolvedCommit(patch) ||
    requiresSequencerLaneEnabledResolvedCommit(patch) ||
    requiresSequencerTargetResolvedCommit(patch) ||
    requiresSequencerFaceResolvedCommit(patch) ||
    requiresSampleSlotResolvedCommit(patch) ||
    requiresSourceCoreResolvedCommit(patch) ||
    reason === 'preset-load'
  );
}

function canWaitForProductSnapshotAck(): boolean {
  return productEngine.getLifecycleState() === 'running';
}

function shouldFlushImmediatelyForResolvedCommit(
  previousState: SliderState | null,
  nextState: SliderState,
  options?: AudioEngineParamUpdateOptions,
): boolean {
  if (options?.immediate || options?.triggerCritical || options?.forceFullSnapshot) return true;
  if (!previousState) return false;
  const patch = collectChangedStatePatch(previousState, nextState);
  const reason = inferProductPatchReason(patch, options?.reason);
  if (requiresSequencerTransportResolvedCommit(patch)) return true;
  if (requiresTransportControlResolvedCommit(patch)) return true;
  if (requiresSequencerLaneEnabledResolvedCommit(patch)) return true;
  if (requiresSequencerTargetResolvedCommit(patch)) return true;
  if (requiresSequencerFaceResolvedCommit(patch)) return true;
  if (requiresSampleSlotResolvedCommit(patch)) return true;
  if (requiresSourceCoreResolvedCommit(patch)) return true;
  if (isSpectralFreezeGesturePatch(patch)) return true;
  if (requiresSourceCoreFullSnapshot(patch, reason, options)) return true;
  return reason === 'preset-load';
}

export function useAudioEngineParamSync(): ((
  nextState: SliderState,
  options?: AudioEngineParamUpdateOptions,
) => Promise<void>) {
  const pendingAudioEngineStateRef = useRef<SliderState | null>(null);
  const pendingAudioEngineUpdateOptionsRef = useRef<AudioEngineParamUpdateOptions | undefined>(undefined);
  const lastAppliedAudioEngineStateRef = useRef<SliderState | null>(null);
  const audioEngineUpdateTimerRef = useRef<number | null>(null);
  const lastAudioEngineUpdateMsRef = useRef(0);

  const applyAudioEngineStateUpdate = useCallback(async (nextState: SliderState, options?: AudioEngineParamUpdateOptions): Promise<void> => {
    const previousState = lastAppliedAudioEngineStateRef.current;
    const journeyBoundary = options?.reason === 'journey-morph-change' && options.immediate === true;
    const patch = previousState && !options?.forceFullSnapshot
      ? collectChangedStatePatch(previousState, nextState, journeyBoundary)
      : { ...nextState };
    lastAppliedAudioEngineStateRef.current = nextState;
    if (previousState && Object.keys(patch).length === 0) return;
    const reason = inferProductPatchReason(patch, options?.reason);
    const forceFullSnapshot = requiresSourceCoreFullSnapshot(patch, reason, options);
    const spectralFreezeGesture = previousState !== null && isSpectralFreezeGesturePatch(patch);
    if (spectralFreezeGesture || requiresResolvedCommit(reason, patch, options)) {
      const triggerCritical = (spectralFreezeGesture || resolvedCommitTriggerCritical(reason, forceFullSnapshot, patch, options)) &&
        canWaitForProductSnapshotAck();
      const commitOptions = {
        reason,
        triggerCritical,
        forceFullSnapshot,
        ...(spectralFreezeGesture && isOnlySpectralFreezeGesturePatch(patch) && !forceFullSnapshot
          ? {
              applyMode: 'event' as const,
              productEvents: createSpectralFreezeGestureEvents(nextState, patch),
            }
          : {}),
      };
      if (journeyBoundary) {
        // A Journey boundary owns an authored sound, not a local UI delta.
        // Rebase against the engine's last accepted control state so shared
        // on/off values and FX graph ownership cannot fall back to defaults.
        await commitVisibleSliderStateForProduct(productEngine, nextState, commitOptions);
      } else {
        await commitProductControlPatchForProduct(productEngine, nextState, patch, commitOptions);
      }
      return;
    }
    // Every ordinary authored edit updates the same control store used by
    // later trigger-critical commits. Keep its narrow dirty-diff scope and
    // 33 ms coalescing rather than replacing unrelated live state.
    await commitProductControlPatchForProduct(productEngine, nextState, patch, {
      reason,
      triggerCritical: false,
      scopeToChangedSliders: true,
    });
  }, []);

  const flushAudioEngineParamUpdate = useCallback(async (): Promise<void> => {
    audioEngineUpdateTimerRef.current = null;
    const nextState = pendingAudioEngineStateRef.current;
    const options = pendingAudioEngineUpdateOptionsRef.current;
    pendingAudioEngineStateRef.current = null;
    pendingAudioEngineUpdateOptionsRef.current = undefined;
    if (!nextState) return;
    lastAudioEngineUpdateMsRef.current = performance.now();
    await applyAudioEngineStateUpdate(nextState, options);
  }, [applyAudioEngineStateUpdate]);

  const scheduleAudioEngineParamUpdate = useCallback((
    nextState: SliderState,
    options?: AudioEngineParamUpdateOptions,
  ): Promise<void> => {
    if (options?.immediate || shouldFlushImmediatelyForResolvedCommit(lastAppliedAudioEngineStateRef.current, nextState, options)) {
      pendingAudioEngineStateRef.current = null;
      pendingAudioEngineUpdateOptionsRef.current = undefined;
      if (audioEngineUpdateTimerRef.current !== null) {
        window.clearTimeout(audioEngineUpdateTimerRef.current);
        audioEngineUpdateTimerRef.current = null;
      }
      lastAudioEngineUpdateMsRef.current = performance.now();
      return applyAudioEngineStateUpdate(nextState, options);
    }

    pendingAudioEngineStateRef.current = nextState;
    pendingAudioEngineUpdateOptionsRef.current = options;
    if (audioEngineUpdateTimerRef.current !== null) return Promise.resolve();

    const now = performance.now();
    const elapsedMs = now - lastAudioEngineUpdateMsRef.current;
    const delayMs = Math.max(0, CORE_PRODUCT_PARAM_UPDATE_INTERVAL_MS - elapsedMs);
    audioEngineUpdateTimerRef.current = window.setTimeout(() => {
      void flushAudioEngineParamUpdate().catch(reportProductResolvedStateCommitFailure);
    }, delayMs);
    return Promise.resolve();
  }, [applyAudioEngineStateUpdate, flushAudioEngineParamUpdate]);

  useEffect(() => () => {
    if (audioEngineUpdateTimerRef.current !== null) {
      window.clearTimeout(audioEngineUpdateTimerRef.current);
      audioEngineUpdateTimerRef.current = null;
    }
    pendingAudioEngineStateRef.current = null;
    pendingAudioEngineUpdateOptionsRef.current = undefined;
    lastAppliedAudioEngineStateRef.current = null;
  }, []);

  return scheduleAudioEngineParamUpdate;
}
