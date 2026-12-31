// Authoritative Product worklet behavior source. Generated bindings are written only to public/.
const EVENT_BYTES = 40;
const MAX_CONTROL_EVENTS = 4096;
const GENERATED_CAPTURE_EVENT_BYTES = 72;
// The native ring is larger than one quantum.  Drain a bounded prefix every
// process call; capture is the sole owner of this ring while armed.
const GENERATED_CAPTURE_EVENT_CAPACITY = 256;
const RECORDED_CAPTURE_HEARTBEAT_HZ = 20;
const CAPTURE_CLOCK_BYTES = 32;
const CAPTURE_CLOCK_SCHEMA_VERSION = 2;
const CAPTURE_CLOCK_SCHEMA_VERSION_OFFSET = 0;
const CAPTURE_CLOCK_RESERVED_OFFSET = 4;
const CAPTURE_CLOCK_SAMPLE_OFFSET = 8;
const CAPTURE_CLOCK_BEAT_OFFSET = 16;
const CAPTURE_CLOCK_BPM_OFFSET = 24;
// Filled from sequencerVariation by the product binding generator.
const SEQUENCER_VARIATION_SCHEMA_VERSION = 4;
const SEQUENCER_VARIATION_BANK_BYTES = 108224;
const SEQUENCER_VARIATION_RUNTIME_BYTES = 32;
const SYNTH_EUCLIDEAN_LANE_COUNT = 6;
const SEQUENCER_VARIATION_COUNT = 4;
const TELEMETRY_BYTES = 14976;
const TELEMETRY_SYNTH_CANDIDATE_COUNTS_OFFSET = 14908;
const TELEMETRY_SYNTH_VARIATION_ATTACK_STEPS_OFFSET = 14972;
const INTERACTION_SIGNAL_SNAPSHOT_BYTES = 192;
const INTERACTION_SIGNAL_SOURCE_COUNT = 10;
const INTERACTION_SIGNAL_DEMAND_ALL = 127;
const PATTERN_ATTACK_DEMAND = 128;
const PATTERN_ATTACK_EVENT = 18;
const INTERACTION_SIGNAL_SOURCE_MASK_ALL = (1 << INTERACTION_SIGNAL_SOURCE_COUNT) - 1;
const INTERACTION_SIGNAL_REVISION_OFFSET = 4;
const INTERACTION_SIGNAL_DEMAND_OFFSET = 8;
const INTERACTION_SIGNAL_SOURCE_MASK_OFFSET = 12;
const INTERACTION_SIGNAL_VALID_SOURCE_MASK_OFFSET = 16;
const INTERACTION_SIGNAL_SAMPLE_FRAME_OFFSET = 24;
const INTERACTION_SIGNAL_ENVELOPE_OFFSET = 32;
const INTERACTION_SIGNAL_PEAK_OFFSET = 72;
const INTERACTION_SIGNAL_RMS_OFFSET = 112;
const INTERACTION_SIGNAL_ONSET_OFFSET = 152;
const INTERACTION_EVENT_BYTES = 40;
const INTERACTION_EVENT_CAPACITY = 256;
const TELEMETRY_FX_ROUTE_EFFECTIVE_AMOUNTS_OFFSET = 14508;
const FX_ROUTE_COUNT = 100;
const TELEMETRY_HARMONY_NOTE_POOL_OFFSET = 14428;
const TELEMETRY_SYNTH_ARP_CURRENT_MIDIS_OFFSET = 14192;
const TELEMETRY_GROOVE_OFFSET = 14256;
const TELEMETRY_SCENE_OFFSET = 14272;
const TELEMETRY_ROUTING_MUTE_GROUP_OFFSET = 14280;
const TELEMETRY_AUTO_CYCLE_OFFSET = 14316;
const TELEMETRY_JOURNEY_SCHEDULE_OFFSET = 14352;
const SNAPSHOT_SCHEMA_HASH_OFFSET = 4;
const SNAPSHOT_BYTES = 170052; // ProductAbiLayoutTests / coreProductSnapshotEncoder
const MAX_PENDING_RENDER_MESSAGES = 64;
const ORDERED_RENDER_MESSAGES = new Set([
  'delay-studio',
  'event', 'events', 'recorded-capture-control', 'sequencer-variation-bank-set',
  'select-sequencer-variation', 'reset', 'reset-parity-fx',
]);
const EXPECTED_PRODUCT_ABI_VERSION = 9;
const EXPECTED_PRODUCT_SCHEMA_HASH = 0x0a4cfc10;
const PRODUCT_ERROR_ASSET_IN_USE = -16;
const SEQUENCER_UI_STATE_LANES = 16;
const SEQUENCER_UI_STATE_STEPS = 64;
const SEQUENCER_UI_LANE_BYTES = 3300;
const SEQUENCER_UI_STATE_BYTES = 106020;
const SEQUENCER_UI_SYNTH_LANES_OFFSET = 36;
const SEQUENCER_UI_DRUM_LANES_OFFSET =
  SEQUENCER_UI_SYNTH_LANES_OFFSET + SEQUENCER_UI_STATE_LANES * SEQUENCER_UI_LANE_BYTES;
const SEQUENCER_UI_SYNTH_CHANGES_OFFSET =
  SEQUENCER_UI_DRUM_LANES_OFFSET + SEQUENCER_UI_STATE_LANES * SEQUENCER_UI_LANE_BYTES;
const SEQUENCER_UI_DRUM_CHANGES_OFFSET =
  SEQUENCER_UI_SYNTH_CHANGES_OFFSET + SEQUENCER_UI_STATE_LANES * 12;
const SEQUENCER_UI_CHANGE_DICE = 3;
const SEQUENCER_UI_CHANGE_RESET_HOME = 4;
const SEQUENCER_UI_CHANGE_EVOLUTION = 5;
const SEQUENCER_UI_CHANGE_PERFORMANCE = 6;
const PRODUCT_EVENT_IDS = Object.freeze({
  SetParam: 1,
  SetTransport: 2,
  SetHarmonyTiming: 78,
  HarmonyLiveChordGesture: 77,
  SwapSynthParts: 79,
  SetHarmonyKeyMotion: 80,
  SetDrumKitSteps: 81,
  SetGrooveProgram: 82,
  GrooveControl: 83,
  Start: 3,
  Stop: 4,
  ResetTransport: 5,
  SetSequencerStep: 7,
  SetSequencerLane: 8,
  SetSourceEnabled: 11,
  SetSourcePreset: 12,
  SetJourneyState: 13,
  ManualNoteOn: 14,
  ManualNoteOff: 15,
  MidiEvent: 16,
  TriggerDrumVoice: 17,
  StartJourneyMorphClock: 21,
  StopJourneyMorphClock: 22,
  SetHarmonyRoot: 23,
  SetScale: 24,
  SetSeed: 25,
  ResetRng: 26,
  SetModulationRange: 27,
  ResetSequencerLaneHome: 28,
  DiceSequencerLane: 29,
  SetSourceOverride: 30,
  AnchorWalkerPerformance: 46,
  GeneratedSequencerCapture: 47,
  SetSynthArpConfig: 48,
  SetSynthArpStep: 49,
  CommitSynthArpPattern: 50,
  SetAutoStop: 51,
  BeginSceneProgram: 55,
  SetSceneEntry: 56,
  SetSceneProgression: 84,
  SetSceneCommandHeader: 57,
  SetSceneCommandValues: 58,
  CommitSceneProgram: 59,
  SetScenePosition: 60,
  BeginRoutingMuteGroups: 61,
  SetRoutingMuteGroupSlot: 62,
  CommitRoutingMuteGroups: 63,
  RecallRoutingMuteGroup: 64,
  SetRoutingMuteGroupsEnabled: 65,
  ConfigureGlobalAutoCycle: 66,
  BeginJourneySchedule: 67,
  SetJourneyScheduleEntryHold: 68,
  SetJourneyScheduleEntryMorph: 69,
  BeginJourneyTransitionProgram: 70,
  SetJourneyTransitionEntry: 71,
  SetJourneyTransitionCommandHeader: 72,
  SetJourneyTransitionCommandValues: 73,
  CommitJourneyTransitionProgram: 74,
  CommitJourneySchedule: 75,
  SetJourneyScheduleEnabled: 76,
});
const PRODUCT_EVENT_ID_SET = new Set(Object.values(PRODUCT_EVENT_IDS));
const PRODUCT_EVENT_MAX_ID = Math.max(...PRODUCT_EVENT_ID_SET);
const PRODUCT_SOURCE_IDS = new Set([1, 2, 3, 4, 5, 6, 7, 8]);
const PRODUCT_MAX_SOURCE_ID = Math.max(...PRODUCT_SOURCE_IDS);
const PRODUCT_SEQUENCER_IDS = new Set([1, 2]);
const PRODUCT_DRUM_VOICE_COUNT = 7;
const PRODUCT_GRAPH_TAP_COUNT = 116;
const DAW_OUTPUT_MAX_CHANNELS = 32;
const PERF_HISTOGRAM_BINS_PER_QUANTUM = 32;
const PERF_HISTOGRAM_BIN_COUNT = 128;
const STEM_PEAK_COUNT = 9;
const EARTH_TEXTURE_CAPACITY = 4;
const MODULATION_DEBUG_CAPACITY = 96;
const TELEMETRY_EARTH_OFFSET = 1360;
const TELEMETRY_MODULATION_DEBUG_COUNT_OFFSET = 1648;
const TELEMETRY_MODULATION_DEBUG_OFFSET = 1652;
const TELEMETRY_MODULATION_DEBUG_LAST_TRIGGER_FRAME_OFFSET = 7032;
const STEM_PEAK_PROBE_INTERVAL_BLOCKS = 64;
const GRAPH_TAP_IDLE_DISABLE_SECONDS = 0.05;
const ASSET_RELEASE_RETRY_SECONDS = 0.05;
const GRANULAR_WAVEFORM_BINS = 512;
const GRANULAR_WAVEFORM_BYTES = GRANULAR_WAVEFORM_BINS * Float32Array.BYTES_PER_ELEMENT;
const GRANULAR_WAVEFORM_SKIP = 15;
const GRANULAR_VISUAL_EVENT_CAPACITY = 32;
const GRANULAR_VISUAL_EVENT_BYTES = 32;
const TELEMETRY_GRANULAR_VISUAL_EVENT_COUNT_OFFSET = 7800;
const TELEMETRY_GRANULAR_VISUAL_EVENTS_OFFSET = 7804;
const TELEMETRY_SYNTH_ORBIT_NOTE_COUNTS_OFFSET = 8828;
const TELEMETRY_SYNTH_ORBIT_BASE_ANGLES_OFFSET = 8892;
const TELEMETRY_SYNTH_ORBIT_NOTE_ANGLES_OFFSET = 8956;
const TELEMETRY_SYNTH_ORBIT_NOTE_FLASHES_OFFSET = 11004;
const TELEMETRY_SYNTH_ANCHOR_WALKER_FLAGS_OFFSET = 13052;
const TELEMETRY_SYNTH_ANCHOR_WALKER_CURSOR_DEGREES_OFFSET = 13116;
const TELEMETRY_SYNTH_ANCHOR_WALKER_LAST_GESTURE_DELTAS_OFFSET = 13180;
const TELEMETRY_SYNTH_ANCHOR_WALKER_BOUNDARY_EVENTS_OFFSET = 13244;
const TELEMETRY_SYNTH_ANCHOR_WALKER_OUTPUT_COUNTS_OFFSET = 13308;
const TELEMETRY_SYNTH_ANCHOR_WALKER_ANCHOR_MIDIS_OFFSET = 13372;
const TELEMETRY_SYNTH_ANCHOR_WALKER_CURSOR_MIDIS_OFFSET = 13436;
const TELEMETRY_SYNTH_ANCHOR_WALKER_PREVIOUS_CURSOR_MIDIS_OFFSET = 13500;
const TELEMETRY_SYNTH_ANCHOR_WALKER_OUTPUT_MIDIS_OFFSET = 13564;
const TELEMETRY_SYNTH_ANCHOR_WALKER_OUTPUT_VELOCITIES_OFFSET = 13820;
const ORBIT_VISUAL_LANES = 16;
const ORBIT_VISUAL_NOTES = 32;
const ANCHOR_WALKER_VISUAL_LANES = 16;
const ANCHOR_WALKER_VISUAL_OUTPUTS = 4;
const ANCHOR_WALKER_VISUAL_FLAG_ENABLED = 1 << 0;
const ANCHOR_WALKER_VISUAL_FLAG_GESTURE_HELD = 1 << 1;
const ANCHOR_WALKER_VISUAL_FLAG_CURSOR_VALID = 1 << 2;
const ANCHOR_WALKER_VISUAL_FLAG_ANCHOR_VALID = 1 << 3;
const ANCHOR_WALKER_VISUAL_FLAG_WALKING = 1 << 4;
const STEP_TOGGLE_CLEAR_LANE = 2;
const STEP_PATTERN_MASK = 1 << 29;
const STEP_FIELD_MASK = 15 << 8;
const STEP_FIELD_SUBLANE_CONFIG = 9 << 8;

class KesshoCoreProductProcessor extends AudioWorkletProcessor {
  constructor(options = {}) {
    super();
    this.ready = false;
    this.engine = 0;
    this.exports = null;
    this.api = null;
    this.leftPtr = 0;
    this.rightPtr = 0;
    this.leftOutputView = null;
    this.rightOutputView = null;
    this.eventPtr = 0;
    this.captureClockPtr = 0;
    this.sequencerVariationBankPtr = 0;
    this.sequencerVariationRuntimePtr = 0;
    this.lastSynthVariationIndices = null;
    this.snapshotPtr = 0;
    this.creativeFxPtr = 0;
    this.creativeFxFlags = options.processorOptions?.creativeFxFlags ?? 0;
    this.telemetryPtr = 0;
    this.interactionSignalsPtr = 0;
    this.interactionEventsPtr = 0;
    this.interactionEventOverflowPtr = 0;
    this.interactionSignals = {
      version: 0,
      revision: 0,
      demandMask: 0,
      sourceMask: 0,
      validSourceMask: 0,
      sampleFrame: 0,
      envelope: new Float32Array(INTERACTION_SIGNAL_SOURCE_COUNT),
      peak: new Float32Array(INTERACTION_SIGNAL_SOURCE_COUNT),
      rms: new Float32Array(INTERACTION_SIGNAL_SOURCE_COUNT),
      onsetStrength: new Float32Array(INTERACTION_SIGNAL_SOURCE_COUNT),
    };
    this.generatedCaptureEventsPtr = 0;
    this.generatedCaptureOverflowPtr = 0;
    this.pendingSequencerVariationReceipts = [];
    this.sequencerVariationNativeRevisions = new Map();
    this.recordedCapture = null;
    this.captureClock = null;
    this.captureClockSegments = [];
    this.captureClockBuffer = { sample: 0, beat: 0, bpm: 0, contextTime: null };
    this.captureClockStatus = { currentSample: 0, currentBeat: 0, currentBpm: 0 };
    this.granularWaveformPtr = 0;
    this.granularWaveformReportCounter = 0;
    this.sequencerUiStatePtr = 0;
    this.lastSequencerUiStateRevision = 0;
    this.lastSequencerUiState = null;
    this.pendingRenderMessages = [];
    this.pendingRenderEventCount = 0;
    this.pendingRenderBoundaryCount = 0;
    this.pendingSnapshotAck = null;
    this.renderedFrameCount = 0;
    this.captureHeartbeatIntervalFrames = Math.max(
      1,
      Math.round(sampleRate / RECORDED_CAPTURE_HEARTBEAT_HZ),
    );
    this.assetAllocations = new Map();
    this.pendingAssetCopies = new Map();
    this.pendingAssetCopyBytes = 0;
    this.assetRenderActive = false;
    this.pendingAssetReleases = new Set();
    this.assetDecodedBytes = 0;
    this.assetAllocationBytes = 0;
    this.frames = 128;
    this.assetReleaseRetryCountdownBlocks = 0;
    this.assetReleaseRetryIntervalBlocks = Math.max(
      1,
      Math.ceil((sampleRate * ASSET_RELEASE_RETRY_SECONDS) / this.frames),
    );
    this.lastOutputPeak = 0;
    this.outputPeakWindow = 0;
    this.lastStemPeaks = new Array(STEM_PEAK_COUNT).fill(0);
    this.stemPeakWindow = new Array(STEM_PEAK_COUNT).fill(0);
    this.stemPeakProbeCountdown = 0;
    this.lastGraphTapPeaks = new Array(PRODUCT_GRAPH_TAP_COUNT).fill(0);
    this.graphTapCaptures = new Map();
    this.hostMeterDemand = false;
    this.coreMeterDemand = null;
    this.hostStemDemand = false;
    this.coreStemsEnabled = null;
    this.hostInteractionDemandMask = 0;
    this.nextPatternAttackDrainFrame = 0;
    this.hostInteractionSourceMask = 0;
    this.coreInteractionDemandMask = null;
    this.coreInteractionSourceMask = null;
    this.graphCaptureAllowed = options.processorOptions?.graphCaptureAllowed === true;
    this.coreGraphTapsEnabled = null;
    this.graphTapDisableCountdownBlocks = 0;
    this.dawOutputRouting = { enabled: false, channelCount: 2, routes: [] };
    this.dawOutputClearMarks = new Uint8Array(DAW_OUTPUT_MAX_CHANNELS);
    this.dawOutputClearToken = 1;
    this.perfEnabled = false;
    this.perfRequested = false;
    this.visualTelemetryAfterRenderRequested = false;
    this.hostHidden = false;
    this.perfTotalMs = 0;
    this.perfCount = 0;
    this.perfPeakMs = 0;
    this.perfMissedQuantumCount = 0;
    this.perfHistogram = new Uint32Array(PERF_HISTOGRAM_BIN_COUNT);
    this.lastRenderCpuPercent = 0;
    this.lastRenderCpuPeakPercent = 0;
    this.lastRenderP95Ms = 0;
    this.lastRenderP99Ms = 0;
    this.lastMissedQuantumCount = 0;
    this.port.onmessage = (event) => this.handleMessage(event.data);
    this.load(options.processorOptions?.wasmBinary, options.processorOptions?.wasmUrl || 'kessho_core.wasm');
  }

  normalizeWasmBinary(wasmBinary) {
    if (wasmBinary instanceof ArrayBuffer) return wasmBinary;
    if (ArrayBuffer.isView(wasmBinary)) {
      return wasmBinary.buffer.slice(wasmBinary.byteOffset, wasmBinary.byteOffset + wasmBinary.byteLength);
    }
    return null;
  }

  async fetchWasmBinary(wasmUrl) {
    const response = await fetch(wasmUrl);
    if (!response.ok) {
      throw new Error(`Kessho Product Core WASM fetch failed: ${response.status}`);
    }
    return response.arrayBuffer();
  }

  resolve(name) {
    const direct = this.exports[name];
    const underscored = this.exports[`_${name}`];
    const fn = direct || underscored;
    if (typeof fn !== 'function') {
      throw new Error(`Missing Kessho Product Core WASM export: ${name}`);
    }
    return fn;
  }

  resolveOptional(name) {
    const direct = this.exports[name];
    const underscored = this.exports[`_${name}`];
    const fn = direct || underscored;
    return typeof fn === 'function' ? fn : null;
  }

  formatSchemaHash(schemaHash) {
    return `0x${(schemaHash >>> 0).toString(16).padStart(8, '0')}`;
  }

  assertSchemaHash(label, schemaHash) {
    if ((schemaHash >>> 0) !== EXPECTED_PRODUCT_SCHEMA_HASH) {
      throw new Error(
        `Kessho Product Core ${label} schema hash mismatch: expected ` +
          `${this.formatSchemaHash(EXPECTED_PRODUCT_SCHEMA_HASH)}, got ${this.formatSchemaHash(schemaHash)}`,
      );
    }
  }

