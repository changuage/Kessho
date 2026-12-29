#include "../KesshoProductEngineInternal.h"

void KesshoProductEngine::renderDelayModule(
    kessho::core::IKesshoModule* module, float* input_l, float* input_r,
    float* cross_l, float* cross_r, uint32_t start, uint32_t frames) {
  if (!module || frames == 0u) return;
  const bool is_delay_a = module == delay_a_module.get();
  const uint8_t node = is_delay_a ? kFxNodeDelayA : kFxNodeDelayB;
  float* graph_input_l = is_delay_a ? graph_delay_a_input_l : graph_delay_b_input_l;
  float* graph_input_r = is_delay_a ? graph_delay_a_input_r : graph_delay_b_input_r;
  if (graph_taps_enabled) {
    std::copy_n(input_l + start, frames, graph_input_l + start);
    std::copy_n(input_r + start, frames, graph_input_r + start);
  }
  float* tap_l[kModuleTapCount]{};
  float* tap_r[kModuleTapCount]{};
  const uint32_t tap_count = is_delay_a ? KESSHO_MODULE_DELAY_A_OUTPUT_TAP_COUNT : KESSHO_MODULE_DELAY_B_OUTPUT_TAP_COUNT;
  for (uint32_t tap = 0; tap < tap_count; ++tap) {
    tap_l[tap] = module_tap_l[tap];
    tap_r[tap] = module_tap_r[tap];
  }
  if (creative_delay.active(is_delay_a)) {
    creative_delay.process(is_delay_a, input_l + start, input_r + start, tap_l, tap_r,
                           static_cast<int>(frames), module->params());
  } else {
    module->processPlanarStereoTaps(input_l + start, input_r + start, tap_l, tap_r, tap_count, static_cast<int>(frames));
  }
  const float feedback_gain = is_delay_a ? routing.delay_a_to_delay_b_feedback : routing.delay_b_to_delay_a_feedback;
  for (uint32_t i = 0; i < frames; ++i) {
    const uint32_t frame = start + i;
    const float mute_gain = fxMuteGain(node, frame, i);
    // These are the canonical outgoing taps, not only the direct return.
    for (uint32_t tap = 0; tap < tap_count; ++tap) {
      tap_l[tap][i] *= mute_gain;
      tap_r[tap][i] *= mute_gain;
    }
    fx_node_output_l[node][frame] = tap_l[KESSHO_MODULE_DELAY_A_TAP_MAIN][i];
    fx_node_output_r[node][frame] = tap_r[KESSHO_MODULE_DELAY_A_TAP_MAIN][i];
    if (feedback_gain > 0.0001f) {
      const float feedback_l = tap_l[KESSHO_MODULE_DELAY_A_TAP_DELAY_B_SEND][i] * feedback_gain;
      const float feedback_r = tap_r[KESSHO_MODULE_DELAY_A_TAP_DELAY_B_SEND][i] * feedback_gain;
      if (is_delay_a) {
        cross_l[frame] += feedback_l;
        cross_r[frame] += feedback_r;
      } else {
        delay_a_cross_carry_l[i] = feedback_l;
        delay_a_cross_carry_r[i] = feedback_r;
      }
      if (graph_taps_enabled) {
        (is_delay_a ? graph_delay_a_to_delay_b_send_l : graph_delay_b_to_delay_a_send_l)[frame] = feedback_l;
        (is_delay_a ? graph_delay_a_to_delay_b_send_r : graph_delay_b_to_delay_a_send_r)[frame] = feedback_r;
      }
    }
  }
}
