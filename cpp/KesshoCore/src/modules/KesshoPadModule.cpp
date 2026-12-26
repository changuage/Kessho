#include "KesshoModule.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstring>
#include <memory>

#include "KesshoCore/KesshoTypes.h"
#include "KesshoProductSchema.h"
#include "kessho_pad.h"

namespace kessho::core {
namespace {

constexpr int kPadBlockSize = PAD_MAX_BLOCK_SIZE;
constexpr int kPadParamCount = static_cast<int>(kessho::product::generated::KESSHO_PRODUCT_GENERATED_PAD_PARAM_COUNT);
constexpr int kLegacyPadParamCount = static_cast<int>(KESSHO_LEGACY_SOURCE_PRESET_PAD_PARAM_COUNT);
constexpr int kParamReverbSend = kPadParamCount * PAD_NUM_PADS;
constexpr int kParamOutputSelect = kParamReverbSend + 1;
constexpr int kParamCount = kParamOutputSelect + 1;
constexpr int kPadOutputTapCount = KESSHO_MODULE_PAD_OUTPUT_TAP_COUNT;
static_assert(kPadOutputTapCount == KESSHO_MODULE_TAP_POSTFADER_PAD2 + 1, "pad tap count must match tap enum");

constexpr int kOscAWave = 0;
constexpr int kOscAPitch = 1;
constexpr int kOscAPosition = 2;
constexpr int kOscALevel = 3;
constexpr int kOscBWave = 4;
constexpr int kOscBPitch = 5;
constexpr int kOscBPosition = 6;
constexpr int kOscBLevel = 7;
constexpr int kOscMix = 8;
constexpr int kSubEnabled = 9;
constexpr int kSubOctave = 10;
constexpr int kSubWave = 11;
constexpr int kSubLevel = 12;
constexpr int kNoiseType = 13;
constexpr int kNoiseLevel = 14;
constexpr int kHardness = 15;
constexpr int kWarmth = 16;
constexpr int kPresence = 17;
constexpr int kFoldAmount = 18;
constexpr int kFoldMode = 19;
constexpr int kFilterType = 20;
constexpr int kFilterCutoff = 21;
constexpr int kFilterResonance = 22;
constexpr int kFilterQ = 23;
constexpr int kFilterSlope = 24;
constexpr int kFilterKeyTracking = 25;
constexpr int kFilterBEnabled = 26;
constexpr int kFilterBType = 27;
constexpr int kFilterBCutoff = 28;
constexpr int kFilterBResonance = 29;
constexpr int kFilterBQ = 30;
constexpr int kFilterRouting = 31;
constexpr int kAttack = 32;
constexpr int kDecay = 33;
constexpr int kSustain = 34;
constexpr int kRelease = 35;
constexpr int kLfo1Rate = 36;
constexpr int kLfo1Depth = 37;
constexpr int kLfo1Wave = 38;
constexpr int kLfo1Dest = 39;
constexpr int kLfo2Rate = 40;
constexpr int kLfo2Depth = 41;
constexpr int kLfo2Wave = 42;
constexpr int kLfo2Dest = 43;
constexpr int kModEnvEnabled = 44;
constexpr int kModEnvAttack = 45;
constexpr int kModEnvDecay = 46;
constexpr int kModEnvSustain = 47;
constexpr int kModEnvRelease = 48;
constexpr int kModEnvDepth = 49;
constexpr int kModEnvDest = 50;
constexpr int kOscAPhaseDistortion = 51;
constexpr int kOscBPhaseDistortion = 52;
constexpr int kOscAHzOffset = 53;
constexpr int kOscBHzOffset = 54;
constexpr int kDrift = 55;
constexpr int kPhaseReset = 56;
constexpr int kOutputTrim = 57;

static_assert(kPadParamCount == 58, "Product Pad parameter count must stay locked at 58");
static_assert(kParamCount == 118, "Product Pad module parameter count must stay locked at 118");

std::array<float, kParamCount> makeDefaultParams() {
  std::array<float, kParamCount> params{};

  for (int pad = 0; pad < PAD_NUM_PADS; ++pad) {
    const int base = pad * kPadParamCount;
    params[base + kOscAWave] = PAD_WAVE_TRIANGLE;
    params[base + kOscAPitch] = 0.0f;
    params[base + kOscAPosition] = 0.0f;
    params[base + kOscALevel] = 1.0f;
    params[base + kOscBWave] = PAD_WAVE_SINE;
    params[base + kOscBPitch] = 0.08f;
    params[base + kOscBPosition] = 0.0f;
    params[base + kOscBLevel] = 1.0f;
    params[base + kOscMix] = 0.5f;
    params[base + kSubEnabled] = 0.0f;
    params[base + kSubOctave] = -1.0f;
    params[base + kSubWave] = PAD_WAVE_SINE;
    params[base + kSubLevel] = 0.5f;
    params[base + kNoiseType] = 0.0f;
    params[base + kNoiseLevel] = 0.0f;
    params[base + kHardness] = 0.0f;
    params[base + kWarmth] = 0.5f;
    params[base + kPresence] = 0.5f;
    params[base + kFoldAmount] = 0.0f;
    params[base + kFoldMode] = PAD_FOLD_BUCHLA;
    params[base + kFilterType] = PAD_FILTER_LP;
    params[base + kFilterCutoff] = 1700.0f;
    params[base + kFilterResonance] = 0.0f;
    params[base + kFilterQ] = 0.7f;
    params[base + kFilterSlope] = 12.0f;
    params[base + kFilterKeyTracking] = 0.0f;
    params[base + kFilterBEnabled] = 0.0f;
    params[base + kFilterBType] = PAD_FILTER_LP;
    params[base + kFilterBCutoff] = 2000.0f;
    params[base + kFilterBResonance] = 0.0f;
    params[base + kFilterBQ] = 0.7f;
    params[base + kFilterRouting] = PAD_ROUTE_SERIES;
    params[base + kAttack] = 0.1f;
    params[base + kDecay] = 0.5f;
    params[base + kSustain] = 0.7f;
    params[base + kRelease] = 2.0f;
    params[base + kLfo1Rate] = 0.0f;
    params[base + kLfo1Depth] = 0.0f;
    params[base + kLfo1Wave] = PAD_LFO_SINE;
    params[base + kLfo1Dest] = PAD_DEST_NONE;
    params[base + kLfo2Rate] = 0.0f;
    params[base + kLfo2Depth] = 0.0f;
    params[base + kLfo2Wave] = PAD_LFO_SINE;
    params[base + kLfo2Dest] = PAD_DEST_NONE;
    params[base + kModEnvEnabled] = 0.0f;
    params[base + kModEnvAttack] = 0.5f;
    params[base + kModEnvDecay] = 1.0f;
    params[base + kModEnvSustain] = 0.0f;
    params[base + kModEnvRelease] = 0.5f;
    params[base + kModEnvDepth] = 0.0f;
    params[base + kModEnvDest] = PAD_DEST_FILTER_CUTOFF;
    params[base + kDrift] = 0.42f;
    params[base + kPhaseReset] = 2.0f;
    params[base + kOutputTrim] = 0.8f;
  }

  params[kParamReverbSend] = 0.1f;
  params[kParamOutputSelect] = 0.0f;
  return params;
}

int roundedInt(float value) {
  return static_cast<int>(value >= 0.0f ? value + 0.5f : value - 0.5f);
}

int clampedRounded(float value, int lo, int hi) {
  return std::clamp(roundedInt(value), lo, hi);
}

float clampUnit(float value) {
  return std::isfinite(value) ? std::clamp(value, 0.0f, 1.0f) : 0.0f;
}

class PadModule final : public IKesshoModule {
public:
  ~PadModule() override {
    pad_instance_destroy(instance_);
  }

