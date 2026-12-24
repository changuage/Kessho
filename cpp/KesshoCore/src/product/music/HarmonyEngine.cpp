#include "../KesshoProductEngineInternal.h"
#include "ChordResolver.h"

#include <cstdio>

namespace {

using kessho::product::internal::HarmonyState;

struct HarmonyRng {
  uint32_t state = 1u;

  double next() {
    uint32_t t = (state += 0x6d2b79f5u);
    t = (t ^ (t >> 15u)) * (t | 1u);
    t ^= t + ((t ^ (t >> 7u)) * (t | 61u));
    return static_cast<double>(t ^ (t >> 14u)) / 4294967296.0;
  }

  int32_t integer(int32_t low, int32_t high) {
    return static_cast<int32_t>(std::floor(next() * static_cast<double>(high - low + 1))) + low;
  }
};

uint32_t xmur3(const char* text) {
  const size_t length = std::strlen(text);
  uint32_t h = 1779033703u ^ static_cast<uint32_t>(length);
  for (size_t index = 0u; index < length; ++index) {
    h = (h ^ static_cast<uint8_t>(text[index])) * 3432918353u;
    h = (h << 13u) | (h >> 19u);
  }
  h = (h ^ (h >> 16u)) * 2246822507u;
  h = (h ^ (h >> 13u)) * 3266489909u;
  return h ^ (h >> 16u);
}

HarmonyRng phraseRng(const HarmonyState& harmony, uint64_t phrase_index) {
  char material[192]{};
  std::snprintf(
      material,
      sizeof(material),
      "%s|phrase:%llu",
      harmony.seed_material,
      static_cast<unsigned long long>(phrase_index));
  return {xmur3(material)};
}

uint64_t harmonyIntervalFrames(double sample_rate, float seconds) {
  if (!std::isfinite(seconds) || seconds <= 0.0f) return 0u;
  return std::max<uint64_t>(1u, static_cast<uint64_t>(std::llround(sample_rate * seconds)));
}

uint32_t canonicalProgressionEventIndex(const HarmonyState& harmony, double progressionIndex) {
  const uint32_t count = std::min<uint32_t>(harmony.canonical_progression_event_count, 64u);
  if (count == 0u) return 0u;
  double total = 0.0;
  for (uint32_t index = 0u; index < count; ++index) {
    const double value = static_cast<double>(harmony.canonical_progression_duration_value[index]);
    total += harmony.canonical_progression_duration_unit[index] == 0u
        ? value / static_cast<double>(std::max<uint32_t>(1u, harmony.canonical_progression_bars_per_phrase))
        : value;
  }
  double cursor = std::fmod(progressionIndex, std::max(1.0, total));
  for (uint32_t index = 0u; index < count; ++index) {
    const double duration = harmony.canonical_progression_duration_unit[index] == 0u
        ? static_cast<double>(harmony.canonical_progression_duration_value[index]) /
          static_cast<double>(std::max<uint32_t>(1u, harmony.canonical_progression_bars_per_phrase))
        : static_cast<double>(harmony.canonical_progression_duration_value[index]);
    if (cursor < duration || index + 1u == count) return index;
    cursor -= duration;
  }
  return 0u;
}

void preserveCanonicalCommonTones(const HarmonyState& harmony, float* chord, uint32_t count) {
  if (harmony.note_pool_count == 0u) return;
  bool used[8]{};
  for (uint32_t index = 0u; index < count && index < 8u; ++index) {
    const int32_t pitch = positiveModulo(static_cast<int32_t>(std::llround(chord[index])), 12u);
    int32_t best = -1;
    float distance = 1.0e9f;
    for (uint32_t previous = 0u; previous < std::min<uint32_t>(harmony.note_pool_count, 8u); ++previous) {
      if (used[previous]) continue;
      if (positiveModulo(static_cast<int32_t>(std::llround(harmony.note_pool_midi[previous])), 12u) != static_cast<uint32_t>(pitch)) continue;
      const float candidateDistance = std::fabs(harmony.note_pool_midi[previous] - chord[index]);
      if (candidateDistance < distance) { distance = candidateDistance; best = static_cast<int32_t>(previous); }
    }
    if (best >= 0) { chord[index] = harmony.note_pool_midi[best]; used[best] = true; }
  }
}

constexpr uint32_t kScaleIds[] = {3u, 1u, 5u, 6u, 7u, 8u, 2u, 9u, 10u, 4u, 11u};
constexpr double kScaleTensions[] = {0.0, 0.08, 0.18, 0.28, 0.38, 0.48, 0.55, 0.65, 0.75, 0.88, 0.95};

uint32_t selectScale(HarmonyRng& rng, float tension) {
  uint32_t candidates[11]{};
  double weights[11]{};
  uint32_t count = 0u;
  double total = 0.0;
  for (uint32_t index = 0u; index < 11u; ++index) {
    const bool eligible = tension <= 0.5f
        ? index < 6u
        : tension <= 0.8f
          ? index < 9u
          : index >= 6u;
    if (!eligible) continue;
    candidates[count] = kScaleIds[index];
    weights[count] = std::pow(1.0 / (std::fabs(kScaleTensions[index] - tension) + 0.05), 1.5);
    total += weights[count];
    ++count;
  }
  double random = rng.next() * total;
  for (uint32_t index = 0u; index < count; ++index) {
    random -= weights[index];
    if (random <= 0.0) return candidates[index];
  }
  return count > 0u ? candidates[count - 1u] : 1u;
}

uint32_t selectDegree(HarmonyRng& rng, float chord_tension, int32_t previous_degree, uint32_t degree_count) {
  if (degree_count != 7u) return 0u;
  double weights[7]{};
  double total = 0.0;
  for (uint32_t index = 0u; index < 7u; ++index) {
    weights[index] = index == 0u || index == 3u || index == 4u
        ? 1.0
        : 0.2 + static_cast<double>(chord_tension) * 0.8;
    if (static_cast<int32_t>(index) == previous_degree) weights[index] *= 0.3;
    total += weights[index];
  }
  double random = rng.next() * total;
  for (uint32_t index = 0u; index < 7u; ++index) {
    random -= weights[index];
    if (random <= 0.0) return index;
  }
  return 0u;
}

double consonance(int32_t midi, const int32_t* existing, uint32_t count) {
  static constexpr double scores[12] = {1.0, 0.15, 0.4, 0.75, 0.8, 0.85, 0.1, 0.9, 0.65, 0.7, 0.35, 0.2};
  if (count == 0u) return 1.0;
  double sum = 0.0;
  for (uint32_t index = 0u; index < count; ++index) {
    sum += scores[std::abs(midi - existing[index]) % 12];
  }
  return sum / static_cast<double>(count);
}

bool contains(const int32_t* notes, uint32_t count, int32_t note) {
  for (uint32_t index = 0u; index < count; ++index) if (notes[index] == note) return true;
  return false;
}

void appendUnique(int32_t* notes, uint32_t& count, uint32_t capacity, int32_t note) {
  if (count < capacity && !contains(notes, count, note)) notes[count++] = note;
}

uint32_t availableScaleNotes(uint32_t scale_id, int32_t root_note, int32_t out[32]) {
  int intervals[kMaxScaleNotes]{};
  const uint32_t interval_count = scaleIntervals(scale_id, intervals);
  const int32_t root_base = 36 + root_note;
  uint32_t count = 0u;
  for (int32_t octave = 0; octave < 8; ++octave) {
    for (uint32_t index = 0u; index < interval_count; ++index) {
      const int32_t midi = root_base + octave * 12 + intervals[index];
      if (midi >= root_base && midi <= root_base + 36 && count < 32u) out[count++] = midi;
    }
  }
  return count;
}

void degreeChordIntervals(uint32_t scale_id, uint32_t degree, int32_t& third, int32_t& fifth, int32_t& seventh) {
  // [third, fifth, seventh], kept in schema scale-ID order. These mirror the
  // explicit qualities in scales.ts; a few intentionally differ from a
  // mechanically stacked diatonic seventh (for example Ionian vii°).
  static constexpr int32_t major[7][3] = {{4,7,11},{3,7,10},{3,7,10},{4,7,11},{4,7,10},{3,7,10},{3,6,9}};
  static constexpr int32_t aeolian[7][3] = {{3,7,10},{3,6,9},{4,7,11},{3,7,10},{3,7,10},{4,7,11},{4,7,10}};
  static constexpr int32_t lydian[7][3] = {{4,7,11},{4,7,10},{3,7,10},{3,6,9},{4,7,11},{3,7,10},{3,7,10}};
  static constexpr int32_t mixolydian[7][3] = {{4,7,10},{3,7,10},{3,6,9},{4,7,11},{3,7,10},{3,7,10},{4,7,11}};
  static constexpr int32_t dorian[7][3] = {{3,7,10},{3,7,10},{4,7,11},{4,7,10},{3,7,10},{3,6,9},{4,7,11}};
  static constexpr int32_t harmonic_minor[7][3] = {{3,7,11},{3,6,10},{4,8,11},{3,7,10},{4,7,10},{4,7,11},{3,6,9}};
  static constexpr int32_t melodic_minor[7][3] = {{3,7,11},{3,7,10},{4,8,11},{4,7,10},{4,7,10},{3,6,10},{3,6,10}};
  static constexpr int32_t phrygian_dominant[7][3] = {{4,7,10},{4,7,11},{3,7,10},{3,7,10},{3,6,9},{4,7,11},{3,7,10}};
  const int32_t (*table)[3] = major;
  switch (scale_id) {
    case 2u: table = aeolian; break;
    case 5u: table = lydian; break;
    case 6u: table = mixolydian; break;
    case 8u: table = dorian; break;
    case 9u: table = harmonic_minor; break;
    case 10u: table = melodic_minor; break;
    case 11u: table = phrygian_dominant; break;
    default: break;
  }
  third = table[degree % 7u][0];
  fifth = table[degree % 7u][1];
  seventh = table[degree % 7u][2];
}

uint32_t buildChord(
    HarmonyRng& rng,
    uint32_t scale_id,
    float tension,
    float voicing_spread,
    float detune_cents,
    int32_t root_note,
    uint32_t degree_index,
    float out[8]) {
  int intervals[kMaxScaleNotes]{};
  const uint32_t interval_count = scaleIntervals(scale_id, intervals);
  const float chord_tension = std::fmod(tension, 0.5f) * 2.0f;
  const int32_t root_base = 36 + root_note;
  const int32_t base_root = root_base + rng.integer(0, 1) * 12;
  const bool has_degrees = interval_count == 7u;
  const uint32_t degree = has_degrees ? degree_index % 7u : 0u;
  const int32_t degree_root = has_degrees ? intervals[degree] : 0;
  const int32_t chord_root = base_root + degree_root;
  int32_t selected[16]{chord_root};
  uint32_t selected_count = 1u;
  int32_t available[32]{};
  const uint32_t available_count = availableScaleNotes(scale_id, root_note, available);
  const double consonance_threshold = 0.6 - static_cast<double>(chord_tension) * 0.4;

  if (has_degrees) {
    int32_t third_interval = 4;
    int32_t fifth_interval = 7;
    int32_t seventh_interval = 11;
    degreeChordIntervals(scale_id, degree, third_interval, fifth_interval, seventh_interval);
    const int32_t third = chord_root + third_interval;
    const int32_t fifth = chord_root + fifth_interval;
    const int32_t seventh = chord_root + seventh_interval;
    if (chord_tension < 0.3f) {
      appendUnique(selected, selected_count, 16u, third);
      appendUnique(selected, selected_count, 16u, fifth);
      if (chord_tension >= 0.2f && rng.next() < 0.3) {
        const int32_t suspension = chord_root + (rng.next() < 0.5 ? 2 : 5);
        for (uint32_t index = 0u; index < selected_count; ++index) {
          if (selected[index] == third) selected[index] = suspension;
        }
      }
    } else if (chord_tension < 0.6f) {
      appendUnique(selected, selected_count, 16u, third);
      appendUnique(selected, selected_count, 16u, fifth);
      appendUnique(selected, selected_count, 16u, seventh);
    } else if (chord_tension < 0.8f) {
      appendUnique(selected, selected_count, 16u, third);
      appendUnique(selected, selected_count, 16u, fifth);
      appendUnique(selected, selected_count, 16u, seventh);
      if (chord_root + 14 <= 84) appendUnique(selected, selected_count, 16u, chord_root + 14);
    } else if (rng.next() < 0.5) {
      int32_t note = chord_root;
      for (uint32_t index = 0u; index < 4u; ++index) {
        note += 5;
        if (note <= 84) appendUnique(selected, selected_count, 16u, note);
      }
    } else {
      int32_t root_index = -1;
      for (uint32_t index = 0u; index < available_count; ++index) if (available[index] == chord_root) root_index = index;
      if (root_index >= 0) {
        for (uint32_t distance = 1u; distance <= 4u; ++distance) {
          const uint32_t index = static_cast<uint32_t>(root_index) + distance;
          if (index < available_count && consonance(available[index], selected, selected_count) >= consonance_threshold) {
            appendUnique(selected, selected_count, 16u, available[index]);
          }
        }
      }
    }
  } else {
    bool has_fifth = false;
    for (uint32_t index = 0u; index < interval_count; ++index) has_fifth = has_fifth || intervals[index] == 7;
    if (has_fifth) appendUnique(selected, selected_count, 16u, chord_root + 7);
    const uint32_t note_count = static_cast<uint32_t>(chord_tension < 0.5f ? rng.integer(3, 4) : rng.integer(4, 5));
    int32_t remaining[32]{};
    uint32_t remaining_count = 0u;
    for (uint32_t index = 0u; index < available_count; ++index) {
      if (!contains(selected, selected_count, available[index])) remaining[remaining_count++] = available[index];
    }
    for (uint32_t index = remaining_count; index > 1u; --index) {
      const uint32_t swap = static_cast<uint32_t>(std::floor(rng.next() * static_cast<double>(index)));
      std::swap(remaining[index - 1u], remaining[swap]);
    }
    while (selected_count < note_count && remaining_count > 0u) {
      const int32_t note = remaining[--remaining_count];
      if (consonance(note, selected, selected_count) >= consonance_threshold) appendUnique(selected, selected_count, 16u, note);
    }
  }

  int32_t voiced[16]{};
  uint32_t voiced_count = 0u;
  for (uint32_t index = 0u; index < selected_count; ++index) {
    const int32_t note = selected[index];
    if (voicing_spread > 0.5f && rng.next() < static_cast<double>(voicing_spread) * 0.5) {
      const int32_t shifted = note + (rng.next() < 0.5 ? -12 : 12);
      if (shifted >= 36 && shifted <= 84 && !contains(voiced, voiced_count, shifted)) {
        appendUnique(voiced, voiced_count, 16u, shifted);
        continue;
      }
    }
    appendUnique(voiced, voiced_count, 16u, note);
  }
  std::sort(voiced, voiced + voiced_count);
  voiced_count = std::min<uint32_t>(voiced_count, 6u);
  for (uint32_t index = 0u; index < voiced_count; ++index) {
    out[index] = static_cast<float>(voiced[index]);
    (void)(rng.next() * static_cast<double>(detune_cents * 2.0f) - detune_cents);
  }
  // voiceLeadChord consumes a second detune draw for every note whenever a
  // previous chord exists. Snapshot-backed runtime harmony always has one.
  for (uint32_t index = 0u; index < voiced_count; ++index) {
    (void)(rng.next() * static_cast<double>(detune_cents * 2.0f) - detune_cents);
  }
  return voiced_count;
}

int32_t driftedRoot(int32_t home_root, int32_t step) {
  static constexpr int32_t cof[12] = {0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5};
  int32_t home_index = 0;
  for (int32_t index = 0; index < 12; ++index) if (cof[index] == ((home_root % 12) + 12) % 12) home_index = index;
  return cof[((home_index + step) % 12 + 12) % 12];
}

uint32_t harmonyTicksPerPhrase(const HarmonyState& harmony) {
  return std::max<uint32_t>(1u, static_cast<uint32_t>(std::llround(
      static_cast<double>(harmony.phrase_length_seconds) /
      std::max(0.001, static_cast<double>(harmony.chord_interval_seconds)))));
}

void commitHarmonyTiming(HarmonyState& harmony) {
  if (harmony.pending_phrase_seconds <= 0.0f) return;
  harmony.phrase_length_seconds = harmony.pending_phrase_seconds;
  harmony.chord_interval_seconds = harmony.pending_chord_interval_seconds;
  harmony.progression_phrase_seconds = harmony.pending_progression_seconds;
  harmony.pending_phrase_seconds = 0.0f;
}

} // namespace

