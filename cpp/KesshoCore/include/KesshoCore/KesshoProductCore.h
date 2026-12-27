#pragma once

#include "KesshoCore/KesshoProductAssets.h"
#include "KesshoCore/KesshoProductCaptureClock.h"
#include "KesshoCore/KesshoProductEvents.h"
#include "KesshoCore/KesshoProductGeneratedSequencerCapture.h"
#include "KesshoCore/KesshoProductInteraction.h"
#include "KesshoCore/KesshoProductSequencerVariations.h"
#include "KesshoCore/KesshoProductSnapshot.h"
#include "KesshoCore/KesshoProductTelemetry.h"
#include "KesshoCore/KesshoProductTypes.h"
#include "KesshoCore/KesshoProductCreativeFx.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef struct KesshoProductEngine KesshoProductEngine;

int32_t kessho_product_get_abi_version(void);
KesshoProductCapabilityReport kessho_product_get_capability_report(void);

KesshoProductEngine* kessho_product_create(
    double sample_rate,
    uint32_t max_block_size,
    uint32_t flags);

void kessho_product_destroy(KesshoProductEngine* engine);
void kessho_product_reset(KesshoProductEngine* engine);
void kessho_product_reset_parity_fx(KesshoProductEngine* engine);

/* Call between renders on the render-owning thread. Reanchors Euclidean lanes. */
int32_t kessho_product_set_host_position(
    KesshoProductEngine* engine,
    uint64_t sample_frame,
    double beat_position,
    double beats_per_bar,
    double measure_downbeat,
    float bpm,
    uint32_t running);

int32_t kessho_product_load_snapshot_v2(
    KesshoProductEngine* engine,
    const void* snapshot_bytes,
    uint32_t snapshot_byte_count);

/* Additive opt-in extension, on the render-owning thread between renders.
 * The old V2 load retains exact byte count/hash for legacy engines. */
uint32_t kessho_product_get_creative_fx_version(void);
int32_t kessho_product_load_snapshot_with_creative_fx_v1(
    KesshoProductEngine*,const void* snapshot_bytes,uint32_t snapshot_byte_count,
    const void* creative_bytes,uint32_t creative_byte_count);
int32_t kessho_product_set_creative_fx_v1(
    KesshoProductEngine*,const void* creative_bytes,uint32_t creative_byte_count);
int32_t kessho_product_copy_creative_fx_v1(
    KesshoProductEngine*,void* out_bytes,uint32_t capacity,uint32_t* written);

int32_t kessho_product_enqueue_event(
    KesshoProductEngine* engine,
    const KesshoProductEvent* event);

int32_t kessho_product_enqueue_events(
    KesshoProductEngine* engine,
    const KesshoProductEvent* events,
    uint32_t event_count);

void kessho_product_render(
    KesshoProductEngine* engine,
    float* out_l,
    float* out_r,
    uint32_t frames);

int32_t kessho_product_get_stem(
    KesshoProductEngine* engine,
    uint32_t stem_id,
    float* out_l,
    float* out_r,
    uint32_t frames);

int32_t kessho_product_get_graph_tap(
    KesshoProductEngine* engine,
    uint32_t tap_id,
    float* out_l,
    float* out_r,
    uint32_t frames);

int32_t kessho_product_set_graph_taps_enabled(
    KesshoProductEngine* engine,
    uint32_t enabled);

int32_t kessho_product_set_stems_enabled(
    KesshoProductEngine* engine,
    uint32_t enabled);

KesshoProductTelemetry kessho_product_get_telemetry(KesshoProductEngine* engine);

int32_t kessho_product_copy_telemetry(
    KesshoProductEngine* engine,
    KesshoProductTelemetry* out_telemetry);

int32_t kessho_product_refresh_telemetry(KesshoProductEngine* engine);

int32_t kessho_product_set_meter_demand(
    KesshoProductEngine* engine,
    uint32_t enabled);

int32_t kessho_product_set_interaction_demand(
    KesshoProductEngine* engine,
    uint32_t demand_mask,
    uint32_t source_mask);

int32_t kessho_product_copy_interaction_signals(
    KesshoProductEngine* engine,
    KesshoProductInteractionSignalSnapshot* out_snapshot);

uint32_t kessho_product_drain_interaction_events(
    KesshoProductEngine* engine,
    KesshoProductInteractionEvent* out_events,
    uint32_t max_event_count,
    uint32_t* out_overflow_count);


uint64_t kessho_product_get_telemetry_refresh_count(KesshoProductEngine* engine);

uint32_t kessho_product_drain_generated_sequencer_capture_events(
    KesshoProductEngine* engine,
    KesshoProductGeneratedSequencerCaptureEvent* out_events,
    uint32_t max_event_count,
    uint32_t* out_overflow_count);

int32_t kessho_product_copy_capture_clock(
    KesshoProductEngine* engine,
    KesshoProductCaptureClock* out_clock);

int32_t kessho_product_copy_granular_waveform(
    KesshoProductEngine* engine,
    float* out_peaks,
    uint32_t bin_count);

int32_t kessho_product_copy_sequencer_ui_state(
    KesshoProductEngine* engine,
    KesshoProductSequencerUiState* out_state);

int32_t kessho_product_set_sequencer_variation_bank(
    KesshoProductEngine* engine,
    uint32_t sequencer_id,
    uint32_t lane_index,
    const KesshoProductSequencerVariationBank* bank);

int32_t kessho_product_select_sequencer_variation(
    KesshoProductEngine* engine,
    uint32_t sequencer_id,
    uint32_t lane_index,
    uint32_t variation_index);

int32_t kessho_product_copy_sequencer_variation_runtime(
    KesshoProductEngine* engine,
    uint32_t sequencer_id,
    uint32_t lane_index,
    KesshoProductSequencerVariationRuntime* out_runtime);

// Two bits per synth lane (A=0 through D=3), lane zero in the low bits.
// For display polling without computing each variation's clock and boundary.
uint32_t kessho_product_synth_variation_indices(const KesshoProductEngine* engine);

int32_t kessho_product_register_asset_buffer(
    KesshoProductEngine* engine,
    uint32_t asset_id,
    const float* const* channels,
    uint32_t channel_count,
    uint32_t frame_count,
    double asset_sample_rate,
    uint32_t flags);

// Off the audio thread, before the first render or an authoritative snapshot.
int32_t kessho_product_prepare_earth_asset(KesshoProductEngine* engine, uint32_t asset_id);

int32_t kessho_product_unregister_asset_buffer(
    KesshoProductEngine* engine,
    uint32_t asset_id);

#if defined(KESSHO_PRODUCT_ENABLE_DEBUG_API)
int32_t kessho_product_debug_render_events(
    KesshoProductEngine* engine,
    KesshoSequencerEvent* out_events,
    uint32_t max_event_count,
    uint32_t frames);
#endif

#ifdef __cplusplus
}
#endif