  bool prepare(double sample_rate, int max_block_size) override {
    params_committed_ = false;
    sample_rate_ = sample_rate > 1000.0 ? static_cast<float>(sample_rate) : 48000.0f;
    max_block_size_ = std::max(1, std::min(max_block_size, kPadBlockSize));
    pad_instance_destroy(instance_);
    instance_ = pad_instance_create(sample_rate_);
    if (instance_ == nullptr) {
      return false;
    }
    commitParams();
    return true;
  }

  void reset() override {
    if (instance_ != nullptr && pad_instance_reset(instance_, sample_rate_) == 1) {
      params_committed_ = false;
      commitParams();
    }
  }

  void processInterleaved(const float* input_interleaved, float* output_interleaved, int frames) override {
    (void)input_interleaved;
    if (instance_ == nullptr || output_interleaved == nullptr || frames <= 0) {
      return;
    }

    int rendered = 0;
    while (rendered < frames) {
      const int block = std::min(kPadBlockSize, std::min(max_block_size_, frames - rendered));
      pad_instance_process_block(instance_, block);
      copySelectedOutput(output_interleaved + rendered * 2, block);
      rendered += block;
    }
  }

  void processPlanarStereo(
      const float* input_l,
      const float* input_r,
      float* output_l,
      float* output_r,
      int frames) override {
    (void)input_l;
    (void)input_r;
    if (instance_ == nullptr || output_l == nullptr || output_r == nullptr || frames <= 0) {
      return;
    }

    int rendered = 0;
    while (rendered < frames) {
      const int block = std::min(kPadBlockSize, std::min(max_block_size_, frames - rendered));
      pad_instance_process_block(instance_, block);
      copySelectedOutput(output_l + rendered, output_r + rendered, block);
      rendered += block;
    }
  }

