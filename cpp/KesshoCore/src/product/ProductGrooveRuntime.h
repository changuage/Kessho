#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include "KesshoCore/KesshoProductGeneratedSequencerCapture.h"

namespace kessho::product::internal {

constexpr uint32_t kGrooveKitCount = 6;
constexpr uint32_t kGrooveProgramBytes = 8 + 64 * 32;

struct GrooveHit {
  uint8_t voices = 0, velocity = 0, nudge = 100, ratchet = 1, color = 127;
};
struct GrooveStep { GrooveHit roles[4]{}; };
struct GrooveBar { GrooveStep steps[16]{}; };

// Keep the mixer independent of map interpolation. The host has compiled
// each role to thresholds in [0,255]. These draws do not advance any RNG.
inline double grooveRandom(uint32_t seed, uint32_t role, uint32_t step, uint32_t bar, uint32_t channel = 0) {
  uint32_t h = seed ^ (0x9e3779b9u * (role + 1)) ^ (0x85ebca6bu * (step + 1)) ^
      (0xc2b2ae35u * (bar + 1)) ^ channel;
  h = (h ^ (h >> 16)) * 0x7feb352du;
  h = (h ^ (h >> 15)) * 0x846ca68bu;
  return static_cast<double>(h ^ (h >> 16)) / 4294967296.0;
}

struct GrooveRuntime {
  uint8_t program[kGrooveProgramBytes]{};
  GrooveBar history[4]{}, frozen[4]{};
  uint32_t current_bar = 0, completed = 0, loop_bars = 0, loop_start = 0, lock_bars = 0;
  uint32_t capture_bars = 0, capture_start = 0, capture_request = 0, loop_request = 0;
  bool releasing = false, capturing = false, started = false;

  bool live() const { return program[0] == 1; }
  bool active() const { return live() || program[0] == 2; }
  uint32_t steps() const { return program[1] == 12 ? 12 : 16; }

  void clearHistory() {
    current_bar = completed = loop_bars = lock_bars = capture_bars = 0;
    releasing = capturing = started = false;
  }

  GrooveStep resolve(uint32_t step, uint32_t bar) const {
    GrooveStep result{};
    if (step >= 64) return result;
    const uint32_t seed = program[4] | (program[5] << 8u) | (program[6] << 16u) | (uint32_t(program[7]) << 24u);
    const uint32_t variation = live() ? bar / std::max(1u, uint32_t(program[2])) : bar;
    for (uint32_t role = 0; role < 4; ++role) {
      const auto* c = program + 8 + step * 32 + role * 8;
      if (!(c[0] & 127)) continue;
      const uint32_t every = live() ? program[3] : c[7];
      const bool fill = every && (bar + 1) % every == 0 && (!live() || step >= steps() * 3 / 4);
      const uint32_t probability = c[fill ? 6 : 5];
      if (!probability || (probability < 255 && grooveRandom(seed, role, step, variation) * 255 >= probability)) continue;
      auto& hit = result.roles[role];
      hit.voices = c[0] & 127;
      if (!live()) {
        hit.velocity = c[1];
        hit.nudge = c[2];
        hit.ratchet = c[3] == 2 ? 2 : 1;
        hit.color = c[4];
        continue;
      }
      const auto jitter = [&](uint32_t channel) { return grooveRandom(seed, role, step, variation, channel) - .5; };
      hit.velocity = static_cast<uint8_t>(std::clamp(std::lround(c[1] + jitter(3) * c[7] * .25), 25l, 255l));
      hit.nudge = static_cast<uint8_t>(std::clamp(std::lround(100 + c[2] + jitter(5) * c[7] * 60 / 255), 70l, 230l));
      hit.ratchet = fill && c[3] && grooveRandom(seed, role, step, variation, 9) * 255 < .6 * c[3] ? 2 : 1;
      if (c[4]) hit.color = static_cast<uint8_t>(127 + std::lround(jitter(11) * c[4] * .99));
    }
    return result;
  }