void KesshoProductEngine::setHarmonyTiming(const KesshoProductEvent& event) {
  harmony.pending_phrase_seconds = event.value;
  harmony.pending_chord_interval_seconds = event.value2;
  harmony.pending_progression_seconds = event.value3;
  const bool active = transport.running && harmony.control_mode == 0u && harmony.next_harmony_frame != UINT64_MAX;
  if (active && event.flags == KESSHO_PRODUCT_TIMING_APPLY_NEXT_PHRASE) return;

  const uint64_t old_interval = harmonyIntervalFrames(sample_rate, harmony.chord_interval_seconds);
  const uint32_t old_ticks = harmonyTicksPerPhrase(harmony);
  commitHarmonyTiming(harmony);
  if (!active || old_interval == 0u) {
    resetHarmonyClock();
    return;
  }
  if (event.flags == KESSHO_PRODUCT_HARMONY_TIMING_RESTART_NOW) {
    harmony.chord_sub_tick = 0u;
    harmony.next_harmony_frame = transport.sample_frame;
    return;
  }

  // Immediate edits preserve the fraction of this phrase already played.
  // Leave a due tick at this frame so it is neither skipped nor played twice.
  const uint32_t ticks = harmonyTicksPerPhrase(harmony);
  const uint32_t next_tick = harmony.chord_sub_tick == 0u ? old_ticks : harmony.chord_sub_tick;
  const uint64_t now = transport.sample_frame;
  const double left = harmony.next_harmony_frame > now
      ? std::min(1.0, static_cast<double>(harmony.next_harmony_frame - now) / old_interval) : 0.0;
  const double position = (next_tick - left) * ticks / old_ticks;
  const uint32_t next = left == 0.0 ? static_cast<uint32_t>(std::ceil(position))
                                    : static_cast<uint32_t>(std::floor(position)) + 1u;
  harmony.chord_sub_tick = next % ticks;
  harmony.next_harmony_frame = now + static_cast<uint64_t>(std::llround(
      (next - position) * harmonyIntervalFrames(sample_rate, harmony.chord_interval_seconds)));
}