  void processPlanarStereoTaps(
      const float* input_l,
      const float* input_r,
      float* const* output_l,
      float* const* output_r,
      uint32_t output_bus_count,
      int frames) override {
    (void)input_l;
    (void)input_r;
    if (instance_ == nullptr || output_l == nullptr || output_r == nullptr || output_bus_count == 0 ||
        output_bus_count > kPadOutputTapCount || frames <= 0) {
      return;
    }

    for (uint32_t bus = 0; bus < output_bus_count; ++bus) {
      if ((output_l[bus] == nullptr) != (output_r[bus] == nullptr)) {
        return;
      }
    }

    int rendered = 0;
    while (rendered < frames) {
      const int block = std::min(kPadBlockSize, std::min(max_block_size_, frames - rendered));
      pad_instance_process_block(instance_, block);
      for (uint32_t bus = 0; bus < output_bus_count; ++bus) {
        if (output_l[bus] != nullptr) {
          copyOutputTap(static_cast<int>(bus), output_l[bus] + rendered, output_r[bus] + rendered, block);
        }
      }
      rendered += block;
    }
  }

  int paramCount() const override {
    return kParamCount;
  }

  int outputTapCount() const override {
    return kPadOutputTapCount;
  }

  float* params() override {
    return params_.data();
  }

  int setIndexedParam(int param_index, float value) override {
    if (param_index < 0 || param_index >= kParamCount) {
      return 0;
    }
    params_committed_ = false;
    params_[param_index] = value;
    if (instance_ == nullptr) {
      return 1;
    }
    if (param_index == kParamReverbSend) {
      pad_instance_set_reverb_send(instance_, params_[kParamReverbSend]);
      return 1;
    }
    if (param_index >= 0 && param_index < kPadParamCount * PAD_NUM_PADS) {
      const int pad = param_index / kPadParamCount;
      const int pad_param = param_index - pad * kPadParamCount;
      applyPadParam(pad, pad_param);
      return 1;
    }
    return 1;
  }