  // Capture events share the generated-note ring. One record per role
  // represents a simultaneous voice set. The end marker preserves silence.
  template<class Engine>
  void publish(Engine& engine, uint32_t lane, uint32_t action, uint32_t request, uint32_t bars,
               const GrooveBar* source = nullptr, uint32_t first = 0) const {
    KesshoProductGeneratedSequencerCaptureEvent e{};
    e.source_lane_index = lane;
    e.source_mode = KESSHO_PRODUCT_GENERATED_SEQUENCER_CAPTURE_MODE_GROOVE;
    e.target_source_id = KESSHO_PRODUCT_SOURCE_DRUM;
    e.absolute_sample = engine.transport.sample_frame;
    // A complete four-bar take may span two telemetry batches. Preflight
    // worst-case capacity before emitting its first hit.
    if (source && engine.groove_capture_ring->writable() < 1u + 4u * bars * steps()) {
      action = 4;
      bars = 0;
      source = nullptr;
    }
    const uint64_t header = (uint64_t(request) << 24) | (action << 20) |
        ((program[1] & 31u) << 15) | (bars << 12);
    auto push = [&] {
      e.event_id = engine.generated_sequencer_capture_event_counter++;
      return engine.groove_capture_ring->push(e);
    };
    if (source) for (uint32_t b = 0; b < bars; ++b) {
      const auto& row = source[(first + b) % 4];
      for (uint32_t step = 0; step < steps(); ++step) {
        for (uint32_t role = 0; role < 4; ++role) {
          const auto& h = row.steps[step].roles[role];
          if (!h.voices) continue;
          e.source_layer_index = role;
          e.source_note_index = h.voices;
          e.source_step_index = step;
          e.target_step_index = b * steps() + step;
          e.velocity = h.velocity / 255.f;
          e.nudge = (int(h.nudge) - 100) / 200.f;
          e.attack_id = header | (h.ratchet << 8) | h.color;
          if (!push()) return;
        }
      }
    }
    e.source_layer_index = -1;
    e.source_note_index = -1;
    e.target_step_index = -1;
    e.attack_id = header;
    push();
  }

  template<class Engine>
  void control(Engine& engine, uint32_t lane, uint32_t action, uint32_t bars, uint32_t request) {
    if (!live() || (action == 3 && !loop_bars)) {
      publish(engine, lane, 4, request, 0);
      return;
    }
    switch (action) {
      case 0: lock_bars = 0; releasing = true; loop_request = request; break;
      case 1: lock_bars = bars; releasing = false; loop_request = request; break;
      case 2: capture_bars = bars; capture_request = request; capturing = false; break;
      case 3: publish(engine, lane, 3, request, loop_bars, frozen); break;
      case 4: capture_bars = 0; capturing = false; break;
    }
  }

  template<class Engine>
  GrooveStep next(Engine& engine, uint32_t lane, uint32_t step, uint32_t bar, bool audible) {
    current_bar = bar;
    if (!live()) return resolve(step, bar);
    if (!step) {
      if (started) ++completed;
      started = true;
      if (capturing && completed - capture_start >= capture_bars) {
        publish(engine, lane, 2, capture_request, capture_bars, history, capture_start);
        capturing = false;
        capture_bars = 0;
      }
      if (capture_bars && !capturing) { capturing = true; capture_start = completed; }
      if (releasing) {
        releasing = false;
        loop_bars = 0;
        publish(engine, lane, 0, loop_request, 0);
      } else if (lock_bars && completed >= lock_bars) {
        loop_bars = lock_bars;
        lock_bars = 0;
        loop_start = completed;
        for (uint32_t b = 0; b < loop_bars; ++b)
          frozen[b] = history[(completed - loop_bars + b) % 4];
        publish(engine, lane, 1, loop_request, loop_bars, frozen);
      }
    }
    auto& played = history[completed % 4].steps[step % 16];
    played = !audible ? GrooveStep{} : loop_bars ?
        frozen[(completed - loop_start) % loop_bars].steps[step % 16] : resolve(step, bar);
    return played;
  }
};
} // namespace kessho::product::internal