void KesshoProductEngine::resetHarmonyClock() {
  commitHarmonyTiming(harmony);
  harmony.harmony_tick_index = 0u;
  harmony.progression_phrase_index = harmony.next_progression_phrase_index;
  harmony.harmony_rng_state = rng_seed == 0u ? 1u : rng_seed;
  const uint64_t interval = harmonyIntervalFrames(sample_rate, harmony.chord_interval_seconds);
  const uint32_t chords_per_phrase = interval == 0u ? 1u : harmonyTicksPerPhrase(harmony);
  // The snapshot/current chord is tick zero of the phrase. The next clock tick
  // is therefore tick one; starting again at zero mislabeled an in-phrase
  // chord change as a phrase boundary.
  harmony.chord_sub_tick = chords_per_phrase > 1u ? 1u : 0u;
  harmony.next_harmony_frame = interval == 0u || harmony.control_mode != 0u
      ? UINT64_MAX
      : transport.sample_frame + interval;
}

void KesshoProductEngine::advanceHarmonyClock() {
  if (!transport.running || harmony.next_harmony_frame == UINT64_MAX ||
      transport.sample_frame < harmony.next_harmony_frame) return;
  while (transport.sample_frame >= harmony.next_harmony_frame) {
    const bool phrase_boundary = harmony.chord_sub_tick == 0u;
    if (phrase_boundary) commitHarmonyTiming(harmony);
    const uint64_t interval = harmonyIntervalFrames(sample_rate, harmony.chord_interval_seconds);
    if (interval == 0u) {
      harmony.next_harmony_frame = UINT64_MAX;
      return;
    }
    const uint32_t chords_per_phrase = harmonyTicksPerPhrase(harmony);
    ++harmony.harmony_tick_index;
    bool staged_voicing_change = false;
    if (phrase_boundary) {
      staged_voicing_change = harmony.voicing_spread != harmony.requested_voicing_spread;
      for (uint32_t lane_index = 0u; lane_index < kMaxRandomSlotLanes; ++lane_index) {
        auto& lane = synth_lanes[lane_index];
        auto& random = lane.random;
        random.octave = random.requested_octave;
        random.wave_spread = random.requested_wave_spread;
        if (harmony_preview_active || !lane.enabled || lane.sequencer_mode != kSequencerModeRandom ||
            random.mode != kRandomSlotModeChords || active_modulation_range_count == 0u) continue;
        const uint32_t target = kRandomSlotRangeTargetBase + lane_index;
        const uint32_t seed = random.part_id ^ static_cast<uint32_t>(harmony.next_phrase_index);
        random.octave = roundedInt(clampFloat(resolveModulatedValue(target,
            KESSHO_PRODUCT_PARAM_SEQUENCER_RANDOM_OCTAVE_ID, static_cast<float>(random.octave), seed), -4.0f, 4.0f));
        random.wave_spread = clampFloat(resolveModulatedValue(target,
            KESSHO_PRODUCT_PARAM_SEQUENCER_RANDOM_WAVE_SPREAD_ID, random.wave_spread, seed), 0.0f, 1.0f);
      }
      harmony.voicing_spread = harmony.requested_voicing_spread;
    }
    const uint64_t phrase_index = phrase_boundary
        ? harmony.next_phrase_index++
        : harmony.next_phrase_index > 0u ? harmony.next_phrase_index - 1u : 0u;
    if (phrase_boundary) {
      arrangement.chord_phrase_start_frame = harmony.next_harmony_frame;
      arrangement.chord_phrase_index = phrase_index;
    }
    const uint64_t progression_index = harmony.next_progression_phrase_index + static_cast<uint64_t>(std::floor(
        static_cast<double>(harmony.harmony_tick_index - 1u) * harmony.phrase_length_seconds /
        std::max(0.001, static_cast<double>(harmony.progression_phrase_seconds))));
    harmony.progression_phrase_index = progression_index;
    HarmonyRng random = phraseRng(harmony, phrase_index);
    const float chord_tension = std::fmod(harmony.tension, 0.5f) * 2.0f;
    bool force_new_chord = staged_voicing_change;

    if (phrase_boundary && harmony.cof_enabled && !harmony.journey_moving) {
      ++harmony.cof_phrase_counter;
      if (harmony.cof_phrase_counter >= harmony.cof_drift_rate) {
        harmony.cof_phrase_counter = 0u;
        int32_t direction = harmony.cof_drift_direction == 2u
            ? (random.next() < 0.5 ? 1 : -1)
            : harmony.cof_drift_direction == 0u ? 1 : -1;
        int32_t next = harmony.cof_current_step + direction;
        if (std::abs(next) > static_cast<int32_t>(harmony.cof_drift_range)) next = harmony.cof_current_step - direction;
        if (std::abs(next) > static_cast<int32_t>(harmony.cof_drift_range)) next = harmony.cof_current_step;
        force_new_chord = next != harmony.cof_current_step;
        harmony.cof_current_step = next;
      }
    }
    const int32_t root_note = harmony.journey_moving
        ? static_cast<int32_t>(std::lround(harmony.root_midi)) % 12
        : harmony.cof_enabled
        ? driftedRoot(harmony.cof_home_root, harmony.cof_current_step)
        : harmony.cof_home_root;
    harmony.root_midi = static_cast<float>(60 + root_note);

    int32_t progression_degree = -1;
    int32_t chord_event = -1;
    if (harmony.progression_enabled) {
      const uint32_t next_step = canonicalProgressionEventIndex(harmony,
          static_cast<double>(harmony.harmony_tick_index - 1u) * harmony.chord_interval_seconds /
          std::max(0.001, static_cast<double>(harmony.progression_phrase_seconds)));
      const bool changed = next_step != harmony.progression_step;
      harmony.progression_step = next_step;
      if (changed || harmony.harmony_tick_index <= 1u) force_new_chord = true;
      // A long event keeps its authored chord across every internal tick.
      if (harmony.canonical_progression_source[next_step] == 1u) chord_event = static_cast<int32_t>(next_step);
    }

    if (phrase_boundary) {
      if (harmony.tension_arc_phrases_remaining > 0u) {
        --harmony.tension_arc_phrases_remaining;
        if (harmony.tension_arc_phrases_remaining == 0u) harmony.tension_arc_type = 0u;
      } else if (harmony.tension_arc_type == 0u) {
        const uint32_t frequency = std::max<uint32_t>(
            3u,
            static_cast<uint32_t>(std::llround(12.0 - static_cast<double>(chord_tension) * 10.0)));
        if (phrase_index > 0u && phrase_index % frequency == 0u &&
            random.next() < 0.4 + static_cast<double>(chord_tension) * 0.3) {
          harmony.tension_arc_type = 1u;
          harmony.tension_arc_phrases_remaining = static_cast<uint32_t>(random.integer(3, 5));
        }
      }
      if (harmony.tension_arc_type == 2u) {
        progression_degree = harmony.tension_arc_phrases_remaining > 1u ? 4 : 0;
        force_new_chord = true;
      }
    }

    const bool needs_new_chord = !phrase_boundary || force_new_chord || harmony.phrases_until_change <= 1u;
    if (needs_new_chord) {
      const uint32_t scale_id = harmony.scale_mode == 1u ? harmony.scale_id : selectScale(random, harmony.tension);
      int intervals[kMaxScaleNotes]{};
      const uint32_t degree_count = scaleIntervals(scale_id, intervals) == 7u ? 7u : 0u;
      float chord[8]{};
      uint32_t count = 0u;
      int32_t chord_degree = -1;  // set when a Follow chord event fixes the degree
      if (chord_event >= 0) {
        using kessho::product::music::ChordFrame;
        using kessho::product::music::ChordResolveOptions;
        using kessho::product::music::resolveChord;
        const uint32_t event = static_cast<uint32_t>(chord_event);
        const KesshoProductChordIntent& intent = harmony.canonical_progression_chord[event];
        const bool follow = intent.behavior == KESSHO_PRODUCT_CHORD_BEHAVIOR_FOLLOW;
        KesshoProductChordNote previous[8]{};
        const uint32_t previous_count = std::min<uint32_t>(harmony.note_pool_count, 8u);
        for (uint32_t index = 0u; index < previous_count; ++index) {
          previous[index].midi = harmony.note_pool_midi[index];
          previous[index].velocity = 1.0f;
        }
        ChordResolveOptions options;
        options.smooth = follow;
        options.previous = previous;
        options.previous_count = previous_count;
        KesshoProductChordNote resolved[8]{};
        count = resolveChord(intent,
            &harmony.canonical_progression_notes[event * KESSHO_PRODUCT_CHORD_MAX_NOTES],
            harmony.canonical_progression_note_count[event],
            ChordFrame{static_cast<float>(60 + root_note), scale_id}, options, resolved, 8u);
        for (uint32_t index = 0u; index < count; ++index) chord[index] = resolved[index].midi;
        if (count > 0u && follow) chord_degree = degree_count == 7u ? static_cast<int32_t>(positiveModulo(intent.degree, 7u)) : 0;
      }
      const uint32_t degree = chord_degree >= 0
          ? static_cast<uint32_t>(chord_degree)
          : progression_degree >= 0
            ? static_cast<uint32_t>(progression_degree)
            : selectDegree(random, chord_tension, harmony.current_degree, degree_count);
      const bool from_event = count > 0u;
      if (!from_event) count = buildChord(random, scale_id, harmony.tension, harmony.voicing_spread, harmony.detune_cents, root_note, degree, chord);
      if (!from_event) preserveCanonicalCommonTones(harmony, chord, count);
      harmony.scale_id = scale_id;
      harmony.pool_fixed = from_event && harmony.fixedEvent(harmony.progression_step);
      harmony.note_pool_count = count;
      for (uint32_t index = 0u; index < 8u; ++index) {
        const float note = chord[index];
        harmony.note_pool_midi[index] = index < count ? note : 0.0f;
        if (index < 4u) harmony.chord_midi[index] = index < count ? note : (count > 0u ? harmony.note_pool_midi[count - 1u] : 0.0f);
      }
      harmony.current_degree = static_cast<int32_t>(degree);
      rebuildHarmonyAuthorityCache();
      harmony.chord_degree = degree;
      harmony.active_step_index = static_cast<int32_t>(degree);
      if (phrase_boundary) {
        harmony.phrases_until_change = std::max<uint32_t>(
            1u,
            static_cast<uint32_t>(std::llround(
                static_cast<double>(harmony.chord_interval_seconds) /
                std::max(0.001, static_cast<double>(harmony.phrase_length_seconds)))));
      }
    } else if (phrase_boundary && harmony.phrases_until_change > 0u) {
      --harmony.phrases_until_change;
    }
    // Harmony remains the pitch authority. The arrangement renderer retriggers
    // the newly resolved pool at every Harmony tick, so Chords / Phrase controls
    // texture density without creating a second chord engine.
    requestRandomChordRetrigger();
    harmony.harmony_rng_state = random.state;
    harmony.chord_sub_tick = (harmony.chord_sub_tick + 1u) % chords_per_phrase;
    harmony.next_harmony_frame += interval;
  }
  if (!harmony_preview_active) stageNextHarmonyPreview();
}

