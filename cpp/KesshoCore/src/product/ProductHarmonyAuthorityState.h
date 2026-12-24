#pragma once

#include <cstdint>

namespace kessho::product::internal {

struct HarmonyAuthorityState {
  // Fixed-capacity semantic caches are rebuilt on snapshot/event changes and
  // only indexed from the render/sequencer path.
  uint32_t authority_revision = 0u;
  uint32_t cached_scale_degree_count = 0u;
  uint32_t cached_scale_degree_map[7]{};

  uint64_t harmony_play_dispatch_count = 0u;
  uint64_t harmony_play_last_dispatch_frame = 0u;
  float harmony_play_last_dispatch_latency_ms = 0.0f;

  uint32_t morph_endpoint_count = 0u;
  float morph_endpoint_root_midi[2] = {60.0f, 60.0f};
  uint32_t morph_endpoint_scale_id[2] = {1u, 1u};
  float morph_endpoint_tension[2] = {0.35f, 0.35f};
  uint32_t morph_plan_revision = 0u;
  float morph_plan_phase = 0.0f;
  uint32_t morph_common_pair_count = 0u;
  float morph_common_pair_source[8]{};
  float morph_common_pair_target[8]{};
  uint32_t morph_voice_pair_count = 0u;
  float morph_voice_pair_source[8]{};
  float morph_voice_pair_target[8]{};
  uint32_t morph_unmatched_a_count = 0u;
  float morph_unmatched_a[8]{};
  uint32_t morph_unmatched_b_count = 0u;
  float morph_unmatched_b[8]{};
  uint32_t morph_cof_root_path_count = 0u;
  float morph_cof_root_path[13]{};
  uint32_t morph_scale_handover_from = 1u;
  uint32_t morph_scale_handover_to = 1u;
  float morph_scale_handover_at = 0.5f;
};

} // namespace kessho::product::internal
