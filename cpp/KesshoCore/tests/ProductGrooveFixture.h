#pragma once
#include "../src/product/KesshoProductEngineInternal.h"

inline void configureGrooveFixture(KesshoProductEngine* engine, uint32_t count, uint32_t seed, bool muted = false) {
  engine->transport.running = true;
  engine->drum_lane_count = count;
  for (uint32_t i = 0; i < count; ++i) {
    auto& lane = engine->drum_lanes[i];
    lane.enabled = true;
    lane.muted = muted;
    lane.target_source_id = KESSHO_PRODUCT_SOURCE_DRUM;
    lane.velocity = .8f;
    lane.expression = 1.f;
    lane.clock_division = lane.fill_count = lane.step_count = 16;
    lane.initial_start_delay_seconds = 0;
    auto& kit = engine->groove_kits[i];
    kit.program[0] = 1;
    kit.program[1] = 16;
    kit.program[2] = 2;
    kit.program[3] = 4;
    kit.program[4] = static_cast<uint8_t>(seed + i);
    for (uint32_t step = 0; step < 16; ++step) {
      for (uint32_t role = 0; role < 4; ++role) {
        auto* record = kit.program + 8 + step * 32 + role * 8;
        record[0] = 1u << (role + 1);
        record[1] = 176;
        record[2] = (step % 2) * 10;
        record[3] = role ? 120 : 0;
        record[5] = step % 4 ? 55 : 255;
        record[6] = 200;
        record[7] = 68;
      }
    }
  }
}