  validateSnapshotBytes(bytes) {
    if (bytes.byteLength < SNAPSHOT_SCHEMA_HASH_OFFSET + 4) {
      throw new Error(`Kessho Product Core snapshot too small: ${bytes.byteLength} bytes`);
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.assertSchemaHash('snapshot', view.getUint32(SNAPSHOT_SCHEMA_HASH_OFFSET, true));
    if (bytes.byteLength !== SNAPSHOT_BYTES) throw new Error(`Invalid Product snapshot size: ${bytes.byteLength}`);
  }

  refreshViews() {
    this.heapF32 = new Float32Array(this.exports.memory.buffer);
    this.heapU8 = new Uint8Array(this.exports.memory.buffer);
    this.view = new DataView(this.exports.memory.buffer);
    if (this.leftPtr && this.rightPtr) {
      const leftIndex = this.leftPtr >> 2;
      const rightIndex = this.rightPtr >> 2;
      this.leftOutputView = this.heapF32.subarray(leftIndex, leftIndex + this.frames);
      this.rightOutputView = this.heapF32.subarray(rightIndex, rightIndex + this.frames);
    }
  }

  async load(wasmBinary, wasmUrl) {
    try {
      const bytes = this.normalizeWasmBinary(wasmBinary) || await this.fetchWasmBinary(wasmUrl);
      const { instance } = await WebAssembly.instantiate(bytes, {
        env: {
          emscripten_notify_memory_growth: () => this.refreshViews(),
          abort: () => {},
        },
        wasi_snapshot_preview1: {
          fd_write: () => 0,
          fd_seek: () => 0,
          fd_close: () => 0,
          proc_exit: () => {},
          environ_get: () => 0,
          environ_sizes_get: () => 0,
          clock_time_get: () => 0,
        },
      });
      this.exports = instance.exports;
      this.refreshViews();
      this.api = {
        malloc: this.resolve('malloc'),
        free: this.resolve('free'),
        getAbiVersion: this.resolve('kessho_product_get_abi_version'),
        create: this.resolve('kessho_product_create'),
        reset: this.resolve('kessho_product_reset'),
        resetParityFx: this.resolve('kessho_product_reset_parity_fx'),
        render: this.resolve('kessho_product_render'),
        getStem: this.resolve('kessho_product_get_stem'),
        getGraphTap: this.resolve('kessho_product_get_graph_tap'),
        setGraphTapsEnabled: this.resolve('kessho_product_set_graph_taps_enabled'),
        setStemsEnabled: this.resolve('kessho_product_set_stems_enabled'),
        setInteractionDemand: this.resolveOptional('kessho_product_set_interaction_demand'),
        copyInteractionSignals: this.resolveOptional('kessho_product_copy_interaction_signals'),
        drainInteractionEvents: this.resolveOptional('kessho_product_drain_interaction_events'),
        loadSnapshot: this.resolve('kessho_product_load_snapshot_v2'),
        setDelayStudio: this.resolveOptional('kessho_product_set_delay_studio_v1'),
        creativeVersion: this.resolveOptional('kessho_product_get_creative_fx_version'),
        loadCreativeSnapshot: this.resolveOptional('kessho_product_load_snapshot_with_creative_fx_v1'),
        setCreativeFx: this.resolveOptional('kessho_product_set_creative_fx_v1'),
        enqueueEvent: this.resolve('kessho_product_enqueue_event'),
        enqueueEvents: this.resolve('kessho_product_enqueue_events'),
        copyTelemetry: this.resolve('kessho_product_copy_telemetry'),
        refreshTelemetry: this.resolve('kessho_product_refresh_telemetry'),
        copyCaptureClock: this.resolve('kessho_product_copy_capture_clock'),
        setSequencerVariationBank: this.resolve('kessho_product_set_sequencer_variation_bank'),
        selectSequencerVariation: this.resolve('kessho_product_select_sequencer_variation'),
        copySequencerVariationRuntime: this.resolve('kessho_product_copy_sequencer_variation_runtime'),
        synthVariationIndices: this.resolve('kessho_product_synth_variation_indices'),
        setMeterDemand: this.resolve('kessho_product_set_meter_demand'),
        drainGeneratedSequencerCaptureEvents: this.resolve('kessho_product_drain_generated_sequencer_capture_events'),
        copyGranularWaveform: this.resolve('kessho_product_copy_granular_waveform'),
        copySequencerUiState: this.resolve('kessho_product_copy_sequencer_ui_state'),
        registerAsset: this.resolve('kessho_product_register_asset_buffer'),
        unregisterAsset: this.resolve('kessho_product_unregister_asset_buffer'),
      };
      const abiVersion = this.api.getAbiVersion();
      if (abiVersion !== EXPECTED_PRODUCT_ABI_VERSION) {
        throw new Error(
          `Kessho Product Core WASM ABI version mismatch: expected ${EXPECTED_PRODUCT_ABI_VERSION}, got ${abiVersion}`,
        );
      }
      if (![0, 0x10000, 0x20000, 0x30000].includes(this.creativeFxFlags)) {
        throw new Error('Invalid prepared Creative FX renderer flags');
      }
      if (this.creativeFxFlags !== 0 && (![1, 2, 3, 4, 5].includes(this.api.creativeVersion?.()) ||
          !this.api.loadCreativeSnapshot || !this.api.setCreativeFx)) {
        throw new Error('Prepared Creative FX requires compatible version-one WASM exports');
      }
      const bytesPerFrame = this.frames * Float32Array.BYTES_PER_ELEMENT;
      this.leftPtr = this.api.malloc(bytesPerFrame);
      this.rightPtr = this.api.malloc(bytesPerFrame);
      this.eventPtr = this.api.malloc(EVENT_BYTES * MAX_CONTROL_EVENTS);
      this.delayStudioPtr = this.api.setDelayStudio ? this.api.malloc(80 * 4) : 0;
      this.snapshotPtr = this.api.malloc(SNAPSHOT_BYTES);
      if (this.creativeFxFlags !== 0) { this.creativeFxCapability = this.api.creativeVersion(); this.creativeFxPtr = this.api.malloc(this.creativeFxCapability >= 5 ? 484 : this.creativeFxCapability >= 3 ? 464 : this.creativeFxCapability >= 2 ? 460 : 332); }
      this.captureClockPtr = this.api.malloc(CAPTURE_CLOCK_BYTES);
      this.sequencerVariationBankPtr = this.api.malloc(SEQUENCER_VARIATION_BANK_BYTES);
      this.sequencerVariationRuntimePtr = this.api.malloc(SEQUENCER_VARIATION_RUNTIME_BYTES);
      this.telemetryPtr = this.api.malloc(TELEMETRY_BYTES);
      this.interactionSignalsPtr = this.api.malloc(INTERACTION_SIGNAL_SNAPSHOT_BYTES);
      this.interactionEventsPtr = this.api.malloc(INTERACTION_EVENT_BYTES * INTERACTION_EVENT_CAPACITY);
      this.interactionEventOverflowPtr = this.api.malloc(4);
      this.generatedCaptureEventsPtr = this.api.malloc(GENERATED_CAPTURE_EVENT_BYTES * GENERATED_CAPTURE_EVENT_CAPACITY);
      this.generatedCaptureOverflowPtr = this.api.malloc(4);
      this.granularWaveformPtr = this.api.malloc(GRANULAR_WAVEFORM_BYTES);
      this.sequencerUiStatePtr = this.api.malloc(SEQUENCER_UI_STATE_BYTES);
      this.engine = this.api.create(sampleRate, this.frames, this.creativeFxFlags);
      this.refreshViews();
      if (
        !this.engine ||
        !this.leftPtr ||
        !this.rightPtr ||
        !this.eventPtr ||
        !this.snapshotPtr ||
        (this.creativeFxFlags !== 0 && !this.creativeFxPtr) ||
        !this.captureClockPtr ||
        !this.sequencerVariationBankPtr ||
        !this.sequencerVariationRuntimePtr ||
        !this.telemetryPtr ||
        !this.interactionSignalsPtr ||
        !this.interactionEventsPtr ||
        !this.interactionEventOverflowPtr ||
        !this.generatedCaptureEventsPtr ||
        !this.generatedCaptureOverflowPtr ||
        !this.granularWaveformPtr ||
        !this.sequencerUiStatePtr
      ) {
        throw new Error('Failed to allocate Kessho Product Core worklet state');
      }
      if (this.api.copyTelemetry(this.engine, this.telemetryPtr) !== 1) {
        throw new Error('Kessho Product Core WASM telemetry schema probe failed');
      }
      this.assertSchemaHash('WASM telemetry', this.view.getUint32(this.telemetryPtr, true));
      this.setCoreGraphTapsEnabled(false);
      this.setCoreStemsEnabled(false);
      this.syncInteractionDemand();
      this.ready = true;
      this.port.postMessage({ type: 'ready' });
    } catch (error) {
      this.port.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  }

  readCaptureClock() {
    if (!this.captureClockPtr || this.api.copyCaptureClock(this.engine, this.captureClockPtr) !== 1) {
      throw new Error('Kessho Product Core capture clock copy failed');
    }
    const ptr = this.captureClockPtr;
    const schemaVersion = this.view.getUint32(ptr + CAPTURE_CLOCK_SCHEMA_VERSION_OFFSET, true);
    const reserved = this.view.getUint32(ptr + CAPTURE_CLOCK_RESERVED_OFFSET, true);
    if (schemaVersion !== CAPTURE_CLOCK_SCHEMA_VERSION || reserved !== 0) {
      throw new Error(
        `Kessho Product Core capture clock schema mismatch: expected ${CAPTURE_CLOCK_SCHEMA_VERSION}, got ${schemaVersion}`,
      );
    }
    const currentBeat = this.view.getFloat64(ptr + CAPTURE_CLOCK_BEAT_OFFSET, true);
    const currentBpm = this.view.getFloat64(ptr + CAPTURE_CLOCK_BPM_OFFSET, true);
    if (!Number.isFinite(currentBeat) || !Number.isFinite(currentBpm) || currentBpm <= 0) {
      throw new Error('Kessho Product Core capture clock contains an invalid BPM or beat');
    }
    const status = this.captureClockStatus;
    status.currentSample = this.readUint64Number(ptr + CAPTURE_CLOCK_SAMPLE_OFFSET);
    status.currentBeat = currentBeat;
    status.currentBpm = currentBpm;
    return status;
  }

  normalizeSequencerVariationLane(value) {
    const lane = Number(value);
    if (!Number.isInteger(lane) || lane < 0 || lane >= SYNTH_EUCLIDEAN_LANE_COUNT) {
      throw new Error(`Invalid synth variation lane: ${String(value)}`);
    }
    return lane;
  }

  readSequencerVariationRuntime(laneIndex, sequencerId = 1) {
    if (!this.sequencerVariationRuntimePtr ||
        this.api.copySequencerVariationRuntime(this.engine, sequencerId, laneIndex, this.sequencerVariationRuntimePtr) !== 1) {
      return null;
    }
    const ptr = this.sequencerVariationRuntimePtr;
    return {
      activeVariation: this.view.getUint32(ptr + 4, true),
      chainPosition: this.view.getUint32(ptr + 8, true),
      activeStep: this.view.getUint32(ptr + 12, true),
      revision: this.readUint64Number(ptr + 16),
      nextBoundaryFrame: this.readUint64Number(ptr + 24),
    };
  }

  postSequencerVariationReceipt(pending, accepted, error, result = 1, runtime = null) {
    this.port.postMessage({
      type: 'sequencer-variation-receipt',
      requestId: pending.requestId,
      laneIndex: pending.laneIndex,
      accepted,
      result,
      revision: pending.expectedRevision,
      activeRevision: runtime?.revision ?? 0,
      ...(error ? { error } : {}),
    });
  }

  applySequencerVariationBank(message) {
    const laneIndex = this.normalizeSequencerVariationLane(message.laneIndex);
    const bytes = message.payload instanceof ArrayBuffer
      ? new Uint8Array(message.payload)
      : ArrayBuffer.isView(message.payload)
        ? new Uint8Array(message.payload.buffer, message.payload.byteOffset, message.payload.byteLength)
        : null;
    if (!bytes || bytes.byteLength !== SEQUENCER_VARIATION_BANK_BYTES) {
      throw new Error(`Synth variation bank payload must be ${SEQUENCER_VARIATION_BANK_BYTES} bytes`);
    }
    const payloadView = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (payloadView.getUint32(0, true) !== SEQUENCER_VARIATION_SCHEMA_VERSION) {
      throw new Error('Unsupported synth variation bank schema');
    }
    const sequencerId = message.sequencerId === 2 ? 2 : 1;
    const slot = (sequencerId - 1) * 8 + laneIndex;
    const runtime = this.readSequencerVariationRuntime(laneIndex, sequencerId);
    const expectedRevision = Math.max(
      runtime?.revision ?? 0,
      this.sequencerVariationNativeRevisions.get(slot) ?? 0,
    ) + 1;
    this.heapU8.set(bytes, this.sequencerVariationBankPtr);
    // The native setter assigns the transaction revision at the audio boundary;
    // carrying the expected value in the payload also makes diagnostics useful.
    this.view.setBigUint64(this.sequencerVariationBankPtr + 32, BigInt(expectedRevision), true);
    const result = this.api.setSequencerVariationBank(
      this.engine,
      sequencerId,
      laneIndex,
      this.sequencerVariationBankPtr,
    );
    const pending = { requestId: message.requestId, laneIndex, sequencerId, expectedRevision };
    if (result !== 1) {
      this.postSequencerVariationReceipt(
        pending,
        false,
        `Synth variation bank apply failed: ${result}`,
        result,
        this.readSequencerVariationRuntime(laneIndex, sequencerId),
      );
      return;
    }
    this.sequencerVariationNativeRevisions.set(slot, expectedRevision);
    this.pendingSequencerVariationReceipts.push(pending);
  }

  pollSequencerVariationReceipts() {
    if (this.pendingSequencerVariationReceipts.length === 0) return;
    const remaining = [];
    for (const pending of this.pendingSequencerVariationReceipts) {
      const runtime = this.readSequencerVariationRuntime(pending.laneIndex, pending.sequencerId);
      if (!runtime) {
        remaining.push(pending);
        continue;
      }
      if (runtime.revision > pending.expectedRevision) {
        this.postSequencerVariationReceipt(
          pending,
          false,
          `Synth variation bank was superseded by native revision ${runtime.revision}`,
          -1,
          runtime,
        );
        continue;
      }
      if (runtime.revision === pending.expectedRevision) {
        this.postSequencerVariationReceipt(pending, true, null, 1, runtime);
        continue;
      }
      remaining.push(pending);
    }
    this.pendingSequencerVariationReceipts = remaining;
  }

  postSequencerVariationRuntime() {
    const indices = this.api.synthVariationIndices(this.engine);
    if (indices === this.lastSynthVariationIndices) return;
    this.lastSynthVariationIndices = indices;
    const activeSynthSequenceVariationIndices = [];
    for (let laneIndex = 0; laneIndex < SYNTH_EUCLIDEAN_LANE_COUNT; laneIndex += 1) {
      activeSynthSequenceVariationIndices.push((indices >>> (2 * laneIndex)) & 3);
    }
    this.port.postMessage({ type: 'sequencer-variation-runtime', activeSynthSequenceVariationIndices });
  }

  rejectPendingSequencerVariationReceipts(error) {
    for (const pending of this.pendingSequencerVariationReceipts) {
      this.postSequencerVariationReceipt(
        pending,
        false,
        error,
        0,
        this.readSequencerVariationRuntime(pending.laneIndex, pending.sequencerId),
      );
    }
    this.pendingSequencerVariationReceipts = [];
  }

  handleMessage(message, fromRenderQueue = false) {
    if (!message) return;
    if (message.type === 'enablePerf') {
      this.perfRequested = Boolean(message.enabled);
      this.setPerfEnabled(this.perfRequested && !this.hostHidden);
      return;
    }
    if (message.type === 'host-visibility') {
      const wasHidden = this.hostHidden;
      this.hostHidden = Boolean(message.hidden);
      this.setPerfEnabled(this.perfRequested && !this.hostHidden);
      if (wasHidden && !this.hostHidden && this.recordedCapture) {
        this.recordedCapture.forceHeartbeat = true;
      }
      if (this.ready) {
        this.syncMeterDemand();
        this.syncStemDemand();
        this.syncInteractionDemand();
      }
      return;
    }
    if (message.type === 'asset-render-state') {
      this.assetRenderActive = message.active === true;
      if (this.ready && !this.assetRenderActive) this.copyPendingAssets(Infinity);
      return;
    }
    if (!this.ready) return;
    // Once a snapshot is pending, commands that change render state must
    // follow it in FIFO order. Asset delivery and telemetry never wait on it.
    if (!fromRenderQueue && (message.type === 'snapshot' || ORDERED_RENDER_MESSAGES.has(message.type))) {
      const cost = this.renderMessageEventCount(message);
      if ((cost > 0 && (cost > MAX_CONTROL_EVENTS || this.pendingRenderEventCount + cost > 2 * MAX_CONTROL_EVENTS)) ||
          (cost === 0 && this.pendingRenderBoundaryCount >= MAX_PENDING_RENDER_MESSAGES)) {
        const error = 'Product render message queue is full';
        if (message.type === 'snapshot') this.rejectSnapshot(message, error);
        else this.port.postMessage({ type: 'error', message: error });
        return;
      }
      // Asset copies are admission/lifetime work, not render-state commands.
      // An accepted reset cancels already-pending copies now; a later copy
      // must not be cancelled by that reset's future render boundary.
      if (message.type === 'reset') {
        for (const assetId of this.pendingAssetCopies.keys()) this.cancelAssetCopy(assetId);
      }
      this.pendingRenderMessages.push(message);
      if (cost > 0) this.pendingRenderEventCount += cost;
      else this.pendingRenderBoundaryCount += 1;
      return;
    }
    try {
      if (message.type === 'delay-studio') {
        if (!this.delayStudioPtr || !this.api.setDelayStudio) throw new Error('Missing Delay Studio renderer');
        const begin = this.delayStudioPtr >>> 2;
        if (message.frame == null) this.heapF32.fill(0, begin, begin + 80);
        else if (message.frame instanceof Float32Array && message.frame.length === 80) this.heapF32.set(message.frame, begin);
        else throw new Error('Invalid delay control frame');
        if (this.api.setDelayStudio(this.engine, this.delayStudioPtr, 80) !== 1) throw new Error('Delay control frame rejected');
        return;
      }
      if (message.type === 'event') {
        this.enqueueEvent(message.event);
        return;
      }
      if (message.type === 'events') {
        this.enqueueEvents(message.events);
        return;
      }
      if (message.type === 'recorded-capture-control') {
        this.handleRecordedCaptureControl(message.request);
        return;
      }
      if (message.type === 'sequencer-variation-bank-set') {
        try {
          this.applySequencerVariationBank(message);
        } catch (error) {
          this.port.postMessage({
            type: 'sequencer-variation-receipt',
            requestId: message.requestId,
            laneIndex: Number.isInteger(message.laneIndex) ? message.laneIndex : 0,
            accepted: false,
            result: 0,
            revision: 0,
            activeRevision: 0,
            error: error instanceof Error ? error.message : String(error),
          });
        }
        return;
      }
      if (message.type === 'select-sequencer-variation') {
        const laneIndex = this.normalizeSequencerVariationLane(message.laneIndex);
        const variationIndex = Math.trunc(Number(message.variationIndex));
        if (!Number.isFinite(variationIndex) || variationIndex < 0 || variationIndex >= SEQUENCER_VARIATION_COUNT) {
          throw new Error(`Invalid synth variation index: ${String(message.variationIndex)}`);
        }
        const result = this.api.selectSequencerVariation(this.engine, 1, laneIndex, variationIndex);
        if (result !== 1) throw new Error(`Synth variation selection failed: ${result}`);
        return;
      }
      if (message.type === 'request-sequencer-variation-runtime') {
        this.postSequencerVariationRuntime();
        return;
      }
      if (message.type === 'cancel-asset-copies') {
        for (const assetId of this.pendingAssetCopies.keys()) this.cancelAssetCopy(assetId);
        return;
      }
      if (message.type === 'reset') {
        this.api.reset(this.engine);
        this.rejectPendingSequencerVariationReceipts('Synth variation bank reset before apply');
        this.sequencerVariationNativeRevisions.clear();
        this.coreInteractionDemandMask = null;
        this.coreInteractionSourceMask = null;
        this.syncInteractionDemand();
        return;
      }
      if (message.type === 'reset-parity-fx') {
        this.api.resetParityFx(this.engine);
        return;
      }
      if (message.type === 'register-asset') {
        try {
          this.registerAsset(message);
        } catch (error) {
          this.port.postMessage({
            type: 'asset-registration-failed',
            assetId: message.assetId,
            result: 0,
            message: error instanceof Error ? error.message : String(error),
          });
        }
        return;
      }
      if (message.type === 'unregister-asset') {
        this.requestAssetRelease(message.assetId);
        return;
      }
      if (message.type === 'request-telemetry') {
        this.postTelemetry();
        return;
      }
      if (message.type === 'request-visual-telemetry-after-render') {
        this.visualTelemetryAfterRenderRequested = true;
        return;
      }
      if (message.type === 'meter-demand') {
        this.hostMeterDemand = Boolean(message.enabled);
        this.syncMeterDemand();
        return;
      }
      if (message.type === 'stem-demand') {
        this.hostStemDemand = Boolean(message.enabled);
        this.syncStemDemand();
        return;
      }
      if (message.type === 'interaction-demand') {
        const rawDemand = message.demandMask ?? message.demand_mask ?? message.mask;
        const rawSourceMask = message.sourceMask ?? message.source_mask ?? message.sources;
        const demand = Number(rawDemand);
        const sourceMask = Number(rawSourceMask);
        this.hostInteractionDemandMask = Number.isFinite(demand)
          ? (Math.trunc(demand) >>> 0) & (INTERACTION_SIGNAL_DEMAND_ALL | PATTERN_ATTACK_DEMAND)
          : 0;
        this.hostInteractionSourceMask = Number.isFinite(sourceMask)
          ? (Math.trunc(sourceMask) >>> 0) & INTERACTION_SIGNAL_SOURCE_MASK_ALL
          : 0;
        this.syncInteractionDemand();
        return;
      }
      if (message.type === 'request-visual-telemetry') {
        this.postVisualTelemetry(Boolean(message.includeGranularWaveform));
        return;
      }
      if (message.type === 'daw-output-routing') {
        this.setDawOutputRouting(message.config);
        return;
      }
      if (message.type === 'graph-capture-start') {
        this.startGraphTapCapture(message);
        return;
      }
      if (message.type === 'graph-capture-flush') {
        this.flushGraphTapCapture(message.tapId, false);
        return;
      }
      if (message.type === 'graph-capture-stop') {
        this.flushGraphTapCapture(message.tapId, true);
        return;
      }
      throw new Error(`Unknown Kessho Product Core worklet message: ${String(message.type)}`);
    } catch (error) {
      this.port.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  }

  captureModeId(source) {
    return source === 'walker' ? 1
      : source === 'orbit' ? 2
        : source === 'randomChords' ? 3
          : source === 'randomNotes' ? 4
            : 0;
  }

  captureSourceName(mode) {
    return mode === 1 || mode === 'anchorWalker'
      ? 'walker'
      : mode === 2 || mode === 'orbit'
        ? 'orbit'
        : mode === 3 || mode === 'randomChords'
          ? 'randomChords'
          : mode === 4 || mode === 'randomNotes'
            ? 'randomNotes'
            : 'keyboard';
  }

  captureControlMode(request) {
    return this.captureModeId(request?.source);
  }

  /** Every non-keyboard source is tapped natively; keyboard timing is UI-owned. */
  captureUsesNativeTap(request) {
    return this.captureControlMode(request) !== 0;
  }

  /** Random lane modes (3, 4) report the lane they run on like any other mode. */
  captureEventLane(request) {
    return Math.max(0, Math.min(SEQUENCER_UI_STATE_LANES - 1, Math.trunc(Number(request.sourceLaneIndex) || 0)));
  }

  ensureCaptureOrigin(capture, beat) {
    if (capture.originBeat !== null) return;
    if (capture.policy !== 'fixed') {
      capture.originBeat = beat;
      return;
    }
    // Hold the bar in musical time. Its sample can change during count-in.
    const bar = capture.beatsPerBar;
    capture.originBeat = Math.ceil(beat / bar - 1e-9) * bar;
    capture.finishAtBoundary = true;
    capture.finishBoundaryBeat = capture.originBeat + capture.durationBeats;
  }

  failRecordedCapture(error) {
    const capture = this.recordedCapture;
    if (!capture) return;
    const message = error instanceof Error ? error.message : String(error);
    if (!capture.disableQueued && (this.captureUsesNativeTap(capture.request))) {
      capture.disableQueued = true;
      const mode = this.captureControlMode(capture.request);
      this.enqueueEvent({
        eventKind: PRODUCT_EVENT_IDS.GeneratedSequencerCapture,
        targetId: 1,
        index: this.captureEventLane(capture.request),
        paramId: Math.max(0, Math.min(SEQUENCER_UI_STATE_LANES - 1, Math.trunc(Number(capture.request.targetLaneIndex) || 0))),
        value: 0,
        value2: mode,
      });
    }
    this.postRecordedCaptureBatch([], 'error', null, message);
    this.recordedCapture = null;
    this.captureClock = null;
    this.captureClockSegments.length = 0;
  }

  captureManualEvent(_event) {
    // Keyboard timing belongs to the UI inputId session. Product's manual
    // note event is playback only, so retaining a second capture path would
    // duplicate keyboard notes and could mix unrelated sources into a
    // generated pass.
  }

  updateCaptureClock(frames = this.frames) {
    const capture = this.recordedCapture;
    if (!capture) return;
    let status;
    try {
      status = this.readCaptureClock();
    } catch (error) {
      this.failRecordedCapture(error);
      return;
    }
    const { currentSample: sample, currentBeat: beat, currentBpm: bpm } = status;
    const previous = this.captureClock;
    const tempoChange = previous && Math.abs(previous.bpm - bpm) > 1e-6;
    const elapsed = previous ? sample - previous.sample : 0;
    const beatDelta = previous ? beat - previous.beat : 0;
    const jump = previous && (elapsed < 0 ||
      Math.abs(beatDelta - elapsed * previous.bpm / (60 * sampleRate)) > 1e-9);
    // Retain clock changes, not a sliding array of identical-tempo blocks.
    if (!previous || tempoChange || jump) {
      let start = sample;
      if (tempoChange && elapsed > 0) {
        // A live edit can apply at the first sample of this block. Locate
        // the change from the beats covered at the two rates.
        const newFrames = (beatDelta * 60 * sampleRate - elapsed * previous.bpm) / (bpm - previous.bpm);
        start -= Math.max(0, Math.min(elapsed, Math.round(newFrames)));
      }
      const segments = this.captureClockSegments;
      if (previous && sample < previous.sample) segments.length = 0;
      segments.push({ sample: start, beat: beat - (sample - start) * bpm / (60 * sampleRate), bpm });
      if (segments.length > 16) segments.shift();
      capture.forceHeartbeat = true;
    }
    const clock = this.captureClockBuffer;
    clock.sample = sample;
    clock.beat = beat;
    clock.bpm = bpm;
    clock.contextTime = typeof currentTime === 'number' && Number.isFinite(currentTime)
      ? currentTime + Math.max(0, frames) / sampleRate : null;
    this.captureClock = clock;
    this.ensureCaptureOrigin(capture, beat);
  }

  finishCaptureAtAudioBoundary() {
    const capture = this.recordedCapture;
    // Fixed takes supply the boundary on arm. Rolling takes supply it on Finish.
    if (!capture || !capture.finishAtBoundary || capture.finishBoundaryBeat === null ||
        capture.originBeat === null || !this.captureClock ||
        this.captureClock.beat < capture.finishBoundaryBeat) return;
    const boundaryBeat = capture.finishBoundaryBeat;
    capture.phase = 'finishing';
    const samplesAtBoundary = this.captureClock.sample +
      (boundaryBeat - this.captureClock.beat) * 60 * sampleRate / this.captureClock.bpm;
    const cutoffSample = Number.isFinite(samplesAtBoundary)
      ? Math.max(0, Math.ceil(samplesAtBoundary) - 1)
      : this.captureClock.sample;
    capture.cutoffSample = capture.cutoffSample === null
      ? cutoffSample
      : Math.min(capture.cutoffSample, cutoffSample);
    capture.boundaryReached = true;
    if (capture.disableQueued) return;
    capture.disableQueued = true;
    if (this.captureUsesNativeTap(capture.request)) {
      const mode = this.captureControlMode(capture.request);
      this.enqueueEvent({
        eventKind: PRODUCT_EVENT_IDS.GeneratedSequencerCapture,
        targetId: 1,
        index: this.captureEventLane(capture.request),
        paramId: Math.max(0, Math.min(SEQUENCER_UI_STATE_LANES - 1, Math.trunc(Number(capture.request.targetLaneIndex) || 0))),
        value: 0,
        value2: mode,
      });
    }
  }

  captureClockAtSample(sample) {
    const capture = this.recordedCapture;
    const segments = this.captureClockSegments;
    let segment = segments[0] ?? this.captureClock;
    for (let index = segments.length - 1; index >= 0; index -= 1) {
      if (sample >= segments[index].sample) {
        segment = segments[index];
        break;
      }
    }
    if (!segment || !Number.isFinite(sample)) return { beat: capture?.originBeat ?? 0, bpm: segment?.bpm ?? 120 };
    return {
      beat: segment.beat + (sample - segment.sample) * segment.bpm / (60 * sampleRate),
      bpm: segment.bpm,
    };
  }

  captureEventToNote(event) {
    const capture = this.recordedCapture;
    const clock = this.captureClockAtSample(event.absoluteSample);
    const onset = clock.beat - capture.originBeat;
    if (capture.policy === 'fixed' && (onset < -1e-9 || onset >= capture.durationBeats - 1e-9)) return null;
    capture.lastEventId = capture.nextEventId++;
    return {
      sessionToken: capture.sessionToken,
      eventId: capture.lastEventId,
      source: this.captureSourceName(event.sourceMode),
      onsetBeats: Math.max(0, onset),
      durationBeats: Math.max(0.000001, event.gateSeconds * clock.bpm / 60),
      pitch: Math.max(0, Math.min(127, event.midiNote)),
      velocity: Math.max(0, Math.min(1, event.velocity)),
      ...(Number.isSafeInteger(event.attackId) && event.attackId > 0
        ? { chordGroupId: `generated-attack-${event.attackId}` }
        : {}),
      ...(event.targetSourceId > 0 ? { sourceId: event.targetSourceId } : {}),
    };
  }

  postRecordedCaptureBatch(events, phase, finalEventId = null, error) {
    const capture = this.recordedCapture;
    if (!capture) return;
    const clock = this.captureClock;
    this.port.postMessage({
      type: 'recorded-capture-batch',
      batch: {
        sessionToken: capture.sessionToken,
        originBeat: capture.originBeat ?? 0,
        clockBeat: clock?.beat ?? capture.originBeat ?? 0,
        events,
        phase,
        finalEventId,
        overflowCount: capture.overflowCount,
        ...(typeof clock?.contextTime === 'number' && Number.isFinite(clock.contextTime)
          ? { clockContextTime: clock.contextTime }
          : {}),
        ...(typeof clock?.bpm === 'number' && Number.isFinite(clock.bpm) && clock.bpm > 0
          ? { clockBpm: clock.bpm }
          : {}),
        ...(error ? { error } : {}),
      },
    });
  }

  drainRecordedCaptureEvents(renderedFrame) {
    const capture = this.recordedCapture;
    if (!capture) return;
    const generated = this.readGeneratedSequencerCaptureEvents(true);
    let notes = null;
    if (generated) {
      capture.overflowCount += generated.overflowCount;
      const events = generated.events;
      // This is the only drain during a take. Kit receipts never belong to
      // the Synth time window, even while counting in or closing the take.
      let groove = null;
      let count = 0;
      for (const event of events) {
        if (event.sourceMode === 'groove') (groove ??= []).push(event);
        else if (capture.cutoffSample === null || event.absoluteSample <= capture.cutoffSample) {
          events[count++] = event;
        }
      }
      if (groove) this.port.postMessage({ type: 'groove-capture', events: groove });
      events.length = count;
      if (count > 1) events.sort((a, b) => a.absoluteSample - b.absoluteSample || a.eventId - b.eventId);
      for (const event of events) {
        const note = this.captureEventToNote(event);
        if (note) (notes ??= []).push(note);
      }
    }
    const heartbeatDue = renderedFrame >= capture.nextHeartbeatFrame;
    if (heartbeatDue) capture.nextHeartbeatFrame = renderedFrame + this.captureHeartbeatIntervalFrames;
    const immediate = Boolean(notes) || generated?.overflowCount > 0 || capture.forceHeartbeat;
    if (capture.phase === 'finishing' && capture.boundaryReached && !notes) {
      this.postRecordedCaptureBatch([], 'ready', capture.lastEventId);
      this.recordedCapture = null;
      this.captureClockSegments.length = 0;
      return;
    }
    if (immediate || (heartbeatDue && !this.hostHidden)) {
      this.postRecordedCaptureBatch(notes ?? [], capture.phase, null);
      capture.forceHeartbeat = false;
    }
  }

  handleRecordedCaptureControl(request) {
    if (!request || typeof request !== 'object') throw new Error('Recorded capture request is missing');
    const action = request.action;
    if (action === 'start') {
      if (this.recordedCapture) throw new Error('A recorded capture session is already active');
      this.recordedCapture = {
        request,
        policy: request.policy === 'fixed' ? 'fixed' : 'rolling',
        durationBeats: Number(request.durationBeats),
        beatsPerBar: Number.isFinite(Number(request.beatsPerBar)) && Number(request.beatsPerBar) > 0
          ? Number(request.beatsPerBar)
          : 4,
        sessionToken: String(request.sessionToken || ''),
        phase: 'recording',
        originBeat: null,
        lastEventId: 0,
        nextEventId: 1,
        overflowCount: 0,
        nextHeartbeatFrame: this.renderedFrameCount,
        forceHeartbeat: true,
        boundaryReached: false,
        disableQueued: false,
        finishAtBoundary: false,
        finishBoundaryBeat: null,
        cutoffSample: null,
      };
      this.captureClockSegments.length = 0;
      this.captureClock = null;
      const mode = this.captureControlMode(request);
      if (this.captureUsesNativeTap(request)) {
        this.enqueueEvent({
          eventKind: PRODUCT_EVENT_IDS.GeneratedSequencerCapture,
          targetId: 1,
          index: this.captureEventLane(request),
          paramId: Math.max(0, Math.min(SEQUENCER_UI_STATE_LANES - 1, Math.trunc(Number(request.targetLaneIndex) || 0))),
          value: 1,
          value2: mode,
        });
      }
      return;
    }
    const capture = this.recordedCapture;
    if (!capture || capture.sessionToken !== String(request.sessionToken || '')) return;
    // A fixed take closes itself at origin + duration; the UI's finish request
    // only confirms what the audio clock already decided.
    if (capture.policy === 'fixed' && action === 'finish') return;
    if (action === 'finish' || action === 'stop' || action === 'cancel') {
      capture.phase = 'finishing';
      capture.forceHeartbeat = true;
      capture.finishAtBoundary = action === 'finish';
      if (capture.finishAtBoundary) {
        const durationBeats = Number(capture.request?.durationBeats);
        const nowBeat = this.captureClock?.beat ?? capture.originBeat ?? 0;
        const elapsed = Math.max(0, nowBeat - (capture.originBeat ?? nowBeat));
        const loopCount = Number.isFinite(durationBeats) && durationBeats > 0
          ? Math.max(1, Math.ceil(elapsed / durationBeats - 1e-9))
          : 1;
        capture.finishBoundaryBeat = (capture.originBeat ?? nowBeat) + loopCount * durationBeats;
      } else {
        capture.finishBoundaryBeat = null;
      }
      if (action !== 'finish' && capture.cutoffSample === null) {
        // A stop before the first audio callback closes an empty take.
        capture.cutoffSample = this.captureClock?.sample ?? -1;
        capture.boundaryReached = true;
      }
      if (!capture.disableQueued && (this.captureUsesNativeTap(capture.request))) {
        capture.disableQueued = true;
        const mode = this.captureControlMode(capture.request);
        this.enqueueEvent({
          eventKind: PRODUCT_EVENT_IDS.GeneratedSequencerCapture,
          targetId: 1,
          index: this.captureEventLane(capture.request),
          paramId: Math.max(0, Math.min(SEQUENCER_UI_STATE_LANES - 1, Math.trunc(Number(capture.request.targetLaneIndex) || 0))),
          value: 0,
          value2: mode,
        });
      } else {
        capture.disableQueued = true;
      }
      // Discard needs no final watermark. Disable and the next arm are
      // ordered in the same audio queue. Enabling resets the native ring.
      if (action === 'cancel') {
        this.recordedCapture = null;
        this.captureClock = null;
        this.captureClockSegments.length = 0;
      }
    }
  }

  nowMs() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return typeof Date !== 'undefined' && typeof Date.now === 'function'
      ? Date.now()
      : 0;
  }

  setPerfEnabled(enabled) {
    this.perfEnabled = enabled;
    this.resetPerfWindow();
    this.lastRenderCpuPercent = 0;
    this.lastRenderCpuPeakPercent = 0;
    this.lastRenderP95Ms = 0;
    this.lastRenderP99Ms = 0;
    this.lastMissedQuantumCount = 0;
  }

  resetPerfWindow() {
    this.perfTotalMs = 0;
    this.perfCount = 0;
    this.perfPeakMs = 0;
    this.perfMissedQuantumCount = 0;
    this.perfHistogram.fill(0);
  }

  recordPerfBlock(startMs, frames) {
    if (!this.perfEnabled || startMs <= 0) return;
    const elapsedMs = Math.max(0, this.nowMs() - startMs);
    const budgetMs = sampleRate > 0 ? (frames * 1000) / sampleRate : 0;
    this.perfTotalMs += elapsedMs;
    this.perfCount += 1;
    this.perfPeakMs = Math.max(this.perfPeakMs, elapsedMs);
    if (budgetMs > 0 && elapsedMs > budgetMs) {
      this.perfMissedQuantumCount += 1;
    }
    if (budgetMs > 0) {
      const bin = Math.min(
        PERF_HISTOGRAM_BIN_COUNT - 1,
        Math.floor((elapsedMs / budgetMs) * PERF_HISTOGRAM_BINS_PER_QUANTUM),
      );
      this.perfHistogram[bin] += 1;
    }
  }

  perfPercentile(percentileValue, budgetMs) {
    if (this.perfCount === 0 || budgetMs <= 0) return 0;
    const target = Math.ceil(this.perfCount * percentileValue);
    let observed = 0;
    for (let bin = 0; bin < PERF_HISTOGRAM_BIN_COUNT; bin += 1) {
      observed += this.perfHistogram[bin];
      if (observed >= target) {
        return bin === PERF_HISTOGRAM_BIN_COUNT - 1
          ? this.perfPeakMs
          : ((bin + 1) / PERF_HISTOGRAM_BINS_PER_QUANTUM) * budgetMs;
      }
    }
    return this.perfPeakMs;
  }

  flushPerfWindow() {
    if (!this.perfEnabled || this.perfCount === 0) return;
    const budgetMs = sampleRate > 0 ? (this.frames * 1000) / sampleRate : 0;
    const averageMs = this.perfTotalMs / this.perfCount;
    this.lastRenderCpuPercent = budgetMs > 0 ? (averageMs / budgetMs) * 100 : 0;
    this.lastRenderCpuPeakPercent = budgetMs > 0 ? (this.perfPeakMs / budgetMs) * 100 : 0;
    this.lastRenderP95Ms = this.perfPercentile(0.95, budgetMs);
    this.lastRenderP99Ms = this.perfPercentile(0.99, budgetMs);
    this.lastMissedQuantumCount = this.perfMissedQuantumCount;
    this.resetPerfWindow();
  }

  setCoreGraphTapsEnabled(enabled) {
    if (!this.api?.setGraphTapsEnabled || !this.engine) return;
    if (this.coreGraphTapsEnabled === enabled) return;
    const result = this.api.setGraphTapsEnabled(this.engine, enabled ? 1 : 0);
    if (result !== 1) {
      throw new Error(`Kessho Product Core graph tap mode update failed: ${result}`);
    }
    this.coreGraphTapsEnabled = enabled;
  }

  setCoreStemsEnabled(enabled) {
    if (!this.api?.setStemsEnabled || !this.engine) return;
    if (this.coreStemsEnabled === enabled) return;
    const result = this.api.setStemsEnabled(this.engine, enabled ? 1 : 0);
    if (result !== 1) {
      throw new Error(`Kessho Product Core stem mode update failed: ${result}`);
    }
    this.coreStemsEnabled = enabled;
  }

  syncStemDemand() {
    const enabled = this.hostStemDemand && !this.hostHidden;
    this.setCoreStemsEnabled(enabled);
    if (!enabled) {
      this.lastStemPeaks.fill(0);
      this.resetStemPeakWindow();
      this.stemPeakProbeCountdown = 0;
    }
  }

  syncInteractionDemand() {
    if (!this.api?.setInteractionDemand || !this.engine) return;
    const demandMask = this.hostHidden ? 0 : this.hostInteractionDemandMask;
    const sourceMask = this.hostHidden ? 0 : this.hostInteractionSourceMask;
    if (this.coreInteractionDemandMask === demandMask && this.coreInteractionSourceMask === sourceMask) return;
    const result = this.api.setInteractionDemand(this.engine, demandMask, sourceMask);
    if (result !== 1) {
      throw new Error(`Kessho Product Core interaction demand update failed: ${result}`);
    }
    if ((this.coreInteractionDemandMask & PATTERN_ATTACK_DEMAND) !== (demandMask & PATTERN_ATTACK_DEMAND)) {
      this.nextPatternAttackDrainFrame = this.renderedFrameCount;
    }
    this.coreInteractionDemandMask = demandMask;
    this.coreInteractionSourceMask = sourceMask;
  }

  syncMeterDemand() {
    if (!this.api?.setMeterDemand || !this.engine) return;
    const enabled = (this.hostMeterDemand && !this.hostHidden) || this.graphTapCaptures.size > 0;
    if (this.coreMeterDemand === enabled) return;
    const result = this.api.setMeterDemand(this.engine, enabled ? 1 : 0);
    if (result !== 1) {
      throw new Error(`Kessho Product Core meter demand update failed: ${result}`);
    }
    this.coreMeterDemand = enabled;
  }

  scheduleGraphTapIdleDisable() {
    this.graphTapDisableCountdownBlocks = Math.max(
      1,
      Math.ceil((sampleRate * GRAPH_TAP_IDLE_DISABLE_SECONDS) / this.frames),
    );
  }

  maintainGraphTapMode() {
    if (!this.coreGraphTapsEnabled || this.graphTapCaptures.size > 0 || this.hasActiveDawOutputRoutes()) return;
    if (this.graphTapDisableCountdownBlocks <= 0) return;
    this.graphTapDisableCountdownBlocks -= 1;
    if (this.graphTapDisableCountdownBlocks === 0) {
      this.setCoreGraphTapsEnabled(false);
    }
  }

  normalizeDawOutputChannelCount(rawChannelCount) {
    const channelCount = Math.trunc(Number(rawChannelCount));
    if (!Number.isFinite(channelCount)) return 2;
    const clamped = Math.max(2, Math.min(DAW_OUTPUT_MAX_CHANNELS, channelCount));
    return clamped % 2 === 0 ? clamped : Math.max(2, clamped - 1);
  }

  normalizeDawOutputChannel(rawChannel, channelCount) {
    const raw = Math.trunc(Number(rawChannel));
    if (!Number.isFinite(raw)) return null;
    const channel = raw % 2 === 0 ? raw - 1 : raw;
    if (channel < 3 || channel + 1 > channelCount) return null;
    return channel;
  }

  normalizeDawOutputRouting(rawConfig) {
    if (!rawConfig || typeof rawConfig !== 'object') {
      return { enabled: false, channelCount: 2, routes: [] };
    }
    const channelCount = this.normalizeDawOutputChannelCount(rawConfig.channelCount);
    const routes = [];
    if (Array.isArray(rawConfig.routes)) {
      for (const rawRoute of rawConfig.routes) {
        if (!rawRoute || typeof rawRoute !== 'object') continue;
        const tapId = this.normalizeGraphTapId(rawRoute.tapId);
        const channel = this.normalizeDawOutputChannel(rawRoute.channel, channelCount);
        if (channel === null) continue;
        routes.push({ tapId, channel });
      }
    }
    return {
      enabled: Boolean(rawConfig.enabled),
      channelCount,
      routes,
    };
  }

  hasActiveDawOutputRoutes() {
    return Boolean(this.dawOutputRouting.enabled && this.dawOutputRouting.routes.length > 0);
  }

  setDawOutputRouting(rawConfig) {
    const hadRoutes = this.hasActiveDawOutputRoutes();
    this.dawOutputRouting = this.normalizeDawOutputRouting(rawConfig);
    if (this.hasActiveDawOutputRoutes()) {
      this.setCoreGraphTapsEnabled(true);
      this.graphTapDisableCountdownBlocks = 0;
      return;
    }
    if (hadRoutes && this.graphTapCaptures.size === 0) {
      this.scheduleGraphTapIdleDisable();
    }
  }

  normalizeGraphTapId(rawTapId) {
    const tapId = Math.trunc(Number(rawTapId));
    if (!Number.isFinite(tapId) || tapId < 0 || tapId >= PRODUCT_GRAPH_TAP_COUNT) {
      throw new Error(`Invalid Kessho Product Core graph tap id: ${String(rawTapId)}`);
    }
    return tapId;
  }

  startGraphTapCapture(message) {
    if (!this.graphCaptureAllowed) {
      throw new Error('Kessho Product Core graph capture is disabled in this build.');
    }
    const tapId = this.normalizeGraphTapId(message.tapId);
    const chunkFrames = Math.max(128, Math.round(Number(message.chunkFrames) || 4096));
    if (this.graphTapCaptures.size === 0) {
      this.setCoreGraphTapsEnabled(true);
    }
    this.graphTapDisableCountdownBlocks = 0;
    this.lastGraphTapPeaks[tapId] = 0;
    this.graphTapCaptures.set(tapId, {
      tapId,
      chunkFrames,
      leftChunk: new Float32Array(chunkFrames),
      rightChunk: new Float32Array(chunkFrames),
      writeIndex: 0,
    });
    this.syncMeterDemand();
  }

  emitGraphTapCaptureChunk(capture, frameCount) {
    if (frameCount <= 0) return;
    const left = capture.leftChunk.slice(0, frameCount);
    const right = capture.rightChunk.slice(0, frameCount);
    this.port.postMessage(
      {
        type: 'graph-capture-chunk',
        tapId: capture.tapId,
        frameCount,
        left,
        right,
      },
      [left.buffer, right.buffer],
    );
  }

  resetGraphTapCaptureBuffers(capture) {
    capture.leftChunk = new Float32Array(capture.chunkFrames);
    capture.rightChunk = new Float32Array(capture.chunkFrames);
    capture.writeIndex = 0;
  }

  appendGraphTapCapture(capture, leftIndex, rightIndex, frames) {
    let offset = 0;
    while (offset < frames) {
      const available = capture.chunkFrames - capture.writeIndex;
      const copyCount = Math.min(available, frames - offset);
      for (let i = 0; i < copyCount; i += 1) {
        capture.leftChunk[capture.writeIndex + i] = this.heapF32[leftIndex + offset + i] || 0;
        capture.rightChunk[capture.writeIndex + i] = this.heapF32[rightIndex + offset + i] || 0;
      }
      capture.writeIndex += copyCount;
      offset += copyCount;
      if (capture.writeIndex >= capture.chunkFrames) {
        this.emitGraphTapCaptureChunk(capture, capture.chunkFrames);
        this.resetGraphTapCaptureBuffers(capture);
      }
    }
  }

  flushGraphTapCapture(rawTapId, stopped) {
    if (!this.graphCaptureAllowed) {
      throw new Error('Kessho Product Core graph capture is disabled in this build.');
    }
    const tapId = this.normalizeGraphTapId(rawTapId);
    const capture = this.graphTapCaptures.get(tapId);
    if (capture) {
      if (capture.writeIndex > 0) {
        this.emitGraphTapCaptureChunk(capture, capture.writeIndex);
      }
      if (stopped) {
        this.graphTapCaptures.delete(tapId);
        this.syncMeterDemand();
        if (this.graphTapCaptures.size === 0) {
          this.scheduleGraphTapIdleDisable();
        }
      } else {
        this.resetGraphTapCaptureBuffers(capture);
      }
    }
    this.port.postMessage({ type: 'graph-capture-flushed', tapId, stopped: Boolean(stopped) });
  }

  shouldSampleStemPeaks() {
    if (this.stemPeakProbeCountdown <= 0) {
      this.stemPeakProbeCountdown = STEM_PEAK_PROBE_INTERVAL_BLOCKS - 1;
      return true;
    }
    this.stemPeakProbeCountdown -= 1;
    return false;
  }

  resetStemPeakWindow() {
    this.stemPeakWindow.fill(0);
  }

  sampleOutputPeak(left, right, frames) {
    let peak = 0;
    for (let i = 0; i < frames; i += 1) {
      peak = Math.max(peak, Math.abs(left[i] || 0), Math.abs(right[i] || 0));
    }
    this.outputPeakWindow = Math.max(this.outputPeakWindow || 0, peak);
  }

  flushOutputPeakWindow() {
    this.lastOutputPeak = this.outputPeakWindow || 0;
    this.outputPeakWindow = 0;
  }

  sampleStemPeaks(frames) {
    const leftIndex = this.leftPtr >> 2;
    const rightIndex = this.rightPtr >> 2;
    for (let stem = 0; stem < STEM_PEAK_COUNT; stem += 1) {
      let stemPeak = 0;
      if (this.api.getStem(this.engine, stem, this.leftPtr, this.rightPtr, frames) === 1) {
        for (let i = 0; i < frames; i += 1) {
          stemPeak = Math.max(
            stemPeak,
            Math.abs(this.heapF32[leftIndex + i] || 0),
            Math.abs(this.heapF32[rightIndex + i] || 0),
          );
        }
      }
      this.stemPeakWindow[stem] = Math.max(this.stemPeakWindow[stem] || 0, stemPeak);
    }
  }

  flushStemPeakWindow() {
    this.lastStemPeaks = this.stemPeakWindow.slice(0, STEM_PEAK_COUNT);
    this.resetStemPeakWindow();
  }

  processActiveGraphTapCaptures(frames) {
    if (this.graphTapCaptures.size === 0) return;
    const leftIndex = this.leftPtr >> 2;
    const rightIndex = this.rightPtr >> 2;
    for (const [tap, capture] of this.graphTapCaptures) {
      let tapPeak = 0;
      if (this.api.getGraphTap(this.engine, tap, this.leftPtr, this.rightPtr, frames) === 1) {
        for (let i = 0; i < frames; i += 1) {
          tapPeak = Math.max(
            tapPeak,
            Math.abs(this.heapF32[leftIndex + i] || 0),
            Math.abs(this.heapF32[rightIndex + i] || 0),
          );
        }
        this.appendGraphTapCapture(capture, leftIndex, rightIndex, frames);
      }
      this.lastGraphTapPeaks[tap] = Math.max(this.lastGraphTapPeaks[tap] || 0, tapPeak);
    }
  }

  clearDawOutputChannel(output, channelIndex) {
    const channel = output?.[channelIndex];
    if (!channel) return null;
    if (this.dawOutputClearMarks[channelIndex] !== this.dawOutputClearToken) {
      channel.fill(0);
      this.dawOutputClearMarks[channelIndex] = this.dawOutputClearToken;
    }
    return channel;
  }

  renderDawOutputChannels(output, frames) {
    if (!this.hasActiveDawOutputRoutes()) return;
    if (!output || output.length <= 2) return;
    this.dawOutputClearToken = (this.dawOutputClearToken % 255) + 1;
    if (this.dawOutputClearToken === 1) {
      this.dawOutputClearMarks.fill(0);
    }

    const leftIndex = this.leftPtr >> 2;
    const rightIndex = this.rightPtr >> 2;
    for (const route of this.dawOutputRouting.routes) {
      const leftOutputIndex = route.channel - 1;
      const rightOutputIndex = route.channel;
      if (leftOutputIndex < 2 || rightOutputIndex >= output.length) continue;
      if (this.api.getGraphTap(this.engine, route.tapId, this.leftPtr, this.rightPtr, frames) !== 1) continue;
      const outLeft = this.clearDawOutputChannel(output, leftOutputIndex);
      const outRight = this.clearDawOutputChannel(output, rightOutputIndex);
      if (!outLeft || !outRight) continue;
      for (let i = 0; i < frames; i += 1) {
        outLeft[i] += this.heapF32[leftIndex + i] || 0;
        outRight[i] += this.heapF32[rightIndex + i] || 0;
      }
    }
  }

  hasField(event, field) {
    return event && Object.prototype.hasOwnProperty.call(event, field);
  }

  requireUint(event, field, min, max) {
    if (!this.hasField(event, field)) {
      throw new Error(`Kessho Product Core event missing required field: ${field}`);
    }
    const value = event[field];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
      throw new Error(`Kessho Product Core event field ${field} must be an integer in [${min}, ${max}]`);
    }
    return value >>> 0;
  }

  requireFloat(event, field, min = -Number.MAX_VALUE, max = Number.MAX_VALUE) {
    if (!this.hasField(event, field)) {
      throw new Error(`Kessho Product Core event missing required field: ${field}`);
    }
    const value = event[field];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      throw new Error(`Kessho Product Core event field ${field} must be a finite number in [${min}, ${max}]`);
    }
    return value;
  }

