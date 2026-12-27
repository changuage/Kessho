#include "../KesshoProductEngineInternal.h"
#include "ProductCreativeRange.h"
#include <cmath>

constexpr float kGranularReverbCompressorMakeupGain = 3.037f;
constexpr float kGranularReverbCompressorLowerGain = 0.04466836f; // -27 dB

float KesshoProductEngine::granularCompressorGainDbForLevel(float level_db) const {
  constexpr float threshold = -24.0f;
  constexpr float knee = 6.0f;
  constexpr float ratio = 4.0f;
  const float lower = threshold - knee * 0.5f;
  const float upper = threshold + knee * 0.5f;
  if (level_db <= lower) return 0.0f;
  if (level_db >= upper) return (threshold + (level_db - threshold) / ratio) - level_db;
  const float x = level_db - lower;
  return ((1.0f / ratio) - 1.0f) * x * x / (2.0f * knee);
}

void KesshoProductEngine::updateGranularReverbCompressorCoeffs() {
  if (sample_rate == granular_reverb_comp_coeff_sample_rate) return;
  granular_reverb_comp_coeff_sample_rate = sample_rate;
  if (sample_rate <= 0.0) {
    granular_reverb_comp_attack_coeff = 0.0f;
    granular_reverb_comp_release_coeff = 0.0f;
    return;
  }
  granular_reverb_comp_attack_coeff = std::exp(
      -1.0f / std::max(1.0f, 0.003f * static_cast<float>(sample_rate)));
  granular_reverb_comp_release_coeff = std::exp(
      -1.0f / std::max(1.0f, 0.25f * static_cast<float>(sample_rate)));
}

void KesshoProductEngine::renderGranular(uint32_t start, uint32_t frames) {
  if (!granular_module || !fx.granular_enabled || frames == 0u) return;
  if (graph_taps_enabled) {
    std::copy_n(granular_bus_l + start, frames, graph_granular_input_l + start);
    std::copy_n(granular_bus_r + start, frames, graph_granular_input_r + start);
  }
  std::fill_n(module_l, frames, 0.0f);
  std::fill_n(module_r, frames, 0.0f);
  const bool form_model=granular_module->usesGranularFormModel();
  float* pre_l=module_tap_l[2];float* pre_r=module_tap_r[2];
  if(form_model){
    if(!granular_module->processGranularPlanarTaps(granular_bus_l+start,granular_bus_r+start,module_l,module_r,pre_l,pre_r,static_cast<int>(frames)))return;
  }else granular_module->processPlanarStereo(granular_bus_l+start,granular_bus_r+start,module_l,module_r,static_cast<int>(frames));
  float* output_lpf_l = module_tap_l[0];
  float* output_lpf_r = module_tap_r[0];
  float* reverb_branch_l = module_tap_l[1];
  float* reverb_branch_r = module_tap_r[1];
  // Structural edge presence, not its authored zero/base scalar, determines
  // whether the special conditioned route must render. Range/walk/S&H can
  // resolve a positive amount even when the authored slider is zero.
  const bool reverb_armed = routing.fxEdgeEnabled(kFxNodeGranular, kFxNodeReverb);
  updateProductBiquadCoefficients(granular_output_lpf, fx.granular_output_lpf_hz, kProductBiquadLowpass);
  const auto creative=form_model?effectiveCreativeForm(*this):fx.granular_form;
  const float follow=form_model?creative.follow:0.f;
  const float send_target=form_model?creative.controls.space*(1.f-.35f*follow*(1.f-creative.controls.form)):1.f;
  const float pre_target=form_model?creative.reverb_pre_echo*(1.f-follow)+follow*(.15f+.7f*creative.controls.form):0.f;
  const float smooth=form_model?1.f-std::exp(-1.f/(.025f*static_cast<float>(sample_rate))):0.f;
  if (reverb_armed) {
    const float tone=form_model?fx.granular_reverb_lpf_hz*(1.f-.35f*follow*creative.controls.form):fx.granular_reverb_lpf_hz;
    updateProductBiquadCoefficients(granular_reverb_lpf, tone, kProductBiquadLowpass);
    updateGranularReverbCompressorCoeffs();
  }
  for (uint32_t i = 0; i < frames; ++i) {
    const uint32_t frame = start + i;
    const float mute_gain = fxMuteGain(kFxNodeGranular, frame, i);
    output_lpf_l[i] = processProductBiquadSample(granular_output_lpf, granular_output_lpf.left, module_l[i]) * mute_gain;
    output_lpf_r[i] = processProductBiquadSample(granular_output_lpf, granular_output_lpf.right, module_r[i]) * mute_gain;
    if (reverb_armed) {
      float signal_l=module_l[i],signal_r=module_r[i];
      if(form_model){
        granular_creative_pre_echo+=(pre_target-granular_creative_pre_echo)*smooth;
        granular_creative_send_gain+=(send_target-granular_creative_send_gain)*smooth;
        signal_l+=(pre_l[i]-signal_l)*granular_creative_pre_echo;
        signal_r+=(pre_r[i]-signal_r)*granular_creative_pre_echo;
      }
      const float filtered_l = processProductBiquadSample(granular_reverb_lpf, granular_reverb_lpf.left, signal_l);
      const float filtered_r = processProductBiquadSample(granular_reverb_lpf, granular_reverb_lpf.right, signal_r);
      const float detector = std::max(std::max(std::abs(filtered_l), std::abs(filtered_r)), 1.0e-9f);
      const float target_gain = detector <= kGranularReverbCompressorLowerGain
          ? 1.0f
          : std::pow(10.0f, granularCompressorGainDbForLevel(20.0f * std::log10(detector)) / 20.0f);
      const float coeff = target_gain < granular_reverb_comp_gain
          ? granular_reverb_comp_attack_coeff : granular_reverb_comp_release_coeff;
      granular_reverb_comp_gain = target_gain + (granular_reverb_comp_gain - target_gain) * coeff;
      reverb_branch_l[i] = filtered_l * granular_reverb_comp_gain * kGranularReverbCompressorMakeupGain * mute_gain;
      reverb_branch_r[i] = filtered_r * granular_reverb_comp_gain * kGranularReverbCompressorMakeupGain * mute_gain;
      if(form_model){reverb_branch_l[i]*=granular_creative_send_gain;reverb_branch_r[i]*=granular_creative_send_gain;}
    }
    advanceGranularReturnGain();
    fx_node_output_l[kFxNodeGranular][frame] = output_lpf_l[i] * granular_mix_gain;
    fx_node_output_r[kFxNodeGranular][frame] = output_lpf_r[i] * granular_mix_gain;
  }
}