  void commitParams() override {
    if (instance_ == nullptr) {
      return;
    }
    // Pad setters only assign fields; identical morph patches need no DSP update.
    if (params_committed_ &&
        std::memcmp(params_.data(), committed_params_.data(), sizeof(params_)) == 0) {
      return;
    }

    for (int pad = 0; pad < PAD_NUM_PADS; ++pad) {
      const int base = pad * kPadParamCount;
      pad_instance_set_osc_a_wave(instance_, pad, clampedRounded(params_[base + kOscAWave], 0, 6));
      pad_instance_set_osc_a_pitch(instance_, pad, params_[base + kOscAPitch]);
      pad_instance_set_osc_a_position(instance_, pad, params_[base + kOscAPosition]);
      pad_instance_set_osc_a_level(instance_, pad, params_[base + kOscALevel]);
      pad_instance_set_osc_a_phase_distortion(instance_, pad, params_[base + kOscAPhaseDistortion]);
      pad_instance_set_osc_a_hz_offset(instance_, pad, params_[base + kOscAHzOffset]);
      pad_instance_set_osc_b_wave(instance_, pad, clampedRounded(params_[base + kOscBWave], 0, 6));
      pad_instance_set_osc_b_pitch(instance_, pad, params_[base + kOscBPitch]);
      pad_instance_set_osc_b_position(instance_, pad, params_[base + kOscBPosition]);
      pad_instance_set_osc_b_level(instance_, pad, params_[base + kOscBLevel]);
      pad_instance_set_osc_b_phase_distortion(instance_, pad, params_[base + kOscBPhaseDistortion]);
      pad_instance_set_osc_b_hz_offset(instance_, pad, params_[base + kOscBHzOffset]);
      pad_instance_set_osc_mix(instance_, pad, params_[base + kOscMix]);
      pad_instance_set_drift(instance_, pad, params_[base + kDrift]);
      pad_instance_set_phase_reset(instance_, pad, clampedRounded(params_[base + kPhaseReset], 0, 2));
      pad_instance_set_sub_enabled(instance_, pad, params_[base + kSubEnabled] > 0.5f ? 1 : 0);
      pad_instance_set_sub_octave(instance_, pad, roundedInt(params_[base + kSubOctave]));
      pad_instance_set_sub_wave(instance_, pad, clampedRounded(params_[base + kSubWave], 0, 3));
      pad_instance_set_sub_level(instance_, pad, params_[base + kSubLevel]);
      pad_instance_set_noise_type(instance_, pad, clampedRounded(params_[base + kNoiseType], 0, 1));
      pad_instance_set_noise_level(instance_, pad, params_[base + kNoiseLevel]);
      pad_instance_set_hardness(instance_, pad, params_[base + kHardness]);
      pad_instance_set_warmth(instance_, pad, params_[base + kWarmth]);
      pad_instance_set_presence(instance_, pad, params_[base + kPresence]);
      pad_instance_set_fold_amount(instance_, pad, params_[base + kFoldAmount]);
      pad_instance_set_fold_mode(instance_, pad, clampedRounded(params_[base + kFoldMode], 0, 2));
      pad_instance_set_filter_type(instance_, pad, clampedRounded(params_[base + kFilterType], 0, 4));
      pad_instance_set_filter_cutoff(instance_, pad, params_[base + kFilterCutoff]);
      pad_instance_set_filter_resonance(instance_, pad, params_[base + kFilterResonance]);
      pad_instance_set_filter_q(instance_, pad, params_[base + kFilterQ]);
      pad_instance_set_filter_slope(instance_, pad, params_[base + kFilterSlope]);
      pad_instance_set_filter_key_tracking(instance_, pad, params_[base + kFilterKeyTracking]);
      pad_instance_set_filter_b_enabled(instance_, pad, params_[base + kFilterBEnabled] > 0.5f ? 1 : 0);
      pad_instance_set_filter_b_type(instance_, pad, clampedRounded(params_[base + kFilterBType], 0, 3));
      pad_instance_set_filter_b_cutoff(instance_, pad, params_[base + kFilterBCutoff]);
      pad_instance_set_filter_b_resonance(instance_, pad, params_[base + kFilterBResonance]);
      pad_instance_set_filter_b_q(instance_, pad, params_[base + kFilterBQ]);
      pad_instance_set_filter_routing(instance_, pad, clampedRounded(params_[base + kFilterRouting], 0, 2));
      pad_instance_set_attack(instance_, pad, params_[base + kAttack]);
      pad_instance_set_decay(instance_, pad, params_[base + kDecay]);
      pad_instance_set_sustain(instance_, pad, params_[base + kSustain]);
      pad_instance_set_release(instance_, pad, params_[base + kRelease]);
      pad_instance_set_lfo1_rate(instance_, pad, params_[base + kLfo1Rate]);
      pad_instance_set_lfo1_depth(instance_, pad, params_[base + kLfo1Depth]);
      pad_instance_set_lfo1_wave(instance_, pad, clampedRounded(params_[base + kLfo1Wave], 0, 6));
      pad_instance_set_lfo1_dest(instance_, pad, clampedRounded(params_[base + kLfo1Dest], 0, 12));
      pad_instance_set_lfo2_rate(instance_, pad, params_[base + kLfo2Rate]);
      pad_instance_set_lfo2_depth(instance_, pad, params_[base + kLfo2Depth]);
      pad_instance_set_lfo2_wave(instance_, pad, clampedRounded(params_[base + kLfo2Wave], 0, 6));
      pad_instance_set_lfo2_dest(instance_, pad, clampedRounded(params_[base + kLfo2Dest], 0, 12));
      pad_instance_set_mod_env_enabled(instance_, pad, params_[base + kModEnvEnabled] > 0.5f ? 1 : 0);
      pad_instance_set_mod_env_attack(instance_, pad, params_[base + kModEnvAttack]);
      pad_instance_set_mod_env_decay(instance_, pad, params_[base + kModEnvDecay]);
      pad_instance_set_mod_env_sustain(instance_, pad, params_[base + kModEnvSustain]);
      pad_instance_set_mod_env_release(instance_, pad, params_[base + kModEnvRelease]);
      pad_instance_set_mod_env_depth(instance_, pad, params_[base + kModEnvDepth]);
      pad_instance_set_mod_env_dest(instance_, pad, clampedRounded(params_[base + kModEnvDest], 0, 12));
      pad_instance_set_level(instance_, pad, params_[base + kOutputTrim]);
    }

    pad_instance_set_reverb_send(instance_, params_[kParamReverbSend]);
    committed_params_ = params_;
    params_committed_ = true;
  }