  optionalUint(event, field, fallback, min, max) {
    if (!this.hasField(event, field)) return fallback >>> 0;
    return this.requireUint(event, field, min, max);
  }

  optionalFloat(event, field, fallback, min = -Number.MAX_VALUE, max = Number.MAX_VALUE) {
    if (!this.hasField(event, field)) return fallback;
    return this.requireFloat(event, field, min, max);
  }

  requireSourceId(value, field) {
    if (!PRODUCT_SOURCE_IDS.has(value)) {
      throw new Error(`Kessho Product Core event field ${field} has unknown source id: ${value}`);
    }
    return value;
  }

  requireSequencerId(value, field) {
    if (!PRODUCT_SEQUENCER_IDS.has(value)) {
      throw new Error(`Kessho Product Core event field ${field} has unknown sequencer id: ${value}`);
    }
    return value;
  }

  normalizeEvent(event) {
    if (!event || typeof event !== 'object') {
      throw new Error('Kessho Product Core event must be an object');
    }
    const eventKind = this.requireUint(event, 'eventKind', 1, PRODUCT_EVENT_MAX_ID);
    if (!PRODUCT_EVENT_ID_SET.has(eventKind)) {
      throw new Error(`Unknown Kessho Product Core event kind: ${eventKind}`);
    }
    const normalized = {
      sampleOffset: this.optionalUint(event, 'sampleOffset', 0, 0, 0xffffffff),
      eventKind,
      targetId: 0,
      index: 0,
      paramId: 0,
      value: 0,
      value2: 0,
      value3: 0,
      value4: 0,
      flags: 0,
    };
    switch (eventKind) {
      case PRODUCT_EVENT_IDS.Start:
      case PRODUCT_EVENT_IDS.Stop:
      case PRODUCT_EVENT_IDS.ResetTransport:
      case PRODUCT_EVENT_IDS.ResetRng:
      case PRODUCT_EVENT_IDS.StartJourneyMorphClock:
      case PRODUCT_EVENT_IDS.StopJourneyMorphClock:
        return normalized;
      case PRODUCT_EVENT_IDS.SetParam:
        normalized.targetId = this.requireUint(event, 'targetId', 0, 0xffffffff);
        normalized.index = this.requireUint(event, 'index', 0, 0xffffffff);
        normalized.paramId = this.requireUint(event, 'paramId', 1, 0xffffffff);
        normalized.value = this.requireFloat(event, 'value');
        return normalized;
      case PRODUCT_EVENT_IDS.SetSourceEnabled:
        normalized.targetId = this.requireSourceId(this.requireUint(event, 'targetId', 1, PRODUCT_MAX_SOURCE_ID), 'targetId');
        normalized.value = this.requireFloat(event, 'value', 0, 1);
        return normalized;
      case PRODUCT_EVENT_IDS.SetSourcePreset:
        normalized.targetId = this.requireSourceId(this.requireUint(event, 'targetId', 1, PRODUCT_MAX_SOURCE_ID), 'targetId');
        normalized.index = this.optionalUint(event, 'index', 0, 0xffffffff);
        normalized.value = this.requireFloat(event, 'value', Number.MIN_VALUE);
        normalized.value2 = this.optionalFloat(event, 'value2', 0, 0, 1);
        normalized.flags = this.optionalUint(event, 'flags', 0, 0xffffffff);
        return normalized;
      case PRODUCT_EVENT_IDS.SetSourceOverride:
        normalized.targetId = this.requireSourceId(this.requireUint(event, 'targetId', 1, PRODUCT_MAX_SOURCE_ID), 'targetId');
        normalized.index = this.optionalUint(event, 'index', 0, 0xffffffff);
        normalized.paramId = this.optionalUint(event, 'paramId', 0, 0xffffffff);
        normalized.value = this.optionalFloat(event, 'value', 0);
        normalized.flags = this.requireUint(event, 'flags', 1, 0xffffffff);
        return normalized;
      case PRODUCT_EVENT_IDS.ManualNoteOn:
        normalized.targetId = this.requireSourceId(this.requireUint(event, 'targetId', 1, PRODUCT_MAX_SOURCE_ID), 'targetId');
        normalized.value = this.requireFloat(event, 'value', 0, 127);
        normalized.value2 = this.requireFloat(event, 'value2', Number.MIN_VALUE, 1);
        normalized.value3 = this.requireFloat(event, 'value3', Number.MIN_VALUE);
        normalized.value4 = this.optionalFloat(event, 'value4', 0);
        normalized.flags = this.optionalUint(event, 'flags', 0, 0, 0xffffffff);
        return normalized;
      case PRODUCT_EVENT_IDS.ManualNoteOff:
        normalized.targetId = this.requireSourceId(this.requireUint(event, 'targetId', 1, PRODUCT_MAX_SOURCE_ID), 'targetId');
        return normalized;
      case PRODUCT_EVENT_IDS.TriggerDrumVoice:
        normalized.targetId = this.requireUint(event, 'targetId', 0, PRODUCT_DRUM_VOICE_COUNT - 1);
        normalized.value = this.requireFloat(event, 'value', Number.MIN_VALUE, 1);
        return normalized;
      case PRODUCT_EVENT_IDS.MidiEvent:
        normalized.targetId = this.optionalUint(event, 'targetId', 0, 0, PRODUCT_MAX_SOURCE_ID);
        if (normalized.targetId !== 0) this.requireSourceId(normalized.targetId, 'targetId');
        normalized.index = this.requireUint(event, 'index', 0, 15);
        normalized.paramId = this.optionalUint(event, 'paramId', 0, 0, 0xffffffff);
        normalized.value = this.requireFloat(event, 'value', 0, 255);
        normalized.value2 = this.requireFloat(event, 'value2', 0, 127);
        normalized.value3 = this.requireFloat(event, 'value3', 0, 127);
        normalized.value4 = this.optionalFloat(event, 'value4', 0, 0, 1);
        normalized.flags = this.optionalUint(event, 'flags', 0, 0, 0xffffffff);
        return normalized;
      case PRODUCT_EVENT_IDS.SetSequencerStep:
        normalized.targetId = this.requireSequencerId(this.requireUint(event, 'targetId', 1, 2), 'targetId');
        normalized.index = this.requireUint(event, 'index', 0, SEQUENCER_UI_STATE_LANES - 1);
        normalized.flags = this.requireUint(event, 'flags', 0, 0xffffffff);
        if ((normalized.flags & STEP_TOGGLE_CLEAR_LANE) === 0) {
          normalized.paramId = this.requireUint(event, 'paramId', 0, normalized.flags === STEP_PATTERN_MASK ? 0xffffffff : 63);
          normalized.value = this.requireFloat(event, 'value');
          normalized.value2 = this.optionalFloat(event, 'value2', 0);
          normalized.value3 = this.optionalFloat(event, 'value3', 0);
          normalized.value4 = this.optionalFloat(event, 'value4', 0);
        }
        if ((normalized.flags & STEP_FIELD_MASK) === STEP_FIELD_SUBLANE_CONFIG) {
          normalized.value2 = this.requireFloat(event, 'value2', 1, 64);
          normalized.value3 = this.requireFloat(event, 'value3', 0, 2);
        }
        return normalized;
      case PRODUCT_EVENT_IDS.SetSequencerLane:
        normalized.targetId = this.requireSequencerId(this.requireUint(event, 'targetId', 1, 2), 'targetId');
        normalized.index = this.requireUint(event, 'index', 0, SEQUENCER_UI_STATE_LANES - 1);
        normalized.paramId = this.requireUint(event, 'paramId', 1, 0xffffffff);
        normalized.value = this.requireFloat(event, 'value');
        normalized.flags = this.optionalUint(event, 'flags', 0, 0, 0xffffffff);
        return normalized;
      case PRODUCT_EVENT_IDS.SetJourneyState:
        normalized.value = this.requireFloat(event, 'value', 0, 1);
        normalized.value2 = this.requireFloat(event, 'value2', 0, 1);
        normalized.value3 = this.requireFloat(event, 'value3', Number.MIN_VALUE);
        return normalized;
      case PRODUCT_EVENT_IDS.SetTransport:
        normalized.value = this.requireFloat(event, 'value', 1, 400);
        normalized.value2 = this.optionalFloat(event, 'value2', 0);
        normalized.value3 = this.optionalFloat(event, 'value3', 0);
        normalized.value4 = this.optionalFloat(event, 'value4', 0);
        normalized.flags = this.optionalUint(event, 'flags', 0, 0, 1);
        return normalized;
      case PRODUCT_EVENT_IDS.HarmonyLiveChordGesture:
        normalized.targetId = this.requireUint(event, 'targetId', 0, 63);
        normalized.paramId = this.requireUint(event, 'paramId', 1, 0xffffffff);
        normalized.flags = this.requireUint(event, 'flags', 1, 255);
        normalized.index = this.optionalUint(event, 'index', 0, 0, 7);
        normalized.value = this.requireFloat(event, 'value', -64, 127);
        normalized.value2 = this.optionalFloat(event, 'value2', 0, -3, 6);
        normalized.value3 = this.optionalFloat(event, 'value3', 0, 0, 63);
        normalized.value4 = this.optionalFloat(event, 'value4', 0, 0, 11);
        return normalized;
      case PRODUCT_EVENT_IDS.SwapSynthParts:
        normalized.index = this.requireUint(event, 'index', 0, 5);
        normalized.paramId = this.requireUint(event, 'paramId', 0, 5);
        return normalized;
      case PRODUCT_EVENT_IDS.GrooveControl:
        normalized.targetId = this.requireUint(event, 'targetId', 0, 5);
        normalized.index = this.requireUint(event, 'index', 0, 4);
        normalized.value = this.requireUint(event, 'value', 0, 4);
        normalized.paramId = this.requireUint(event, 'paramId', 0, 0xffffff);
        return normalized;
      case PRODUCT_EVENT_IDS.SetGrooveProgram:
      case PRODUCT_EVENT_IDS.SetDrumKitSteps:
        normalized.targetId = this.requireUint(event, 'targetId', 0, 5);
        normalized.index = this.requireUint(event, 'index', 0, event.eventKind === PRODUCT_EVENT_IDS.SetGrooveProgram ? 256 : 7);
        normalized.value = this.requireUint(event, 'value', 0, 65535);
        normalized.value2 = this.requireUint(event, 'value2', 0, 65535);
        normalized.value3 = this.requireUint(event, 'value3', 0, 65535);
        normalized.value4 = this.requireUint(event, 'value4', 0, 65535);
        return normalized;
      case PRODUCT_EVENT_IDS.SetHarmonyKeyMotion:
        normalized.targetId = this.requireUint(event, 'targetId', 0, 2);
        normalized.flags = this.requireUint(event, 'flags', 0, 3);
        normalized.value = this.requireFloat(event, 'value', 0, 11);
        normalized.value2 = this.requireFloat(event, 'value2', 1, 8);
        normalized.value3 = this.requireFloat(event, 'value3', 1, 6);
        normalized.value4 = this.requireFloat(event, 'value4', -6, 6);
        return normalized;
      case PRODUCT_EVENT_IDS.SetHarmonyTiming:
        normalized.value = this.requireFloat(event, 'value', 0.001, 4096);
        normalized.value2 = this.requireFloat(event, 'value2', 0.001, 4096);
        normalized.value3 = this.requireFloat(event, 'value3', 0.001, 4096);
        normalized.flags = this.optionalUint(event, 'flags', 0, 0, 2);
        return normalized;
      case PRODUCT_EVENT_IDS.SetHarmonyRoot:
        normalized.value = this.requireFloat(event, 'value');
        return normalized;
      case PRODUCT_EVENT_IDS.SetScale:
      case PRODUCT_EVENT_IDS.SetSeed:
        normalized.targetId = this.requireUint(event, 'targetId', 1, 0xffffffff);
        return normalized;
      case PRODUCT_EVENT_IDS.SetModulationRange:
        normalized.targetId = this.requireUint(event, 'targetId', 0, 0xffffffff);
        normalized.index = this.requireUint(event, 'index', 1, 0xffffffff);
        normalized.paramId = this.requireUint(event, 'paramId', 1, 0xffffffff);
        normalized.value = this.requireFloat(event, 'value');
        normalized.value2 = this.requireFloat(event, 'value2');
        normalized.value3 = this.requireFloat(event, 'value3', 0, 3);
        normalized.value4 = this.requireFloat(event, 'value4');
        normalized.flags = this.requireUint(event, 'flags', 0, 0xffffffff);
        return normalized;
      case PRODUCT_EVENT_IDS.ResetSequencerLaneHome:
        normalized.targetId = this.requireSequencerId(this.requireUint(event, 'targetId', 1, 2), 'targetId');
        normalized.index = this.requireUint(event, 'index', 0, SEQUENCER_UI_STATE_LANES - 1);
        return normalized;
      case PRODUCT_EVENT_IDS.DiceSequencerLane:
        normalized.targetId = this.requireSequencerId(this.requireUint(event, 'targetId', 1, 2), 'targetId');
        normalized.index = this.requireUint(event, 'index', 0, SEQUENCER_UI_STATE_LANES - 1);
        normalized.paramId = this.optionalUint(event, 'paramId', 0, 0, 0xffffffff);
        normalized.value = this.optionalFloat(event, 'value', 0);
        normalized.value2 = this.optionalFloat(event, 'value2', 0);
        normalized.value3 = this.optionalFloat(event, 'value3', 0);
        normalized.value4 = this.optionalFloat(event, 'value4', 0);
        normalized.flags = this.requireUint(event, 'flags', 0, 0xffffffff);
        return normalized;
      case PRODUCT_EVENT_IDS.AnchorWalkerPerformance:
        normalized.targetId = this.requireSequencerId(this.requireUint(event, 'targetId', 1, 2), 'targetId');
        normalized.index = this.requireUint(event, 'index', 0, SEQUENCER_UI_STATE_LANES - 1);
        normalized.paramId = this.requireUint(event, 'paramId', 1, 5);
        normalized.value = this.optionalFloat(event, 'value', 0, -7, 7);
        normalized.value2 = this.optionalFloat(event, 'value2', 0, 0, 1);
        normalized.value3 = this.optionalFloat(event, 'value3', 0, 0, 127);
        return normalized;
      case PRODUCT_EVENT_IDS.GeneratedSequencerCapture:
        normalized.targetId = this.requireSequencerId(this.requireUint(event, 'targetId', 1, 2), 'targetId');
        normalized.index = this.requireUint(event, 'index', 0, SEQUENCER_UI_STATE_LANES - 1);
        normalized.paramId = this.requireUint(event, 'paramId', 0, SEQUENCER_UI_STATE_LANES - 1);
        normalized.value = this.requireFloat(event, 'value', 0, 1);
        normalized.value2 = this.requireUint(event, 'value2', 0, 4);
        return normalized;
      case PRODUCT_EVENT_IDS.SetSynthArpConfig:
        normalized.targetId = this.requireUint(event, 'targetId', 1, 1);
        normalized.index = this.requireUint(event, 'index', 0, SEQUENCER_UI_STATE_LANES - 1);
        normalized.paramId = this.requireUint(event, 'paramId', 0, 0xffff);
        normalized.value = this.requireFloat(event, 'value', 0, 1);
        normalized.value2 = this.requireFloat(event, 'value2', 1, 16);
        normalized.value3 = this.requireFloat(event, 'value3', 0.25, 4);
        normalized.value4 = this.requireFloat(event, 'value4', 0, 0xffff);
        normalized.flags = this.requireUint(event, 'flags', 0, 0xff);
        return normalized;
      case PRODUCT_EVENT_IDS.SetSynthArpStep:
        normalized.targetId = this.requireUint(event, 'targetId', 1, 1);
        normalized.index = this.requireUint(event, 'index', 0, SEQUENCER_UI_STATE_LANES - 1);
        normalized.paramId = this.requireUint(event, 'paramId', 0, 15);
        normalized.value = this.requireFloat(event, 'value', -1, 127);
        normalized.value2 = this.requireFloat(event, 'value2', 0, 1);
        normalized.value3 = this.requireFloat(event, 'value3', -12, 12);
        normalized.flags = this.requireUint(event, 'flags', 0, 1);
        return normalized;
      case PRODUCT_EVENT_IDS.CommitSynthArpPattern:
        normalized.targetId = this.requireUint(event, 'targetId', 1, 1);
        normalized.index = this.requireUint(event, 'index', 0, SEQUENCER_UI_STATE_LANES - 1);
        return normalized;
      case PRODUCT_EVENT_IDS.SetAutoStop:
      case PRODUCT_EVENT_IDS.BeginSceneProgram:
      case PRODUCT_EVENT_IDS.SetSceneEntry:
      case PRODUCT_EVENT_IDS.SetSceneProgression:
      case PRODUCT_EVENT_IDS.SetSceneCommandHeader:
      case PRODUCT_EVENT_IDS.SetSceneCommandValues:
      case PRODUCT_EVENT_IDS.CommitSceneProgram:
      case PRODUCT_EVENT_IDS.SetScenePosition:
      case PRODUCT_EVENT_IDS.BeginRoutingMuteGroups:
      case PRODUCT_EVENT_IDS.SetRoutingMuteGroupSlot:
      case PRODUCT_EVENT_IDS.CommitRoutingMuteGroups:
      case PRODUCT_EVENT_IDS.RecallRoutingMuteGroup:
      case PRODUCT_EVENT_IDS.SetRoutingMuteGroupsEnabled:
      case PRODUCT_EVENT_IDS.ConfigureGlobalAutoCycle:
      case PRODUCT_EVENT_IDS.BeginJourneySchedule:
      case PRODUCT_EVENT_IDS.SetJourneyScheduleEntryHold:
      case PRODUCT_EVENT_IDS.SetJourneyScheduleEntryMorph:
      case PRODUCT_EVENT_IDS.BeginJourneyTransitionProgram:
      case PRODUCT_EVENT_IDS.SetJourneyTransitionEntry:
      case PRODUCT_EVENT_IDS.SetJourneyTransitionCommandHeader:
      case PRODUCT_EVENT_IDS.SetJourneyTransitionCommandValues:
      case PRODUCT_EVENT_IDS.CommitJourneyTransitionProgram:
      case PRODUCT_EVENT_IDS.CommitJourneySchedule:
      case PRODUCT_EVENT_IDS.SetJourneyScheduleEnabled:
        normalized.targetId = this.optionalUint(event, 'targetId', 0, 0, 0xffffffff);
        normalized.index = this.optionalUint(event, 'index', 0, 0, 0xffffffff);
        normalized.paramId = this.optionalUint(event, 'paramId', 0, 0, 0xffffffff);
        normalized.value = this.optionalFloat(event, 'value', 0);
        normalized.value2 = this.optionalFloat(event, 'value2', 0);
        normalized.value3 = this.optionalFloat(event, 'value3', 0);
        normalized.value4 = this.optionalFloat(event, 'value4', 0);
        normalized.flags = this.optionalUint(event, 'flags', 0, 0, 0xffffffff);
        return normalized;
      default:
        throw new Error(`Unhandled Kessho Product Core event kind: ${eventKind}`);
    }
  }

