#pragma once
#include <memory>
#include "ProductBuffers.h"
#include "fx/CreativeDelay.h"
#include "ProductGraphState.h"
#include "ProductFxState.h"
#include "ProductInteractionRuntimeState.h"
#include "ProductMidiRuntimeState.h"
#include "ProductModulationState.h"
#include "ProductModuleRuntimeState.h"
#include "ProductSourcePresetPatch.h"
#include "ProductArrangementState.h"
#include "ProductSequencerState.h"
#include "ProductGrooveRuntime.h"
#include "ProductSceneProgramRuntimeState.h"
#include "ProductJourneyScheduleRuntimeState.h"
#include "ProductAutoCycleRuntimeState.h"
#include "ProductRoutingMuteGroupRuntimeState.h"
#include "ProductSonicRuntimeState.h"
#include "KesshoCore/ProductSaturationKernel.h"
#include "ProductTransportState.h"
#include "ProductVoiceState.h"
#include "KesshoCore/KesshoProductGeneratedSequencerCapture.h"
#include "kessho_drum.h"
using namespace kessho::product::internal;

enum FxConfigurationGroup : uint32_t {
  kFxConfigurationDelayA = 1u << 0,
  kFxConfigurationDelayB = 1u << 1,
  kFxConfigurationReverb = 1u << 2,
  kFxConfigurationGranular = 1u << 3,
  kFxConfigurationFreeze = 1u << 4,
  kFxConfigurationMasterDynamics = 1u << 5,
  kFxConfigurationWetDynamics = 1u << 6,
  kFxConfigurationAll = kFxConfigurationDelayA | kFxConfigurationDelayB |
      kFxConfigurationReverb | kFxConfigurationGranular | kFxConfigurationFreeze |
      kFxConfigurationMasterDynamics | kFxConfigurationWetDynamics,
};

#if defined(KESSHO_PRODUCT_ENABLE_DEBUG_API)
constexpr uint32_t kFxConfigurationGroupCount = 7u;
#endif

namespace kessho::product::internal { struct CreativeFxDecoded; }