  int noteOn(float frequency, float velocity, float hold_seconds, int lead_index) override {
    (void)hold_seconds;
    if (
        instance_ == nullptr ||
        !std::isfinite(frequency) ||
        !std::isfinite(velocity) ||
        frequency <= 0.0f ||
        velocity < 0.0f) {
      return 0;
    }

    const int route = std::max(0, lead_index);
    const int voice = route % PAD_NUM_VOICES;
    const int pad = std::clamp(route / PAD_VOICES_PER_PAD, 0, PAD_NUM_PADS - 1);
    pad_instance_set_voice_pad(instance_, voice, pad);
    pad_instance_note_on(instance_, voice, frequency, velocity);
    return 1;
  }

  int setVoiceFrequency(int voice_index, float frequency) override {
    if (instance_ == nullptr ||
        voice_index < 0 ||
        voice_index >= PAD_NUM_VOICES ||
        !std::isfinite(frequency) ||
        frequency <= 0.0f) {
      return 0;
    }
    pad_instance_set_voice_frequency(instance_, voice_index, frequency);
    return 1;
  }

  int setVoiceGain(int voice_index, float gain) override {
    if (instance_ == nullptr || voice_index < 0 || voice_index >= PAD_NUM_VOICES || !std::isfinite(gain)) {
      return 0;
    }
    pad_instance_set_voice_gain(instance_, voice_index, std::clamp(gain, 0.0f, 1.0f));
    return 1;
  }

  int setVoiceGainRamp(int voice_index, float target_gain, uint32_t frames) override {
    if (instance_ == nullptr || voice_index < 0 || voice_index >= PAD_NUM_VOICES || !std::isfinite(target_gain)) return 0;
    pad_instance_set_voice_gain_ramp(instance_, voice_index, std::clamp(target_gain, 0.0f, 1.0f), frames);
    return 1;
  }

  int setSourceMacros(int source_index, float morph, float distance, float expression) override {
    if (instance_ == nullptr || source_index < 0 || source_index >= PAD_NUM_PADS) {
      return 0;
    }
    params_committed_ = false;
    const float m = clampUnit(morph);
    const float d = clampUnit(distance);
    const float e = clampUnit(expression);
    const int base = source_index * kPadParamCount;

    params_[base + kHardness] = 0.05f + m * 0.45f;
    params_[base + kWarmth] = std::clamp(0.82f - d * 0.42f + (1.0f - m) * 0.08f, 0.0f, 1.0f);
    params_[base + kPresence] = std::clamp(0.22f + e * 0.58f + m * 0.16f, 0.0f, 1.0f);
    params_[base + kFoldAmount] = m * m * 0.32f;
    params_[base + kFilterCutoff] = std::clamp(900.0f + e * 2100.0f + m * 1600.0f, 400.0f, 8000.0f);
    params_[base + kFilterResonance] = std::clamp(0.04f + d * 0.32f, 0.0f, 0.95f);
    params_[base + kLfo1Rate] = 0.04f + d * 0.45f;
    params_[base + kLfo1Depth] = m * 0.14f;
    params_[base + kOutputTrim] = std::clamp(0.35f + e * 0.65f, 0.0f, 1.2f);

    pad_instance_set_hardness(instance_, source_index, params_[base + kHardness]);
    pad_instance_set_warmth(instance_, source_index, params_[base + kWarmth]);
    pad_instance_set_presence(instance_, source_index, params_[base + kPresence]);
    pad_instance_set_fold_amount(instance_, source_index, params_[base + kFoldAmount]);
    pad_instance_set_filter_cutoff(instance_, source_index, params_[base + kFilterCutoff]);
    pad_instance_set_filter_resonance(instance_, source_index, params_[base + kFilterResonance]);
    pad_instance_set_lfo1_rate(instance_, source_index, params_[base + kLfo1Rate]);
    pad_instance_set_lfo1_depth(instance_, source_index, params_[base + kLfo1Depth]);
    pad_instance_set_level(instance_, source_index, params_[base + kOutputTrim]);
    return 1;
  }