  writeEvent(event, ptr = this.eventPtr) {
    const normalized = this.normalizeEvent(event);
    this.view.setUint32(ptr, normalized.sampleOffset, true);
    this.view.setUint32(ptr + 4, normalized.eventKind, true);
    this.view.setUint32(ptr + 8, normalized.targetId, true);
    this.view.setUint32(ptr + 12, normalized.index, true);
    this.view.setUint32(ptr + 16, normalized.paramId, true);
    this.view.setFloat32(ptr + 20, normalized.value, true);
    this.view.setFloat32(ptr + 24, normalized.value2, true);
    this.view.setFloat32(ptr + 28, normalized.value3, true);
    this.view.setFloat32(ptr + 32, normalized.value4, true);
    this.view.setUint32(ptr + 36, normalized.flags, true);
  }

  admitCreativeRangeEvent(event) {
    if(event?.targetId!==0x7ffffff1)return true;
    const index=event.paramId-0x4b520000;
    const owner=index>=0&&index<16?0x20000:index>=16&&index<25?0x10000:0;
    if(!owner)throw new Error('Invalid structured FX range target');
    if((this.creativeFxCapability??0)>=(index===14||index===15?5:4)&&(this.creativeFxFlags&owner))return true;
    // A renderer replaced while stopped cannot retain a range from the old instance.
    // Removal is a genuine no-op; active writes never silently succeed.
    if(event.value3===0&&!(event.flags&1))return false;
    throw new Error('Prepared renderer cannot modulate structured FX');
  }

