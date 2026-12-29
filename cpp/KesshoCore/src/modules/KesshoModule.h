#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <stdint.h>

#include <memory>

#include "KesshoProductSchema.h"
#include "KesshoTextureControls.h"

namespace kessho::core {

constexpr uint32_t KESSHO_SOURCE_PRESET_PAD_PARAM_COUNT =
    kessho::product::generated::KESSHO_PRODUCT_GENERATED_PAD_PARAM_COUNT;
constexpr uint32_t KESSHO_LEGACY_SOURCE_PRESET_PAD_PARAM_COUNT = 52u;

inline float clampLegacyPadPitch(float octave, float detune_cents) {
  const float safe_octave = std::isfinite(octave) ? octave : 0.0f;
  const float safe_detune_cents = std::isfinite(detune_cents) ? detune_cents : 0.0f;
  const float pitch = safe_octave * 12.0f + safe_detune_cents / 100.0f;
  if (!std::isfinite(pitch)) {
    return 0.0f;
  }
  const float bounded = std::clamp(pitch, -24.0f, 24.0f);
  return std::round(bounded * 100.0f) / 100.0f;
}

inline bool convertLegacyPadPresetParams(const float* legacy, float* current) {
  if (legacy == nullptr || current == nullptr) {
    return false;
  }
  current[0] = legacy[0];
  current[1] = clampLegacyPadPitch(legacy[1], legacy[2]);
  current[2] = 0.0f;
  current[3] = legacy[3];
  current[4] = legacy[4];
  current[5] = clampLegacyPadPitch(legacy[5], legacy[6]);
  current[6] = 0.0f;
  for (uint32_t index = 7u; index <= 50u; ++index) {
    current[index] = legacy[index];
  }
  current[51] = 0.0f;
  current[52] = 0.0f;
  current[53] = 0.0f;
  current[54] = 0.0f;
  current[55] = std::clamp(0.20f + legacy[16] * 0.55f + legacy[2] * 0.0025f, 0.0f, 1.0f);
  current[56] = 2.0f;
  current[57] = legacy[51];
  return true;
}
constexpr uint32_t KESSHO_SOURCE_PRESET_LEAD_PARAM_COUNT = 112u;
constexpr uint32_t KESSHO_SOURCE_PRESET_DRUM_PARAM_COUNT = 245u;

struct KesshoSourcePresetPatch {
  uint32_t exact_pad_param_count = 0u;
  float exact_pad_params[KESSHO_SOURCE_PRESET_PAD_PARAM_COUNT]{};
  uint32_t exact_lead_param_count = 0u;
  float exact_lead_params[KESSHO_SOURCE_PRESET_LEAD_PARAM_COUNT]{};
  uint32_t exact_drum_param_count = 0u;
  float exact_drum_params[KESSHO_SOURCE_PRESET_DRUM_PARAM_COUNT]{};
};

struct KesshoGranularVisualEventSnapshot {
  float position_norm = 0.0f;
  float pan = 0.0f;
  float pitch_semi = 0.0f;
  float gain = 0.0f;
  float length_ms = 0.0f;
  int32_t voice = 0;
  int32_t flags = 0;
  int32_t cloud_style = 0;
};

struct KesshoGranularLayerControls {
  uint32_t mask=0,direction=0;
  float position=0,length_ms=0,renewal_ms=0,motion=0,scatter=0,offset=0;
};
struct KesshoGranularFormControls {
  float form=0.f,time_ms=125.f,activity=.5f,repeats=.5f,shape=.5f,space=.25f,filter=0.f;
  int variant=0,echo_override_mask=0;
  float echo_time_ms=250.f,echo_amount=.3f,echo_feedback=.1f;
  std::array<float,4> rates{};
  std::array<KesshoGranularLayerControls,4> layers{};
};

inline bool validGranularFormControls(const KesshoGranularFormControls& v) {
  auto in=[](float x,float lo,float hi){return std::isfinite(x)&&x>=lo&&x<=hi;};
  if(!in(v.form,0,1)||!in(v.time_ms,20,4000)||!in(v.activity,0,1)||!in(v.repeats,0,1)||!in(v.shape,0,1)||!in(v.space,0,1)||!in(v.filter,-1,1)||
     v.variant<0||v.variant>5||v.echo_override_mask<0||v.echo_override_mask>7||!in(v.echo_time_ms,1,683)||!in(v.echo_amount,0,1)||!in(v.echo_feedback,0,.45f))return false;
  for(float r:v.rates)if(r!=0.f&&!in(r,.5f,4.f))return false;
  for(const auto& z:v.layers){const auto field=[&](uint32_t bit,float x,float lo,float hi){return (z.mask&bit)?in(x,lo,hi):x==0.f;};
    if(z.mask&~127u||((z.mask&1u)?(z.direction<1||z.direction>3):z.direction!=0)||
       !field(2,z.position,0,1)||!field(4,z.length_ms,20,4000)||!field(8,z.renewal_ms,20,8000)||
       !field(16,z.motion,0,1)||!field(32,z.scatter,0,1)||!field(64,z.offset,-1,1))return false;
  }
  return true;
}

class IKesshoModule {
public:
  virtual ~IKesshoModule() = default;

