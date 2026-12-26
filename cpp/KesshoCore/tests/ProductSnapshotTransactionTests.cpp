#include <cassert>
#include <cmath>
#include <memory>
#include <limits>
#include <vector>
#include "ProductSnapshotTestHelpers.h"

namespace {
void requireUnchanged(const KesshoProductEngine& engine, float bpm, float root, float source_level, uint64_t frame) {
  assert(engine.transport.bpm == bpm);
  assert(engine.harmony.root_midi == root);
  assert(engine.sources[0].level == source_level);
  assert(engine.transport.running);
  assert(engine.pending_phrase_timing_event_count == 1u);
  assert(engine.pending_phrase_timing_apply_frame == frame);
  assert(engine.pending_phrase_timing_events[0].index == 3u);
  assert(engine.routing.fxEdgeEnabled(kFxNodeDelayA, kFxNodeReverb));
}
}

int main() {
  auto engine = std::make_unique<KesshoProductEngine>(48000.0, 128, 0);
  assert(engine->modules_ready);
  auto current = std::make_unique<KesshoProductSnapshotV2>();
  current->version = KESSHO_PRODUCT_SNAPSHOT_VERSION;
  current->schema_hash = KESSHO_PRODUCT_SNAPSHOT_SCHEMA_HASH;
  current->transport.running = 1u;
  current->transport.bpm = 96.0f;
  current->harmony.root_midi = 59.0f;
  current->routing.fx_graph_version = KESSHO_PRODUCT_FX_GRAPH_VERSION;
  current->routing.fx_edge_mask[kFxNodeDelayA] = 1u << kFxNodeReverb;
  current->routing.fx_route_amount[kFxNodeDelayA * kFxNodeCount + kFxNodeReverb] = 0.4f;
  kessho::product::tests::applyGeneratedSourceDefaults(*current);
  assert(engine->loadSnapshot(*current) == KESSHO_PRODUCT_OK);
  engine->pending_phrase_timing_event_count = 1u;
  engine->pending_phrase_timing_apply_frame = 240000u;
  engine->pending_phrase_timing_events[0].index = 3u;
  const float level = engine->sources[0].level;
  auto bad = std::make_unique<KesshoProductSnapshotV2>(*current);
  bad->version += 1u;
  assert(engine->loadSnapshot(*bad) == KESSHO_PRODUCT_ERROR_UNSUPPORTED_SNAPSHOT_VERSION);
  requireUnchanged(*engine,96.0f,59.0f,level,240000u);
  *bad = *current;
  bad->schema_hash ^= 1u;
  assert(engine->loadSnapshot(*bad) == KESSHO_PRODUCT_ERROR_SCHEMA_HASH_MISMATCH);
  requireUnchanged(*engine,96.0f,59.0f,level,240000u);
  *bad = *current;
  bad->transport.bpm = 180.0f;
  bad->harmony.root_midi = 72.0f;
  bad->sources[0].level = 0.2f;
  bad->routing.fx_edge_mask[kFxNodeReverb] = 1u << kFxNodeDelayA;
  assert(engine->loadSnapshot(*bad) == KESSHO_PRODUCT_ERROR_INVALID_SNAPSHOT);
  requireUnchanged(*engine,96.0f,59.0f,level,240000u);
  *bad = *current;
  bad->transport.bpm = 180.0f;
  bad->routing.fx_route_amount[kFxNodeDelayA * kFxNodeCount + kFxNodeReverb] = std::numeric_limits<float>::quiet_NaN();
  assert(engine->loadSnapshot(*bad) == KESSHO_PRODUCT_ERROR_INVALID_SNAPSHOT);
  requireUnchanged(*engine,96.0f,59.0f,level,240000u);
  *bad = *current;
  bad->transport.bpm = 160.0f;
  bad->sources[0].pad_override_count = 1u;
  bad->sources[0].pad_override_indices[0] = 99999u;
  assert(engine->loadSnapshot(*bad) == KESSHO_PRODUCT_ERROR_INVALID_SNAPSHOT);
  requireUnchanged(*engine,96.0f,59.0f,level,240000u);
  *bad = *current;
  bad->transport.bpm = 120.0f;
  bad->harmony.root_midi = 67.0f;
  bad->sources[0].level = 0.3f;
  assert(engine->loadSnapshot(*bad) == KESSHO_PRODUCT_OK);
  assert(engine->transport.bpm == 120.0f && engine->harmony.root_midi == 67.0f);
  assert(engine->sources[0].level == 0.3f && engine->pending_phrase_timing_event_count == 0u);

  const auto transportEvent = [](uint32_t offset, float bpm) {
    KesshoProductEvent event{};
    event.event_kind = KESSHO_PRODUCT_EVENT_KIND_SET_TRANSPORT;
    event.sample_offset = offset;
    event.value = bpm;
    return event;
  };
  assert(engine->enqueueEvent(transportEvent(32, 90)) == KESSHO_PRODUCT_OK);
  assert(engine->enqueueEvent(transportEvent(96, 91)) == KESSHO_PRODUCT_OK);
  const KesshoProductEvent ordered[]{transportEvent(16, 92),transportEvent(32, 93),transportEvent(32, 94),transportEvent(100, 95)};
  assert(kessho_product_enqueue_events(engine.get(), ordered, 4) == KESSHO_PRODUCT_OK);
  const KesshoProductEvent unsorted[]{transportEvent(64, 96),transportEvent(32, 97),transportEvent(0, 98)};
  assert(kessho_product_enqueue_events(engine.get(), unsorted, 3) == KESSHO_PRODUCT_OK);
  const float expected[]{98, 92, 90, 93, 94, 97, 96, 91, 95};
  assert(engine->control_event_count == 9u);
  for (uint32_t i = 0; i < 9u; ++i) assert(engine->control_events[i].value == expected[i]);
  const KesshoProductEvent invalid[]{transportEvent(8, 102),transportEvent(1, -1)};
  assert(kessho_product_enqueue_events(engine.get(), invalid, 2) == KESSHO_PRODUCT_ERROR_INVALID_EVENT);
  assert(engine->control_event_count == 9u);
  for (uint32_t i = 0; i < 9u; ++i) assert(engine->control_events[i].value == expected[i]);
  constexpr auto max = kessho::product::generated::KESSHO_PRODUCT_MAX_CONTROL_EVENTS;
  const std::vector<KesshoProductEvent> fill(max - 10u, transportEvent(5000, 100));
  assert(kessho_product_enqueue_events(engine.get(), fill.data(), fill.size()) == KESSHO_PRODUCT_OK);
  assert(engine->control_event_count == max - 1u);
  assert(kessho_product_enqueue_events(engine.get(), ordered, 4) == KESSHO_PRODUCT_ERROR_EVENT_QUEUE_FULL);
  assert(engine->control_event_count == max - 1u);
  for (uint32_t i = 0; i < 9u; ++i) assert(engine->control_events[i].value == expected[i]);
}