struct KesshoProductEngine : ProductGraphState, ProductModuleRuntimeState, ProductInteractionRuntimeState {
  explicit KesshoProductEngine(double in_sample_rate, uint32_t in_max_block_size, uint32_t in_flags);
  double sample_rate = 48000.0;
  uint32_t max_block_size = 128;
  uint32_t flags = 0;
  CreativeDelay creative_delay{};
  ProductTransport transport{};
  // Monotonic audio-thread time keeps realtime performance gestures schedulable
  // while the musical transport is stopped.
  uint64_t audio_render_sample_frame = 0u;
  ProductSonicRuntimeState sonic_runtime{};
  ProductSceneProgramRuntimeState scene_program_runtime{};
  std::unique_ptr<ProductJourneyScheduleRuntimeState> journey_schedule_runtime_storage;
  ProductJourneyScheduleRuntimeState& journey_schedule_runtime;
  ProductAutoCycleRuntimeState auto_cycle_runtime{};
  ProductRoutingMuteGroupRuntimeState routing_mute_groups{};
  HarmonyState harmony{};
  bool harmony_preview_active = false;
  SourceState sources[kSourceCount]{};
  // Owned by the engine before any render callback. A rejected snapshot
  // cannot touch live source/module state or cancel an accepted timing edit.
  KesshoProductSnapshotV2 snapshot_load_scratch{};
  SourceState snapshot_source_scratch[kSourceCount]{};
  kessho::core::KesshoSourcePresetPatch snapshot_source_patch_scratch[kSourceCount]{};
  std::unique_ptr<kessho::product::internal::SequencerVariationStorage> sequencer_variation_storage;
  std::unique_ptr<kessho::product::internal::RandomSlotPendingStorage> random_slot_pending_storage;
  LaneState synth_lanes[kMaxLaneCount]{};
  LaneState drum_lanes[kMaxLaneCount]{};
  GrooveRuntime groove_kits[kGrooveKitCount]{};
  uint32_t synth_lane_count = 6; uint32_t drum_lane_count = 8;
  AssetSlot assets[kessho::product::generated::KESSHO_PRODUCT_MAX_ASSETS]{};
  Voice voices[kessho::product::generated::KESSHO_PRODUCT_MAX_VOICES]{};
  uint16_t active_voice_indices[kessho::product::generated::KESSHO_PRODUCT_MAX_VOICES]{};
  uint32_t active_voice_count = 0u;
  uint32_t active_source_mask = 0u;
  bool active_voice_list_dirty = true;
  ModulationRange modulation_ranges[kMaxModulationRanges]{};
  uint32_t active_modulation_range_count = 0u;
  uint16_t active_modulation_range_indices[kMaxModulationRanges]{};
  // One render-owned linked state per global modulation source (A/B). Free
  // ranges keep their independent state in ModulationRange records.
  float modulation_link_shape_phase[kModulationSourceSlotCount]{};
  float modulation_link_shape_speed[kModulationSourceSlotCount]{1.0f, 1.0f};
  bool modulation_link_shape_initialized[kModulationSourceSlotCount]{};
  float modulation_link_walk_position[kModulationSourceSlotCount]{0.5f, 0.5f};
  float modulation_link_walk_velocity[kModulationSourceSlotCount]{};
  float modulation_link_walk_step_accumulator[kModulationSourceSlotCount]{};
  float modulation_link_walk_speed[kModulationSourceSlotCount]{1.0f, 1.0f};
  uint32_t modulation_link_walk_counter[kModulationSourceSlotCount]{};
  bool modulation_link_walk_initialized[kModulationSourceSlotCount]{};
  uint32_t source_modulation_param_masks[kSourceCount]{};
  uint32_t drum_source_modulation_param_masks[DRUM_NUM_VOICE_TYPES]{};
  uint32_t drum_runtime_modulation_masks[DRUM_NUM_VOICE_TYPES][4]{};
  uint16_t source_modulation_route_indices[kSourceCount][kSourceModulationParamSlotCount]{};
  uint16_t drum_source_modulation_route_indices[DRUM_NUM_VOICE_TYPES][kSourceModulationParamSlotCount]{};
  uint16_t drum_runtime_modulation_route_indices[DRUM_NUM_VOICE_TYPES][kProductDrumRuntimeParamCount]{};
  ProductFxSampleHoldOwner fx_sample_hold_owners[kProductSampleHoldTriggerReverb + 1]{};
  KesshoProductEvent control_events[kessho::product::generated::KESSHO_PRODUCT_MAX_CONTROL_EVENTS]{};
  uint32_t control_event_count = 0;
  // One coalesced clock-division, tempo-multiplier, and swing edit per lane.
  static constexpr uint32_t kMaxPendingPhraseTimingEvents = kMaxLaneCount * 2u * 3u;
  KesshoProductEvent pending_phrase_timing_events[kMaxPendingPhraseTimingEvents]{};
  uint32_t pending_phrase_timing_event_count = 0u;
  uint64_t pending_phrase_timing_apply_frame = 0u;
  KesshoProductGeneratedSequencerCaptureConfig generated_sequencer_capture_config{};
  // Heap allocation keeps stack fixtures small as the event ABI grows.
  using CaptureRing = kessho::product::GeneratedSequencerCaptureRing<2048>;
  std::unique_ptr<CaptureRing> generated_sequencer_capture_ring;
  // Synth re-arm must preserve pending drum events, including split end markers.
  std::unique_ptr<CaptureRing> groove_capture_ring;
  uint64_t generated_sequencer_capture_event_counter = 1u;
  uint64_t generated_sequencer_capture_attack_counter = 1u;
  bool snapshot_loaded_once = false;
  SequencerBuffer sequencer_events{};
  ProductArrangementState arrangement{};
  KesshoProductTelemetry telemetry{};
  uint64_t telemetry_refresh_count = 0u;
  float stem_l[kStemCount][kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float stem_r[kStemCount][kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float silent_l[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float silent_r[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float module_l[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float module_r[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float module_tap_l[kModuleTapCount][kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float module_tap_r[kModuleTapCount][kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float reverb_bus_l[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float reverb_bus_r[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float delay_a_bus_l[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float delay_a_bus_r[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float delay_b_bus_l[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float delay_b_bus_r[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float delay_a_cross_carry_l[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float delay_a_cross_carry_r[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float granular_bus_l[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float granular_bus_r[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float degrade_bus_l[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float degrade_bus_r[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float spectral_freeze_bus_l[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float spectral_freeze_bus_r[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float spectral_freeze_output_l[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float spectral_freeze_output_r[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float dynamics_eq1_bus_l[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float dynamics_eq1_bus_r[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float dynamics_eq2_bus_l[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float dynamics_eq2_bus_r[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float dynamics_sidechain_bus_l[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float dynamics_sidechain_bus_r[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float creative_saturation_bus_l[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float creative_saturation_bus_r[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  kessho::product::saturation::State creative_saturation_state_l{};
  kessho::product::saturation::State creative_saturation_state_r{};
  float fx_node_output_l[kFxNodeCount][kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float fx_node_output_r[kFxNodeCount][kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  uint32_t fx_node_tail_frames[kFxNodeCount]{};
  // Return is independent of the graph's pre-return send taps. A short,
  // sample-counted ramp belongs to the audio owner, never the saved snapshot.
  struct FxReturnRamp {
    float current = 0.0f, target = 0.0f, step = 0.0f;
    uint32_t remaining = 0u;
    bool initialized = false;
    void retarget(float level, uint32_t length) {
      if (!initialized) { current = target = level; initialized = true; return; }
      if (target == level) return;
      target = level;
      remaining = std::max(1u, length);
      step = (target - current) / static_cast<float>(remaining);
    }
    float advance() {
      if (remaining > 0u) {
        --remaining;
        current = remaining == 0u ? target : current + step;
      }
      return current;
    }
    void finishSilent() { current = target; remaining = 0u; }
  } fx_return_ramps[kFxNodeCount]{};
  bool degrade_rendered_active = false;
  bool fx_mute_gains_prepared = false;
  uint64_t fx_graph_transport_frame = 0u;
  float fx_mute_gains[kFxNodeCount][kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float diffuse_bus_l[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float diffuse_bus_r[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float reverb_pre_comp_gain = 1.0f;
  float reverb_wash_boost = 0.0f;
  float reverb_bloom_boost = 0.0f;
  float reverb_prev_chord_tension = 0.0f;
  uint32_t reverb_last_chord_degree = 0u;
  uint64_t reverb_last_phrase_index = 0u;
  bool reverb_harmony_runtime_initialized = false;
  bool reverb_harmony_boost_active_last_block = false;
  uint64_t granular_last_phrase_index = 0u;
  bool granular_phrase_runtime_initialized = false;
  ProductBiquadFilterState granular_output_lpf{};
  ProductBiquadFilterState granular_reverb_lpf{};
  float granular_reverb_comp_gain = 1.0f;
  float granular_reverb_comp_attack_coeff = 0.0f;
  float granular_reverb_comp_release_coeff = 0.0f;
  double granular_reverb_comp_coeff_sample_rate = 0.0;
  float granular_mix_gain = 0.0f;
  float granular_creative_send_gain = 0.f, granular_creative_pre_echo = 0.f;
  float granular_control_smooth_coeff = 0.999f;
  double granular_control_smooth_coeff_sample_rate = 0.0;
  ProductBiquadFilterState diffuse_highpass{};
  ProductBiquadFilterState diffuse_lowpass{};
  ProductTerminalEqState dynamics_eq1_state{};
  ProductTerminalEqState dynamics_eq2_state{};
  SidechainEnvelope sidechain_bus_envelope{};
  float sidechain_bus_gains[kessho::product::generated::KESSHO_PRODUCT_MAX_STEM_FRAMES]{};
  float diffuse_delay_l[kDiffuseDelayMaxFrames]{};
  float diffuse_delay_r[kDiffuseDelayMaxFrames]{};
  uint32_t diffuse_delay_index = 0u;
  bool diffuse_bus_active_this_block = false;
  bool diffuse_runtime_active = false;
  uint32_t diffuse_idle_frames_remaining = 0u;
  uint32_t last_stem_frames = 0;
  bool stems_enabled = false;
  float master_gain = kessho::product::generated::KESSHO_PRODUCT_DEFAULT_MASTER_GAIN;
  float master_limiter_ceiling_db = kessho::product::generated::KESSHO_PRODUCT_DEFAULT_MASTER_LIMITER_CEILING_DB;
  float master_limiter_ceiling_gain = dbToGain(kessho::product::generated::KESSHO_PRODUCT_DEFAULT_MASTER_LIMITER_CEILING_DB);
  double master_limiter_gain = 1.0;
  float master_true_peak_prev_l = 0.0f;
  float master_true_peak_prev_r = 0.0f;
  double master_integrated_loudness_energy = 0.0;
  uint64_t master_integrated_loudness_frames = 0;
  uint32_t master_telemetry_block_counter = 0u;
  bool meter_demand_enabled = false;
  bool drum_module_trigger_pending = false;
  FxState fx{};
  RoutingState routing{};
  uint32_t rng_seed = kessho::product::generated::KESSHO_PRODUCT_DEFAULT_RNG_SEED;
  uint32_t rng_state = kessho::product::generated::KESSHO_PRODUCT_DEFAULT_RNG_SEED;
  uint32_t sequencer_evolve_rng_stream_seed = 0u;
  uint32_t sequencer_evolve_rng_stream_state = 0u;
  bool sequencer_evolve_rng_stream_initialized = false;
  SequencerChainState synth_sequencer_chain{};
  SequencerChainState drum_sequencer_chain{};
  uint32_t sequencer_ui_state_revision = 1u;
  uint32_t sequencer_ui_last_changed_target_id = 0u;
  uint32_t sequencer_ui_last_changed_lane_index = 0xffffffffu;
  uint32_t sequencer_ui_last_change_kind = 0u;
  KesshoProductSequencerLaneUiChange sequencer_ui_synth_changes[KESSHO_PRODUCT_SEQUENCER_UI_STATE_LANES]{};
  KesshoProductSequencerLaneUiChange sequencer_ui_drum_changes[KESSHO_PRODUCT_SEQUENCER_UI_STATE_LANES]{};
  float evolution_amount = 0.0f;
  uint32_t evolution_state = 0u;
  bool journey_running = false;
  float journey_phase = 0.0f;
  float journey_rate_bars = 8.0f;
  uint32_t fx_configuration_batch_depth = 0u, fx_configuration_pending_mask = 0u;
#if defined(KESSHO_PRODUCT_ENABLE_DEBUG_API)
  uint32_t fx_configuration_debug_counts[kFxConfigurationGroupCount]{};
  uint32_t debug_fx_configuration_count = 0u, debug_reverb_configuration_count = 0u;
#endif
  bool prepareProductModules();
  float dynamicsModRoute(const float sources[kDynamicsModSourceCount], uint32_t target) const;
  void configureDynamicsDriftModule();
  void configureDynamicsDriftModule(uint32_t group_mask);
  void configureFxModules(uint32_t group_mask = kFxConfigurationAll);
  void configureFxModulesForRoute(uint8_t from, uint8_t to);
  void configureSpectralFreezeModule();
  void beginFxConfigurationBatch();
  void endFxConfigurationBatch();
  void retimeTempoSyncedFx(float previous_bpm);
  void configureReverbModule();
  void resetReverbHarmonyCoupling();
  void advanceReverbHarmonyCoupling(uint32_t frames);
  void resetGranularPhraseRuntime();
  void advanceGranularPhraseReseed();
  void updateGranularControlSmoothCoeff();
  void updateGranularReverbCompressorCoeffs();
  bool sourceRuntimeActive(uint32_t source_id) const;
  void primeGranularControlsForSourceStart(uint32_t source_id);
  float granularSendGainForFrame(uint32_t source_id, float target, uint64_t absolute_frame);
  void advanceGranularReturnGain();
  void setMasterLimiterCeilingDb(float value);
  void resetMasterTelemetryState();
#include "ProductInteractionMethods.inc"
  void resetSidechainRuntime();
  float sidechainTargetAmount(uint32_t target) const;
  float sidechainBusAmount() const;
  uint32_t sidechainTargetForSource(uint32_t source_id) const;
  float sidechainGain(uint32_t target, uint32_t frame) const;
  float sidechainBusGain(uint32_t frame) const;
  void triggerSidechainDuck(uint32_t drum_voice, float velocity);
  float advanceSidechainEnvelope(SidechainEnvelope& envelope);
  void renderSidechainGains(uint32_t start, uint32_t frames);
  uint32_t normalizedDynamicsBus(float value) const;
  uint32_t dynamicsBusForSource(uint32_t source_id) const;
  uint32_t dynamicsBusForSoundscapeLayer(uint32_t layer) const;
  void routeTerminalSample(uint32_t bus, float* out_l, float* out_r, uint32_t frame, float left, float right);
  void renderDynamicsBuses(float* out_l, float* out_r, uint32_t start, uint32_t frames);
  void renderDynamicsNode(uint8_t node, float* out_l, float* out_r, uint32_t start, uint32_t frames, float input_peak);
  void loadDefaults();
  void reset();
  void setHostPosition(uint64_t sample_frame, double beat_position, double beats_per_bar,
      double measure_downbeat, float bpm, bool running);
  void resetSonicParityFxRuntime();
  void resetDiffuseRuntime();
  int32_t loadSnapshot(const KesshoProductSnapshotV2& snapshot,const kessho::product::internal::CreativeFxDecoded* creative=nullptr);
  void loadLaneSnapshots(const KesshoProductSequencerSnapshot& snapshot, LaneState* lanes,
                         uint32_t fallback_source, bool preserve_running_runtime = false);
  int32_t enqueueEvent(const KesshoProductEvent& event);
  int32_t validateEvent(const KesshoProductEvent& event) const;
  int32_t enqueueEvents(const KesshoProductEvent* events, uint32_t count);
  float manualNoteHoldSeconds(uint32_t source_id, float requested_seconds) const;
  void applyControlEvent(const KesshoProductEvent& event);
  void applyPendingTransportTransition();
  void applyPendingSequencerAudibilityTransitions();
  uint64_t nextPendingSequencerAudibilityFrame() const;
  void applySequencerChainParamEvent(const KesshoProductEvent& event);
  void applySequencerChainTransitions();
  uint64_t nextSequencerChainBoundaryFrame() const;
  uint64_t nextSequencerVariationBoundaryFrame() const;
  void applyPendingSequencerVariationBanks();
  void advanceSequencerVariationBanks(uint32_t frames);
  int32_t setSequencerVariationBank(uint32_t sequencer_id, uint32_t lane_index,
      const KesshoProductSequencerVariationBank& bank);
  int32_t selectSequencerVariation(uint32_t sequencer_id, uint32_t lane_index,
      uint32_t variation_index);
  void copySequencerVariationRuntime(uint32_t sequencer_id, uint32_t lane_index,
      KesshoProductSequencerVariationRuntime& out) const;
  void bindSequencerVariationRuntimes();
  void swapSynthParts(uint32_t first, uint32_t second);
  bool isSequencerLaneTimingEvent(const KesshoProductEvent& event) const;
  void stageNextPhraseTimingEvent(const KesshoProductEvent& event);
  uint32_t resolveMidiTargetSource(const KesshoProductEvent& event, uint32_t status) const;
  void applyMidiEvent(const KesshoProductEvent& event);
  void clearStepOverride(LaneStepState& lane, uint32_t step);
  void clearPendingRatchets(LaneState& lane);
  void clearPendingArpRatchets(LaneState& lane, uint64_t from_sample = 0u);
  void resetSequencerLaneRuntime(LaneState& lane, bool wait_for_join_boundary = true,
      bool preserve_pending_non_arp = false);
  bool stepMaskHas(uint32_t low, uint32_t high, uint32_t step) const;
  void setStepMask(uint32_t& low, uint32_t& high, uint32_t step);
  void clearStepMask(uint32_t& low, uint32_t& high, uint32_t step);
  float stepFloatValue(uint32_t step, uint32_t low, uint32_t high,
                       const float values[64], float fallback) const;
  float stepFloatRangeValue(uint32_t step, uint32_t low, uint32_t high,
      const float values[64], uint32_t range_low, uint32_t range_high,
      const float range_maxes[64], float fallback,
      uint32_t sample_seed) const;
  uint32_t stepU32Value(uint32_t step, uint32_t low, uint32_t high,
      const uint32_t values[64], uint32_t fallback) const;
  void setStepOverride(LaneStepState& lane, uint32_t step, bool enabled);
  void clearLaneStepOverrides(LaneState& lane);
  uint32_t stepFieldId(uint32_t field) const;
  bool validStepFieldId(uint32_t field_id) const;
  void applyStepFieldConfig(LaneState& lane, const KesshoProductEvent& event);
  uint32_t subLaneStepForField(const LaneState& lane, uint32_t field,
      uint32_t trigger_step, int64_t absolute_step,
      uint64_t hit_count_phase) const;
#include "ProductSonicRuntimeMethods.inc"
  bool isSequencerLaneParam(uint32_t param_id) const;
  void applySequencerLaneParamEvent(const KesshoProductEvent& event);
  void applyAnchorWalkerPerformanceEvent(const KesshoProductEvent& event);
  LaneState* sequencerLanesForEvent(const KesshoProductEvent& event, uint32_t& lane_count);
  void applyResetSequencerLaneHomeEvent(const KesshoProductEvent& event);
  bool dicePatternHit(uint32_t step, uint32_t steps, uint32_t fills, uint32_t rotation) const;
  bool dicePatternMatchesBase(const LaneState& lane, uint32_t rotation, uint32_t fills) const;
  void captureSequencerEvolveHome(LaneState& lane);
  void clearSequencerEvolveHome(LaneState& lane);
  bool applyGranularVoiceParamEvent(const KesshoProductEvent& event);
  bool applyGranularParamEvent(const KesshoProductEvent& event);
  bool applyDynamicsModParamEvent(const KesshoProductEvent& event);
  bool applyDynamicsEqParamEvent(const KesshoProductEvent& event);
  bool applyRoutingParamEvent(const KesshoProductEvent& event);
  void applyParam(const KesshoProductEvent& event);
  bool isSourceParam(uint32_t param_id) const;
  bool isSourceTarget(uint32_t target_id) const;
  bool isDrumRangeTarget(uint32_t target_id) const;
  bool isSoundscapeAssetLevelRangeTarget(uint32_t target_id) const;
  uint32_t soundscapeAssetIdForLevelRangeTarget(uint32_t target_id) const;
  bool isSoundscapeTextureLevelRangeTarget(uint32_t target_id) const;
  uint32_t soundscapeTextureSlotForLevelRangeTarget(uint32_t target_id) const;
  bool isSoundscapeTextureParamTarget(uint32_t target_id) const;
  uint32_t soundscapeTextureParamIndexForRangeTarget(uint32_t target_id) const;
  uint32_t soundscapeTextureSlotForParamRangeTarget(uint32_t target_id) const;
  bool isSoundscapeModuleParamTarget(uint32_t target_id) const;
  uint32_t soundscapeModuleParamIndexForRangeTarget(uint32_t target_id) const;
  uint32_t sourceEnableFadeFrames(uint32_t source_id) const;
  bool sourceRenderActive(const SourceState& source) const;
  void setSourceEnabled(SourceState& source, bool enabled, bool immediate);
  float sourceEnableGainForFrame(SourceState& source, uint64_t absolute_frame);
#include "ProductSourceAuditionMethods.inc"
  ModulationRange* findModulationRange(uint32_t target_id, uint32_t param_id);
  const ModulationRange* findModulationRange(uint32_t target_id, uint32_t param_id) const;
  ModulationRange* findOrAllocateModulationRange(uint32_t target_id, uint32_t param_id);
  uint32_t sourceModulationParamSlot(uint32_t param_id) const;
  uint32_t sourceModulationParamMaskBit(uint32_t param_id) const;
  void resetModulationRouteCache();
  void rebuildModulationRouteCache();
  bool drumRuntimeModulationActive(uint32_t drum_voice) const;
  bool drumRuntimeParamModulated(uint32_t drum_voice, uint32_t param_index) const;
  void applyModulationRangeEvent(const KesshoProductEvent& event);
  void applySourcePresetEvent(const KesshoProductEvent& event);
  void clearEndpointStructuredOverridesForPresetChange(SourceState& source, uint32_t source_id, uint32_t endpoint_index);
  bool activeSequencerMorphForPresetSource(uint32_t source_id, uint32_t drum_voice, float& morph) const;
  bool activeSequencerDistanceForPresetSource(uint32_t source_id, uint32_t drum_voice, float& distance) const;
  bool activeSequencerExpressionForPresetSource(uint32_t source_id, uint32_t drum_voice, float& expression) const;
  bool activeSequencerSourceFieldForPresetSource(uint32_t source_id, uint32_t drum_voice, uint32_t step_field, float& value) const;
  void applySourceOverrideEvent(const KesshoProductEvent& event);
  bool applyRuntimeSourceOverrideParam(uint32_t source_id, uint32_t param_index, float value);
  bool sourceOverrideStorage(SourceState& source, uint32_t source_id, uint32_t*& count, uint32_t*& indices, float*& values) const;
  bool activeSequencerEndpointMorphAnchor(uint32_t source_id, SourceState& source, float& morph_anchor) const;
  bool prepareStructuredSourcePatch(const SourceState& source, float morph, float distance,
                                    kessho::core::KesshoSourcePresetPatch& patch) const;
  void commitStructuredSourcePatch(SourceState& source, const kessho::core::KesshoSourcePresetPatch& patch);
  bool applyStructuredSourceOverridesToModule(uint32_t source_id);
  bool applyStructuredSourceOverridesToModuleAtMorph(uint32_t source_id, float morph);
  bool applyStructuredSourceOverridesToModuleAtMorphAndDistance(uint32_t source_id, float morph, float distance);
  bool applyStructuredSourceOverridesToModuleForCurrentMorph(uint32_t source_id);
  void applySourceMorphValue(uint32_t source_id, float value, bool manual_edit);
  void compileSourcePresetRuntime(SourceState& source);
  void compileSourcePresetEndpoints(SourceState& source);
  void applySourcePresetMacros(const SourceState& source, float& morph, float& distance, float& expression) const;
  kessho::core::KesshoSourcePresetPatch drumVoiceMorphPatch(const SourceState& source) const;
  void applyDrumVoiceMorphToPatch(kessho::core::KesshoSourcePresetPatch& patch,
      const SourceState& source, uint32_t voice_index,
      float morph) const;
  bool sourceMacrosDifferFromDefaults(float morph, float distance, float expression) const;
  float modulationRangeSample(const ModulationRange& range, float fallback, uint32_t sample_seed) const;
  float resolveModulatedValue(uint32_t target_id, uint32_t param_id, float fallback, uint32_t sample_seed);
  void applyModulationRangeValue(const ModulationRange& range);
  void applyRuntimeWalkValue(ModulationRange& range);
  void applyRuntimeModulationValue(ModulationRange& range);
  uint32_t sampleHoldTriggerBusForParam(uint32_t param_id) const;
  uint32_t sampleHoldTriggerBusForEvent(const KesshoProductEvent& event) const;
  void resetFxSampleHoldOwners();
  float fxSampleHoldSourceStrength(uint32_t bus, uint32_t source_id, float drum_delay_send) const;
  bool shouldTriggerFxSampleHoldBus(uint32_t bus, uint32_t source_id, float strength) const;
  void triggerFxSampleHoldRanges(uint32_t source_id, float delay_a_strength, float delay_b_strength, float granular_strength, float reverb_strength, uint32_t sample_seed);
  void triggerSoundscapeTextureSampleHoldRanges(uint32_t texture_slot, uint32_t slice_id);
  void advanceModulationRanges(uint32_t frames);
  void applySourceParam(const KesshoProductEvent& event);
  int32_t applySampleSourceParam(const KesshoProductEvent& event, SourceState& source, bool& release_voices);
  void compactControlEvents(uint32_t frames, uint32_t first_unprocessed);
  bool trigConditionPass(uint32_t trig_condition, uint64_t absolute_sample) const;
  bool stepTrigConditionPass(const LaneState& lane, uint32_t step, int64_t absolute_step) const;
  bool manualMaskHit(const LaneState& lane, uint32_t step) const;
  float resolveHarmonyMidi(const LaneState& lane, uint32_t lane_index,
      uint32_t step_id,
      uint64_t absolute_sample) const;
  void rebuildHarmonyAuthorityCache(bool load_morph = false);
  void updateHarmonyTelemetry(uint64_t absolute_sample);
  void setHarmonyTiming(const KesshoProductEvent& event);
  void resetHarmonyClock();
  void advanceHarmonyClock();
  void stageNextHarmonyPreview();
  void markSequencerUiStateChanged(uint32_t target_id, uint32_t lane_index, uint32_t change_kind);
  void copySequencerLaneUiState(const LaneState& lane, KesshoProductSequencerLaneUiState& out) const;
  void copySequencerUiState(KesshoProductSequencerUiState& out) const;
  float evolutionDepth() const;
  float evolvedLaneValue(const LaneState& lane, uint32_t lane_index, uint32_t step_id,
      uint64_t absolute_sample, uint32_t component,
      float base, float depth, float min_value,
      float max_value) const;
  void generateLaneEvents(LaneState* lanes, uint32_t lane_count, uint32_t frames,
      SequencerBuffer& out);
  void generateSequencerEvents(uint32_t frames);
  void resetArrangementRuntime();
  void resetRandomSlotRuntime(uint32_t lane_index); void armRandomSlot(uint32_t lane_index);
  void requestRandomChordRetrigger(); void applyRandomSlotParamEvent(LaneState& lane, const KesshoProductEvent& event);
  void generateRandomLaneEvents(uint32_t lane_index, uint32_t frames, SequencerBuffer& out);
  uint32_t findAssetSlot(uint32_t asset_id) const;
  bool assetHasActiveVoice(uint32_t asset_id) const;
  bool pianoAssetRootMidi(uint32_t asset_id, float& out_midi, bool* out_short_variant = nullptr) const;
  uint32_t findPianoAssetSlot(float midi_note, float velocity, float& out_root_midi) const;
  uint32_t allocateVoice();
  void markActiveVoiceListDirty();
  void rebuildActiveVoiceList();
  bool hasActiveSourceVoice(uint32_t source_id) const;
  bool soundscapeWantsAsset(const SourceState& source, uint32_t asset_id) const;
  float soundscapeAssetRefLevel(const SourceState& source, uint32_t asset_id) const;
  void applySoundscapeAssetLevelValue(uint32_t asset_id, float value);
  bool soundscapeModuleParamsAvailable(const SourceState& source) const;
  bool soundscapeModuleShouldRun(const SourceState& source) const;
  bool soundscapeAssetUsesModule(const SourceState& source, uint32_t asset_id) const;
  bool isSoundscapeTextureAsset(uint32_t asset_id) const;
  bool shouldUseSoundscapeTextureSlices(const SourceState& source, uint32_t asset_id) const;
  bool hasActiveSoundscapeVoice(uint32_t asset_id) const;
  bool hasActiveLegacySoundscapeVoice(uint32_t asset_id) const;
  void releaseUnwantedSoundscapeVoices(const SourceState& source);
  void releaseLegacySoundscapeVoices(uint32_t asset_id);
  void releaseSoundscapeTextureVoice(Voice& voice, float release_asset_level);
  void stopSoundscapeTransportRuntime();
  void reportMissingSourceAsset(SourceState& source);
  void reportMissingSourceAsset(SourceState& source, uint32_t asset_id);
  bool triggerModuleSource(
      uint32_t source_id,
      float midi_note,
      float velocity,
      float hold_seconds,
      float morph,
      float distance,
      float expression,
      const kessho::core::KesshoSourcePresetPatch* preset_patch,
      float drum_delay_send,
      bool scale_velocity_by_expression,
      float drum_pitch_offset,
      float drum_ratchet_decay_cap,
      float drum_ratchet_attack_cap,
      float synth_ratchet_factor,
      uint32_t sample_seed,
      uint32_t pad_voice_index = kPadVoiceNoPreference,
      uint32_t* out_module_voice_index = nullptr);
  uint32_t triggerVoice(
      uint32_t source_id,
      float midi_note,
      float velocity,
      float hold_seconds,
      float event_morph = -1.0f,
      float event_distance = -1.0f,
      float event_expression = -1.0f,
      uint32_t sample_seed = 0u,
      uint32_t asset_id_override = 0u,
      bool scale_velocity_by_expression = true,
      float drum_pitch_offset = 0.0f,
      float drum_ratchet_decay_cap = 1.0e10f,
      float drum_ratchet_attack_cap = 1.0e10f,
      uint32_t pad_voice_index = kPadVoiceNoPreference,
      float synth_ratchet_factor = 1.0f,
      bool allow_disabled_source = false);
  bool applySourceExactRuntimeRanges(uint32_t source_id, uint32_t param_id_base, float* params, uint32_t param_count, uint32_t sample_seed);
  void configurePianoSampleVoiceEnvelope(Voice& voice, const SourceState& source, float velocity, float distance, uint32_t resolved_seed, uint32_t asset_slot);
  void ensureSoundscapeVoice();
  void releaseSourceVoices(uint32_t source_id);
  void killSourceVoices(uint32_t source_id);
  void resetMidiRuntimeState();
  void clearMidiRuntimeForSource(uint32_t source_id);
  void clearMidiRuntimeForSampleVoice(uint32_t voice_index);
  void trackMidiNoteOn(
      uint32_t source_id,
      uint32_t channel,
      uint32_t note,
      uint32_t pad_voice_index,
      uint32_t lead_voice_index,
      uint32_t sample_voice_index,
      uint32_t owner_token = 0u,
      bool transient_audition = false);
  void applyMidiNoteOff(uint32_t source_id, uint32_t channel, uint32_t note, uint32_t owner_token = 0u);
  void applyMidiSustain(uint32_t source_id, uint32_t channel, bool sustain_down);
  void applyMidiControlChange(uint32_t source_id, uint32_t channel, uint32_t controller, uint32_t value);
  void applyMidiPitchBend(uint32_t source_id, uint32_t channel, uint32_t lsb, uint32_t msb);
  void applyMidiPitchBendToActiveNotes(uint32_t source_id, uint32_t channel);
  void applyMidiChannelPressure(uint32_t source_id, uint32_t channel, uint32_t pressure);
  void applyMidiPolyPressure(uint32_t source_id, uint32_t channel, uint32_t note, uint32_t pressure);
  float midiPitchBendSemitones(uint32_t source_id, uint32_t channel) const;
  float midiControllerVelocityScale(uint32_t source_id, uint32_t channel, uint32_t note) const;
  void releaseMidiSlot(MidiNoteRuntimeSlot& slot);
  void schedulePadVoiceRelease(uint32_t pad_index, uint32_t voice_index, float hold_seconds);
  void clearPadVoiceReleases(uint32_t source_id);
  void advancePadVoiceReleases(uint32_t frames);
  void resetPadPostChains();
  float resolveSourcePostLpfHz(uint32_t source_id) const;
  float resolveSourceStereoWidth(uint32_t source_id) const;
  void updatePadPostChainCoefficients(PadPostChainState& chain);
  float processPadPostLpfSample(const PadPostChainState& chain, BiquadState& state, float input) const;
  void processPadPostChain(PadPostChainState& chain, uint32_t source_id, float* left, float* right, uint32_t frames);
  void resetLeadPostChains();
  void updateLeadPostChainCoefficients(LeadPostChainState& chain);
  float processLeadPostLpfSample(const LeadPostChainState& chain, BiquadState& state, float input) const;
  void processLeadPostChain(uint32_t lead_index, uint32_t source_id, float* left, float* right, uint32_t frames);
  void updateVoicePostChainCoefficients(Voice& voice, float cutoff_hz);
  float processVoicePostLpfSample(const Voice& voice, BiquadState& state, float input) const;
  void processVoicePostChain(Voice& voice, float& left, float& right);
  void updateProductBiquadCoefficients(ProductBiquadFilterState& filter, float cutoff_hz, uint32_t type);
  float processProductBiquadSample(const ProductBiquadFilterState& filter, BiquadState& state, float input) const;
  void mixSourceFxSends(uint32_t frame, float left, float right,
                       float reverb, float delay_a, float delay_b, float granular, float degrade, float freeze);
  void mixSourceDiffuseSend(uint32_t frame, float left, float right, float amount);
  void recordSourceGraphTaps(uint32_t source_id, uint32_t frame, const SourceState& source,
                            float dry_l, float dry_r, float send_l, float send_r,
                            float granular_send, bool sends_active);
  void triggerSequencerEvent(const KesshoSequencerEvent& event, const PatternAttackMetadata& pattern_attack = {});
  uint32_t sampleFadeFrames(double seconds, uint32_t limit_frames) const;
  uint32_t loopCrossfadeFrames(const AssetSlot& asset) const;
  uint32_t findSampleAssetSlot(
      const SourceState& source,
      float midi_note,
      float velocity,
      uint32_t variant_counter,
      float& out_root_midi,
      uint32_t& out_asset_id) const;
#include "ProductSoundscapeMethods.inc"
  float soundscapeLayerRouteSend(const SourceState& source, uint32_t layer, uint32_t route, float fallback) const;
  float sampleVoiceEnvelope(const Voice& voice) const;
  float assetSample(const AssetSlot& asset, uint32_t channel, uint32_t frame) const;
  float assetSampleInterpolated(const AssetSlot& asset, uint32_t channel, double frame_position, bool looping) const;
  void renderVoiceSample(Voice& voice, float& out_l, float& out_r);
  void mixSourceBuffer(
      uint32_t source_id,
      const float* dry_in_l,
      const float* dry_in_r,
      const float* send_in_l,
      const float* send_in_r,
      float* out_l,
      float* out_r,
      uint32_t start,
      uint32_t frames);
  void renderPadModule(float* out_l, float* out_r, uint32_t start, uint32_t frames);
  void renderSingleModuleSource(
      kessho::core::IKesshoModule* module,
      uint32_t source_id,
      float* out_l,
      float* out_r,
      uint32_t start,
      uint32_t frames);
  bool setSoundscapeModuleParamValue(uint32_t index, float value);
  void renderDrumModule(float* out_l, float* out_r, uint32_t start, uint32_t frames);
  void configureSoundscapesModuleFromSource();
  void renderSoundscapesModule(float* out_l, float* out_r, uint32_t start, uint32_t frames);
  uint32_t computeActiveModuleMask() const;
  void renderProductModules(float* out_l, float* out_r, uint32_t start, uint32_t frames);
  void mixFxBuffer(
      const float* in_l,
      const float* in_r,
      float* out_l,
      float* out_r,
      uint32_t start,
      uint32_t frames,
      float gain,
      uint32_t sidechain_target);

  float reverbPreconditionerSoftLimit(float value) const;
  void processReverbPreconditioner(uint32_t start, uint32_t frames, float input_peak);
  void renderDelayModule(kessho::core::IKesshoModule* module, float* input_l, float* input_r,
                         float* cross_l, float* cross_r, uint32_t start, uint32_t frames);
  void captureFxMuteGains(uint32_t start, uint32_t frames);
  float fxMuteGain(uint8_t node, uint32_t frame, uint32_t local_frame);
  float granularCompressorGainDbForLevel(float level_db) const;
  void renderGranular(uint32_t start, uint32_t frames);
  void renderReverb(uint32_t start, uint32_t frames);
  bool prepareReverbInput(uint32_t start, uint32_t frames, float reverb_input_peak);
  void renderFxGraph(float* out_l, float* out_r, uint32_t start, uint32_t frames);
  float resolveFxRouteAmount(uint8_t from, uint8_t to);
  void renderDiffuseBus(float* out_l, float* out_r, uint32_t frames);
  void renderSampleVoices(float* out_l, float* out_r, uint32_t start, uint32_t frames);
  void renderSegment(float* out_l, float* out_r, uint32_t start, uint32_t frames);
  void renderSpectralFreeze(uint32_t start, uint32_t frames);
  void renderDegradeSend(uint32_t start, uint32_t frames);
  void renderDynamics(float* out_l, float* out_r, uint32_t frames);
  void applyMaster(float* out_l, float* out_r, uint32_t frames);
  void clearAudioOutput(float* out_l, float* out_r, uint32_t frames);
  bool captureStems() const {
    constexpr uint32_t analysis_mask =
        KESSHO_PRODUCT_INTERACTION_DEMAND_ENVELOPE |
        KESSHO_PRODUCT_INTERACTION_DEMAND_PEAK |
        KESSHO_PRODUCT_INTERACTION_DEMAND_RMS |
        KESSHO_PRODUCT_INTERACTION_DEMAND_ONSET;
    return stems_enabled || graph_taps_enabled ||
        ((interaction_demand_mask & analysis_mask) != 0u && interaction_source_mask != 0u);
  }
  void clearStemOutput(uint32_t frames);
  void clearBusOutput(uint32_t frames);
  void clearGraphTapOutput(uint32_t frames);
  void clearOutput(float* out_l, float* out_r, uint32_t frames);
  void advanceJourney(uint32_t frames);
  void render(float* out_l, float* out_r, uint32_t frames);
  void finishRealtimeTelemetryBlock(uint32_t frames);
  void setMeterDemand(bool enabled); void updateTelemetry(uint32_t frames);
};