  enqueueEvent(event) {
    if(!this.admitCreativeRangeEvent(event))return;
    this.writeEvent(event);
    const result = this.api.enqueueEvent(this.engine, this.eventPtr);
    if (result !== 1) {
      const detail = {
        eventKind: event?.eventKind,
        targetId: event?.targetId,
        index: event?.index,
        paramId: event?.paramId,
        value: event?.value,
        value2: event?.value2,
        value3: event?.value3,
        value4: event?.value4,
        flags: event?.flags,
      };
      throw new Error(`Kessho Product Core event enqueue failed: ${result}; event=${JSON.stringify(detail)}`);
    }
  }

  enqueueEvents(events) {
    if (!Array.isArray(events) || events.length > MAX_CONTROL_EVENTS) {
      throw new Error('Invalid Product Core control event batch');
    }
    events=events.filter(e=>this.admitCreativeRangeEvent(e));
    if (events.length === 0) return;
    for (let i = 0; i < events.length; ++i) {
      this.writeEvent(events[i], this.eventPtr + i * EVENT_BYTES);
    }
    const result = this.api.enqueueEvents(this.engine, this.eventPtr, events.length);
    if (result !== 1) throw new Error(`Kessho Product Core event batch rejected: ${result}`);
  }

  creativeFxBytes(value) {
    const bytes = value instanceof ArrayBuffer ? new Uint8Array(value)
      : ArrayBuffer.isView(value) ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : null;
    if (this.creativeFxFlags === 0) {
      if (value !== undefined && (!bytes || bytes.byteLength !== 0)) throw new Error('Creative FX renderer not prepared');
      return null;
    }
    const width = this.creativeFxFlags === 0x10000 ? 100 : this.creativeFxFlags === 0x20000 ? 248 : 332;
    const extra = (bytes?.byteLength ?? 0) - width;
    const layers = !!(this.creativeFxFlags & 0x10000) && this.creativeFxCapability >= 2 && extra >= 128;
    const frozen = !!(this.creativeFxFlags & 0x20000) && this.creativeFxCapability >= 3 && (extra === 4 || extra === 132);
    const space = !!(this.creativeFxFlags & 0x20000) && this.creativeFxCapability >= 5 && (extra === 24 || extra === 152);
    if (!bytes || this.creativeFxCapability < 1 || extra !== (layers ? 128 : 0) + (space ? 24 : frozen ? 4 : 0)) {
      throw new Error('Missing or incompatible Creative FX state');
    }
    const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (d.getUint32(0, true) !== 0x3158464b || d.getUint32(4, true) !== 1 ||
        d.getUint32(8, true) !== bytes.byteLength || d.getUint32(12, true) !== this.creativeFxFlags) {
      throw new Error('Creative FX header differs from prepared renderer');
    }
    if (this.heapU8.buffer !== this.exports.memory.buffer) this.refreshViews();
    this.heapU8.set(bytes, this.creativeFxPtr);
    return bytes;
  }

  // A local edit is applied at exactly the same ordered audio boundary as a
  // snapshot. It does not reload transport, routes, assets or legacy state.
  applyCreativeFx(creativeFx) {
    const bytes = this.creativeFxBytes(creativeFx);
    if (!bytes) throw new Error('Creative FX renderer not prepared');
    const result = this.api.setCreativeFx(this.engine, this.creativeFxPtr, bytes.byteLength);
    if (result !== 1) throw new Error(`Creative FX live state rejected: ${result}`);
  }

  loadSnapshot(snapshot, creativeFx) {
    const bytes = snapshot instanceof ArrayBuffer
      ? new Uint8Array(snapshot)
      : ArrayBuffer.isView(snapshot)
        ? new Uint8Array(snapshot.buffer, snapshot.byteOffset, snapshot.byteLength)
        : null;
    if (!bytes) {
      throw new Error('Kessho Product Core snapshot message missing snapshot bytes');
    }
    this.validateSnapshotBytes(bytes);
    if (this.heapU8.buffer !== this.exports.memory.buffer) this.refreshViews();
    this.heapU8.set(bytes, this.snapshotPtr);
    const creative = this.creativeFxBytes(creativeFx);
    const result = creative === null
      ? this.api.loadSnapshot(this.engine, this.snapshotPtr, bytes.byteLength)
      : this.api.loadCreativeSnapshot(this.engine, this.snapshotPtr, bytes.byteLength, this.creativeFxPtr, creative.byteLength);
    if (result !== 1) {
      throw new Error(`Kessho Product Core snapshot load failed: ${result}`);
    }
    this.coreInteractionDemandMask = null;
    this.coreInteractionSourceMask = null;
    this.syncInteractionDemand();
  }

  rejectSnapshot(message, error) {
    const reason = error instanceof Error ? error.message : String(error);
    this.port.postMessage({
      type: 'snapshot-rejected',
      requestId: Number.isInteger(message.snapshotRequestId) ? message.snapshotRequestId : null,
      revision: message.metadata?.revision ?? 0, message: reason,
    });
  }

  renderMessageEventCount(message) {
    return message.type === 'event' ? 1 : message.type === 'events' ? (message.events?.length ?? 0) : 0;
  }

  applyPendingRenderMessages() {
    // At most one full snapshot per quantum. A distinct actual render must
    // occur before the next snapshot or a later state-changing command.
    const first = this.pendingRenderMessages[0];
    if (!first) return;
    if (first.type === 'snapshot') {
      this.pendingRenderMessages.shift();
      this.pendingRenderBoundaryCount -= 1;
      try {
        if (first.creativeOnly === true) this.applyCreativeFx(first.creativeFx);
        else this.loadSnapshot(first.snapshot, first.creativeFx);
        if (first.metadata || Number.isInteger(first.snapshotRequestId)) {
          this.pendingSnapshotAck = {
            type: 'snapshot-applied',
            ...(Number.isInteger(first.snapshotRequestId) ? { requestId: first.snapshotRequestId } : {}),
            revision: first.metadata?.revision ?? 0,
            encodedSnapshotHash: first.metadata?.encodedSnapshotHash ?? '',
          };
        }
      } catch (error) {
        // Snapshot validation is transactional. Keep rendering the last
        // accepted state; reject only the failed revision and keep the FIFO.
        this.rejectSnapshot(first, error);
      }
      return;
    }
    // Preserve one boundary before the following snapshot. Bounded queue
    // length also bounds this drain; it never includes asset copies.
    let controlCount = 0;
    let consumed = 0;
    while (consumed < this.pendingRenderMessages.length && this.pendingRenderMessages[consumed].type !== 'snapshot') {
      const message = this.pendingRenderMessages[consumed];
      const cost = this.renderMessageEventCount(message);
      // Do not divide a caller's event group or reset before previously
      // queued control events receive their render boundary.
      if (controlCount > 0 && (controlCount + cost > MAX_CONTROL_EVENTS || message.type === 'reset' || message.type === 'reset-parity-fx')) break;
      this.handleMessage(message, true);
      if (cost > 0) this.pendingRenderEventCount -= cost;
      else this.pendingRenderBoundaryCount -= 1;
      ++consumed;
      controlCount += cost;
    }
    this.pendingRenderMessages.splice(0, consumed);
  }

  postPendingSnapshotAck(frames) {
    const ack = this.pendingSnapshotAck;
    if (!ack) return;
    this.pendingSnapshotAck = null;
    this.port.postMessage({ ...ack, appliedAtFrame: this.renderedFrameCount + frames });
  }

  registerAsset(message) {
    const channels = Array.isArray(message.channels) ? message.channels : [];
    if (!Number.isInteger(message.assetId) || message.assetId <= 0) {
      throw new Error('Kessho Product Core asset registration missing required assetId');
    }
    if (!channels.length) {
      throw new Error(`Kessho Product Core asset ${message.assetId} has no channels`);
    }
    if (typeof message.sampleRate !== 'number' || !Number.isFinite(message.sampleRate) || message.sampleRate <= 0) {
      throw new Error(`Kessho Product Core asset ${message.assetId} missing required sampleRate`);
    }
    if (!Number.isInteger(message.flags) || message.flags < 0) {
      throw new Error(`Kessho Product Core asset ${message.assetId} missing required flags`);
    }
    if (this.assetAllocations.has(message.assetId) || this.pendingAssetReleases.has(message.assetId)
      || this.pendingAssetCopies.has(message.assetId)) {
      throw new Error(`Kessho Product Core asset ${message.assetId} must finish release before re-registration`);
    }
    if (channels.length > 2 || channels.some((channel) => !(channel instanceof Float32Array)
      || channel.length === 0 || channel.length !== channels[0].length)) {
      throw new Error(`Kessho Product Core asset ${message.assetId} requires one or two equal, nonempty Float32 channels`);
    }
    const decodedBytes = channels.reduce((bytes, channel) => bytes + channel.byteLength, 0);
    // The host owns admission/reservations. This is only a bounded transfer queue,
    // using the existing mobile 192 MiB ceiling; no second decode or PCM clone.
    if (this.pendingAssetCopies.size >= 64 || this.pendingAssetCopyBytes + decodedBytes > 192 * 1024 * 1024) {
      throw new Error('Kessho Product Core asset transfer capacity exhausted');
    }
    this.pendingAssetCopies.set(message.assetId, {
      message, ptrs: [], ptrArray: 0, decodedBytes,
      allocationBytes: decodedBytes + channels.length * 4, channel: 0, offset: 0,
    });
    this.pendingAssetCopyBytes += decodedBytes;
    if (!this.assetRenderActive) this.copyPendingAssets(Infinity);
  }

  cancelAssetCopy(assetId, reason = 'Asset registration cancelled before completion') {
    const copy = this.pendingAssetCopies.get(assetId);
    if (!copy) return;
    this.pendingAssetCopies.delete(assetId);
    this.pendingAssetCopyBytes -= copy.decodedBytes;
    for (const ptr of copy.ptrs) this.api.free(ptr);
    if (copy.ptrArray) this.api.free(copy.ptrArray);
    this.port.postMessage({ type: 'asset-registration-failed', assetId, result: 0, message: reason });
  }

  copyPendingAssets(byteBudget) {
    for (const [assetId, copy] of this.pendingAssetCopies) {
      const { message, ptrs } = copy;
      const { channels } = message;
      try {
        if (!copy.ptrArray) {
          for (const data of channels) {
            const ptr = this.api.malloc(data.byteLength);
            if (!ptr) throw new Error(`Kessho Product Core asset allocation failed for asset ${assetId}`);
            ptrs.push(ptr);
          }
          copy.ptrArray = this.api.malloc(channels.length * 4);
          if (!copy.ptrArray) throw new Error(`Kessho Product Core asset pointer allocation failed for asset ${assetId}`);
          // malloc can grow memory and detach all previous views.
          this.refreshViews();
          for (let i = 0; i < ptrs.length; i += 1) this.view.setUint32(copy.ptrArray + i * 4, ptrs[i], true);
        }
        while (copy.channel < channels.length && byteBudget > 0) {
          const data = channels[copy.channel];
          const count = Math.min(data.length - copy.offset, byteBudget / 4);
          this.heapF32.set(data.subarray(copy.offset, copy.offset + count), (ptrs[copy.channel] >> 2) + copy.offset);
          copy.offset += count;
          byteBudget -= count * 4;
          if (copy.offset === data.length) { copy.channel += 1; copy.offset = 0; }
        }
        if (copy.channel < channels.length) return;
        const result = this.api.registerAsset(this.engine, assetId, copy.ptrArray, ptrs.length,
          channels[0].length, message.sampleRate, message.flags);
        if (result !== 1) throw new Error(`Kessho Product Core asset registration failed for asset ${assetId}: ${result}`);
        this.pendingAssetCopies.delete(assetId);
        this.pendingAssetCopyBytes -= copy.decodedBytes;
        this.assetAllocations.set(assetId, { ptrs, ptrArray: copy.ptrArray,
          decodedBytes: copy.decodedBytes, allocationBytes: copy.allocationBytes });
        this.assetDecodedBytes += copy.decodedBytes;
        this.assetAllocationBytes += copy.allocationBytes;
        this.port.postMessage({ type: 'asset-registration-complete', assetId });
      } catch (error) {
        this.cancelAssetCopy(assetId, error instanceof Error ? error.message : String(error));
        this.refreshViews();
      }
      // At most one admission allocation/finalization per active render block.
      if (this.assetRenderActive) return;
    }
  }