  int setSourcePresetPatch(int source_index, const KesshoSourcePresetPatch& patch) override {
    if (instance_ == nullptr || source_index < 0 || source_index >= PAD_NUM_PADS ||
        (patch.exact_pad_param_count != KESSHO_SOURCE_PRESET_PAD_PARAM_COUNT &&
         patch.exact_pad_param_count != kLegacyPadParamCount)) {
      return 0;
    }

    const int base = source_index * kPadParamCount;
    std::array<float, kPadParamCount> normalized{};
    if (patch.exact_pad_param_count == kLegacyPadParamCount) {
      convertLegacyPadPresetParams(patch.exact_pad_params, normalized.data());
    } else {
      std::copy_n(patch.exact_pad_params, kPadParamCount, normalized.begin());
    }
    for (int i = 0; i < kPadParamCount; ++i) {
      if (!std::isfinite(normalized[i])) {
        return 0;
      }
    }
    for (int i = 0; i < kPadParamCount; ++i) {
      params_[base + i] = normalized[i];
    }
    commitParams();
    return 1;
  }

  int noteOff(int voice_index) override {
    if (instance_ == nullptr || voice_index < 0 || voice_index >= PAD_NUM_VOICES) {
      return 0;
    }

    pad_instance_note_off(instance_, voice_index);
    return 1;
  }

  int killVoice(int voice_index) override {
    if (instance_ == nullptr || voice_index < 0 || voice_index >= PAD_NUM_VOICES) {
      return 0;
    }

    pad_instance_kill_voice(instance_, voice_index);
    return 1;
  }

  void allNotesOff() override {
    if (instance_ == nullptr) {
      return;
    }

    for (int voice = 0; voice < PAD_NUM_VOICES; ++voice) {
      pad_instance_note_off(instance_, voice);
    }
  }

  int activeVoiceCount() override {
    return instance_ != nullptr ? pad_instance_get_active_count(instance_) : 0;
  }

  void advancePadIdleTelemetry(int source_index, int frames) override {
    if (instance_ == nullptr || source_index < 0 || source_index >= PAD_NUM_PADS || frames <= 0) {
      return;
    }
    pad_instance_advance_idle_telemetry(instance_, source_index, std::min(frames, max_block_size_));
  }

  float currentPadFilterFrequency(int source_index) override {
    if (instance_ == nullptr || source_index < 0 || source_index >= PAD_NUM_PADS) {
      return 0.0f;
    }
    return pad_instance_get_current_filter_freq(instance_, source_index);
  }