void KesshoProductEngine::stageNextHarmonyPreview() {
  if (harmony_preview_active || !transport.running || harmony.control_mode != 0u ||
      harmony.next_harmony_frame == UINT64_MAX || harmony.chord_interval_seconds <= 0.0f) {
    if (harmony.control_mode != 0u || harmony.next_harmony_frame == UINT64_MAX) {
      harmony.next_pool_fixed = false;
      harmony.next_note_pool_count = 0u;
      harmony.next_source = 0u;
      harmony.next_step_index = -1;
      for (float& note : harmony.next_note_pool_midi) note = 0.0f;
    }
    return;
  }
  const HarmonyState saved_harmony = harmony;
  // The preview ticks the real Harmony clock; keep every Random lane's
  // phrase-staged values and pending chord untouched by it.
  struct RandomLanePreviewSave {
    int32_t octave;
    float wave_spread;
    bool chord_pending;
  };
  RandomLanePreviewSave saved_random[kMaxRandomSlotLanes]{};
  for (uint32_t lane_index = 0u; lane_index < kMaxRandomSlotLanes; ++lane_index) {
    const RandomSlotState& random = synth_lanes[lane_index].random;
    saved_random[lane_index] = {random.octave, random.wave_spread, random.chord_pending};
  }
  harmony_preview_active = true;
  harmony.next_harmony_frame = transport.sample_frame;
  advanceHarmonyClock();
  const uint32_t preview_count = std::min<uint32_t>(harmony.note_pool_count, 8u);
  float preview_notes[8]{};
  for (uint32_t index = 0u; index < preview_count; ++index) preview_notes[index] = harmony.note_pool_midi[index];
  const bool preview_fixed = harmony.pool_fixed;
  const uint32_t preview_source = harmony.active_source;
  const int32_t preview_step = harmony.active_step_index;
  harmony = saved_harmony;
  harmony.next_pool_fixed = preview_fixed;
  harmony.next_note_pool_count = preview_count;
  for (uint32_t index = 0u; index < 8u; ++index) harmony.next_note_pool_midi[index] = preview_notes[index];
  harmony.next_source = preview_source;
  harmony.next_step_index = preview_step;
  for (uint32_t lane_index = 0u; lane_index < kMaxRandomSlotLanes; ++lane_index) {
    RandomSlotState& random = synth_lanes[lane_index].random;
    random.octave = saved_random[lane_index].octave;
    random.wave_spread = saved_random[lane_index].wave_spread;
    random.chord_pending = saved_random[lane_index].chord_pending;
  }
  harmony_preview_active = false;
}

