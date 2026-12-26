#include "ProductGrooveFixture.h"
#include <iostream>
#include <cstdlib>
#include <cstring>

static void check(bool valid, const char* message) {
  if (!valid) { std::cerr << message << "\n"; std::exit(1); }
}

int main() {
  auto* engine = kessho_product_create(48000, 128, 0);
  check(engine != nullptr, "create Groove engine");
  configureGrooveFixture(engine, 6, 747);
  auto& kit = engine->groove_kits[5];
  for (uint32_t n : {1u, 2u, 4u, 8u}) {
    kit.program[2] = n;
    kit.program[3] = n == 1 ? 2 : n;
    for (uint32_t b = 0; b < 32; ++b) {
      for (uint32_t s = 0; s < 16; ++s) {
        auto a = kit.resolve(s, b);
        auto first = kit.resolve(s, b - b % n);
        if (s < 12 || ((b + 1) % kit.program[3] && (b - b % n + 1) % kit.program[3]))
          check(std::memcmp(&a, &first, sizeof(a)) == 0, "memory changed inside period");
        for (auto h : a.roles) {
          check(h.color == 127, "neutral pitch changed");
          if (h.ratchet > 1) check(s >= 12 && !( (b + 1) % kit.program[3]), "ratchet escaped fill");
        }
      }
    }
  }
  kit.program[0] = 2; // Probability and conditional fills in printed Steps.
  auto* p = kit.program + 8;
  p[5] = 80; p[6] = 255; p[7] = 4;
  uint32_t ordinary = 0;
  for (uint32_t b = 0; b < 40000; ++b) {
    auto hit = kit.resolve(0, b).roles[0];
    if (b % 4 == 3) check(hit.voices != 0, "missed fill condition");
    else ordinary += hit.voices != 0;
  }
  check(std::abs(ordinary / 30000. - 80. / 255.) < .01, "printed probability drift");
  kit.program[0] = 1;
  for (uint32_t bars : {1u, 2u, 4u}) {
    kit.clearHistory();
    for (uint32_t b = 0; b < bars; ++b) for (uint32_t s = 0; s < 16; ++s)
      kit.next(*engine, 5, s, b, true);
    kit.control(*engine, 5, 1, bars, 7);
    for (uint32_t b = bars; b < bars * 3; ++b) for (uint32_t s = 0; s < 16; ++s) {
      auto hit = kit.next(*engine, 5, s, b, true);
      check(kit.loop_bars == bars, "loop failed to engage");
      check(!std::memcmp(&kit.frozen[b % bars].steps[s], &hit, sizeof(hit)), "frozen loop changed");
      kit.program[4]++;
    }
    kit.control(*engine, 5, 0, 0, 8);
    auto hit = kit.next(*engine, 5, 0, bars * 3, true);
    const auto live = kit.resolve(0, bars * 3);
    check(!kit.loop_bars && !std::memcmp(&hit, &live, sizeof(hit)), "release lost live position");
  }
  // A synth re-arm between two 256-record worklet drains must not erase a
  // dense four-bar kit's final marker, or feed kit hits to the note recorder.
  engine->groove_capture_ring->reset();
  for (auto& bar : kit.frozen) for (auto& step : bar.steps)
    for (auto& hit : step.roles) hit = {2, 200, 100, 1, 127};
  kit.loop_bars = 4;
  kit.control(*engine, 5, 3, 0, 29);
  KesshoProductGeneratedSequencerCaptureEvent events[256]{};
  uint32_t overflow = 0;
  check(kessho_product_drain_generated_sequencer_capture_events(engine, events, 256, &overflow) == 256,
        "dense capture was truncated");
  KesshoProductEvent arm{};
  arm.event_kind = KESSHO_PRODUCT_EVENT_KIND_GENERATED_SEQUENCER_CAPTURE;
  arm.target_id = KESSHO_PRODUCT_SEQUENCER_SYNTH;
  arm.value = 1.f;
  engine->applyControlEvent(arm);
  check(kessho_product_drain_generated_sequencer_capture_events(engine, events, 256, &overflow) == 1 &&
        !overflow && events[0].source_layer_index == -1 && events[0].attack_id >> 24 == 29,
        "synth re-arm consumed the kit end marker");
  kessho_product_destroy(engine);
  std::cout << "Groove memory, fill, probability, 1/2/4-bar loop and release passed\n";
}