  float currentPadLfoValue(int source_index) override {
    if (instance_ == nullptr || source_index < 0 || source_index >= PAD_NUM_PADS) {
      return 0.0f;
    }
    return pad_instance_get_current_lfo1_value(instance_, source_index);
  }

private:
  void applyPadParam(int pad, int pad_param) {
    if (instance_ == nullptr || pad < 0 || pad >= PAD_NUM_PADS) {
      return;
    }
    const int base = pad * kPadParamCount;
    switch (pad_param) {
      case kOscAWave:
        pad_instance_set_osc_a_wave(instance_, pad, clampedRounded(params_[base + kOscAWave], 0, 6));
        break;
      case kOscAPitch:
        pad_instance_set_osc_a_pitch(instance_, pad, params_[base + kOscAPitch]);
        break;
      case kOscAPosition:
        pad_instance_set_osc_a_position(instance_, pad, params_[base + kOscAPosition]);
        break;
      case kOscALevel:
        pad_instance_set_osc_a_level(instance_, pad, params_[base + kOscALevel]);
        break;
      case kOscBWave:
        pad_instance_set_osc_b_wave(instance_, pad, clampedRounded(params_[base + kOscBWave], 0, 6));
        break;
      case kOscBPitch:
        pad_instance_set_osc_b_pitch(instance_, pad, params_[base + kOscBPitch]);
        break;
      case kOscBPosition:
        pad_instance_set_osc_b_position(instance_, pad, params_[base + kOscBPosition]);
        break;
      case kOscBLevel:
        pad_instance_set_osc_b_level(instance_, pad, params_[base + kOscBLevel]);
        break;
      case kOscAPhaseDistortion:
        pad_instance_set_osc_a_phase_distortion(instance_, pad, params_[base + kOscAPhaseDistortion]);
        break;
      case kOscBPhaseDistortion:
        pad_instance_set_osc_b_phase_distortion(instance_, pad, params_[base + kOscBPhaseDistortion]);
        break;
      case kOscAHzOffset:
        pad_instance_set_osc_a_hz_offset(instance_, pad, params_[base + kOscAHzOffset]);
        break;
      case kOscBHzOffset:
        pad_instance_set_osc_b_hz_offset(instance_, pad, params_[base + kOscBHzOffset]);
        break;
      case kDrift:
        pad_instance_set_drift(instance_, pad, params_[base + kDrift]);
        break;
      case kPhaseReset:
        pad_instance_set_phase_reset(instance_, pad, clampedRounded(params_[base + kPhaseReset], 0, 2));
        break;
      case kOscMix:
        pad_instance_set_osc_mix(instance_, pad, params_[base + kOscMix]);
        break;
      case kSubEnabled:
        pad_instance_set_sub_enabled(instance_, pad, params_[base + kSubEnabled] > 0.5f ? 1 : 0);
        break;
      case kSubOctave:
        pad_instance_set_sub_octave(instance_, pad, roundedInt(params_[base + kSubOctave]));
        break;
      case kSubWave:
        pad_instance_set_sub_wave(instance_, pad, clampedRounded(params_[base + kSubWave], 0, 3));
        break;
      case kSubLevel:
        pad_instance_set_sub_level(instance_, pad, params_[base + kSubLevel]);
        break;
      case kNoiseType:
        pad_instance_set_noise_type(instance_, pad, clampedRounded(params_[base + kNoiseType], 0, 1));
        break;
      case kNoiseLevel:
        pad_instance_set_noise_level(instance_, pad, params_[base + kNoiseLevel]);
        break;
      case kHardness:
        pad_instance_set_hardness(instance_, pad, params_[base + kHardness]);
        break;
      case kWarmth:
        pad_instance_set_warmth(instance_, pad, params_[base + kWarmth]);
        break;
      case kPresence:
        pad_instance_set_presence(instance_, pad, params_[base + kPresence]);
        break;
      case kFoldAmount:
        pad_instance_set_fold_amount(instance_, pad, params_[base + kFoldAmount]);
        break;
      case kFoldMode:
        pad_instance_set_fold_mode(instance_, pad, clampedRounded(params_[base + kFoldMode], 0, 2));
        break;
      case kFilterType:
        pad_instance_set_filter_type(instance_, pad, clampedRounded(params_[base + kFilterType], 0, 4));
        break;
      case kFilterCutoff:
        pad_instance_set_filter_cutoff(instance_, pad, params_[base + kFilterCutoff]);
        break;
      case kFilterResonance:
        pad_instance_set_filter_resonance(instance_, pad, params_[base + kFilterResonance]);
        break;
      case kFilterQ:
        pad_instance_set_filter_q(instance_, pad, params_[base + kFilterQ]);
        break;
      case kFilterSlope:
        pad_instance_set_filter_slope(instance_, pad, params_[base + kFilterSlope]);
        break;
      case kFilterKeyTracking:
        pad_instance_set_filter_key_tracking(instance_, pad, params_[base + kFilterKeyTracking]);
        break;
      case kFilterBEnabled:
        pad_instance_set_filter_b_enabled(instance_, pad, params_[base + kFilterBEnabled] > 0.5f ? 1 : 0);
        break;
      case kFilterBType:
        pad_instance_set_filter_b_type(instance_, pad, clampedRounded(params_[base + kFilterBType], 0, 3));
        break;
      case kFilterBCutoff:
        pad_instance_set_filter_b_cutoff(instance_, pad, params_[base + kFilterBCutoff]);
        break;
      case kFilterBResonance:
        pad_instance_set_filter_b_resonance(instance_, pad, params_[base + kFilterBResonance]);
        break;
      case kFilterBQ:
        pad_instance_set_filter_b_q(instance_, pad, params_[base + kFilterBQ]);
        break;
      case kFilterRouting:
        pad_instance_set_filter_routing(instance_, pad, clampedRounded(params_[base + kFilterRouting], 0, 2));
        break;
      case kAttack:
        pad_instance_set_attack(instance_, pad, params_[base + kAttack]);
        break;
      case kDecay:
        pad_instance_set_decay(instance_, pad, params_[base + kDecay]);
        break;
      case kSustain:
        pad_instance_set_sustain(instance_, pad, params_[base + kSustain]);
        break;
      case kRelease:
        pad_instance_set_release(instance_, pad, params_[base + kRelease]);
        break;
      case kLfo1Rate:
        pad_instance_set_lfo1_rate(instance_, pad, params_[base + kLfo1Rate]);
        break;
      case kLfo1Depth:
        pad_instance_set_lfo1_depth(instance_, pad, params_[base + kLfo1Depth]);
        break;
      case kLfo1Wave:
        pad_instance_set_lfo1_wave(instance_, pad, clampedRounded(params_[base + kLfo1Wave], 0, 6));
        break;
      case kLfo1Dest:
        pad_instance_set_lfo1_dest(instance_, pad, clampedRounded(params_[base + kLfo1Dest], 0, 12));
        break;
      case kLfo2Rate:
        pad_instance_set_lfo2_rate(instance_, pad, params_[base + kLfo2Rate]);
        break;
      case kLfo2Depth:
        pad_instance_set_lfo2_depth(instance_, pad, params_[base + kLfo2Depth]);
        break;
      case kLfo2Wave:
        pad_instance_set_lfo2_wave(instance_, pad, clampedRounded(params_[base + kLfo2Wave], 0, 6));
        break;
      case kLfo2Dest:
        pad_instance_set_lfo2_dest(instance_, pad, clampedRounded(params_[base + kLfo2Dest], 0, 12));
        break;
      case kModEnvEnabled:
        pad_instance_set_mod_env_enabled(instance_, pad, params_[base + kModEnvEnabled] > 0.5f ? 1 : 0);
        break;
      case kModEnvAttack:
        pad_instance_set_mod_env_attack(instance_, pad, params_[base + kModEnvAttack]);
        break;
      case kModEnvDecay:
        pad_instance_set_mod_env_decay(instance_, pad, params_[base + kModEnvDecay]);
        break;
      case kModEnvSustain:
        pad_instance_set_mod_env_sustain(instance_, pad, params_[base + kModEnvSustain]);
        break;
      case kModEnvRelease:
        pad_instance_set_mod_env_release(instance_, pad, params_[base + kModEnvRelease]);
        break;
      case kModEnvDepth:
        pad_instance_set_mod_env_depth(instance_, pad, params_[base + kModEnvDepth]);
        break;
      case kModEnvDest:
        pad_instance_set_mod_env_dest(instance_, pad, clampedRounded(params_[base + kModEnvDest], 0, 12));
        break;
      case kOutputTrim:
        pad_instance_set_level(instance_, pad, params_[base + kOutputTrim]);
        break;
      default:
        break;
    }
  }

