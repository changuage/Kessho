#pragma once

#include "ProductLaneStepState.h"
#include "ProductSequencerRuntimeState.h"
#include "ProductSequencerChainState.h"
#include "ProductSequencerVariationState.h"
#include "kessho_drum.h"
#include <cstdint>

namespace kessho::product::internal {

constexpr uint32_t kMaxPendingRatchetsPerLane = 128u;

struct LaneState : LaneStepState {
  ProductArpRuntimeState arp{};
  ProductArpPatternState pending_arp{};
  LaneEvolveHomeState evolve_home{};
  LaneEvolveRuntimeConfig evolve_runtime{};
  // Advance gate lanes even on rejected hits. Other lanes use emitted_hit_count.
  uint64_t candidate_hit_count = 0;
  uint64_t last_candidate_grid_frame = 0; // A variation may schedule one cell ahead.
  uint64_t emitted_hit_count = 0;
  uint64_t audible_hit_count = 0;
  uint32_t audible_trigger_step = 0;
  bool last_emitted_morph_valid = false;
  float last_emitted_morph = 0.0f;
  bool last_emitted_distance_valid = false;
  float last_emitted_distance = 0.0f;
  bool last_emitted_expression_valid = false;
  float last_emitted_expression = 1.0f;
  uint32_t last_emitted_drum_voice = DRUM_NUM_VOICE_TYPES;
  uint64_t last_emitted_sample_frame = 0;
  uint64_t sequencer_runtime_sample_frame = 0;
  // Signed to preserve phase when the clock origin moves before transport frame zero.
  int64_t sequencer_start_sample_frame = 0;
  bool sequencer_runtime_initialized = false;
  bool sequencer_join_pending = true;
  bool sequencer_variation_preactivated = false;
  PendingRatchetEvent pending_ratchets[kMaxPendingRatchetsPerLane]{};
  uint32_t pending_ratchet_count = 0;
  uint32_t pending_ratchet_drop_count = 0;
  AnchorWalkerState anchor_walker{};
  OrbitSequencerState orbit{};
  RandomSlotState random{};
  // Audio-owned variation bank.  Editor step overrides continue to live in
  // the fields above and are not allowed to replace an active bank.
  SequencerVariationRuntime variation_runtime{};
};

} // namespace kessho::product::internal
