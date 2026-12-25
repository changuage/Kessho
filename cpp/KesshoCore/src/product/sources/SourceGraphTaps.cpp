#include "../KesshoProductEngineInternal.h"

  void KesshoProductEngine::recordSourceGraphTaps(
      uint32_t source_id,
      uint32_t frame,
      const SourceState& source,
      float dry_left,
      float dry_right,
      float send_left,
      float send_right,
      float effective_granular_send,
      bool sends_active) {
  if (!graph_taps_enabled) return;
  struct SourceGraphTapPointers {
    float* dry_l;
    float* dry_r;
    float* reverb_l;
    float* reverb_r;
    float* delay_a_l;
    float* delay_a_r;
    float* delay_b_l;
    float* delay_b_r;
    float* granular_l;
    float* granular_r;
    float* diffuse_l;
    float* diffuse_r;
  };
  const auto taps = [this, source_id]() -> SourceGraphTapPointers {
    switch (source_id) {
      case KESSHO_PRODUCT_SOURCE_PAD1:
        return {graph_pad1_dry_l, graph_pad1_dry_r, graph_pad1_reverb_send_l, graph_pad1_reverb_send_r,
            graph_pad1_delay_a_send_l, graph_pad1_delay_a_send_r, graph_pad1_delay_b_send_l, graph_pad1_delay_b_send_r,
            graph_pad1_granular_send_l, graph_pad1_granular_send_r, graph_pad1_diffuse_send_l, graph_pad1_diffuse_send_r};
      case KESSHO_PRODUCT_SOURCE_PAD2:
        return {graph_pad2_dry_l, graph_pad2_dry_r, graph_pad2_reverb_send_l, graph_pad2_reverb_send_r,
            graph_pad2_delay_a_send_l, graph_pad2_delay_a_send_r, graph_pad2_delay_b_send_l, graph_pad2_delay_b_send_r,
            graph_pad2_granular_send_l, graph_pad2_granular_send_r, graph_pad2_diffuse_send_l, graph_pad2_diffuse_send_r};
      case KESSHO_PRODUCT_SOURCE_LEAD1:
        return {graph_lead1_dry_l, graph_lead1_dry_r, graph_lead1_reverb_send_l, graph_lead1_reverb_send_r,
            graph_lead1_delay_a_send_l, graph_lead1_delay_a_send_r, graph_lead1_delay_b_send_l, graph_lead1_delay_b_send_r,
            graph_lead1_granular_send_l, graph_lead1_granular_send_r, graph_lead1_diffuse_send_l, graph_lead1_diffuse_send_r};
      case KESSHO_PRODUCT_SOURCE_LEAD2:
        return {graph_lead2_dry_l, graph_lead2_dry_r, graph_lead2_reverb_send_l, graph_lead2_reverb_send_r,
            graph_lead2_delay_a_send_l, graph_lead2_delay_a_send_r, graph_lead2_delay_b_send_l, graph_lead2_delay_b_send_r,
            graph_lead2_granular_send_l, graph_lead2_granular_send_r, graph_lead2_diffuse_send_l, graph_lead2_diffuse_send_r};
      case KESSHO_PRODUCT_SOURCE_SAMPLE1:
        return {graph_piano_dry_l, graph_piano_dry_r, graph_piano_reverb_send_l, graph_piano_reverb_send_r,
            graph_piano_delay_a_send_l, graph_piano_delay_a_send_r, graph_piano_delay_b_send_l, graph_piano_delay_b_send_r,
            graph_piano_granular_send_l, graph_piano_granular_send_r, graph_piano_diffuse_send_l, graph_piano_diffuse_send_r};
      case KESSHO_PRODUCT_SOURCE_SAMPLE2:
        return {graph_sample2_dry_l, graph_sample2_dry_r, graph_sample2_reverb_send_l, graph_sample2_reverb_send_r,
            graph_sample2_delay_a_send_l, graph_sample2_delay_a_send_r, graph_sample2_delay_b_send_l, graph_sample2_delay_b_send_r,
            graph_sample2_granular_send_l, graph_sample2_granular_send_r, graph_sample2_diffuse_send_l, graph_sample2_diffuse_send_r};
      default:
        return {};
    }
  }();
  if (taps.dry_l == nullptr) return;

  taps.dry_l[frame] += dry_left;
  taps.dry_r[frame] += dry_right;
  if (!sends_active) return;
  taps.reverb_l[frame] += send_left * source.reverb_send;
  taps.reverb_r[frame] += send_right * source.reverb_send;
  taps.delay_a_l[frame] += send_left * source.delay_a_send;
  taps.delay_a_r[frame] += send_right * source.delay_a_send;
  taps.delay_b_l[frame] += send_left * source.delay_b_send;
  taps.delay_b_r[frame] += send_right * source.delay_b_send;
  taps.granular_l[frame] += send_left * effective_granular_send;
  taps.granular_r[frame] += send_right * effective_granular_send;
  taps.diffuse_l[frame] += dry_left * source.diffuse_send;
  taps.diffuse_r[frame] += dry_right * source.diffuse_send;
}
