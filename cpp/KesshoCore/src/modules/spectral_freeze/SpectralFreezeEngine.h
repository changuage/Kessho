#pragma once

#include <array>
#include <cstdint>

#include "SpectralFreezeCaptureBuffer.h"
#include "SpectralFreezeMemory.h"
#include "SpectralFreezeScanHead.h"
#include "SpectralFreezeStft.h"
#include "SpectralFreezeTypes.h"

namespace kessho::spectral_freeze {

class SpectralFreezeEngine {
public:
  bool prepare(double sample_rate);
  void reset() noexcept;

  void process(
      const float* input_l,
      const float* input_r,
      float* output_l,
      float* output_r,
      int frames) noexcept;

  void setParams(const SpectralFreezeParams& params) noexcept;
  void requestCapture(uint32_t capture_serial, bool force = false) noexcept;
  void requestRelease() noexcept;

  [[nodiscard]] SpectralFreezeRuntimeState runtimeState() const noexcept { return runtime_state_; }
  [[nodiscard]] int validCaptureSamples() const noexcept { return capture_.validSamples(); }
  [[nodiscard]] bool captureLocked() const noexcept { return capture_.isLocked(); }
  [[nodiscard]] float normalizedScanPosition() const noexcept { return scan_head_.normalizedPosition(); }
  [[nodiscard]] uint32_t lastCaptureSerial() const noexcept { return last_capture_serial_; }

#if defined(KESSHO_SPECTRAL_FREEZE_ENABLE_TEST_COUNTERS)
  void debugSetMagnitudeBookkeepingCacheEnabled(bool enabled) noexcept {
    magnitude_bookkeeping_cache_enabled_ = enabled;
    held_matches_unblended_capture_ = false;
    normalization_target_valid_ = false;
  }
  [[nodiscard]] uint64_t debugMemoryCaptureCount() const noexcept { return memory_capture_count_; }
  [[nodiscard]] uint64_t debugNormalizationCalculationCount() const noexcept {
    return normalization_calculation_count_;
  }
  void debugSetCaptureAnalysisCacheEnabled(bool enabled) noexcept {
    capture_analysis_cache_enabled_ = enabled;
  }
  void debugResetCaptureAnalysisCounters() noexcept {
    capture_forward_analysis_count_ = 0;
    capture_analysis_cache_hit_count_ = 0;
  }
  [[nodiscard]] uint64_t debugCaptureForwardAnalysisCount() const noexcept {
    return capture_forward_analysis_count_;
  }
  [[nodiscard]] uint64_t debugCaptureAnalysisCacheHitCount() const noexcept {
    return capture_analysis_cache_hit_count_;
  }
#endif

private:
  struct CaptureAnalysisCache {
    std::array<std::array<float, SpectralFreezeStft::kBinCount>, 2> magnitude{};
    std::array<std::array<float, SpectralFreezeStft::kBinCount>, 2> phase{};
    uint64_t capture_generation = 0;
    double center_position = 0.0;
    bool valid = false;
  };

  static constexpr int kOutputRingSize = SpectralFreezeStft::kFftSize * 2;

  void processHop() noexcept;
  void analyzeLiveFrames(bool include_phase) noexcept;
  bool analyzeCaptureFrames(double center_position) noexcept;
  void analyzeCaptureMagnitudes(
      double center_position,
      std::array<std::array<float, SpectralFreezeStft::kBinCount>, 2>& magnitude) noexcept;
  void analyzeCaptureFramesInto(
      double center_position,
      std::array<std::array<float, SpectralFreezeStft::kBinCount>, 2>& magnitude,
      std::array<std::array<float, SpectralFreezeStft::kBinCount>, 2>& phase) noexcept;
  bool blendEndpointMagnitudes(double center_position, float scan_ratio) noexcept;
  void extractLiveMidSideFrames() noexcept;
  void extractCaptureMidSideFrames(double center_position) noexcept;
  void beginCaptureAtHop() noexcept;
  void updatePhaseAdvance(
      int channel,
      const float* phase,
      float analysis_delta_samples,
      bool reset_phase) noexcept;
  void renderFrozenHop() noexcept;
  void synthesizeChannel(
      int channel,
      float magnitude_attack,
      float magnitude_release) noexcept;
  void addSynthesizedFrame(int channel) noexcept;
  void finishReleaseIfSilent() noexcept;
  void updatePositionTarget() noexcept;
  void updateSpectralCaches() noexcept;
  void invalidateCaptureAnalysisCache() noexcept;
  float normalizationTarget() noexcept;
  bool bookkeepingCacheEnabled() const noexcept {
#if defined(KESSHO_SPECTRAL_FREEZE_ENABLE_TEST_COUNTERS)
    return magnitude_bookkeeping_cache_enabled_;
#else
    return true;
#endif
  }
  [[nodiscard]] bool captureAnalysisCacheMatches(double center_position) const noexcept;

