#include "../KesshoProductEngineInternal.h"

void KesshoProductEngine::renderSpectralFreeze(uint32_t start, uint32_t frames) {
  if (!spectral_freeze_module || frames == 0u) return;
  if (graph_taps_enabled) {
    std::copy_n(spectral_freeze_bus_l + start, frames, graph_spectral_freeze_input_l + start);
    std::copy_n(spectral_freeze_bus_r + start, frames, graph_spectral_freeze_input_r + start);
  }
  spectral_freeze_module->processPlanarStereo(
      spectral_freeze_bus_l + start, spectral_freeze_bus_r + start,
      spectral_freeze_output_l + start, spectral_freeze_output_r + start, static_cast<int>(frames));
  for (uint32_t i = 0; i < frames; ++i) {
    const uint32_t frame = start + i;
    const float mute_gain = fxMuteGain(kFxNodeFreeze, frame, i);
    fx_node_output_l[kFxNodeFreeze][frame] = spectral_freeze_output_l[frame] * mute_gain;
    fx_node_output_r[kFxNodeFreeze][frame] = spectral_freeze_output_r[frame] * mute_gain;
  }
}