  virtual bool prepare(double sample_rate, int max_block_size) = 0;
  virtual void reset() = 0;
  virtual void processInterleaved(const float* input_interleaved, float* output_interleaved, int frames) = 0;
  virtual void processPlanarStereo(
      const float* input_l,
      const float* input_r,
      float* output_l,
      float* output_r,
      int frames) = 0;
  virtual int paramCount() const {
    return 0;
  }
  virtual float* params() {
    return nullptr;
  }
  virtual void commitParams() {}
#if defined(KESSHO_PRODUCT_ENABLE_DEBUG_API)
  uint32_t debug_filter_configurations = 0u;
  uint32_t debug_tap_configurations = 0u;
#endif
  virtual int setIndexedParam(int param_index, float value) {
    float* module_params = params();
    if (module_params == nullptr || param_index < 0 || param_index >= paramCount()) {
      return 0;
    }
    module_params[param_index] = value;
    commitParams();
    return 1;
  }
  virtual int noteOn(float frequency, float velocity, float hold_seconds, int lead_index) {
    (void)frequency;
    (void)velocity;
    (void)hold_seconds;
    (void)lead_index;
    return 0;
  }
  virtual int setVoiceFrequency(int voice_index, float frequency) {
    (void)voice_index;
    (void)frequency;
    return 0;
  }
  // Optional per-voice output gain used by Product Harmony morph cleanup.
  // Modules without polyphonic gain control keep their native behavior.
  virtual int setVoiceGain(int voice_index, float gain) {
    (void)voice_index;
    (void)gain;
    return 0;
  }
  virtual int setVoiceGainRamp(int voice_index, float target_gain, uint32_t frames) {
    (void)frames;
    return setVoiceGain(voice_index, target_gain);
  }
  virtual int setTriggerMacros(float morph, float distance, float expression) {
    (void)morph;
    (void)distance;
    (void)expression;
    return 0;
  }
  virtual int setTriggerControls(
      float morph,
      float distance,
      float expression,
      float pitch,
      float ratchet_decay_cap,
      float ratchet_attack_cap) {
    (void)pitch;
    (void)ratchet_decay_cap;
    (void)ratchet_attack_cap;
    return setTriggerMacros(morph, distance, expression);
  }
  virtual int setSourceMacros(int source_index, float morph, float distance, float expression) {
    (void)source_index;
    return setTriggerMacros(morph, distance, expression);
  }
  virtual int setSourcePresetPatch(int source_index, const KesshoSourcePresetPatch& patch) {
    (void)source_index;
    (void)patch;
    return 0;
  }
  virtual int setVoiceSend(int voice_index, float delay_send) {
    (void)voice_index;
    (void)delay_send;
    return 0;
  }
  virtual int setRandomSeed(uint32_t seed) {
    (void)seed;
    return 0;
  }
  virtual int prepareRandomSeed(uint32_t seed) {
    return setRandomSeed(seed);
  }
  virtual int noteOff(int voice_index) {
    (void)voice_index;
    return 0;
  }
  virtual int lastTriggeredVoiceIndex() const {
    return -1;
  }
  virtual float lastTriggeredFrequencyHz() const {
    return 0.0f;
  }
  virtual int killVoice(int voice_index) {
    (void)voice_index;
    return 0;
  }
  virtual void allNotesOff() {}
  virtual int activeVoiceCount() {
    return 0;
  }
  virtual void advancePadIdleTelemetry(int source_index, int frames) {
    (void)source_index;
    (void)frames;
  }
  virtual float currentPadFilterFrequency(int source_index) {
    (void)source_index;
    return 0.0f;
  }
  virtual float currentPadLfoValue(int source_index) {
    (void)source_index;
    return 0.0f;
  }
  virtual int activeGrainCount() {
    return 0;
  }
  virtual float granularWriteHeadPosition() {
    return 0.0f;
  }
  virtual void granularVoicePositions(float* out_positions, uint32_t position_count) {
    if (out_positions == nullptr) {
      return;
    }
    for (uint32_t index = 0; index < position_count; ++index) {
      out_positions[index] = 0.0f;
    }
  }
  virtual int copyGranularWaveform(float* out_peaks, uint32_t bin_count) {
    if (out_peaks != nullptr) {
      std::fill(out_peaks, out_peaks + bin_count, 0.0f);
    }
    return 0;
  }
  virtual int copyGranularVisualEvents(KesshoGranularVisualEventSnapshot* out_events, uint32_t event_count) {
    if (out_events != nullptr) {
      std::fill(out_events, out_events + event_count, KesshoGranularVisualEventSnapshot{});
    }
    return 0;
  }
  virtual int outputTapCount() const {
    return 1;
  }
  virtual void processPlanarStereoTaps(
      const float* input_l,
      const float* input_r,
      float* const* output_l,
      float* const* output_r,
      uint32_t output_bus_count,
      int frames) {
    if (output_bus_count == 0 || output_l == nullptr || output_r == nullptr || frames <= 0) {
      return;
    }

    for (uint32_t bus = 0; bus < output_bus_count; ++bus) {
      if (output_l[bus] == nullptr || output_r[bus] == nullptr) {
        return;
      }
    }

    processPlanarStereo(input_l, input_r, output_l[0], output_r[0], frames);
    for (uint32_t bus = 1; bus < output_bus_count; ++bus) {
      std::fill(output_l[bus], output_l[bus] + frames, 0.0f);
      std::fill(output_r[bus], output_r[bus] + frames, 0.0f);
    }
  }
  // Optional exact-tail contract. Legacy modules keep the existing
  // Product silence-grace behavior.
  virtual bool usesExplicitTailState() const { return false; }
  virtual bool hasPendingTail() const { return false; }
  virtual bool usesGranularFormModel() const { return false; }
  virtual bool setGranularFormControls(const KesshoGranularFormControls&) { return false; }
  virtual bool setTextureControls(const KesshoTextureControls&) { return false; }
  virtual bool granularHasPendingActivity() { return activeGrainCount()>0; }
  virtual bool processGranularPlanarTaps(const float*,const float*,float*,float*,float*,float*,int) { return false; }
};

std::unique_ptr<IKesshoModule> createDynamicsDriftModule(bool master_only = false);
std::unique_ptr<IKesshoModule> createDynamicsErosionModule();
std::unique_ptr<IKesshoModule> createReverbModule();
std::unique_ptr<IKesshoModule> createCharacterReverbModule();
std::unique_ptr<IKesshoModule> createGranularModule();
std::unique_ptr<IKesshoModule> createGranularFormModule();
std::unique_ptr<IKesshoModule> createSpectralFreezeModule();
std::unique_ptr<IKesshoModule> createLeadFmModule();
std::unique_ptr<IKesshoModule> createPadModule();
std::unique_ptr<IKesshoModule> createDrumModule();
std::unique_ptr<IKesshoModule> createSoundscapesModule();
std::unique_ptr<IKesshoModule> createDelayAModule();
std::unique_ptr<IKesshoModule> createDelayBModule();

} // namespace kessho::core
