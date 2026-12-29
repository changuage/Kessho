#pragma once

#include "KesshoCore/KesshoProductInteraction.h"
#include "ProductConstants.h"

// Fixed same-sample deduplication: one visual pulse per actual owner cell,
 // even when a chord allocates many voices or another cell overlaps its onset.
struct PatternAttackDedupe {
  uint64_t sample_frame = 0u;
  uint64_t revision = 0u;
  uint32_t part_id = 0u;
  uint32_t variation = 0u;
  uint32_t cells_by_step[32]{};
};

struct ProductInteractionRuntimeState {
  uint32_t interaction_demand_mask = 0u;
  uint32_t interaction_source_mask = 0u;
  KesshoProductInteractionSignalSnapshot interaction_signals{};
  float interaction_envelope_state[KESSHO_PRODUCT_INTERACTION_SOURCE_COUNT]{};
  float interaction_previous_peak[KESSHO_PRODUCT_INTERACTION_SOURCE_COUNT]{};
  KesshoProductInteractionEvent interaction_event_ring[KESSHO_PRODUCT_INTERACTION_EVENT_CAPACITY]{};
  uint32_t interaction_event_read_index = 0u;
  uint32_t interaction_event_write_index = 0u;
  uint32_t interaction_event_count = 0u;
  uint32_t interaction_event_overflow_count = 0u;
  PatternAttackDedupe pattern_attack_dedupe[kessho::product::internal::kMaxLaneCount]{};
  bool interaction_clock_initialized = false;
  uint64_t interaction_last_beat_index = 0u;
  uint64_t interaction_last_bar_index = 0u;
  uint64_t interaction_last_phrase_index = 0u;
};