  freeAssetAllocation(assetId) {
    const allocation = this.assetAllocations.get(assetId);
    if (!allocation) return;
    allocation.ptrs.forEach((ptr) => this.api.free(ptr));
    this.api.free(allocation.ptrArray);
    this.assetAllocations.delete(assetId);
    this.assetDecodedBytes -= allocation.decodedBytes || 0;
    this.assetAllocationBytes -= allocation.allocationBytes || 0;
  }

  requestAssetRelease(assetId) {
    if (!Number.isInteger(assetId) || assetId <= 0) {
      throw new Error('Kessho Product Core asset unregistration missing required assetId');
    }
    this.cancelAssetCopy(assetId);
    if (!this.assetAllocations.has(assetId)) {
      this.port.postMessage({ type: 'asset-release-complete', assetId });
      return;
    }
    if (this.pendingAssetReleases.size === 0) {
      this.assetReleaseRetryCountdownBlocks = 0;
    }
    this.pendingAssetReleases.add(assetId);
  }

  retryPendingAssetReleases() {
    if (this.pendingAssetReleases.size === 0) {
      this.assetReleaseRetryCountdownBlocks = 0;
      return;
    }
    if (this.assetReleaseRetryCountdownBlocks > 0) {
      this.assetReleaseRetryCountdownBlocks -= 1;
      return;
    }
    this.assetReleaseRetryCountdownBlocks = this.assetReleaseRetryIntervalBlocks - 1;
    for (const assetId of this.pendingAssetReleases) {
      const result = this.api.unregisterAsset(this.engine, assetId);
      if (result === PRODUCT_ERROR_ASSET_IN_USE) continue;
      this.pendingAssetReleases.delete(assetId);
      if (result !== 1) {
        this.port.postMessage({ type: 'asset-release-failed', assetId, result });
        continue;
      }
      this.freeAssetAllocation(assetId);
      this.port.postMessage({ type: 'asset-release-complete', assetId });
    }
    if (this.pendingAssetReleases.size === 0) {
      this.assetReleaseRetryCountdownBlocks = 0;
    }
  }

  readUint64Number(byteOffset) {
    const low = this.view.getUint32(byteOffset, true);
    const high = this.view.getUint32(byteOffset + 4, true);
    return high * 4294967296 + low;
  }

  generatedCaptureModeName(mode) {
    if (mode === 1) return 'anchorWalker';
    if (mode === 2) return 'orbit';
    if (mode === 3) return 'randomChords';
    if (mode === 4) return 'randomNotes';
    if (mode === 5) return 'groove';
    return 'euclid';
  }

  readGeneratedSequencerCaptureEvents(skipEmpty = false) {
    if (!this.generatedCaptureEventsPtr || !this.generatedCaptureOverflowPtr) {
      return {
        events: [],
        overflowCount: 0,
      };
    }
    this.view.setUint32(this.generatedCaptureOverflowPtr, 0, true);
    const count = this.api.drainGeneratedSequencerCaptureEvents(
      this.engine,
      this.generatedCaptureEventsPtr,
      GENERATED_CAPTURE_EVENT_CAPACITY,
      this.generatedCaptureOverflowPtr,
    );
    const safeCount = Math.max(0, Math.min(GENERATED_CAPTURE_EVENT_CAPACITY, Number(count) || 0));
    const overflowCount = this.view.getUint32(this.generatedCaptureOverflowPtr, true);
    if (skipEmpty && !safeCount && !overflowCount) return null;
    const events = [];
    for (let index = 0; index < safeCount; index += 1) {
      const ptr = this.generatedCaptureEventsPtr + index * GENERATED_CAPTURE_EVENT_BYTES;
      const sourceStepIndex = this.view.getInt32(ptr + 40, true);
      const sourceLayerIndex = this.view.getInt32(ptr + 44, true);
      const sourceNoteIndex = this.view.getInt32(ptr + 48, true);
      const targetStepIndex = this.view.getInt32(ptr + 52, true);
      const targetStepFloat = this.view.getFloat32(ptr + 56, true);
      const nudge = this.view.getFloat32(ptr + 60, true);
      const attackId = this.readUint64Number(ptr + 64);
      events.push({
        eventId: this.readUint64Number(ptr),
        absoluteSample: this.readUint64Number(ptr + 8),
        sourceLaneIndex: this.view.getUint32(ptr + 16, true),
        sourceMode: this.generatedCaptureModeName(this.view.getUint32(ptr + 20, true)),
        targetSourceId: this.view.getUint32(ptr + 24, true),
        midiNote: this.view.getFloat32(ptr + 28, true),
        velocity: this.view.getFloat32(ptr + 32, true),
        gateSeconds: this.view.getFloat32(ptr + 36, true),
        sourceStepIndex: sourceStepIndex >= 0 ? sourceStepIndex : null,
        sourceLayerIndex: sourceLayerIndex >= 0 ? sourceLayerIndex : null,
        sourceNoteIndex: sourceNoteIndex >= 0 ? sourceNoteIndex : null,
        targetStepIndex: targetStepIndex >= 0 ? targetStepIndex : null,
        targetStepFloat: Number.isFinite(targetStepFloat) && targetStepFloat >= 0 ? targetStepFloat : null,
        nudge: Number.isFinite(nudge) ? Math.max(-1, Math.min(1, nudge)) : 0,
        attackId,
      });
    }
    return {
      events,
      overflowCount,
    };
  }

  maskHas(low, high, step) {
    if (step < 32) return (low & (1 << step)) !== 0;
    return (high & (1 << (step - 32))) !== 0;
  }

  highestMaskStep(low, high) {
    for (let step = SEQUENCER_UI_STATE_STEPS - 1; step >= 0; step -= 1) {
      if (this.maskHas(low, high, step)) return step;
    }
    return -1;
  }

  readToggleOverrides(ptr, setLow, setHigh, valueLow, valueHigh) {
    const toggles = [];
    for (let step = 0; step < SEQUENCER_UI_STATE_STEPS; step += 1) {
      if (this.maskHas(setLow, setHigh, step)) {
        toggles.push([step, this.maskHas(valueLow, valueHigh, step)]);
      }
    }
    return toggles;
  }

  readFloatOverrides(ptr, setLow, setHigh, valuesOffset) {
    const lastStep = this.highestMaskStep(setLow, setHigh);
    if (lastStep < 0) return null;
    const values = [];
    for (let step = 0; step <= lastStep; step += 1) {
      values.push(this.view.getFloat32(ptr + valuesOffset + step * 4, true));
    }
    return values;
  }

  readUintOverrides(ptr, setLow, setHigh, valuesOffset) {
    const lastStep = this.highestMaskStep(setLow, setHigh);
    if (lastStep < 0) return null;
    const values = [];
    for (let step = 0; step <= lastStep; step += 1) {
      values.push(this.view.getUint32(ptr + valuesOffset + step * 4, true));
    }
    return values;
  }

  readTrigConditionOverrides(ptr, setLow, setHigh) {
    const lastStep = this.highestMaskStep(setLow, setHigh);
    if (lastStep < 0) return null;
    const values = [];
    for (let step = 0; step <= lastStep; step += 1) {
      values.push([
        this.view.getUint32(ptr + 696 + step * 4, true),
        this.view.getUint32(ptr + 952 + step * 4, true),
      ]);
    }
    return values;
  }

  readUint32Array(ptr, valuesOffset, count) {
    const values = [];
    for (let index = 0; index < count; index += 1) {
      values.push(this.view.getUint32(ptr + valuesOffset + index * 4, true));
    }
    return values;
  }

  readSequencerLaneUiState(ptr) {
    const stepSetLow = this.view.getUint32(ptr + 28, true);
    const stepSetHigh = this.view.getUint32(ptr + 32, true);
    return {
      enabled: this.view.getUint32(ptr, true) !== 0,
      targetSourceId: this.view.getUint32(ptr + 4, true),
      stepCount: this.view.getUint32(ptr + 8, true),
      fillCount: this.view.getUint32(ptr + 12, true),
      rotation: this.view.getInt32(ptr + 16, true),
      clockDivision: this.view.getUint32(ptr + 20, true),
      mutationFlags: this.view.getUint32(ptr + 24, true),
      triggerToggles: this.readToggleOverrides(
        ptr,
        stepSetLow,
        stepSetHigh,
        this.view.getUint32(ptr + 36, true),
        this.view.getUint32(ptr + 40, true),
      ),
      probabilityOverrideSetLow: this.view.getUint32(ptr + 44, true),
      probabilityOverrideSetHigh: this.view.getUint32(ptr + 48, true),
      ratchetOverrideSetLow: this.view.getUint32(ptr + 52, true),
      ratchetOverrideSetHigh: this.view.getUint32(ptr + 56, true),
      trigConditionOverrideSetLow: this.view.getUint32(ptr + 60, true),
      trigConditionOverrideSetHigh: this.view.getUint32(ptr + 64, true),
      midiNoteOverrideSetLow: this.view.getUint32(ptr + 68, true),
      midiNoteOverrideSetHigh: this.view.getUint32(ptr + 72, true),
      expressionOverrideSetLow: this.view.getUint32(ptr + 76, true),
      expressionOverrideSetHigh: this.view.getUint32(ptr + 80, true),
      morphOverrideSetLow: this.view.getUint32(ptr + 84, true),
      morphOverrideSetHigh: this.view.getUint32(ptr + 88, true),
      distanceOverrideSetLow: this.view.getUint32(ptr + 92, true),
      distanceOverrideSetHigh: this.view.getUint32(ptr + 96, true),
      nudgeOverrideSetLow: this.view.getUint32(ptr + 100, true),
      nudgeOverrideSetHigh: this.view.getUint32(ptr + 104, true),
      stepValueConfigEnabledMask: this.view.getUint32(ptr + 108, true),
      stepValueConfigSteps: this.readUint32Array(ptr, 112, 9),
      stepValueConfigDirections: this.readUint32Array(ptr, 148, 9),
      stepValueConfigFollowTriggerHitsMask: this.view.getUint32(ptr + 3296, true),
      expressionRangeSetLow: this.view.getUint32(ptr + 2488, true),
      expressionRangeSetHigh: this.view.getUint32(ptr + 2492, true),
      morphRangeSetLow: this.view.getUint32(ptr + 2496, true),
      morphRangeSetHigh: this.view.getUint32(ptr + 2500, true),
      distanceRangeSetLow: this.view.getUint32(ptr + 2504, true),
      distanceRangeSetHigh: this.view.getUint32(ptr + 2508, true),
      probability: this.readFloatOverrides(
        ptr,
        this.view.getUint32(ptr + 44, true),
        this.view.getUint32(ptr + 48, true),
        184,
      ),
      ratchet: this.readUintOverrides(
        ptr,
        this.view.getUint32(ptr + 52, true),
        this.view.getUint32(ptr + 56, true),
        440,
      ),
      trigCondition: this.readTrigConditionOverrides(
        ptr,
        this.view.getUint32(ptr + 60, true),
        this.view.getUint32(ptr + 64, true),
      ),
      midiNote: this.readFloatOverrides(
        ptr,
        this.view.getUint32(ptr + 68, true),
        this.view.getUint32(ptr + 72, true),
        1208,
      ),
      expression: this.readFloatOverrides(
        ptr,
        this.view.getUint32(ptr + 76, true),
        this.view.getUint32(ptr + 80, true),
        1464,
      ),
      morph: this.readFloatOverrides(
        ptr,
        this.view.getUint32(ptr + 84, true),
        this.view.getUint32(ptr + 88, true),
        1720,
      ),
      distance: this.readFloatOverrides(
        ptr,
        this.view.getUint32(ptr + 92, true),
        this.view.getUint32(ptr + 96, true),
        1976,
      ),
      nudge: this.readFloatOverrides(
        ptr,
        this.view.getUint32(ptr + 100, true),
        this.view.getUint32(ptr + 104, true),
        2232,
      ),
      expressionRangeMaxes: this.readFloatOverrides(
        ptr,
        this.view.getUint32(ptr + 2488, true),
        this.view.getUint32(ptr + 2492, true),
        2512,
      ),
      morphRangeMaxes: this.readFloatOverrides(
        ptr,
        this.view.getUint32(ptr + 2496, true),
        this.view.getUint32(ptr + 2500, true),
        2768,
      ),
      distanceRangeMaxes: this.readFloatOverrides(
        ptr,
        this.view.getUint32(ptr + 2504, true),
        this.view.getUint32(ptr + 2508, true),
        3024,
      ),
      swing: this.view.getFloat32(ptr + 3280, true),
      baseMidiNote: this.view.getFloat32(ptr + 3284, true),
      noteRangeMin: this.view.getFloat32(ptr + 3288, true),
      noteRangeMax: this.view.getFloat32(ptr + 3292, true),
    };
  }

  readSequencerUiState(revision) {
    if (!this.sequencerUiStatePtr || this.api.copySequencerUiState(this.engine, this.sequencerUiStatePtr) !== 1) {
      return null;
    }
    const ptr = this.sequencerUiStatePtr;
    const synthLanes = [];
    const drumLanes = [];
    const synthLaneChanges = [];
    const drumLaneChanges = [];
    const readChange = (offset, lane) => ({
      revision: this.view.getUint32(ptr + offset + lane * 12, true),
      changeKind: this.view.getUint32(ptr + offset + lane * 12 + 4, true),
      homeCaptureToken: this.view.getUint32(ptr + offset + lane * 12 + 8, true),
    });
    for (let lane = 0; lane < SEQUENCER_UI_STATE_LANES; lane += 1) {
      synthLanes.push(this.readSequencerLaneUiState(ptr + SEQUENCER_UI_SYNTH_LANES_OFFSET + lane * SEQUENCER_UI_LANE_BYTES));
      drumLanes.push(this.readSequencerLaneUiState(ptr + SEQUENCER_UI_DRUM_LANES_OFFSET + lane * SEQUENCER_UI_LANE_BYTES));
      synthLaneChanges.push(readChange(SEQUENCER_UI_SYNTH_CHANGES_OFFSET, lane));
      drumLaneChanges.push(readChange(SEQUENCER_UI_DRUM_CHANGES_OFFSET, lane));
    }
    this.lastSequencerUiStateRevision = revision;
    this.lastSequencerUiState = {
      schemaHash: this.view.getUint32(ptr, true),
      revision: this.view.getUint32(ptr + 4, true),
      synthLaneCount: this.view.getUint32(ptr + 8, true),
      drumLaneCount: this.view.getUint32(ptr + 12, true),
      evolutionAmount: this.view.getFloat32(ptr + 16, true),
      evolutionState: this.view.getUint32(ptr + 20, true),
      lastChangedTargetId: this.view.getUint32(ptr + 24, true),
      lastChangedLaneIndex: this.view.getUint32(ptr + 28, true),
      lastChangeKind: this.view.getUint32(ptr + 32, true),
      synthLanes,
      drumLanes,
      synthLaneChanges,
      drumLaneChanges,
    };
    return this.lastSequencerUiState;
  }

