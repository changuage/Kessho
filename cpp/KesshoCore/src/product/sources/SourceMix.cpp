#include "../KesshoProductEngineInternal.h"

void KesshoProductEngine::mixSourceFxSends(uint32_t frame, float left, float right,
    float reverb, float delay_a, float delay_b, float granular, float degrade, float freeze) {
  reverb_bus_l[frame] += left * reverb; reverb_bus_r[frame] += right * reverb;
  delay_a_bus_l[frame] += left * delay_a; delay_a_bus_r[frame] += right * delay_a;
  delay_b_bus_l[frame] += left * delay_b; delay_b_bus_r[frame] += right * delay_b;
  granular_bus_l[frame] += left * granular; granular_bus_r[frame] += right * granular;
  degrade_bus_l[frame] += left * degrade; degrade_bus_r[frame] += right * degrade;
  spectral_freeze_bus_l[frame] += left * freeze; spectral_freeze_bus_r[frame] += right * freeze;
}

void KesshoProductEngine::mixSourceDiffuseSend(uint32_t frame, float left, float right, float amount) {
  if (amount <= 0.0f) return;
  const float diffuse_l = left * amount, diffuse_r = right * amount;
  if (diffuse_l == 0.0f && diffuse_r == 0.0f) return;
  diffuse_bus_l[frame] += diffuse_l; diffuse_bus_r[frame] += diffuse_r;
  diffuse_bus_active_this_block = true;
  if (graph_taps_enabled) {
    graph_diffuse_input_l[frame] += diffuse_l;
    graph_diffuse_input_r[frame] += diffuse_r;
  }
}

void KesshoProductEngine::mixSourceBuffer(
    uint32_t source_id, const float* dry_in_l, const float* dry_in_r,
    const float* send_in_l, const float* send_in_r, float* out_l, float* out_r,
    uint32_t start, uint32_t frames) {
  if (source_id < 1u || source_id > kSourceCount || source_id >= kStemCount) return;
  SourceState& source = sources[source_id - 1u];
  if (!sourceRenderActive(source)) return;
  const uint32_t terminal = dynamicsBusForSource(source_id);
  const bool sends_active = terminal == kDynamicsBusSkip;
  const uint32_t mute_row = routingMuteRowForSource(source_id);
  const bool stems = captureStems();
  const float trim = moduleSourceOutputTrim(source_id);
  const float dry_gain = source.level * source.dry_gain * trim;
  // Pad supplies already calibrated prefilter taps. Other engines apply
  // their source trim/dry gain exactly once at the common split.
  const float send_gain = isPadProductSource(source_id) ? 1.0f : source.dry_gain * trim;
  for (uint32_t i = 0; i < frames; ++i) {
    const uint32_t frame = start + i;
    const uint64_t audio_frame = audio_render_sample_frame + i;
    const float gate = sourceOutputGainForFrame(source, audio_frame) *
        routingMuteGainForFrame(mute_row, transport.sample_frame + i);
    const float dry_l = dry_in_l[i] * dry_gain * gate;
    const float dry_r = dry_in_r[i] * dry_gain * gate;
    const float send_l = send_in_l[i] * send_gain * gate;
    const float send_r = send_in_r[i] * send_gain * gate;
    const float granular = granularSendGainForFrame(source_id, source.granular_send, audio_frame);
    routeTerminalSample(terminal, out_l, out_r, frame, dry_l, dry_r);
    if (stems) { stem_l[source_id][frame] += dry_l; stem_r[source_id][frame] += dry_r; }
    if (sends_active) {
      mixSourceFxSends(frame, send_l, send_r, source.reverb_send, source.delay_a_send,
          source.delay_b_send, granular, source.degrade_send, source.spectral_freeze_send);
      mixSourceDiffuseSend(frame, dry_l, dry_r, source.diffuse_send);
    }
    if (graph_taps_enabled) recordSourceGraphTaps(source_id, frame, source, dry_l, dry_r, send_l, send_r, granular, sends_active);
  }
}
