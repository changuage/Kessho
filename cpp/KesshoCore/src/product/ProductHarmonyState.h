#pragma once

#include "../../generated/KesshoProductSchema.h"
#include "ProductHarmonyAuthorityState.h"
#include "ProductMath.h"

namespace kessho::product::internal {

// Only complete gestures become audible. A partial batch never changes a playing part.
struct HarmonyLiveGesture {
  uint32_t revision = 0;
  uint32_t part_mask = 0;
  int root_offset = 0;
  bool latched = false;
  bool destination = false;
  KesshoProductChordIntent chord{};
  uint32_t note_count = 0;
  KesshoProductChordNote notes[KESSHO_PRODUCT_CHORD_MAX_NOTES]{};
};

struct CanonicalProgressionState {
  bool canonical_progression_enabled = false;
  uint32_t canonical_progression_event_count = 1u;
  uint32_t canonical_progression_current_event = 0u;
  uint32_t canonical_progression_bars_per_phrase = 4u;
  uint32_t canonical_progression_source[64]{};
  KesshoProductChordIntent canonical_progression_chord[64]{};
  uint32_t canonical_progression_note_count[64]{};
  KesshoProductChordNote canonical_progression_notes[64 * KESSHO_PRODUCT_CHORD_MAX_NOTES]{};
  uint32_t canonical_progression_duration_unit[64]{};
  uint32_t canonical_progression_duration_value[64]{};
};

struct HarmonyState : HarmonyAuthorityState, CanonicalProgressionState {
  HarmonyLiveGesture live{}, pending_live{};
  uint32_t pending_live_notes = 0;
  uint64_t live_release_frame = UINT64_MAX;
  int8_t live_melody[12]{}, live_chord[12]{};
  void clearLive() {
    live = {};
    pending_live = {};
    pending_live_notes = 0;
    live_release_frame = UINT64_MAX;
  }
  void setEffectiveRoot(float midi);
  void refreshLiveVoicing();
  float livePitch(float midi, uint32_t part, bool follows, uint64_t frame) const;

  float root_midi = 60.0f;
  float morph_plan_root = 60.0f;
  bool pool_fixed = false;
  bool next_pool_fixed = false;
  bool fixedEvent(uint32_t step) const {
    return progression_enabled && step < canonical_progression_event_count &&
        canonical_progression_source[step] == 1u &&
        canonical_progression_chord[step].behavior == KESSHO_PRODUCT_CHORD_BEHAVIOR_FIXED;
  }
  uint32_t scale_id = 1;
  float tension = 0.35f;
  uint32_t chord_mode = 0;
  uint32_t voicing_mode = 0;
  uint32_t control_mode = 0;
  uint32_t control_strength = 0;
  uint32_t active_source = 0;
  int32_t active_step_index = -1;
  bool authoring_available = true;
  uint32_t note_pool_count = 0;
  float note_pool_midi[8]{};
  float bass_midi = -1.0f;
  uint32_t next_note_pool_count = 0;
  float next_note_pool_midi[8]{};
  uint32_t next_source = 0;
  int32_t next_step_index = -1;
  uint32_t chord_degree = 0;
  float chord_midi[4] = {60.0f, 64.0f, 67.0f, 72.0f};
  float chord_interval_seconds = 0.0f;
  uint64_t next_harmony_frame = UINT64_MAX;
  uint64_t harmony_tick_index = 0u;
  uint64_t progression_phrase_index = 0u;
  uint32_t chord_sub_tick = 0u;
  uint32_t harmony_rng_state = 1u;
  char seed_material[128]{};
  uint64_t next_phrase_index = 1u;
  uint64_t next_progression_phrase_index = 1u;
  // The pending values are swapped together on an actual Harmony downbeat.
  float pending_phrase_seconds = 0.0f;
  float pending_chord_interval_seconds = 0.0f;
  float pending_progression_seconds = 0.0f;
  float phrase_length_seconds = 16.0f;
  float progression_phrase_seconds = 16.0f;
  float voicing_spread = 0.5f;
  float requested_voicing_spread = 0.5f;
  float detune_cents = 8.0f;
  uint32_t scale_mode = 0u;
  uint32_t phrases_until_change = 1u;
  int32_t current_degree = 0;
  bool progression_enabled = false;
  uint32_t progression_step = 0u;
  uint32_t tension_arc_type = 0u;
  uint32_t tension_arc_phrases_remaining = 0u;
  bool journey_moving = false;
  bool cof_enabled = false;
  int32_t cof_current_step = 0;
  uint32_t cof_phrase_counter = 0u;
  int32_t cof_home_root = 4;
  uint32_t cof_drift_rate = 2u;
  uint32_t cof_drift_direction = 0u;
  uint32_t cof_drift_range = 3u;
};

} // namespace kessho::product::internal