  readTelemetry() {
    if (
      !this.telemetryPtr ||
      this.api.refreshTelemetry(this.engine) !== 1 ||
      this.api.copyTelemetry(this.engine, this.telemetryPtr) !== 1
    ) {
      return null;
    }
    this.flushPerfWindow();
    this.flushOutputPeakWindow();
    this.flushStemPeakWindow();
    const ptr = this.telemetryPtr;
    const runtimeWalkValues = {};
    const runtimeWalkCount = Math.min(this.view.getUint32(ptr + 156, true), 96);
    for (let index = 0; index < runtimeWalkCount; index += 1) {
      const controlId = this.view.getUint32(ptr + 160 + index * 4, true);
      const value = this.view.getFloat32(ptr + 544 + index * 4, true);
      if (controlId !== 0) {
        runtimeWalkValues[controlId] = value;
      }
    }
    const sourcePresetIds = [];
    for (let index = 0; index < 8; index += 1) {
      sourcePresetIds.push(this.view.getUint32(ptr + 936 + index * 4, true));
    }
    const synthSequencerHitCounts = [];
    const synthSequencerCandidateCounts = [];
    const drumSequencerHitCounts = [];
    const synthSequencerCurrentSteps = [];
    const drumSequencerCurrentSteps = [];
    const synthArpCurrentSteps = [];
    const synthArpCurrentMidis = [];
    for (let index = 0; index < 16; index += 1) {
      synthSequencerHitCounts.push(this.view.getUint32(ptr + 1040 + index * 4, true));
      synthSequencerCandidateCounts.push(this.view.getUint32(ptr + TELEMETRY_SYNTH_CANDIDATE_COUNTS_OFFSET + index * 4, true));
      drumSequencerHitCounts.push(this.view.getUint32(ptr + 1104 + index * 4, true));
      synthSequencerCurrentSteps.push(this.view.getUint32(ptr + 1168 + index * 4, true));
      drumSequencerCurrentSteps.push(this.view.getUint32(ptr + 1232 + index * 4, true));
      synthArpCurrentSteps.push(this.view.getUint32(ptr + 1296 + index * 4, true));
      synthArpCurrentMidis.push(this.view.getFloat32(ptr + TELEMETRY_SYNTH_ARP_CURRENT_MIDIS_OFFSET + index * 4, true));
    }
    const sequencerUiStateRevision = this.view.getUint32(ptr + 988, true);
    const sequencerUiState =
      sequencerUiStateRevision !== 0 && sequencerUiStateRevision !== this.lastSequencerUiStateRevision
        ? this.readSequencerUiState(sequencerUiStateRevision)
        : null;
    const earthTextureDebugState = this.readEarthTextureDebugState(ptr);
    const productModulationDebug = this.readProductModulationDebug(ptr);
    const synthOrbitVisualLanes = this.readSynthOrbitVisualLanes(ptr);
    const synthAnchorWalkerVisualLanes = this.readSynthAnchorWalkerVisualLanes(ptr);
    // Capture owns the native ring while a session is active.  Draining here
    // would make hidden-page capture lose events before its dedicated stream
    // can publish them.
    const generatedSequencerCapture = this.recordedCapture
      ? { events: [], overflowCount: 0 }
      : this.readGeneratedSequencerCaptureEvents();
    return {
      schemaHash: this.view.getUint32(ptr, true),
      sampleRate: this.view.getFloat64(ptr + 8, true),
      blockSize: this.view.getUint32(ptr + 16, true),
      transportRunning: this.view.getUint32(ptr + 20, true) !== 0,
      absoluteSampleTime: this.readUint64Number(ptr + 24),
      beatPosition: this.view.getFloat64(ptr + 32, true),
      barIndex: this.readUint64Number(ptr + 40),
      phraseIndex: this.readUint64Number(ptr + 48),
      transportBpm: this.view.getFloat32(ptr + 14076, true),
      transportBeatsPerBar: this.view.getUint32(ptr + 14080, true),
      transportBarsPerPhrase: this.view.getUint32(ptr + 14084, true),
      transportPhraseSeconds: this.view.getFloat32(ptr + 14088, true),
      transportTransitionPending: this.view.getUint32(ptr + 14092, true) !== 0,
      transportPendingBpm: this.view.getFloat32(ptr + 14096, true),
      transportPendingBeatsPerBar: this.view.getUint32(ptr + 14100, true),
      transportPendingBarsPerPhrase: this.view.getUint32(ptr + 14104, true),
      transportPendingPhraseSeconds: this.view.getFloat32(ptr + 14108, true),
      transportPendingApplyFrame: this.readUint64Number(ptr + 14112),
      transportTransitionRevision: this.view.getUint32(ptr + 14120, true),
      transportPhraseProgress: this.view.getFloat32(ptr + 14124, true),
      sourceMorphAutomationEnabledMask: this.view.getUint32(ptr + 14128, true),
      sourceMorphValues: Array.from({ length: 11 }, (_, index) => this.view.getFloat32(ptr + 14132 + index * 4, true)),
      autoStopEnabled: this.view.getUint32(ptr + 14176, true) !== 0,
      autoStopTargetSampleFrame: this.readUint64Number(ptr + 14184),
      activeSources: this.view.getUint32(ptr + 56, true),
      activeVoices: this.view.getUint32(ptr + 60, true),
      activeAssets: this.view.getUint32(ptr + 64, true),
      activeGrains: this.view.getUint32(ptr + 68, true),
      renderCpuPercent: this.perfEnabled ? this.lastRenderCpuPercent : this.view.getFloat32(ptr + 72, true),
      renderCpuPeakPercent: this.perfEnabled ? this.lastRenderCpuPeakPercent : this.view.getFloat32(ptr + 76, true),
      renderP95Ms: this.perfEnabled ? this.lastRenderP95Ms : this.view.getFloat32(ptr + 80, true),
      renderP99Ms: this.perfEnabled ? this.lastRenderP99Ms : this.view.getFloat32(ptr + 84, true),
      missedQuantumCount: this.perfEnabled ? this.lastMissedQuantumCount : this.view.getUint32(ptr + 88, true),
      wasmHeapBytes: this.exports.memory.buffer.byteLength,
      decodedAssetBytes: this.assetDecodedBytes,
      assetAllocationBytes: this.assetAllocationBytes,
      sequencerEventCount: this.view.getUint32(ptr + 96, true),
      controlQueueDepth: this.view.getUint32(ptr + 100, true),
      assetMissingCount: this.view.getUint32(ptr + 104, true),
      lastErrorCode: this.view.getInt32(ptr + 108, true),
      journeyMorphRunning: this.view.getUint32(ptr + 112, true) !== 0,
      journeyMorphPhase: this.view.getFloat32(ptr + 116, true),
      harmonyRootMidi: this.view.getFloat32(ptr + 120, true),
      harmonyScaleId: this.view.getUint32(ptr + 124, true),
      harmonyTension: this.view.getFloat32(ptr + 128, true),
      harmonyChordDegree: this.view.getUint32(ptr + 132, true),
      harmonyChordMidi: [
        this.view.getFloat32(ptr + 136, true),
        this.view.getFloat32(ptr + 140, true),
        this.view.getFloat32(ptr + 144, true),
        this.view.getFloat32(ptr + 148, true),
      ],
      harmonyNotePoolMidi: Array.from({ length: this.view.getUint32(ptr + TELEMETRY_HARMONY_NOTE_POOL_OFFSET, true) }, (_, index) =>
        this.view.getFloat32(ptr + TELEMETRY_HARMONY_NOTE_POOL_OFFSET + 4 + index * 4, true)),
      harmonyNextNotePoolMidi: Array.from({ length: this.view.getUint32(ptr + TELEMETRY_HARMONY_NOTE_POOL_OFFSET + 36, true) }, (_, index) =>
        this.view.getFloat32(ptr + TELEMETRY_HARMONY_NOTE_POOL_OFFSET + 40 + index * 4, true)),
      harmonyNextSource: this.view.getUint32(ptr + TELEMETRY_HARMONY_NOTE_POOL_OFFSET + 72, true),
      harmonyNextStepIndex: this.view.getInt32(ptr + TELEMETRY_HARMONY_NOTE_POOL_OFFSET + 76, true),
      modulationRangeCount: this.view.getUint32(ptr + 152, true),
      runtimeWalkCount,
      runtimeWalkValues,
      fxRouteEffectiveAmounts: Array.from({ length: FX_ROUTE_COUNT }, (_, index) =>
        this.view.getFloat32(ptr + TELEMETRY_FX_ROUTE_EFFECTIVE_AMOUNTS_OFFSET + index * 4, true)),
      earthTextureDebugState,
      productModulationDebug,
      rngSeed: this.view.getUint32(ptr + 928, true),
      rngState: this.view.getUint32(ptr + 932, true),
      sourcePresetIds,
      masterInputPeak: this.view.getFloat32(ptr + 968, true),
      masterOutputPeak: this.view.getFloat32(ptr + 972, true),
      masterOutputRms: this.view.getFloat32(ptr + 976, true),
      masterLimiterGainReductionDb: this.view.getFloat32(ptr + 980, true),
      dynamicsSaturationDrive: this.view.getFloat32(ptr + 984, true),
      sequencerUiStateRevision,
      masterTruePeak: this.view.getFloat32(ptr + 992, true),
      masterTruePeakDbtp: this.view.getFloat32(ptr + 996, true),
      masterIntegratedLufs: this.view.getFloat32(ptr + 1000, true),
      granularWriteHeadPosition: this.view.getFloat32(ptr + 1004, true),
      granularVoicePositions: [
        this.view.getFloat32(ptr + 1008, true),
        this.view.getFloat32(ptr + 1012, true),
        this.view.getFloat32(ptr + 1016, true),
        this.view.getFloat32(ptr + 1020, true),
      ],
      granularVisualEvents: this.readGranularVisualEvents(ptr),
      pad1FilterFreq: this.view.getFloat32(ptr + 1024, true),
      pad1Lfo1Value: this.view.getFloat32(ptr + 1028, true),
      pad2FilterFreq: this.view.getFloat32(ptr + 1032, true),
      pad2Lfo1Value: this.view.getFloat32(ptr + 1036, true),
      synthSequencerHitCounts,
      synthSequencerCandidateCounts,
      synthVariationAttackSteps: this.view.getUint32(ptr + TELEMETRY_SYNTH_VARIATION_ATTACK_STEPS_OFFSET, true),
      drumSequencerHitCounts,
      synthSequencerCurrentSteps,
      drumSequencerCurrentSteps,
      synthArpCurrentSteps,
      synthArpCurrentMidis,
      grooveBars: Array.from({ length: 6 }, (_, index) => this.view.getUint16(ptr + TELEMETRY_GROOVE_OFFSET + index * 2, true)),
      grooveLoopPositions: this.view.getUint32(ptr + TELEMETRY_GROOVE_OFFSET + 12, true),
      sceneProgramRevision: this.view.getUint32(ptr + TELEMETRY_SCENE_OFFSET, true),
      scenePosition: this.view.getFloat32(ptr + TELEMETRY_SCENE_OFFSET + 4, true),
      routingMuteGroupRevision: this.view.getUint32(ptr + TELEMETRY_ROUTING_MUTE_GROUP_OFFSET, true),
      routingMuteGroupActiveSlot: this.view.getUint32(ptr + TELEMETRY_ROUTING_MUTE_GROUP_OFFSET + 4, true),
      routingMuteGroupNextSlot: this.view.getUint32(ptr + TELEMETRY_ROUTING_MUTE_GROUP_OFFSET + 8, true),
      routingMuteGroupMask: this.view.getUint32(ptr + TELEMETRY_ROUTING_MUTE_GROUP_OFFSET + 12, true),
      routingMuteGroupNextChangeFrame: Number(this.view.getBigUint64(ptr + TELEMETRY_ROUTING_MUTE_GROUP_OFFSET + 16, true)),
      routingMuteGroupTransitionProgress: this.view.getFloat32(ptr + TELEMETRY_ROUTING_MUTE_GROUP_OFFSET + 24, true),
      routingMuteGroupsEnabled: this.view.getUint32(ptr + TELEMETRY_ROUTING_MUTE_GROUP_OFFSET + 28, true) !== 0,
      routingMuteGroupTraceRevision: this.view.getUint32(ptr + TELEMETRY_ROUTING_MUTE_GROUP_OFFSET + 32, true),
      autoCycleRevision: this.view.getUint32(ptr + TELEMETRY_AUTO_CYCLE_OFFSET, true),
      autoCyclePhase: this.view.getUint32(ptr + TELEMETRY_AUTO_CYCLE_OFFSET + 4, true),
      autoCyclePosition: this.view.getFloat32(ptr + TELEMETRY_AUTO_CYCLE_OFFSET + 8, true),
      autoCyclePhaseStartFrame: this.readUint64Number(ptr + TELEMETRY_AUTO_CYCLE_OFFSET + 12),
      autoCyclePhaseEndFrame: this.readUint64Number(ptr + TELEMETRY_AUTO_CYCLE_OFFSET + 20),
      autoCycleTransitionCount: this.view.getUint32(ptr + TELEMETRY_AUTO_CYCLE_OFFSET + 28, true),
      autoCycleEnabled: this.view.getUint32(ptr + TELEMETRY_AUTO_CYCLE_OFFSET + 32, true) !== 0,
      journeyScheduleRevision: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET, true),
      journeySchedulePhase: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 4, true),
      journeyCurrentNodeIndex: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 8, true),
      journeyNextNodeIndex: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 12, true),
      journeyScheduleIndex: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 16, true),
      journeyLoopIndex: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 20, true),
      journeyHoldProgress: this.view.getFloat32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 24, true),
      journeyMorphProgress: this.view.getFloat32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 28, true),
      journeyPreparedTotalFrames: this.readUint64Number(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 32),
      journeyTransitionCount: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 40, true),
      journeyScheduleRunning: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 44, true) !== 0,
      journeyRngStateAfterPlan: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 48, true),
      journeyScheduleEntryCount: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 52, true),
      synthOrbitVisualLanes,
      synthAnchorWalkerVisualLanes,
      generatedSequencerCaptureEvents: generatedSequencerCapture.events,
      generatedSequencerCaptureOverflowCount: generatedSequencerCapture.overflowCount,
      sequencerUiState,
      sequencerUiChangeDice: SEQUENCER_UI_CHANGE_DICE,
      sequencerUiChangeResetHome: SEQUENCER_UI_CHANGE_RESET_HOME,
      sequencerUiChangeEvolution: SEQUENCER_UI_CHANGE_EVOLUTION,
      sequencerUiChangePerformance: SEQUENCER_UI_CHANGE_PERFORMANCE,
      workletOutputPeak: this.lastOutputPeak,
      workletStemPeaks: this.lastStemPeaks,
      workletGraphTapPeaks: this.lastGraphTapPeaks,
      workletMasterStemPeak: this.lastStemPeaks[0] || 0,
      workletPadStemPeak: this.lastStemPeaks[1] || 0,
      workletLeadStemPeak: Math.max(this.lastStemPeaks[3] || 0, this.lastStemPeaks[4] || 0),
      workletFxStemPeak: this.lastStemPeaks[8] || 0,
    };
  }

  readEarthTextureDebugState(ptr) {
    const keys = ['waves', 'birds', 'birds2', 'frogs'];
    const state = {};
    for (let index = 0; index < EARTH_TEXTURE_CAPACITY; index += 1) {
      const base = ptr + TELEMETRY_EARTH_OFFSET;
      const assetId = this.view.getUint32(base + index * 4, true);
      const flags = this.view.getUint32(base + 16 + index * 4, true);
      const inactiveReasonCode = this.view.getUint32(base + 32 + index * 4, true);
      const activeSliceCount = this.view.getUint32(base + 48 + index * 4, true);
      const playingSliceCount = this.view.getUint32(base + 64 + index * 4, true);
      const lastSliceId = this.view.getUint32(base + 80 + index * 4, true);
      const seed = this.view.getUint32(base + 96 + index * 4, true);
      const offset = this.view.getFloat32(base + 112 + index * 4, true);
      const startTime = this.view.getFloat32(base + 128 + index * 4, true);
      const sliceDuration = this.view.getFloat32(base + 144 + index * 4, true);
      const outputDuration = this.view.getFloat32(base + 160 + index * 4, true);
      const detuneCents = this.view.getFloat32(base + 176 + index * 4, true);
      const speedMultiplier = this.view.getFloat32(base + 192 + index * 4, true);
      const totalRate = this.view.getFloat32(base + 208 + index * 4, true);
      const density = this.view.getFloat32(base + 224 + index * 4, true);
      const fadeTime = this.view.getFloat32(base + 240 + index * 4, true);
      const assetDuration = this.view.getFloat32(base + 256 + index * 4, true);
      const maxOffset = this.view.getFloat32(base + 272 + index * 4, true);
      const active = (flags & 1) !== 0;
      const inactiveReason = active ? null : this.earthTextureInactiveReason(inactiveReasonCode);
      const parityFixture = (flags & 2) !== 0;
      const useTextureSlices = !parityFixture && (
        active ||
        inactiveReasonCode === 5 ||
        inactiveReasonCode === 9
      );
      const key = keys[index];
      state[key] = {
        fileName: this.earthTextureAssetLabel(assetId),
        assetId,
        active,
        inactiveReason,
        parityFixture,
        textureParamsAvailable: (flags & 4) !== 0,
        useTextureSlices,
        assetTooShortForRequestedSlice: inactiveReasonCode === 5 || (
          assetDuration > 0 &&
          maxOffset <= 0.0001 &&
          useTextureSlices
        ),
        assetDuration,
        maxOffset,
        seed,
        sliceDuration,
        fadeTime,
        density,
        strideSeconds: 0,
        nowTime: this.view.getFloat64(ptr + 8, true) > 0
          ? this.readUint64Number(ptr + 24) / this.view.getFloat64(ptr + 8, true)
          : 0,
        activeSliceCount,
        playingSliceCount,
        activeSlices: lastSliceId === 0 ? [] : [{
          id: lastSliceId,
          startTime,
          endTime: startTime + Math.max(0, outputDuration),
          offset,
          bufferDuration: assetDuration,
          outputDuration,
          detuneCents,
          speedMultiplier,
          totalRate,
          isPlaying: playingSliceCount > 0,
        }],
      };
    }
    return state;
  }

  earthTextureAssetLabel(assetId) {
    switch (assetId) {
      case 7101: return 'Ghetary-Waves-Rocks_120s_m_441_cl-normalized.ogg';
      case 7102: return 'Alps Birds 2_noiseremoval_441_m.ogg';
      case 7105: return 'Fujian Birds 2_441_m_normalized.ogg';
      case 7103: return 'Fujian_Frogs_m_441_normalized.ogg';
      default: return assetId ? `asset:${assetId}` : 'unassigned';
    }
  }

  earthTextureInactiveReason(code) {
    switch (code) {
      case 0: return null;
      case 1: return 'texture params missing';
      case 2: return 'parity fixture enabled';
      case 3: return 'asset not registered';
      case 4: return 'asset not found';
      case 5: return 'asset too short for offset variation';
      case 6: return 'source disabled';
      case 7: return 'slot muted';
      case 8: return 'density zero';
      case 9: return 'voice budget exceeded';
      default: return `inactive reason ${code}`;
    }
  }

  readProductModulationDebug(ptr) {
    const count = Math.min(this.view.getUint32(ptr + TELEMETRY_MODULATION_DEBUG_COUNT_OFFSET, true), MODULATION_DEBUG_CAPACITY);
    const randomWalk = [];
    const sampleHold = [];
    const uintBase = ptr + TELEMETRY_MODULATION_DEBUG_OFFSET;
    const floatBase = uintBase + MODULATION_DEBUG_CAPACITY * 9 * 4;
    const triggerFrameBase = ptr + TELEMETRY_MODULATION_DEBUG_LAST_TRIGGER_FRAME_OFFSET;
    for (let index = 0; index < count; index += 1) {
      const modeId = this.view.getUint32(uintBase + MODULATION_DEBUG_CAPACITY * 3 * 4 + index * 4, true);
      const entry = {
        controlId: this.view.getUint32(uintBase + index * 4, true),
        targetId: this.view.getUint32(uintBase + MODULATION_DEBUG_CAPACITY * 1 * 4 + index * 4, true),
        paramId: this.view.getUint32(uintBase + MODULATION_DEBUG_CAPACITY * 2 * 4 + index * 4, true),
        mode: modeId === 2 ? 'randomWalk' : modeId === 1 ? 'sampleHold' : modeId === 0 ? 'off' : `mode:${modeId}`,
        triggerBus: this.view.getUint32(uintBase + MODULATION_DEBUG_CAPACITY * 4 * 4 + index * 4, true),
        triggerCounter: this.view.getUint32(uintBase + MODULATION_DEBUG_CAPACITY * 5 * 4 + index * 4, true),
        seed: this.view.getUint32(uintBase + MODULATION_DEBUG_CAPACITY * 6 * 4 + index * 4, true),
        randomWalkGlobal: this.view.getUint32(uintBase + MODULATION_DEBUG_CAPACITY * 7 * 4 + index * 4, true) !== 0,
        lastTriggerSource: this.view.getUint32(uintBase + MODULATION_DEBUG_CAPACITY * 8 * 4 + index * 4, true),
        min: this.view.getFloat32(floatBase + index * 4, true),
        max: this.view.getFloat32(floatBase + MODULATION_DEBUG_CAPACITY * 1 * 4 + index * 4, true),
        currentValue: this.view.getFloat32(floatBase + MODULATION_DEBUG_CAPACITY * 2 * 4 + index * 4, true),
        normalizedPosition: this.view.getFloat32(floatBase + MODULATION_DEBUG_CAPACITY * 3 * 4 + index * 4, true),
        speed: this.view.getFloat32(floatBase + MODULATION_DEBUG_CAPACITY * 4 * 4 + index * 4, true),
        lastTriggerFrame: this.readUint64Number(triggerFrameBase + index * 8),
      };
      if (entry.mode === 'randomWalk') randomWalk.push(entry);
      if (entry.mode === 'sampleHold') sampleHold.push(entry);
    }
    return { randomWalk, sampleHold };
  }

  readGranularWaveform(includeGranularWaveform) {
    if (!includeGranularWaveform || !this.granularWaveformPtr || !this.api.copyGranularWaveform) {
      this.granularWaveformReportCounter = 0;
      return null;
    }
    this.granularWaveformReportCounter += 1;
    if (this.granularWaveformReportCounter < GRANULAR_WAVEFORM_SKIP) {
      return null;
    }
    this.granularWaveformReportCounter = 0;
    if (this.api.copyGranularWaveform(this.engine, this.granularWaveformPtr, GRANULAR_WAVEFORM_BINS) !== 1) {
      return null;
    }
    const start = this.granularWaveformPtr >> 2;
    return new Float32Array(this.heapF32.subarray(start, start + GRANULAR_WAVEFORM_BINS));
  }

  readGranularVisualEvents(ptr) {
    const count = Math.min(
      this.view.getUint32(ptr + TELEMETRY_GRANULAR_VISUAL_EVENT_COUNT_OFFSET, true),
      GRANULAR_VISUAL_EVENT_CAPACITY,
    );
    if (count <= 0) return [];
    const events = [];
    for (let index = 0; index < count; index += 1) {
      const offset = ptr + TELEMETRY_GRANULAR_VISUAL_EVENTS_OFFSET + index * GRANULAR_VISUAL_EVENT_BYTES;
      events.push({
        position: this.view.getFloat32(offset, true),
        pan: this.view.getFloat32(offset + 4, true),
        pitch: this.view.getFloat32(offset + 8, true),
        gain: this.view.getFloat32(offset + 12, true),
        lengthMs: this.view.getFloat32(offset + 16, true),
        voice: this.view.getInt32(offset + 20, true),
        flags: this.view.getInt32(offset + 24, true),
        cloudStyle: this.view.getInt32(offset + 28, true),
      });
    }
    return events;
  }

  readSynthOrbitVisualLanes(ptr) {
    const lanes = [];
    for (let laneIndex = 0; laneIndex < ORBIT_VISUAL_LANES; laneIndex += 1) {
      const noteCount = Math.min(
        this.view.getUint32(ptr + TELEMETRY_SYNTH_ORBIT_NOTE_COUNTS_OFFSET + laneIndex * 4, true),
        ORBIT_VISUAL_NOTES,
      );
      if (noteCount <= 0) {
        lanes.push(null);
        continue;
      }
      const noteAngles = [];
      const noteFlashes = [];
      const noteBase = laneIndex * ORBIT_VISUAL_NOTES;
      for (let noteIndex = 0; noteIndex < noteCount; noteIndex += 1) {
        const offset = (noteBase + noteIndex) * 4;
        noteAngles.push(this.view.getFloat32(ptr + TELEMETRY_SYNTH_ORBIT_NOTE_ANGLES_OFFSET + offset, true));
        noteFlashes.push(this.view.getFloat32(ptr + TELEMETRY_SYNTH_ORBIT_NOTE_FLASHES_OFFSET + offset, true));
      }
      lanes.push({
        noteCount,
        baseAngle: this.view.getFloat32(ptr + TELEMETRY_SYNTH_ORBIT_BASE_ANGLES_OFFSET + laneIndex * 4, true),
        noteAngles,
        noteFlashes,
      });
    }
    return lanes;
  }

  anchorWalkerBoundaryEventName(code) {
    switch (code) {
      case 1: return 'foldTop';
      case 2: return 'foldBottom';
      case 3: return 'wrapTop';
      case 4: return 'wrapBottom';
      case 5: return 'clampTop';
      case 6: return 'clampBottom';
      default: return 'none';
    }
  }

  readSynthAnchorWalkerVisualLanes(ptr) {
    const lanes = [];
    for (let laneIndex = 0; laneIndex < ANCHOR_WALKER_VISUAL_LANES; laneIndex += 1) {
      const flags = this.view.getUint32(ptr + TELEMETRY_SYNTH_ANCHOR_WALKER_FLAGS_OFFSET + laneIndex * 4, true);
      const outputCount = Math.min(
        this.view.getUint32(ptr + TELEMETRY_SYNTH_ANCHOR_WALKER_OUTPUT_COUNTS_OFFSET + laneIndex * 4, true),
        ANCHOR_WALKER_VISUAL_OUTPUTS,
      );
      if (flags === 0 && outputCount <= 0) {
        lanes.push(null);
        continue;
      }
      const outputs = [];
      const outputBase = laneIndex * ANCHOR_WALKER_VISUAL_OUTPUTS;
      for (let outputIndex = 0; outputIndex < outputCount; outputIndex += 1) {
        const offset = (outputBase + outputIndex) * 4;
        outputs.push({
          slotIndex: outputIndex,
          midi: this.view.getFloat32(ptr + TELEMETRY_SYNTH_ANCHOR_WALKER_OUTPUT_MIDIS_OFFSET + offset, true),
          velocity: this.view.getFloat32(ptr + TELEMETRY_SYNTH_ANCHOR_WALKER_OUTPUT_VELOCITIES_OFFSET + offset, true),
        });
      }
      lanes.push({
        enabled: (flags & ANCHOR_WALKER_VISUAL_FLAG_ENABLED) !== 0,
        gestureHeld: (flags & ANCHOR_WALKER_VISUAL_FLAG_GESTURE_HELD) !== 0,
        cursorValid: (flags & ANCHOR_WALKER_VISUAL_FLAG_CURSOR_VALID) !== 0,
        anchorValid: (flags & ANCHOR_WALKER_VISUAL_FLAG_ANCHOR_VALID) !== 0,
        walking: (flags & ANCHOR_WALKER_VISUAL_FLAG_WALKING) !== 0,
        cursorDegree: this.view.getInt32(ptr + TELEMETRY_SYNTH_ANCHOR_WALKER_CURSOR_DEGREES_OFFSET + laneIndex * 4, true),
        lastGestureDelta: this.view.getInt32(ptr + TELEMETRY_SYNTH_ANCHOR_WALKER_LAST_GESTURE_DELTAS_OFFSET + laneIndex * 4, true),
        boundaryEvent: this.anchorWalkerBoundaryEventName(
          this.view.getUint32(ptr + TELEMETRY_SYNTH_ANCHOR_WALKER_BOUNDARY_EVENTS_OFFSET + laneIndex * 4, true),
        ),
        anchorMidi: this.view.getFloat32(ptr + TELEMETRY_SYNTH_ANCHOR_WALKER_ANCHOR_MIDIS_OFFSET + laneIndex * 4, true),
        cursorMidi: this.view.getFloat32(ptr + TELEMETRY_SYNTH_ANCHOR_WALKER_CURSOR_MIDIS_OFFSET + laneIndex * 4, true),
        previousCursorMidi: this.view.getFloat32(ptr + TELEMETRY_SYNTH_ANCHOR_WALKER_PREVIOUS_CURSOR_MIDIS_OFFSET + laneIndex * 4, true),
        outputMidis: outputs,
      });
    }
    return lanes;
  }

  readVisualTelemetry(includeGranularWaveform = false) {
    if (
      !this.telemetryPtr ||
      this.api.refreshTelemetry(this.engine) !== 1 ||
      this.api.copyTelemetry(this.engine, this.telemetryPtr) !== 1
    ) {
      return null;
    }
    const ptr = this.telemetryPtr;
    const runtimeWalkValues = {};
    const runtimeWalkCount = Math.min(this.view.getUint32(ptr + 156, true), 96);
    for (let index = 0; index < runtimeWalkCount; index += 1) {
      const controlId = this.view.getUint32(ptr + 160 + index * 4, true);
      const value = this.view.getFloat32(ptr + 544 + index * 4, true);
      if (controlId !== 0) {
        runtimeWalkValues[controlId] = value;
      }
    }
    const synthSequencerHitCounts = [];
    const synthSequencerCandidateCounts = [];
    const drumSequencerHitCounts = [];
    const synthSequencerCurrentSteps = [];
    const drumSequencerCurrentSteps = [];
    const synthArpCurrentSteps = [];
    const synthArpCurrentMidis = [];
    for (let index = 0; index < 16; index += 1) {
      synthSequencerHitCounts.push(this.view.getUint32(ptr + 1040 + index * 4, true));
      synthSequencerCandidateCounts.push(this.view.getUint32(ptr + TELEMETRY_SYNTH_CANDIDATE_COUNTS_OFFSET + index * 4, true));
      drumSequencerHitCounts.push(this.view.getUint32(ptr + 1104 + index * 4, true));
      synthSequencerCurrentSteps.push(this.view.getUint32(ptr + 1168 + index * 4, true));
      drumSequencerCurrentSteps.push(this.view.getUint32(ptr + 1232 + index * 4, true));
      synthArpCurrentSteps.push(this.view.getUint32(ptr + 1296 + index * 4, true));
      synthArpCurrentMidis.push(this.view.getFloat32(ptr + TELEMETRY_SYNTH_ARP_CURRENT_MIDIS_OFFSET + index * 4, true));
    }
    const telemetry = {
      schemaHash: this.view.getUint32(ptr, true),
      transportRunning: this.view.getUint32(ptr + 20, true) !== 0,
      absoluteSampleTime: this.readUint64Number(ptr + 24),
      beatPosition: this.view.getFloat64(ptr + 32, true),
      transportBpm: this.view.getFloat32(ptr + 14076, true),
      transportBeatsPerBar: this.view.getUint32(ptr + 14080, true),
      transportBarsPerPhrase: this.view.getUint32(ptr + 14084, true),
      transportPhraseSeconds: this.view.getFloat32(ptr + 14088, true),
      transportTransitionPending: this.view.getUint32(ptr + 14092, true) !== 0,
      transportPendingBpm: this.view.getFloat32(ptr + 14096, true),
      transportPendingBeatsPerBar: this.view.getUint32(ptr + 14100, true),
      transportPendingBarsPerPhrase: this.view.getUint32(ptr + 14104, true),
      transportPendingPhraseSeconds: this.view.getFloat32(ptr + 14108, true),
      transportPendingApplyFrame: this.readUint64Number(ptr + 14112),
      transportTransitionRevision: this.view.getUint32(ptr + 14120, true),
      transportPhraseProgress: this.view.getFloat32(ptr + 14124, true),
      sourceMorphAutomationEnabledMask: this.view.getUint32(ptr + 14128, true),
      sourceMorphValues: Array.from({ length: 11 }, (_, index) => this.view.getFloat32(ptr + 14132 + index * 4, true)),
      autoStopEnabled: this.view.getUint32(ptr + 14176, true) !== 0,
      autoStopTargetSampleFrame: this.readUint64Number(ptr + 14184),
      activeGrains: this.view.getUint32(ptr + 68, true),
      runtimeWalkCount,
      runtimeWalkValues,
      fxRouteEffectiveAmounts: Array.from({ length: FX_ROUTE_COUNT }, (_, index) =>
        this.view.getFloat32(ptr + TELEMETRY_FX_ROUTE_EFFECTIVE_AMOUNTS_OFFSET + index * 4, true)),
      masterInputPeak: this.view.getFloat32(ptr + 968, true),
      masterOutputPeak: this.view.getFloat32(ptr + 972, true),
      masterOutputRms: this.view.getFloat32(ptr + 976, true),
      dynamicsSaturationDrive: this.view.getFloat32(ptr + 984, true),
      masterTruePeak: this.view.getFloat32(ptr + 992, true),
      granularWriteHeadPosition: this.view.getFloat32(ptr + 1004, true),
      granularVoicePositions: [
        this.view.getFloat32(ptr + 1008, true),
        this.view.getFloat32(ptr + 1012, true),
        this.view.getFloat32(ptr + 1016, true),
        this.view.getFloat32(ptr + 1020, true),
      ],
      granularVisualEvents: this.readGranularVisualEvents(ptr),
      pad1FilterFreq: this.view.getFloat32(ptr + 1024, true),
      pad1Lfo1Value: this.view.getFloat32(ptr + 1028, true),
      pad2FilterFreq: this.view.getFloat32(ptr + 1032, true),
      pad2Lfo1Value: this.view.getFloat32(ptr + 1036, true),
      synthSequencerHitCounts,
      synthSequencerCandidateCounts,
      synthVariationAttackSteps: this.view.getUint32(ptr + TELEMETRY_SYNTH_VARIATION_ATTACK_STEPS_OFFSET, true),
      drumSequencerHitCounts,
      synthSequencerCurrentSteps,
      drumSequencerCurrentSteps,
      synthArpCurrentSteps,
      synthArpCurrentMidis,
      grooveBars: Array.from({ length: 6 }, (_, index) => this.view.getUint16(ptr + TELEMETRY_GROOVE_OFFSET + index * 2, true)),
      grooveLoopPositions: this.view.getUint32(ptr + TELEMETRY_GROOVE_OFFSET + 12, true),
      sceneProgramRevision: this.view.getUint32(ptr + TELEMETRY_SCENE_OFFSET, true),
      scenePosition: this.view.getFloat32(ptr + TELEMETRY_SCENE_OFFSET + 4, true),
      routingMuteGroupRevision: this.view.getUint32(ptr + TELEMETRY_ROUTING_MUTE_GROUP_OFFSET, true),
      routingMuteGroupActiveSlot: this.view.getUint32(ptr + TELEMETRY_ROUTING_MUTE_GROUP_OFFSET + 4, true),
      routingMuteGroupNextSlot: this.view.getUint32(ptr + TELEMETRY_ROUTING_MUTE_GROUP_OFFSET + 8, true),
      routingMuteGroupMask: this.view.getUint32(ptr + TELEMETRY_ROUTING_MUTE_GROUP_OFFSET + 12, true),
      routingMuteGroupNextChangeFrame: Number(this.view.getBigUint64(ptr + TELEMETRY_ROUTING_MUTE_GROUP_OFFSET + 16, true)),
      routingMuteGroupTransitionProgress: this.view.getFloat32(ptr + TELEMETRY_ROUTING_MUTE_GROUP_OFFSET + 24, true),
      routingMuteGroupsEnabled: this.view.getUint32(ptr + TELEMETRY_ROUTING_MUTE_GROUP_OFFSET + 28, true) !== 0,
      routingMuteGroupTraceRevision: this.view.getUint32(ptr + TELEMETRY_ROUTING_MUTE_GROUP_OFFSET + 32, true),
      autoCycleRevision: this.view.getUint32(ptr + TELEMETRY_AUTO_CYCLE_OFFSET, true),
      autoCyclePhase: this.view.getUint32(ptr + TELEMETRY_AUTO_CYCLE_OFFSET + 4, true),
      autoCyclePosition: this.view.getFloat32(ptr + TELEMETRY_AUTO_CYCLE_OFFSET + 8, true),
      autoCyclePhaseStartFrame: this.readUint64Number(ptr + TELEMETRY_AUTO_CYCLE_OFFSET + 12),
      autoCyclePhaseEndFrame: this.readUint64Number(ptr + TELEMETRY_AUTO_CYCLE_OFFSET + 20),
      autoCycleTransitionCount: this.view.getUint32(ptr + TELEMETRY_AUTO_CYCLE_OFFSET + 28, true),
      autoCycleEnabled: this.view.getUint32(ptr + TELEMETRY_AUTO_CYCLE_OFFSET + 32, true) !== 0,
      journeyScheduleRevision: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET, true),
      journeySchedulePhase: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 4, true),
      journeyCurrentNodeIndex: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 8, true),
      journeyNextNodeIndex: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 12, true),
      journeyScheduleIndex: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 16, true),
      journeyLoopIndex: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 20, true),
      journeyHoldProgress: this.view.getFloat32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 24, true),
      journeyMorphProgress: this.view.getFloat32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 28, true),
      journeyPreparedTotalFrames: this.readUint64Number(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 32),
      journeyTransitionCount: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 40, true),
      journeyScheduleRunning: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 44, true) !== 0,
      journeyRngStateAfterPlan: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 48, true),
      journeyScheduleEntryCount: this.view.getUint32(ptr + TELEMETRY_JOURNEY_SCHEDULE_OFFSET + 52, true),
      synthOrbitVisualLanes: this.readSynthOrbitVisualLanes(ptr),
      synthAnchorWalkerVisualLanes: this.readSynthAnchorWalkerVisualLanes(ptr),
      workletOutputPeak: this.lastOutputPeak,
      workletStemPeaks: this.lastStemPeaks,
      workletMasterStemPeak: this.lastStemPeaks[0] || 0,
      workletPadStemPeak: this.lastStemPeaks[1] || 0,
      workletLeadStemPeak: Math.max(this.lastStemPeaks[3] || 0, this.lastStemPeaks[4] || 0),
      workletFxStemPeak: this.lastStemPeaks[8] || 0,
    };
    const granularBufferWaveform = this.readGranularWaveform(includeGranularWaveform);
    if (granularBufferWaveform) {
      telemetry.granularBufferWaveform = granularBufferWaveform;
    }
    return telemetry;
  }

  readInteractionSignals() {
    if (
      !this.interactionSignalsPtr ||
      !this.api?.copyInteractionSignals ||
      !this.api.copyInteractionSignals(this.engine, this.interactionSignalsPtr)
    ) {
      return null;
    }
    const ptr = this.interactionSignalsPtr;
    const signals = this.interactionSignals;
    signals.version = this.view.getUint32(ptr, true);
    signals.revision = this.view.getUint32(ptr + INTERACTION_SIGNAL_REVISION_OFFSET, true);
    signals.demandMask = this.view.getUint32(ptr + INTERACTION_SIGNAL_DEMAND_OFFSET, true);
    signals.sourceMask = this.view.getUint32(ptr + INTERACTION_SIGNAL_SOURCE_MASK_OFFSET, true);
    signals.validSourceMask = this.view.getUint32(ptr + INTERACTION_SIGNAL_VALID_SOURCE_MASK_OFFSET, true);
    signals.sampleFrame = this.readUint64Number(ptr + INTERACTION_SIGNAL_SAMPLE_FRAME_OFFSET);
    for (let source = 0; source < INTERACTION_SIGNAL_SOURCE_COUNT; source += 1) {
      signals.envelope[source] = this.view.getFloat32(ptr + INTERACTION_SIGNAL_ENVELOPE_OFFSET + source * 4, true);
      signals.peak[source] = this.view.getFloat32(ptr + INTERACTION_SIGNAL_PEAK_OFFSET + source * 4, true);
      signals.rms[source] = this.view.getFloat32(ptr + INTERACTION_SIGNAL_RMS_OFFSET + source * 4, true);
      signals.onsetStrength[source] = this.view.getFloat32(ptr + INTERACTION_SIGNAL_ONSET_OFFSET + source * 4, true);
    }
    return signals;
  }

  readInteractionEvents() {
    if (!this.interactionEventsPtr || !this.interactionEventOverflowPtr || !this.api?.drainInteractionEvents) {
      return null;
    }
    this.view.setUint32(this.interactionEventOverflowPtr, 0, true);
    const count = this.api.drainInteractionEvents(
      this.engine,
      this.interactionEventsPtr,
      INTERACTION_EVENT_CAPACITY,
      this.interactionEventOverflowPtr,
    ) >>> 0;
    const overflowCount = this.view.getUint32(this.interactionEventOverflowPtr, true);
    if (count === 0 && overflowCount === 0) return null;
    const events = new Array(count);
    for (let index = 0; index < count; index += 1) {
      const ptr = this.interactionEventsPtr + index * INTERACTION_EVENT_BYTES;
      events[index] = {
        type: this.view.getUint32(ptr, true),
        parent: this.view.getUint32(ptr + 4, true),
        child: this.view.getUint32(ptr + 8, true),
        origin: this.view.getUint32(ptr + 12, true),
        tap: this.view.getUint32(ptr + 16, true),
        flags: this.view.getUint32(ptr + 20, true),
        sampleFrame: this.readUint64Number(ptr + 24),
        value: this.view.getFloat32(ptr + 32, true),
        strength: this.view.getFloat32(ptr + 36, true),
      };
    }
    return { events, overflowCount };
  }

  filterCurrentPatternAttacks(events) {
    if (!events.some(event => event.type === PATTERN_ATTACK_EVENT)) return events;
    // Bank revisions in the metadata belong to the stable part, not
    // the positional receipt counter exposed by copySequencerVariationRuntime
    // after a swap. Native allocation validates the actual bank; the host
    // matches its exact accepted receipt before showing a pulse.
    const activeVariations = this.api.synthVariationIndices(this.engine);
    return events.filter(event => {
      if (event.type !== PATTERN_ATTACK_EVENT) return true;
      const lane = (event.flags & 255) - 1;
      return lane >= 0 && lane < SYNTH_EUCLIDEAN_LANE_COUNT &&
        ((event.flags >>> 18) & 3) === ((activeVariations >>> (2 * lane)) & 3);
    });
  }

  postCompactPatternAttacks(frames) {
    // Full visual demand already owns the same ring. Pattern-only mode drains
    // a bounded existing buffer, never a full telemetry/meter/stem payload.
    if (this.hostHidden || (this.hostInteractionDemandMask & PATTERN_ATTACK_DEMAND) === 0 ||
        (this.hostInteractionDemandMask & 1) !== 0 || this.renderedFrameCount + frames < this.nextPatternAttackDrainFrame) return;
    this.nextPatternAttackDrainFrame = this.renderedFrameCount + frames + Math.max(1, Math.round(sampleRate * 0.016));
    try {
      const batch = this.readInteractionEvents();
      if (!batch?.events.length) return;
      const events = this.filterCurrentPatternAttacks(batch.events);
      if (!events.length) return;
      this.postSequencerVariationRuntime();
      this.port.postMessage({ type: 'pattern-attacks', events, overflowCount: batch.overflowCount });
    } catch (error) {
      // A presentation-only failure must not stop the renderer. Retry only
      // after a fresh demand transition, never flood the callback or the UI.
      this.nextPatternAttackDrainFrame = Infinity;
      this.port.postMessage({ type: 'pattern-attack-unavailable', message: error instanceof Error ? error.message : String(error) });
    }
  }

  postTelemetry() {
    // Variation selection is audio-authoritative and remains useful to the
    // host even when ordinary visual telemetry is throttled in a hidden tab.
    this.postSequencerVariationRuntime();
    if (this.hostHidden) return;
    try {
      const telemetry = this.readTelemetry();
      if (telemetry) {
        this.port.postMessage({ type: 'telemetry', telemetry });
      }
    } catch (error) {
      this.port.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  }

  postVisualTelemetry(includeGranularWaveform = false) {
    if (this.hostHidden) return;
    try {
      // Announce a chain handoff before the first visual frame of the new bank.
      this.postSequencerVariationRuntime();
      const telemetry = this.readVisualTelemetry(includeGranularWaveform);
      if (telemetry) {
        const interactionSignals = this.readInteractionSignals();
        if (interactionSignals) telemetry.interactionSignals = interactionSignals;
        const interactionEvents = this.readInteractionEvents();
        if (interactionEvents) {
          telemetry.interactionEvents = this.filterCurrentPatternAttacks(interactionEvents.events);
          telemetry.interactionEventOverflowCount = interactionEvents.overflowCount;
        }
        const transfer = telemetry.granularBufferWaveform
          ? [telemetry.granularBufferWaveform.buffer]
          : undefined;
        this.port.postMessage({ type: 'visual-telemetry', telemetry }, transfer);
      }
    } catch (error) {
      this.port.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    const left = output?.[0];
    const right = output?.[1] || left;
    if (!left || !right) return true;
    if (!this.ready) {
      for (const channel of output || []) {
        channel.fill(0);
      }
      return true;
    }
    const perfStartMs = this.perfEnabled ? this.nowMs() : 0;
    // 192 MiB synchronous copy measured 32.29 ms. 128 KiB is ~0.021 ms
    // desktop copy work, leaving margin within the measured 2.56 ms headroom.
    // ponytail: fixed conservative budget; validate/tune against minimum iPhone.
    if (this.pendingAssetCopies.size) this.copyPendingAssets(128 * 1024);
    const frames = left.length;
    this.applyPendingRenderMessages();
    // Capture controls are observed on the next render boundary.  Establish
    // the clock before rendering so explicit Finish can select its next loop
    // boundary; duration alone never changes the recording phase.
    if (this.recordedCapture) {
      this.updateCaptureClock(0);
      this.finishCaptureAtAudioBoundary();
    }
    this.api.render(this.engine, this.leftPtr, this.rightPtr, frames);
    this.postPendingSnapshotAck(frames);
    this.updateCaptureClock(frames);
    // This is a no-op for ordinary looping capture.  An explicit Finish
    // request is drained at its selected audio-clock loop boundary.
    this.finishCaptureAtAudioBoundary();
    this.pollSequencerVariationReceipts();
    this.drainRecordedCaptureEvents(this.renderedFrameCount + frames);
    this.retryPendingAssetReleases();
    if (this.heapF32.buffer !== this.exports.memory.buffer) {
      this.refreshViews();
    }
    left.set(this.leftOutputView);
    right.set(this.rightOutputView);
    if (this.hostStemDemand && this.shouldSampleStemPeaks()) {
      this.sampleOutputPeak(left, right, frames);
      this.sampleStemPeaks(frames);
    }
    this.processActiveGraphTapCaptures(frames);
    this.renderDawOutputChannels(output, frames);
    this.maintainGraphTapMode();
    this.postCompactPatternAttacks(frames);
    this.recordPerfBlock(perfStartMs, frames);
    this.renderedFrameCount += frames;
    if (this.visualTelemetryAfterRenderRequested) {
      this.visualTelemetryAfterRenderRequested = false;
      this.postVisualTelemetry(false);
    }
    return true;
  }
}

registerProcessor('kessho-core-product', KesshoCoreProductProcessor);
