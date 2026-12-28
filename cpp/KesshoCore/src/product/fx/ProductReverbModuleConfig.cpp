#include "../KesshoProductEngineInternal.h"
#include "ProductCreativeRange.h"
#include "KesshoCore/KesshoProductCreativeFx.h"
#include "../../modules/KesshoCharacterReverbModule.h"

void KesshoProductEngine::configureReverbModule() {
  if (fx_configuration_batch_depth > 0u) {
    fx_configuration_pending_mask |= kFxConfigurationReverb;
    return;
  }
  if (!reverb_module) {
    return;
  }
  if(flags&KESSHO_PRODUCT_FX_CHARACTER_FLAG){
    // Authored state is canonical. A temporary resolution-Bloom offset
    // may change effective values without writing either pin or curve.
    auto effective=effectiveCreativeCharacter(*this);
    effective.time=kessho::reverb_character::timedMs(effective.time,transport.bpm);
    if(fx.reverb_resolution_bloom&&reverb_bloom_boost>0){
      kessho::reverb_character::Targets target;
      if(kessho::reverb_character::resolve(effective,target)){
        const float amount=clampFloat(reverb_bloom_boost,0.f,1.f);
        kessho::reverb_character::holdMacro(effective,kessho::reverb_character::Bloom,
            clampFloat(target.macro[kessho::reverb_character::Bloom]+18.f*amount,-100.f,100.f));
        kessho::reverb_character::holdMacro(effective,kessho::reverb_character::Decay,
            clampFloat(target.macro[kessho::reverb_character::Decay]*(1.f+.12f*amount),.4f,kessho::reverb_character::extendedVoice(effective)?120.f:18.f));
      }
    }
    // Existing authored shared Creative fields retain their original
    // controls/automation; the one-tank renderer gives them causal wet accents.
    float* params=reverb_module->params();
    params[9]=clampFloat(fx.reverb_shimmer_amount+clampFloat(reverb_wash_boost,0.f,1.f)*.15f+
      clampFloat(reverb_bloom_boost,0.f,1.f)*.1f,0.f,1.f);
    params[10]=clampFloat(fx.reverb_shimmer_pitch,-24.f,24.f);
    params[13]=clampFloat(fx.reverb_reverse_amount,0.f,1.f);
    params[14]=clampFloat(fx.reverb_reverse_length_sec,.5f,16.f);
    params[22]=clampFloat(fx.reverb_shimmer_feedback,0.f,1.f);
    kessho::core::configureCharacterReverbModule(*reverb_module,effective);
#if defined(KESSHO_PRODUCT_ENABLE_DEBUG_API)
    ++debug_reverb_configuration_count;
    ++fx_configuration_debug_counts[2];
#endif
    return;
  }
  float* params = reverb_module->params();
  if (params == nullptr || reverb_module->paramCount() < 31) {
    return;
  }
  const float effective_decay =
      clampFloat(fx.reverb_decay + clampFloat(reverb_bloom_boost, 0.0f, 1.0f) * 0.12f, 0.0f, 1.0f);
  const float effective_shimmer =
      clampFloat(
          fx.reverb_shimmer_amount +
              clampFloat(reverb_wash_boost, 0.0f, 1.0f) * 0.15f +
              clampFloat(reverb_bloom_boost, 0.0f, 1.0f) * 0.1f,
          0.0f,
          1.0f);
  params[0] = static_cast<float>(clampU32(fx.reverb_type, 0u, 5u));
  params[1] = static_cast<float>(clampU32(fx.reverb_quality, 0u, 2u));
  params[2] = effective_decay;
  params[3] = clampFloat(fx.reverb_size, 0.5f, 10.0f);
  params[4] = clampFloat(fx.reverb_damping, 0.0f, 1.0f);
  params[5] = clampFloat(fx.reverb_diffusion, 0.0f, 1.0f);
  params[6] = clampFloat(fx.reverb_modulation, 0.0f, 1.0f);
  params[7] = clampFloat(fx.reverb_predelay_ms, 0.0f, 100.0f);
  params[8] = clampFloat(fx.reverb_width, 0.0f, 1.0f);
  params[9] = effective_shimmer;
  params[10] = clampFloat(fx.reverb_shimmer_pitch, -24.0f, 24.0f);
  params[11] = clampFloat(fx.reverb_slow_rate_hz, 0.01f, 0.2f);
  params[12] = clampFloat(fx.reverb_slow_depth, 0.0f, 1.0f);
  params[13] = clampFloat(fx.reverb_reverse_amount, 0.0f, 1.0f);
  params[14] = clampFloat(fx.reverb_reverse_length_sec, 0.5f, 16.0f);
  params[15] = clampFloat(fx.reverb_chorus_rate_hz, 0.05f, 2.0f);
  params[16] = clampFloat(fx.reverb_chorus_depth, 0.0f, 40.0f);
  params[17] = static_cast<float>(clampU32(fx.reverb_mod_character, 0u, 2u));
  params[18] = clampFloat(fx.reverb_damp_low, 0.0f, 1.0f);
  params[19] = clampFloat(fx.reverb_damp_high, 0.0f, 1.0f);
  params[20] = clampFloat(fx.reverb_crossover_hz, 100.0f, 6000.0f);
  params[21] = clampFloat(fx.reverb_input_tone, -1.0f, 1.0f);
  params[22] = clampFloat(fx.reverb_shimmer_feedback, 0.0f, 1.0f);
  params[23] = clampFloat(fx.reverb_warp, 0.0f, 1.0f);
  params[24] = clampFloat(fx.reverb_cross_feed, 0.0f, 1.0f);
  params[25] = clampFloat(fx.reverb_early_reflections, 0.0f, 1.0f);
  params[26] = clampFloat(fx.reverb_air_absorption, 0.0f, 1.0f);
  params[27] = static_cast<float>(clampU32(fx.reverb_saturation_mode, 0u, 2u));
  params[28] = clampFloat(fx.reverb_transient_smooth, 0.0f, 1.0f);
  params[29] = clampFloat(fx.reverb_er_lp_freq, 200.0f, 12000.0f);
  params[30] = clampFloat(
      fx.reverb_bloom + clampFloat(reverb_bloom_boost, 0.0f, 1.0f) * 0.18f,
      -1.0f,
      1.0f);
#if defined(KESSHO_PRODUCT_ENABLE_DEBUG_API)
  ++debug_reverb_configuration_count;
#endif
  reverb_module->commitParams();
#if defined(KESSHO_PRODUCT_ENABLE_DEBUG_API)
  ++fx_configuration_debug_counts[2];
#endif
}
