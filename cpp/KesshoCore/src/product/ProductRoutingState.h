#pragma once

#include "ProductFxRoutingGraphState.h"

#include <cstdint>

namespace kessho::product::internal {

struct RoutingState : FxRoutingGraphState {
  float delay_a_to_delay_b_feedback = 0.0f;
  float delay_b_to_delay_a_feedback = 0.0f;
  float degrade_return_level = 1.0f;
  uint32_t dynamics_routes[kDynamicsRouteCount]{};

  RoutingState() {
    (void)setFxRoute(kFxNodeDelayA, kFxNodeReverb, 0.4f, true);
    (void)setFxRoute(kFxNodeDelayB, kFxNodeReverb, 0.4f, true);
    (void)setFxRoute(kFxNodeGranular, kFxNodeReverb, 0.15f, true);
    (void)setFxRoute(kFxNodeFreeze, kFxNodeReverb, 1.0f, true);
  }

};

} // namespace kessho::product::internal
