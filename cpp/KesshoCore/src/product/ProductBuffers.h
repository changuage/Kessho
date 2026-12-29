#pragma once

#include "ProductConstants.h"
#include "ProductPatternAttackMetadata.h"

#include <cstdint>

namespace kessho::product::internal {

struct SequencerBuffer {
  KesshoSequencerEvent events[kessho::product::generated::KESSHO_PRODUCT_MAX_SEQUENCER_EVENTS]{};
  PatternAttackMetadata pattern_attacks[kessho::product::generated::KESSHO_PRODUCT_MAX_SEQUENCER_EVENTS]{};
  uint32_t count = 0;
  bool discard_events = false;

  void clear() {
    count = 0;
    discard_events = false;
  }

  bool push(const KesshoSequencerEvent& event, const PatternAttackMetadata& pattern_attack = {}) {
    if (discard_events) {
      return true;
    }
    if (count >= kessho::product::generated::KESSHO_PRODUCT_MAX_SEQUENCER_EVENTS) {
      return false;
    }
    events[count] = event;
    pattern_attacks[count++] = pattern_attack;
    return true;
  }

  void sortByOffset() {
    for (uint32_t i = 1; i < count; ++i) {
      KesshoSequencerEvent key = events[i];
      const PatternAttackMetadata pattern_attack = pattern_attacks[i];
      uint32_t j = i;
      while (j > 0 && key.sample_offset < events[j - 1].sample_offset) {
        events[j] = events[j - 1];
        pattern_attacks[j] = pattern_attacks[j - 1];
        --j;
      }
      events[j] = key;
      pattern_attacks[j] = pattern_attack;
    }
  }
};

} // namespace kessho::product::internal
