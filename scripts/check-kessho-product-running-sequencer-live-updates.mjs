#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadCoreProductHostHarness, methodBody } from './lib/kesshoProductBehaviorHarness.mjs';

const root = process.cwd();
const reportJsonPath = resolve(root, 'docs/reports/kessho-product-running-sequencer-live-updates-latest.json');
const reportMarkdownPath = resolve(root, 'docs/reports/kessho-product-running-sequencer-live-updates-latest.md');

execFileSync(process.execPath, ['--import', 'tsx', 'src/ui/commitLiveSequencerTiming.test.ts'], {
  cwd: root,
  stdio: 'inherit',
});

function read(path) {
  return readFileSync(resolve(root, path), 'utf8');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function count(source, token) {
  return source.split(token).length - 1;
}

function eventType(event) {
  return event?.type ?? event?.kind ?? event?.id ?? null;
}

async function settleMicrotasks(countToSettle = 4) {
  for (let index = 0; index < countToSettle; index += 1) {
    await new Promise((settle) => setTimeout(settle, 0));
  }
}

const files = {
  app: read('src/App.tsx'),
  audioSync: read('src/ui/useAudioEngineParamSync.ts'),
  commitResolvedState: read('src/product-control/commitResolvedState.ts'),
  diagnosticsType: read('src/audio/product/ProductRuntimeDiagnostics.ts'),
  hostDiagnostics: read('src/audio/product/host/CoreProductHostDiagnostics.ts'),
  hostCommitService: read('src/audio/product/host/CoreProductResolvedStateCommitService.ts'),
  generatedCaptureTelemetryHistory: read('src/audio/product/host/CoreProductGeneratedSequencerCaptureTelemetryHistory.ts'),
  synthTake: read('src/ui/synth/useSynthTake.tsx'),
  partEditing: read('src/ui/sequencer/synthPartEditing.ts'),
  recordedCaptureHook: read('src/ui/sequencer/useRecordedNoteCapture.ts'),
  host: read('src/audio/coreProductEngineHost.ts'),
  hostStateApplyCoordinator: read('src/audio/product/host/CoreProductHostStateApplyCoordinator.ts'),
  manualTriggers: read('src/ui/useProductRuntimeManualTriggers.ts'),
  liveTriggerUiCallbacks: read('src/ui/useLiveTriggerUiCallbacks.ts'),
  liveSequencerTiming: read('src/ui/commitLiveSequencerTiming.ts'),
  productEvents: read('src/audio/coreProductEvents.ts'),
  synthPage: read('src/ui/synth/SynthPage.tsx'),
  morphPosition: read('src/ui/useMorphPositionRuntimeSurface.ts'),
  morphSlotLoad: read('src/ui/useMorphSlotLoadRuntimeSurface.ts'),
  presetSync: read('src/ui/usePresetEngineSync.ts'),
  productTypes: read('src/audio/product/ProductEngineTypes.ts'),
  productControlState: read('src/product-control/ProductControlState.ts'),
  controlReducer: read('src/product-control/controlReducer.ts'),
  drumMorphOverrideState: read('src/product-control/drumMorphOverrideState.ts'),
  productDrumMorphOverrides: read('src/app/useProductDrumMorphOverrides.ts'),
  sequencerHomeCaptureEvents: read('src/audio/product/ProductSequencerHomeCaptureEvents.ts'),
  sequencerHomeCaptureEventBridge: read('src/audio/product/host/CoreProductSequencerHomeCaptureEventBridge.ts'),
  sequencerEvolveConfigEvents: read('src/audio/product/ProductSequencerEvolveConfigEvents.ts'),
  sequencerEvolveConfigEventBridge: read('src/audio/product/host/CoreProductSequencerEvolveConfigEventBridge.ts'),
  sequencerStepOverrideEvents: read('src/audio/product/ProductSequencerStepOverrideEvents.ts'),
  productSynthPageEvents: read('src/ui/useProductRuntimeSynthPageEvents.ts'),
  productRuntimeSequencerControls: read('src/ui/useProductRuntimeSequencerControls.ts'),
  sequencerControls: read('src/ui/useProductRuntimeSequencerControls.ts'),
  sequencerStepOverrideEventBridge: read('src/audio/product/host/CoreProductSequencerStepOverrideEventBridge.ts'),
  sequencerVisualBridge: read('src/audio/product/host/CoreProductSequencerVisualBridge.ts'),
  drumMorph: read('src/audio/drumMorph.ts'),
  sequencerClock: read('src/audio/CoreProductHostSequencerClock.ts'),
  sequencerTests: read('cpp/KesshoCore/tests/ProductSequencerTests.cpp'),
};

const checks = [];
function check(id, condition, message) {
  assert(condition, message);
  checks.push({ id, status: 'pass' });
}

for (const token of [
  'lastResolvedRevision',
  'lastCommittedRevision',
  'lastTriggeredRevision',
  'pendingCommitCount',
  'lastCommitMode',
  'triggerBeforeCommitCount',
]) {
  check(`diagnostics-field:${token}`, files.diagnosticsType.includes(token), `ProductRuntimeDiagnostics missing ${token}`);
  check(`host-diagnostics-field:${token}`, files.hostDiagnostics.includes(token), `CoreProductHostDiagnostics missing ${token}`);
}

check(
  'commit-uses-persistent-reducer-state',
  files.commitResolvedState.includes('productControlStateByEngine') &&
    files.commitResolvedState.includes('alignProductControlStateRevision') &&
    files.commitResolvedState.includes('productEngine.getCommittedStateRevision()') &&
    files.commitResolvedState.includes('reduceVisibleSliderStateForProductCommit'),
  'visible-state commits must use persistent reducer state aligned to the committed Product revision',
);
check(
  'commit-before-trigger-blocks-stale',
  files.commitResolvedState.includes('committedRevision < resolved.revision') &&
    files.commitResolvedState.includes('was not committed before trigger'),
  'commitThenTrigger must reject trigger-critical stale commits',
);
check(
  'host-records-trigger-revision',
  files.host.includes('this.resolvedStateCommitService.recordSoundTrigger()') &&
    files.hostCommitService.includes('this.options.diagnostics.recordProductTrigger(this.getCommittedStateRevision())') &&
    files.hostDiagnostics.includes('committedRevision < this.lastResolvedRevision'),
  'host must record the committed revision used by sound triggers',
);
check(
  'sequencer-transport-start-commit-accepted',
  files.hostCommitService.includes('isSequencerTransportStartPatch') &&
    files.hostCommitService.includes("patchReceipt.applied || commit.applyMode === 'event' || (") &&
    files.host.includes('applyProductStatePatch: (patch, reason, options) => this.applyProductStatePatch(patch, reason, options)'),
  'trigger-critical sequencer transport start commits must advance Product revision even while runtime start work is deferred',
);
check(
  'sequencer-controls-event-apply-mode',
  files.productRuntimeSequencerControls.includes("applyMode: 'event'") &&
    files.sequencerControls.includes("applyMode: 'event'") &&
    files.host.includes('this.stateApplyCoordinator.apply(sliderState, fallbackReloadReason, options)') &&
    files.hostStateApplyCoordinator.includes("options?.applyMode === 'event'") &&
    files.hostCommitService.includes("commit.applyMode === 'event'"),
  'sequencer controls must commit explicit Product events without forcing snapshot receipt waits',
);

check(
  'lane-timing-bypasses-trigger-critical-commit-queue',
  files.liveSequencerTiming.includes('engine.enqueueEvents(events);') &&
    files.liveSequencerTiming.indexOf('engine.enqueueEvents(events);') <
      files.liveSequencerTiming.indexOf('commitProductControlActionForProduct(') &&
    files.liveSequencerTiming.includes('events.every(isCoreProductLiveSequencerTimingEvent)') &&
    files.liveSequencerTiming.includes('triggerCritical: false') &&
    files.liveSequencerTiming.includes('syncVisibleSliders: false') &&
    files.productRuntimeSequencerControls.includes("patch: sequencerPatch('synthEuclidClockDivs', divs)") &&
    files.productRuntimeSequencerControls.includes("patch: sequencerPatch('drumEuclidClockDivs', divs)") &&
    files.productRuntimeSequencerControls.includes("patch: sequencerPatch('synthEuclidSwings', swings)") &&
    files.productRuntimeSequencerControls.includes("patch: sequencerPatch('drumEuclidSwings', swings)"),
  'per-lane clock and swing changes must reach the runtime before asynchronous ProductControl persistence',
);

check(
  'live-lane-timing-event-classification',
  files.productEvents.includes('export function isCoreProductLiveSequencerTimingEvent') &&
    files.productEvents.includes('KESSHO_PRODUCT_PARAM_IDS.SequencerLaneClockDivision') &&
    files.productEvents.includes('KESSHO_PRODUCT_PARAM_IDS.SequencerLaneTempoMultiplier') &&
    files.productEvents.includes('KESSHO_PRODUCT_PARAM_IDS.SequencerLaneSwing') &&
    files.productEvents.includes("(event.flags ?? 0) !== timingApplyFlags('live')"),
  'the immediate lane-timing path must be restricted to explicitly live timing ProductEvents',
);

check(
  'sequencer-commit-batches-runtime-events',
  files.hostCommitService.includes('postProductEvents: (events: readonly ProductEvent[]) => void') &&
    files.hostCommitService.includes('this.options.postProductEvents(events)') &&
    files.host.includes('postProductEvents: (events) => this.postProductEvents(events)'),
  'sequencer commits must use the Product runtime batch path instead of flooding the worklet one event at a time',
);

{
  const harness = loadCoreProductHostHarness();
  const receipt = await harness.host.commitResolvedState({
    revision: 1,
    reason: 'sequencer-control-change',
    triggerCritical: true,
    patch: {
      synthEuclideanMasterEnabled: true,
      synthEuclid1Enabled: true,
      leadEnabled: true,
    },
  });
  await settleMicrotasks();
  check(
    'sequencer-transport-start-runtime-harness',
    receipt.applied === true &&
      receipt.mode === 'deferred' &&
      harness.host.getCommittedStateRevision() === 1 &&
      harness.runtime.events.some((event) => eventType(event) === 'start') &&
      harness.runtime.snapshots.length > 0,
    'sequencer transport start commit must be revisioned before the runtime start event plays',
  );
}

{
  const harness = loadCoreProductHostHarness();
  // Preset recalls and passive edits must not turn a stored armed master
  // into a transport command, including after an explicit global Stop.
  const preset = { synthEuclideanMasterEnabled: true, drumEuclidMasterEnabled: true,
    synthEuclid1Enabled: true, drumEuclid1Enabled: true };
  await harness.host.commitResolvedState({ revision: 1, reason: 'preset-load', triggerCritical: true, patch: preset });
  await settleMicrotasks();
  check('armed-preset-does-not-auto-start', !harness.runtime.events.some(event => eventType(event) === 'start'),
    'recall of armed masters must not start audio before Play');
  await harness.host.start(preset);
  const stateChanges = [];
  harness.host.setStateChangeCallback(state => stateChanges.push(state.isRunning));
  // A real renderer can suspend before processing the STOP message, so a
  // late or repeated telemetry frame may still contain transportRunning=true.
  harness.host.latestTelemetry = { transportRunning: true, harmonyRootMidi: 60, sampleRate: 48000 };
  check('started-host-is-ui-running', harness.host.getState().isRunning === true,
    'the accepted Play lifecycle must own the visible running state');
  await harness.host.stop();
  check('explicit-stop-publishes-inactive', stateChanges.at(-1) === false && !harness.host.running,
    'the completed Stop must publish stopped even before a fresh native boundary');
  const beforeLate = stateChanges.length;
  harness.host.latestTelemetry = { transportRunning: true, harmonyRootMidi: 67, sampleRate: 48000 };
  harness.host.publishStateIfHarmonyChanged();
  check('frozen-stop-telemetry-cannot-reassert-playing',
    stateChanges.length === beforeLate + 1 && stateChanges.at(-1) === false && harness.host.getState().isRunning === false,
    'a late native harmony projection after suspend must not reassert playing in callback or state getter');
  check('stop-keeps-raw-telemetry-truthful', harness.host.latestTelemetry.transportRunning === true,
    'UI lifecycle projection must not rewrite unconsumed native telemetry as a fake Stop receipt');
  check('stopped-runtime-start-snapshot-disarms-clock', harness.host.createLatestSnapshot().transport.running === false,
    'the next accepted runtime-start snapshot must not inherit stale native transport running');
  const starts = harness.runtime.events.filter(event => eventType(event) === 'start').length;
  await harness.host.commitResolvedState({ revision: 2, reason: 'sequencer-control-change', triggerCritical: true, patch: { drumEuclid1Swing: 0.1 } });
  await harness.host.commitResolvedState({ revision: 3, reason: 'sequencer-control-change', triggerCritical: true, patch: { drumEuclidMasterEnabled: true } });
  await harness.host.commitResolvedState({ revision: 4, reason: 'ui-control-change', triggerCritical: false, patch: { synthEuclid1Source: 'lead2' } });
  await settleMicrotasks();
  check('stopped-armed-edits-do-not-restart', harness.runtime.events.filter(event => eventType(event) === 'start').length === starts,
    'navigation/ordinary commits/unchanged armed masters after Stop must not emit START');
  await harness.host.start(preset);
  check('explicit-resume-projects-running-again', harness.host.getState().isRunning === true && stateChanges.at(-1) === true,
    'a new accepted explicit Play may publish playing again, independently of old telemetry');
  check('explicit-resume-starts-once', harness.runtime.events.filter(event => eventType(event) === 'start').length === starts + 1,
    'explicit Play must start the armed arrangement exactly once');
}

{
  const harness = loadCoreProductHostHarness();
  harness.host.runtimeReady = true;
  const event = harness.context.createCoreProductSequencerLaneParamEvent(
    'synth',
    0,
    harness.context.KESSHO_PRODUCT_PARAM_IDS.SequencerLaneSwing,
    0.25,
  );
  const receipt = await harness.host.commitResolvedState({
    revision: 2,
    reason: 'sequencer-control-change',
    triggerCritical: true,
    applyMode: 'event',
    patch: { synthEuclid1Swing: 0.25 },
    events: [event],
  });
  check(
    'sequencer-control-event-mode-skips-snapshot',
    receipt.applied === true &&
      receipt.mode === 'event' &&
      harness.host.getCommittedStateRevision() === 2 &&
      harness.runtime.events.includes(event) &&
      harness.runtime.snapshots.length === 0,
    'sequencer control event commits must post explicit runtime events without waiting for a full snapshot',
  );
}

{
  const harness = loadCoreProductHostHarness();
  harness.host.runtimeReady = true;
  const events = Array.from({ length: 8 }, (_, laneIndex) => harness.context.createCoreProductSequencerLaneParamEvent(
    'synth',
    laneIndex,
    harness.context.KESSHO_PRODUCT_PARAM_IDS.SequencerLaneSwing,
    laneIndex / 8,
  ));
  await harness.host.commitResolvedState({
    revision: 3,
    reason: 'sequencer-control-change',
    triggerCritical: true,
    applyMode: 'event',
    patch: { synthEuclid1Swing: 0.375 },
    events,
  });
  check(
    'sequencer-control-event-mode-batches-runtime-post',
    harness.runtime.eventBatches.some((batch) => batch.length === events.length),
    'a multi-event sequencer commit must reach the runtime as one bounded batch',
  );
}

{
  const { host, context, runtime } = loadCoreProductHostHarness();
  host.runtimeReady = true;
  const fields = context.CORE_PRODUCT_STEP_VALUE_FIELDS;
  const flags = context.CORE_PRODUCT_STEP_TOGGLE_FLAGS.subLaneEnabledState | fields.subLaneConfig;
  const enabled = Array.from({ length: 6 }, (_, index) =>
    ['expression', 'morph', 'distance', 'ratchet', 'probability', 'nudge', 'midiNote', 'trigCondition'].map(key => ({
      eventKind: context.KESSHO_PRODUCT_EVENT_IDS.SetSequencerStep,
      targetId: context.CORE_PRODUCT_SEQUENCER_IDS.synth,
      index, paramId: fields[key] >> 8, value: 1, flags,
    })),
  ).flat();
  host.postProductEvents(enabled);
  const initial = runtime.events.length;
  for (let i = 0; i < 100; ++i) host.postProductEvents(enabled);
  const repeated = runtime.events.length;
  enabled[enabled.length - 1].value = 0;
  host.postProductEvents(enabled);
  const clock = context.createCoreProductSequencerLaneParamEvent('synth', 0,
    context.KESSHO_PRODUCT_PARAM_IDS.SequencerLaneClockDivision, 4);
  host.postProductEvents([clock]);
  check(
    'sublane-edits-leave-no-clock-backlog',
    initial === 6 && repeated === initial && runtime.events.length === initial + 2 &&
      runtime.events[initial].laneIndex === 5 && runtime.events.at(-1) === clock,
    'a gate change must rebuild only its own part, with no pending replay ahead of a live clock edit',
  );
}

{
  const clockHarness = loadCoreProductHostHarness();
  const rejoin = clockHarness.context.shouldRejoinCoreProductSequencerClocks;
  const runningSynthBase = {
    synthEuclideanMasterEnabled: true,
    transportPrimaryClock: 'seconds',
    phraseLength: 16,
    sequencerMasterBPM: 120,
    transportBarsPerPhrase: 4,
    transportBeatsPerBar: 4,
    synthEuclidClockSource: 'localBeat',
    synthEuclidJoinPolicy: 'bar',
  };
  const singleOverride = clockHarness.context.coreProductSequencerClockRejoinMask(
    runningSynthBase, { ...runningSynthBase, synthEuclid5JoinPolicy: 'grid' },
  );
  check('single-part-join', singleOverride.synth === 16 && singleOverride.drum === 0,
    'editing the fifth Synth join policy must affect only that part');
  check(
    'preset-morph-does-not-rejoin-default-synth-lane',
    rejoin(
      runningSynthBase,
      {
        ...runningSynthBase,
        synthEuclid1Enabled: true,
        padMorph: 0.42,
      },
    ) === false &&
      rejoin(
        { ...runningSynthBase, synthEuclid2Enabled: false },
        { ...runningSynthBase, synthEuclid2Enabled: true },
      ) === false &&
      rejoin(
        { ...runningSynthBase, sequencerMasterBPM: 120 },
        { ...runningSynthBase, sequencerMasterBPM: 121 },
      ) === false,
    'preset morph/full resolved patches, phase-continuous lane unmutes, and phrase-timing edits must not rejoin sequencer clocks',
  );
}

{
  const visualPublishes = [];
  const harness = loadCoreProductHostHarness({
    globals: {
      publishCoreProductSequencerVisuals: (input) => {
        visualPublishes.push(Boolean(input.telemetry?.transportRunning));
        input.publish('synthStepPosition', [2, 0, 0, 0], [5, 0, 0, 0]);
        input.publish('drumStepPosition', [3, 0, 0, 0], [7, 0, 0, 0]);
      },
    },
  });
  const noTelemetryCalls = [];
  harness.host.running = true;
  harness.host.latestTelemetry = null;
  harness.host.setSynthStepPositionCallback((steps, hitCounts) => noTelemetryCalls.push({ steps, hitCounts }));

  const telemetryCalls = [];
  harness.host.latestTelemetry = { transportRunning: true, sampleRate: 48000 };
  harness.host.setSynthStepPositionCallback((steps, hitCounts) => telemetryCalls.push({ steps, hitCounts }));

  check(
    'running-step-callback-registration-preserves-playhead',
    noTelemetryCalls.length === 0 &&
      visualPublishes.length === 1 &&
      telemetryCalls.some((call) => call.steps[0] === 2 && call.hitCounts[0] === 5),
    'running sequencer step callback registration must not publish a synthetic zero playhead reset',
  );
}

{
  const callbackRegistrationBody = methodBody(files.sequencerVisualBridge, 'publishStepCallbackRegistration');
  check(
    'running-step-callback-no-zero-reset-static',
    files.host.includes('this.sequencerVisuals.publishStepCallbackRegistration(callback, this.running, this.latestTelemetry, PRODUCT_VISIBLE_DRUM_LANE_COUNT)') &&
      files.host.includes('this.sequencerVisuals.publishStepCallbackRegistration(callback, this.running, this.latestTelemetry, PRODUCT_VISIBLE_SYNTH_LANE_COUNT)') &&
      callbackRegistrationBody.includes('if (running)') &&
      callbackRegistrationBody.includes('if (telemetry) this.publish(telemetry)') &&
      !files.host.includes('callback?.([0, 0, 0, 0], [0, 0, 0, 0]);') &&
      files.sequencerClock.includes('sequencerKindRejoinMask') &&
      files.sequencerClock.includes('resolvePartTiming(next, kind, lane)') &&
      files.sequencerClock.includes('mask |= 1 << (lane - 1)') &&
      !files.sequencerClock.includes('resolvedSequencerLaneEnabled'),
    'running callback registration and phase-continuous lane audibility changes must preserve existing playhead state',
  );
}

check(
  'preset-load-trigger-critical',
  files.presetSync.includes("reason: 'preset-load'") &&
    files.presetSync.includes('forceFullSnapshot: true') &&
    files.presetSync.includes('triggerCritical: true'),
  'preset load must be a trigger-critical full-snapshot resolved transaction',
);
check(
  'morph-position-update-policy',
  count(files.morphPosition, "reason: 'morph-control-change'") >= 3 &&
    count(files.morphPosition, 'triggerCritical: true') >= 2 &&
    files.morphPosition.includes('...(isFlush ? { immediate: true } : {})'),
  'manual morph scrubbing must stay coalesced while auto and endpoint updates remain trigger-critical',
);
check(
  'morph-slot-midpoint-atomic',
  files.morphSlotLoad.includes('applyMidMorphSlotReplacement') &&
    files.morphSlotLoad.includes('await commitProductRuntimeParamUpdate(nextState,') &&
    files.morphSlotLoad.indexOf('await commitProductRuntimeParamUpdate(nextState,') <
      files.morphSlotLoad.indexOf('setState(nextState)') &&
    files.morphSlotLoad.includes('triggerCritical: true'),
  'mid-morph slot replacement must commit the recomputed visible state immediately',
);
check(
  'audio-sync-resolved-critical-path',
  files.audioSync.includes('commitProductControlPatchForProduct') &&
    files.audioSync.includes('resolvedCommitTriggerCritical') &&
    files.audioSync.includes('requiresResolvedCommit') &&
    files.audioSync.includes('isMorphControlPatchKey') &&
    !files.audioSync.includes("reason === 'morph-control-change'"),
  'audio sync must route explicit trigger-critical state through ProductControl patch commits without promoting morph-only controls to full reloads',
);
check(
  'audio-sync-sequencer-transport-resolved',
  files.audioSync.includes('SEQUENCER_TRANSPORT_TRIGGER_KEYS') &&
    files.audioSync.includes('requiresSequencerTransportResolvedCommit(patch)') &&
    files.audioSync.includes('resolvedCommitTriggerCritical(reason, forceFullSnapshot, patch, options)'),
  'sequencer master transport keys must route through immediate resolved ProductControl commits',
);
check(
  'audio-sync-sequencer-lane-enabled-resolved',
  files.audioSync.includes('SEQUENCER_LANE_ENABLED_KEY_PATTERNS') &&
    files.audioSync.includes('/^synthEuclid[1-6](Enabled|Solo)$/') &&
    files.audioSync.includes('/^drumEuclid[1-6](Enabled|Solo)$/') &&
    count(files.audioSync, 'requiresSequencerLaneEnabledResolvedCommit(patch)') >= 3,
  'sequencer lane enable/mute keys must route through immediate trigger-critical ProductControl commits',
);
check(
  'audio-sync-sequencer-target-resolved',
  files.audioSync.includes('SEQUENCER_TARGET_KEY_PATTERNS') &&
    files.audioSync.includes('/^synthEuclid[1-6]Source$/') &&
    files.audioSync.includes('/^drumEuclid[1-6]Target(Sub|Kick|Click|BeepHi|BeepLo|Noise|Membrane)$/') &&
    count(files.audioSync, 'requiresSequencerTargetResolvedCommit(patch)') >= 3,
  'sequencer source/target keys must route through immediate trigger-critical ProductControl commits so running lanes update selected engines',
);
check(
  'audio-sync-sequencer-face-resolved',
  files.audioSync.includes('/^synthSequencerFaces$/') &&
    count(files.audioSync, 'requiresSequencerFaceResolvedCommit(patch)') >= 3 &&
    methodBody(files.audioSync, 'resolvedCommitTriggerCritical').includes('requiresSequencerFaceResolvedCommit(patch)') &&
    methodBody(files.audioSync, 'shouldFlushImmediatelyForResolvedCommit').includes('requiresSequencerFaceResolvedCommit(patch)'),
  'sequencer face config keys must route through immediate dirty-diff ProductControl commits so orbit and walker sliders update running lanes',
);
check(
  'audio-sync-sample-slot-resolved',
  files.audioSync.includes('SAMPLE_SLOT_RESOLVED_COMMIT_SUFFIXES') &&
    files.audioSync.includes("'LibraryKey'") &&
    files.audioSync.includes("'SelectionMode'") &&
    files.audioSync.includes("'DynamicMode'") &&
    files.audioSync.includes("'LoopEnabled'") &&
    files.audioSync.includes("'MaxVoices'") &&
    files.audioSync.includes("key.startsWith('sample1') || key.startsWith('sample2')") &&
    files.audioSync.includes("return 'asset-reference-change'") &&
    count(files.audioSync, 'requiresSampleSlotResolvedCommit(patch)') >= 3 &&
    methodBody(files.audioSync, 'resolvedCommitTriggerCritical').includes('requiresSampleSlotResolvedCommit(patch)') &&
    methodBody(files.audioSync, 'shouldFlushImmediatelyForResolvedCommit').includes('requiresSampleSlotResolvedCommit(patch)'),
  'Sample 1/2 slot identity changes must route through immediate trigger-critical ProductControl commits so running sequencers switch loaded samples before the next trigger',
);
check(
  'audio-sync-source-core-resolved-full-snapshot-boundary',
  files.audioSync.includes('SOURCE_PRESET_ENDPOINT_RESOLVED_COMMIT_KEYS') &&
    files.audioSync.includes('SOURCE_PRESET_DATA_RESOLVED_COMMIT_KEY_PATTERNS') &&
    files.audioSync.includes("'lead2PresetC'") &&
    files.audioSync.includes('requiresSourceCoreResolvedCommit(patch)') &&
    methodBody(files.audioSync, 'resolvedCommitTriggerCritical').includes('requiresSourceCoreResolvedCommit(patch)') &&
    files.audioSync.includes('requiresSourceCoreFullSnapshot(patch, reason, options)') &&
    files.audioSync.includes("if (reason === 'preset-load') return true;") &&
    files.audioSync.includes('Object.keys(patch).some(isSourceCoreResolvedCommitPatchKey)') &&
    files.audioSync.includes("'drumKickPresetA'") &&
    files.audioSync.includes('return false;') &&
    !files.audioSync.includes('KESSHO_PRODUCT_PAD_PARAM_SPECS') &&
    !files.audioSync.includes('KESSHO_PRODUCT_DRUM_PARAM_SPECS') &&
    files.presetSync.includes("reason: 'preset-load'") &&
    files.presetSync.includes('triggerCritical: true') &&
    files.presetSync.includes('forceFullSnapshot: true'),
  'source preset endpoint/data edits must use resolved full-snapshot commits while morph-only controls stay off the full-snapshot path',
);

check(
  'manual-trigger-core-resolved-state',
  files.manualTriggers.includes('commitProductControlActionThenTrigger(') &&
    files.manualTriggers.includes("type: 'manual-trigger/request'") &&
    files.manualTriggers.includes('const productNote = requireProductManualSynthNote(note);') &&
    files.manualTriggers.includes('(_revision, resolvedSliders) => productEngine.auditionSynthNote(productNote, resolvedSliders),') &&
    (
      files.manualTriggers.includes('(_revision, resolvedSliders) => productEngine.triggerDrumVoice(voice, velocity, resolvedSliders),') ||
      files.manualTriggers.includes('(_revision, resolvedSliders) => productEngine.triggerDrumVoice(voice, 0.8, resolvedSliders),')
    ) &&
    !files.manualTriggers.includes('createInitialProductControlState('),
  'core-product manual triggers must commit current ProductControl state and pass resolved sliders to Product triggers',
);

check(
  'product-manual-trigger-boundary',
  files.manualTriggers.includes('productEngine.auditionSynthNote') &&
    files.manualTriggers.includes('productEngine.triggerDrumVoice') &&
    files.manualTriggers.includes('commitProductControlActionThenTrigger(') &&
    !files.manualTriggers.includes('selectedProductRuntime') &&
    !files.manualTriggers.includes('SelectedProductRuntime'),
  'manual triggers must use the direct Product runtime boundary',
);

check(
  'sequencer-ui-patch-retired',
  !files.productTypes.includes('ProductSequencerUiPatch') &&
    !files.sequencerControls.includes('applySequencerUiPatch') &&
    !files.host.includes('recordSequencerUiPatch(') &&
    !files.hostDiagnostics.includes('recordSequencerUiPatch('),
  'sequencer UI patch bridge must be retired in favor of generated Product events',
);
check(
  'sequencer-evolve-config-generated-events',
  files.sequencerControls.includes('commitCoreProductSequencerEvents(') &&
    files.sequencerControls.includes('commitProductControlActionForProduct') &&
    files.sequencerControls.includes("type: 'sequencer/edit'") &&
    files.sequencerControls.includes("sequencerPatch('drumEuclidEvolveConfigs', configs)") &&
    files.sequencerControls.includes("sequencerPatch('synthEuclidEvolveConfigs', configs)") &&
    files.sequencerEvolveConfigEvents.includes('createCoreProductSequencerEvolveConfigEvents') &&
    files.sequencerEvolveConfigEvents.includes('CORE_PRODUCT_HOST_PARAM_IDS.SequencerEvolveConfig') &&
    files.sequencerEvolveConfigEventBridge.includes('applyCoreProductSequencerEvolveConfigEvent') &&
    files.host.includes('applyCoreProductSequencerEvolveConfigEvent({'),
  'sequencer evolve configs must use generated Product event batches instead of the sequencer UI patch bridge',
);
check(
  'synth-step-overrides-generated-events',
  files.sequencerControls.includes('createCoreProductSynthSequencerStepOverrideEvents(overrides') &&
    files.sequencerControls.includes("sequencerPatch('synthStepOverrides', overrides)") &&
    files.sequencerStepOverrideEvents.includes('createCoreProductSequencerStepValueEvent') &&
    !files.productTypes.includes("kind: 'synth-step-overrides'"),
  'synth step overrides must use generated ProductEvent batches instead of the sequencer UI patch bridge',
);
check(
  'drum-step-overrides-generated-events',
  files.sequencerControls.includes('createCoreProductDrumSequencerStepOverrideEvents(overrides') &&
    files.sequencerControls.includes("sequencerPatch('drumStepOverrides', overrides)") &&
    files.sequencerStepOverrideEvents.includes('createCoreProductDrumSequencerStepOverrideEvents') &&
    files.sequencerStepOverrideEvents.includes('drumPitchOffsetValue') &&
    files.sequencerStepOverrideEventBridge.includes('applyCoreProductDrumSequencerStepOverrideEvent') &&
    files.sequencerStepOverrideEventBridge.includes('drumPitchOffsetEventToMidiEvent') &&
    !files.productTypes.includes("kind: 'drum-step-overrides'"),
  'drum step overrides must use generated ProductEvent batches with host-side pitch offset resolution instead of the sequencer UI patch bridge',
);
check(
  'sequencer-home-capture-generated-events',
  files.sequencerControls.includes('createCoreProductSequencerPresetHomeCaptureEvents(drumPitchStates, synthPitchStates)') &&
    files.sequencerControls.includes("createCoreProductSequencerLaneHomeCaptureEvent('synth', laneIndex, pitchState, options?.homeCaptureRequest?.token)") &&
    files.sequencerControls.includes("createCoreProductSequencerLaneHomeCaptureEvent('drum', laneIndex, pitchState, options?.homeCaptureRequest?.token)") &&
    files.sequencerControls.includes("sequencerPatch('sequencerPresetHomeSnapshots'") &&
    files.sequencerHomeCaptureEvents.includes('createCoreProductSequencerHomeCaptureEvent') &&
    files.sequencerHomeCaptureEventBridge.includes('applyCoreProductSequencerHomeCaptureEvent') &&
    files.sequencerHomeCaptureEventBridge.includes('pitchScaleQuantizeSet') &&
    files.host.includes('this.homeCaptureReceipts.begin(event, sequencer, laneIndex') &&
    files.sequencerHomeCaptureEventBridge.includes('this.pending[sequencer][laneIndex] = token') &&
    !files.productTypes.includes("kind: 'preset-home-snapshots'") &&
    !files.productTypes.includes("kind: 'capture-synth-lane-home'") &&
    !files.productTypes.includes("kind: 'capture-drum-lane-home'"),
  'sequencer home capture must use generated ProductEvent markers instead of the sequencer UI patch bridge',
);
check(
  'generated-sequencer-capture-history-and-dead-path-removed',
  files.host.includes('generatedSequencerCaptureTelemetryHistory.withHistory(this.withHostDiagnostics(telemetry))') &&
    files.host.includes('generatedSequencerCaptureTelemetryHistory.clearForEvent(event, this.latestTelemetry)') &&
    files.generatedCaptureTelemetryHistory.includes('GENERATED_SEQUENCER_CAPTURE_EVENT_HISTORY_LIMIT') &&
    files.generatedCaptureTelemetryHistory.includes('KESSHO_PRODUCT_EVENT_IDS.GeneratedSequencerCapture') &&
    files.generatedCaptureTelemetryHistory.includes('(event.value ?? 0) < 0.5') &&
    files.generatedCaptureTelemetryHistory.includes('generatedSequencerCaptureEvents: this.events') &&
    files.sequencerStepOverrideEvents.includes('createCoreProductSynthSequencerLaneStepOverrideEvents') &&
    // The generated-capture-to-Euclid path was deleted; recorded capture is the only print path.
    !files.productSynthPageEvents.includes('commitProductGeneratedSequencerCaptureToStep') &&
    !files.productSynthPageEvents.includes('generatedCaptureProductCommit') &&
    !files.synthPage.includes('useGeneratedSequenceCapture') &&
    !files.app.includes('useGeneratedSequenceCapture'),
  'generated capture telemetry history must still deliver the host disable flush; the dead Euclid capture path must stay deleted',
);
check(
  'recorded-capture-transport-and-bank-receipts',
  files.synthPage.includes('useSynthTake({') &&
    files.synthPage.includes('take.controls') &&
    files.synthTake.includes('!waiting || !arm || !isRunning') &&
    files.synthTake.includes('sourceForMode(slot.mode,') &&
    files.synthTake.includes('sourceLaneIndex: arm.laneIndex, targetLaneIndex: arm.laneIndex') &&
    files.synthTake.includes("policy: 'fixed'") &&
    files.recordedCaptureHook.includes("request.policy ?? 'fixed'") &&
    files.recordedCaptureHook.includes("if (mode === 'anchorWalker') return 'walker'") &&
    files.recordedCaptureHook.includes("if (mode === 'orbit') return 'orbit'") &&
    files.recordedCaptureHook.includes("active.runtimePhase !== 'ready' || !watermarkReached(active)") &&
    files.synthTake.includes('if (!await commitSynthSequenceVariationBank(change.laneIndex, next))') &&
    files.synthTake.includes('if (!settlement.accepted) return') &&
    files.synthTake.includes('targetVariation: arm.target') &&
    files.partEditing.includes('isSameSynthSequenceVariationBank(state.synthSequenceVariationBanks?.[laneIndex]') &&
    files.synthTake.includes('if (!canApplyTake(latest.current, change, reverse))') &&
    files.synthTake.indexOf('await commitSynthSequenceVariationBank(change.laneIndex, next)') <
      files.synthTake.indexOf('onStateChange(current => applyTake(current, change, reverse))'),
  'recording must wait for transport, drain the final runtime watermark, and publish a printed bank after an accepted receipt',
);
check(
  'sequencer-controls-no-direct-productevent-enqueue',
  !files.sequencerControls.includes('productEngine.enqueueEvent(') &&
    !files.sequencerControls.includes('productEngine.enqueueEvents(') &&
    count(files.liveSequencerTiming, 'engine.enqueueEvents(events);') === 1,
  'only the validated live timing helper may bypass ProductControl resolved-event delivery',
);

check(
  'sequencer-morph-feedback-latches-inactive-sentinel',
  files.liveTriggerUiCallbacks.includes('if (morph.lead1 < 0 && morph.lead2 < 0) return;') &&
    count(files.liveTriggerUiCallbacks, 'if (morphPosition < 0) return;') >= 3 &&
    !files.liveTriggerUiCallbacks.includes("removeRuntimeTriggerPositions(['padMorph']);") &&
    !files.liveTriggerUiCallbacks.includes("removeRuntimeTriggerPositions(['pad2Morph']);") &&
    !files.liveTriggerUiCallbacks.includes('const keysToClear = morphKey ? [morphKey] : morphKeys;'),
  'sequencer morph callbacks must latch prior runtime morph values when inactive sentinels arrive between triggers',
);

check(
  'morph-sub-lane-disable-clears-runtime-lock',
  files.synthPage.includes('morphSubLaneRuntimeOwnersRef') &&
    files.synthPage.includes('runtimeMorphKeyForLaneSource') &&
    files.synthPage.includes('keysToClear.add(owner.key)') &&
    files.synthPage.includes('activeKeys.forEach((key) => keysToClear.delete(key))') &&
    files.synthPage.includes('removeRuntimeValues(keysToClear)'),
  'explicitly disabling or retargeting a morph sub-lane must clear stale runtime morph values that lock preset morph sliders',
);

check(
  'preset-endpoint-changes-preserve-sequencer-morph-latch',
  files.synthPage.includes('const handlePresetEndpointSelectChange = useCallback') &&
    !files.synthPage.includes('PRESET_ENDPOINT_RUNTIME_MORPH_KEY') &&
    !files.synthPage.includes('if (morphKey) removeRuntimeValues([String(morphKey)]);') &&
    !files.synthPage.includes('removeRuntimeValues(runtimeMorphKeys);'),
  'preset endpoint changes must not clear sequencer-owned runtime morph latches',
);

check(
  'drum-morph-product-control-state',
  files.productControlState.includes('drumMorphOverrides: ProductDrumMorphOverrideState') &&
    files.drumMorphOverrideState.includes('createInitialDrumMorphOverrideState') &&
    files.controlReducer.includes("case 'drum-morph/override-set'") &&
    files.controlReducer.includes("case 'drum-morph/endpoint-clear'") &&
    files.controlReducer.includes("case 'drum-morph/dual-range-set'") &&
    !files.drumMorph.includes('drumMorphAuthorityRevision') &&
    !files.drumMorph.includes('const drumMorphOverrides') &&
    !files.drumMorph.includes('const drumMorphDualRangeOverrides'),
  'drum morph override authority must live in ProductControl state/reducer, not module-level audio storage',
);
check(
  'drum-morph-product-control-commit',
  files.productDrumMorphOverrides.includes('dispatchProductControlActionForProductEngine(productEngine, sourceState, action).drumMorphOverrides') &&
    files.app.includes('dispatchDrumMorphProductControlAction(prev, {') &&
    files.app.includes("type: 'drum-morph/override-set'") &&
    files.app.includes('drumMorphProductControlChanged') &&
    files.app.includes('scheduleProductRuntimeParamUpdate(newState as SliderState') &&
    files.app.includes("reason: 'morph-control-change'") &&
    files.app.includes('triggerCritical: true') &&
    !files.app.includes('getDrumMorphAuthorityRevision'),
  'drum morph ProductControl mutations must commit the resulting visible state immediately',
);

for (const token of [
  'ratchet',
  'cross-block',
  'block_size',
  'pending',
  'tempo change',
]) {
  check(`ratchet-regression:${token}`, files.sequencerTests.includes(token), `ratchet regression coverage missing ${token}`);
}

const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  status: 'pass',
  checks,
};

mkdirSync(resolve(root, 'docs/reports'), { recursive: true });
writeFileSync(reportJsonPath, `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(
  reportMarkdownPath,
  [
    '# Kessho Product Running Sequencer Live Updates',
    '',
    `Generated: ${report.generatedAt}`,
    '',
    `Status: **${report.status.toUpperCase()}**`,
    '',
    '| Check | Status |',
    '| --- | --- |',
    ...checks.map((entry) => `| ${entry.id} | ${entry.status} |`),
    '',
  ].join('\n'),
);

console.log(`Kessho Product running sequencer live-update gate passed; wrote ${reportJsonPath}`);
