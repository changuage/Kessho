#include "../KesshoProductEngineInternal.h"
#include "ProductFxGraphRouting.h"

namespace {

using StereoBus = kessho::product::internal::FxStereoBus;

float busPeak(const StereoBus& bus, uint32_t start, uint32_t frames) {
  if (!bus.left || !bus.right) return 0.0f;
  float peak = 0.0f;
  for (uint32_t i = 0; i < frames; ++i) {
    const uint32_t frame = start + i;
    peak = std::max(peak, std::max(std::fabs(bus.left[frame]), std::fabs(bus.right[frame])));
  }
  return peak;
}

uint32_t tailFramesFor(const KesshoProductEngine& engine, uint8_t node) {
  const float seconds = node == kFxNodeDelayA || node == kFxNodeDelayB || node == kFxNodeReverb
      ? 30.0f
      : node == kFxNodeGranular || node == kFxNodeFreeze ? 4.0f
      : node == kFxNodeDegrade ? 1.0f : 0.0f;
  return static_cast<uint32_t>(seconds * static_cast<float>(engine.sample_rate));
}

float returnGain(const KesshoProductEngine& engine, uint8_t node) {
  switch (node) {
    case kFxNodeDelayA: return clampFloat(engine.fx.delay_a_mix, 0.0f, 1.0f);
    case kFxNodeDelayB: return clampFloat(engine.fx.delay_b_mix, 0.0f, 1.0f);
    case kFxNodeGranular: return 1.0f; // Already weighted sample-by-sample by its return ramp.
    case kFxNodeDegrade: return std::max(0.0f, engine.routing.degrade_return_level);
    case kFxNodeFreeze: return clampFloat(engine.fx.spectral_freeze_mix, 0.0f, 1.0f);
    case kFxNodeReverb: return std::max(0.0f, engine.fx.reverb_mix);
    default: return 1.0f;
  }
}

StereoBus outputTap(KesshoProductEngine& engine, uint8_t node) {
  switch (node) {
    case kFxNodeDelayA: return {engine.graph_delay_a_output_l, engine.graph_delay_a_output_r};
    case kFxNodeDelayB: return {engine.graph_delay_b_output_l, engine.graph_delay_b_output_r};
    case kFxNodeGranular: return {engine.graph_granular_output_l, engine.graph_granular_output_r};
    case kFxNodeFreeze: return {engine.graph_spectral_freeze_output_l, engine.graph_spectral_freeze_output_r};
    case kFxNodeReverb: return {engine.graph_reverb_output_l, engine.graph_reverb_output_r};
    default: return {nullptr, nullptr};
  }
}

uint32_t routingMuteRowForGraphNode(uint8_t node) {
  constexpr uint32_t rows[] = {
    kRoutingMuteRowDelayA, kRoutingMuteRowDelayB, kRoutingMuteRowGranular,
    kRoutingMuteRowDegrade, kRoutingMuteRowFreeze, kRoutingMuteRowReverb,
    kRoutingMuteRowEq1, kRoutingMuteRowEq2, kRoutingMuteRowSidechain, kRoutingMuteRowCreativeSaturation,
  };
  static_assert(sizeof(rows) / sizeof(rows[0]) == kFxNodeCount);
  return node < kFxNodeCount ? rows[node] : kProductRoutingMuteRowCount;
}
} // namespace

// Capture the actual segment's clock before transport advances or another
// scheduled recall replaces its ramps. Wet sends and returns use one gain.
void KesshoProductEngine::captureFxMuteGains(uint32_t start, uint32_t frames) {
  if (start == 0u) fx_graph_transport_frame = transport.sample_frame;
  for (uint8_t node = 0; node < kFxNodeCount; ++node) {
    const uint32_t row = routingMuteRowForGraphNode(node);
    const uint32_t bit = 1u << row;
    if ((routing_mute_groups.non_unity_row_mask & bit) == 0u) {
      std::fill(fx_mute_gains[node] + start, fx_mute_gains[node] + start + frames, 1.0f);
      continue;
    }
    for (uint32_t i = 0; i < frames; ++i) {
      fx_mute_gains[node][start + i] = routingMuteGainForFrame(
          row, transport.sample_frame + i);
    }
  }
}

