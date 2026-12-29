#pragma once

#include <cstdint>

namespace kessho::product::internal {

// Internal sidecar, never part of KesshoSequencerEvent or its audible RNG.
struct PatternAttackMetadata {
  uint32_t part_id = 0u;
  uint32_t step_cell_variation = 0u;
  uint64_t revision = 0u;
};

} // namespace kessho::product::internal