  [[nodiscard]] float deterministicSignedRandom(int channel, int bin) const noexcept;
  [[nodiscard]] float decayGainPerHop() const noexcept;
  [[nodiscard]] bool hasMinimumCapture() const noexcept;

  double sample_rate_ = 48000.0;
  int live_write_position_ = 0;
  int hop_counter_ = 0;
  int output_read_position_ = 0;
  uint64_t spectral_frame_index_ = 0;
  uint64_t capture_generation_ = 0;
  uint32_t last_capture_serial_ = 0;
  bool pending_capture_ = false;
  bool capture_input_started_ = false;
  bool source_phase_valid_ = false;
  double active_crossfade_ = 0.0;
  double crossfade_step_ = 1.0;
  float held_decay_gain_ = 1.0f;
  float normalization_gain_ = 1.0f;
  double slushy_source_energy_ = -1.0;
  float normalization_target_ = 1.0f;
  bool normalization_target_valid_ = false;
  bool held_matches_unblended_capture_ = false;
  float smoothed_position_ = 0.0f;
  double previous_scan_position_ = 0.0;

  SpectralFreezeParams params_{};
  SpectralFreezeRuntimeState runtime_state_ = SpectralFreezeRuntimeState::Recording;
  SpectralFreezeCaptureBuffer capture_;
  SpectralFreezeScanHead scan_head_;
  SpectralFreezeStft stft_;
  SpectralFreezeMemory memory_;

  std::array<float, SpectralFreezeStft::kFftSize> live_ring_l_{};
  std::array<float, SpectralFreezeStft::kFftSize> live_ring_r_{};
  std::array<float, SpectralFreezeStft::kFftSize> analysis_frame_mid_{};
  std::array<float, SpectralFreezeStft::kFftSize> analysis_frame_side_{};
  std::array<float, SpectralFreezeStft::kFftSize> synthesized_frame_{};

  std::array<std::array<float, SpectralFreezeStft::kBinCount>, 2> live_magnitude_{};
  std::array<std::array<float, SpectralFreezeStft::kBinCount>, 2> live_phase_{};
  std::array<std::array<float, SpectralFreezeStft::kBinCount>, 2> source_magnitude_{};
  std::array<std::array<float, SpectralFreezeStft::kBinCount>, 2> source_phase_{};
  std::array<std::array<float, SpectralFreezeStft::kBinCount>, 2> endpoint_magnitude_{};
  std::array<std::array<float, SpectralFreezeStft::kBinCount>, 2> previous_source_phase_{};
  std::array<std::array<float, SpectralFreezeStft::kBinCount>, 2> phase_advance_{};
  std::array<std::array<float, SpectralFreezeStft::kBinCount>, 2> synthesis_phase_{};
  std::array<std::array<float, SpectralFreezeStft::kBinCount>, 2> smoothed_log_magnitude_{};
  CaptureAnalysisCache capture_analysis_cache_{};
  std::array<float, SpectralFreezeStft::kBinCount> tone_gain_{};
  std::array<float, SpectralFreezeStft::kBinCount> side_weight_{};
  std::array<float, SpectralFreezeStft::kBinCount> output_magnitude_{};
  std::array<float, SpectralFreezeStft::kBinCount> output_phase_{};
  std::array<std::array<float, kOutputRingSize>, 2> output_ring_{};

#if defined(KESSHO_SPECTRAL_FREEZE_ENABLE_TEST_COUNTERS)
  bool magnitude_bookkeeping_cache_enabled_ = true;
  uint64_t memory_capture_count_ = 0;
  uint64_t normalization_calculation_count_ = 0;
  bool capture_analysis_cache_enabled_ = true;
  uint64_t capture_forward_analysis_count_ = 0;
  uint64_t capture_analysis_cache_hit_count_ = 0;
#endif
};

}  // namespace kessho::spectral_freeze