  int outputSelect() const {
    return clampedRounded(params_[kParamOutputSelect], 0, kPadOutputTapCount - 1);
  }

  const float* interleavedOutputTap(int tap_index) const {
    switch (tap_index) {
      case KESSHO_MODULE_TAP_REVERB_SEND:
        return pad_instance_get_reverb_send_ptr(instance_);
      case KESSHO_MODULE_TAP_PREFADER_PAD1:
        return pad_instance_get_prefader_pad1_ptr(instance_);
      case KESSHO_MODULE_TAP_PREFADER_PAD2:
        return pad_instance_get_prefader_pad2_ptr(instance_);
      case KESSHO_MODULE_TAP_POSTFADER_PAD1:
        return pad_instance_get_postfader_pad1_ptr(instance_);
      case KESSHO_MODULE_TAP_POSTFADER_PAD2:
        return pad_instance_get_postfader_pad2_ptr(instance_);
      default:
        return pad_instance_get_output_ptr(instance_);
    }
  }

  const float* selectedInterleavedOutput() const {
    return interleavedOutputTap(outputSelect());
  }

  void copySelectedOutput(float* output_interleaved, int frames) {
    const float* source = selectedInterleavedOutput();
    if (source == nullptr) {
      std::fill(output_interleaved, output_interleaved + frames * 2, 0.0f);
      return;
    }
    std::copy(source, source + frames * 2, output_interleaved);
  }

  void copySelectedOutput(float* output_l, float* output_r, int frames) {
    const float* source = selectedInterleavedOutput();
    copyInterleavedTap(source, output_l, output_r, frames);
  }

  void copyOutputTap(int tap_index, float* output_l, float* output_r, int frames) {
    const float* source = interleavedOutputTap(tap_index);
    copyInterleavedTap(source, output_l, output_r, frames);
  }

  void copyInterleavedTap(const float* source, float* output_l, float* output_r, int frames) {
    if (source == nullptr) {
      std::fill(output_l, output_l + frames, 0.0f);
      std::fill(output_r, output_r + frames, 0.0f);
      return;
    }
    for (int i = 0; i < frames; ++i) {
      output_l[i] = source[i * 2];
      output_r[i] = source[i * 2 + 1];
    }
  }

  KesshoPadInstance* instance_ = nullptr;
  float sample_rate_ = 48000.0f;
  int max_block_size_ = kPadBlockSize;
  std::array<float, kParamCount> params_ = makeDefaultParams();
  std::array<float, kParamCount> committed_params_{};
  bool params_committed_ = false;
};

} // namespace

std::unique_ptr<IKesshoModule> createPadModule() {
  return std::make_unique<PadModule>();
}

} // namespace kessho::core