void KesshoProductEngine::updateHarmonyTelemetry(uint64_t absolute_sample) {
  if (harmony.note_pool_count > 0u) {
    harmony.chord_degree = harmony.current_degree >= 0 ? static_cast<uint32_t>(harmony.current_degree) : 0u;
    for (uint32_t i = 0; i < 4u; ++i) {
      harmony.chord_midi[i] = i < harmony.note_pool_count
          ? harmony.note_pool_midi[i]
          : harmony.note_pool_midi[harmony.note_pool_count - 1u];
    }
    return;
  }
  int intervals[kMaxScaleNotes]{};
  const uint32_t scale_count = scaleIntervals(harmony.scale_id, intervals);
  const uint64_t bar = transport.barIndexAt(sample_rate, absolute_sample);
  const uint64_t phrase = transport.phraseIndexAt(sample_rate, absolute_sample);
  harmony.chord_degree = circleOfFifthsProgressionDegree(rng_seed, harmony.tension, bar, phrase, scale_count);
  const uint32_t degrees[4] = {
      harmony.chord_degree % scale_count,
      (harmony.chord_degree + 2u) % scale_count,
      (harmony.chord_degree + 4u) % scale_count,
      (harmony.chord_degree + 7u) % scale_count,
  };
  for (uint32_t i = 0; i < 4u; ++i) {
    const int octave = i == 3u ? 12 : 0;
    harmony.chord_midi[i] = clampFloat(harmony.root_midi + static_cast<float>(intervals[degrees[i]] + octave), 0.0f, 127.0f);
  }
}