float KesshoProductEngine::fxMuteGain(uint8_t node, uint32_t frame, uint32_t local_frame) {
  if (fx_mute_gains_prepared) return fx_mute_gains[node][frame];
  // Direct graph fixtures operate at their explicitly selected clock.
  return routingMuteGainForFrame(routingMuteRowForGraphNode(node), transport.sample_frame + local_frame);
}

void KesshoProductEngine::renderFxGraph(
    float* out_l, float* out_r, uint32_t start, uint32_t frames) {
  if (!modules_ready || frames == 0u) return;
  for (uint8_t order_index = 0u; order_index < kFxNodeCount; ++order_index) {
    const uint8_t node = routing.fx_render_order[order_index];
    if (node >= kFxNodeCount) continue;
    const StereoBus input = fxInputBus(*this, node);
    auto& return_ramp = fx_return_ramps[node];
    const float return_target = returnGain(*this, node);
    return_ramp.retarget(return_target, static_cast<uint32_t>(sample_rate * 0.006));
    float input_peak = busPeak(input, start, frames);
    // Drain a modulated wet history while it is actually enabled. On explicit
    // bypass, retire the old history once; a later reactivation cannot replay
    // stale sound. Legacy reset clears params, so immediately restore config.
    if (node == kFxNodeDegrade) {
      const bool active = fx.dynamics_enabled &&
          ((fx.dynamics_drift_enabled && fx.dynamics_drift_mix > 0.0001f) ||
           (fx.dynamics_erosion_enabled && fx.dynamics_erosion_mix > 0.0001f));
      if (!active) {
        if (degrade_rendered_active && dynamics_degrade_send_module) {
          dynamics_degrade_send_module->reset();
          configureFxModules(kFxConfigurationWetDynamics);
        }
        degrade_rendered_active = false;
        fx_node_tail_frames[node] = 0u;
        return_ramp.finishSilent();
        continue;
      }
    }
    // Persisted source sends are not a processing demand on a disabled
    // Reverb. A real send-only route or explicit monitor still is.
    const bool reverb_demand = node != kFxNodeReverb || fx.reverb_mix > 0.0f ||
        routing.fx_edge_mask[node] != 0u || graph_taps_enabled;
    // The opt-in Character module has exact pending delayed history.
    // Legacy reverb and every other node retain the original grace policy.
    const bool exact_reverb_tail = node == kFxNodeReverb && reverb_module &&
        reverb_module->usesExplicitTailState();
    const bool pending_reverb = exact_reverb_tail && reverb_module->hasPendingTail();
    // Form owns captured readers and local echo debt. A quiet enabled Form
    // can sleep on its proven activity predicate instead of a fixed grace.
    const bool explicit_granular_tail = node == kFxNodeGranular && fx.granular_enabled &&
        granular_module && granular_module->usesGranularFormModel();
    const bool explicit_tail = exact_reverb_tail || explicit_granular_tail;
    if (explicit_tail) fx_node_tail_frames[node] = 0u;
    if (!reverb_demand) {
      if (fx_node_tail_frames[node] == 0u && !pending_reverb) { return_ramp.finishSilent(); continue; }
      std::fill(input.left + start, input.left + start + frames, 0.0f);
      std::fill(input.right + start, input.right + start + frames, 0.0f);
      input_peak = 0.0f;
    }
    const bool input_active = input_peak > 1.0e-8f;
    if (input_active && !explicit_tail) fx_node_tail_frames[node] = tailFramesFor(*this, node);
    const bool held = pending_reverb || (node == kFxNodeFreeze && fx.spectral_freeze_enabled && fx.spectral_freeze_active) ||
        (node == kFxNodeGranular && fx.granular_enabled &&
         (fx.granular_freeze || (granular_module && granular_module->granularHasPendingActivity())));
    if (!input_active && fx_node_tail_frames[node] == 0u && !held) { return_ramp.finishSilent(); continue; }

    switch (node) {
      case kFxNodeDelayA:
        if (fx.delay_a_enabled) {
          renderDelayModule(delay_a_module.get(), input.left, input.right, delay_b_bus_l, delay_b_bus_r,
              start, frames);
        }
        break;
      case kFxNodeDelayB:
        if (fx.delay_b_enabled) {
          renderDelayModule(delay_b_module.get(), input.left, input.right, delay_a_bus_l, delay_a_bus_r,
              start, frames);
        }
        break;
      case kFxNodeGranular:
        if (fx.granular_enabled) renderGranular(start, frames);
        break;
      case kFxNodeDegrade:
        renderDegradeSend(start, frames);
        degrade_rendered_active = true;
        break;
      case kFxNodeFreeze:
        if (fx.spectral_freeze_enabled) renderSpectralFreeze(start, frames);
        break;
      case kFxNodeReverb:
        if (prepareReverbInput(start, frames, input_peak)) renderReverb(start, frames);
        break;
      case kFxNodeEq1:
      case kFxNodeEq2:
      case kFxNodeSidechain:
      case kFxNodeCreativeSaturation:
        renderDynamicsNode(node, fx_node_output_l[node], fx_node_output_r[node], start, frames, input_peak);
        break;
      default: break;
    }

    if (node >= kFxNodeEq1) {
      for (uint32_t i = 0; i < frames; ++i) {
        const uint32_t frame = start + i;
        const float mute_gain = fxMuteGain(node, frame, i);
        fx_node_output_l[node][frame] *= mute_gain;
        fx_node_output_r[node][frame] *= mute_gain;
      }
    }
    // Inactivity is a silence grace period, not an absolute tail cutoff.
    // A held buffer or a real continuing tail always stays alive.
    if (!held && !explicit_tail) {
      // Self-generated degradation noise is not evidence that an input
      // history remains. Use its bounded grace stopwatch instead.
      if (node != kFxNodeDegrade && reverb_demand && busPeak({fx_node_output_l[node], fx_node_output_r[node]}, start, frames) > 1.0e-6f) {
        fx_node_tail_frames[node] = tailFramesFor(*this, node);
      } else if (fx_node_tail_frames[node] > frames) fx_node_tail_frames[node] -= frames;
      else fx_node_tail_frames[node] = 0u;
    }

    kessho::product::internal::routeFxGraphNode(*this, node, start, frames);

    const bool ramping = return_ramp.remaining > 0u;
    if (return_ramp.current <= 0.0f && return_target <= 0.0f && !ramping) continue;
    const StereoBus graph_output = graph_taps_enabled ? outputTap(*this, node) : StereoBus{nullptr, nullptr};
    const uint32_t terminal_bus = routing.fx_dynamics_bus[node];
    for (uint32_t i = 0; i < frames; ++i) {
      const uint32_t frame = start + i;
      const float level = ramping ? return_ramp.advance() : return_ramp.current;
      const float left = fx_node_output_l[node][frame] * level;
      const float right = fx_node_output_r[node][frame] * level;
      routeTerminalSample(terminal_bus, out_l, out_r, frame, left, right);
      if (graph_output.left != nullptr) {
        graph_output.left[frame] = left;
        graph_output.right[frame] = right;
      }
      if (captureStems() && terminal_bus == kDynamicsBusSkip) {
        stem_l[KESSHO_PRODUCT_STEM_FX][frame] += left;
        stem_r[KESSHO_PRODUCT_STEM_FX][frame] += right;
      }
    }
  }
}
