#pragma once

#include <algorithm>
#include <cmath>
#include <cstddef>
#include "KesshoCore/KesshoProductChord.h"
#include "KesshoCore/KesshoProductEvents.h"
#include "ProductHarmonyState.h"

namespace kessho::product::internal {

// A header, then each event followed immediately by its Fixed notes. The
// cursor rejects missing, repeated and out-of-order records before adoption.
// See compileSceneProgression.ts for the integer byte layout.
struct SceneProgressionSlot {
  CanonicalProgressionState state{};
  uint32_t step = 0u;
  uint32_t note = 0u;
  bool started = false;
  bool invalid = false;

  bool ready() const {
    return started && !invalid && step == state.canonical_progression_event_count;
  }

  bool append(const KesshoProductEvent& e) {
    if (invalid) return false;
    invalid = !decode(e);
    return !invalid;
  }

private:
  static bool integer(float value, float low, float high) {
    return value >= low && value <= high && value == std::floor(value);
  }

  bool decode(const KesshoProductEvent& e) {
    if (e.index == 0u) {
      if (started || !integer(e.value, 0, 1) || !integer(e.value2, 0, 64) ||
          (e.value != 0) != (e.value2 != 0) || !integer(e.value3, 0, std::max(0.0f, e.value2 - 1)) ||
          !integer(e.value4, 1, 16)) return false;
      started = true;
      state.canonical_progression_enabled = e.value != 0;
      state.canonical_progression_event_count = static_cast<uint32_t>(e.value2);
      state.canonical_progression_current_event = static_cast<uint32_t>(e.value3);
      state.canonical_progression_bars_per_phrase = static_cast<uint32_t>(e.value4);
      return true;
    }
    if (!started || step >= state.canonical_progression_event_count) return false;
    if (e.index == 1u) {
      const uint32_t source = e.param_id & 255u;
      const uint32_t quality = (e.param_id >> 8u) & 255u;
      const uint32_t extensions = (e.param_id >> 16u) & 255u;
      const uint32_t bass = e.param_id >> 24u;
      const uint32_t count = (e.flags >> 8u) & 255u;
      const uint32_t duration = (e.flags >> 16u) & 255u;
      const uint32_t unit = e.flags >> 24u;
      if (note != 0u || (e.flags & 255u) != step || source > 2u ||
          count > KESSHO_PRODUCT_CHORD_MAX_NOTES || (source != 2u && count != 0u) ||
          quality >= KESSHO_PRODUCT_CHORD_QUALITY_COUNT || extensions > 63u ||
          (bass & 3u) > KESSHO_PRODUCT_CHORD_BASS_PITCH_CLASS || (bass >> 2u) >= 12u ||
          unit > 1u || (duration != 1u && duration != 2u && duration != 4u && duration != 8u) ||
          !integer(e.value, -64, 64) || !integer(e.value2, 0, 7) ||
          !integer(e.value3, -3, 3) || e.value4 < 0 || e.value4 > 1) return false;
      state.canonical_progression_source[step] = source != 0u;
      state.canonical_progression_duration_unit[step] = unit;
      state.canonical_progression_duration_value[step] = duration;
      state.canonical_progression_note_count[step] = count;
      state.canonical_progression_chord[step] = {
        source == 2u ? 1u : 0u, static_cast<int32_t>(e.value), quality, extensions,
        static_cast<int32_t>(e.value2), e.value4, static_cast<int32_t>(e.value3), bass & 3u, bass >> 2u,
      };
      note = count;
      if (!note) ++step;
      return true;
    }
    if (e.index != 2u || !note || e.value < 0 || e.value > 127 ||
        e.value2 < 0 || e.value2 > 1 || e.value3 < 0 || e.value4 < 0) return false;
    const uint32_t offset = step * KESSHO_PRODUCT_CHORD_MAX_NOTES +
        state.canonical_progression_note_count[step] - note;
    if (e.flags != offset) return false;
    state.canonical_progression_notes[offset] = {e.value, e.value2, e.value3, e.value4, e.param_id};
    if (--note == 0u) ++step;
    return true;
  }
};

template <std::size_t N>
bool sceneProgressionsReady(uint32_t pair, const SceneProgressionSlot (&slots)[N]) {
  if (!pair) return true;
  const uint32_t a = pair & 255u;
  const uint32_t b = pair >> 8u;
  return a > 0u && a <= N && b > 0u && b <= N && slots[a - 1u].ready() && slots[b - 1u].ready();
}

} // namespace kessho::product::internal
