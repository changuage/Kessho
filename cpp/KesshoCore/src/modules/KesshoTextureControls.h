#pragma once
#include <algorithm>
#include <cmath>
namespace kessho::core {
// This is a Product wet-node control contract, not the legacy 99-float
// DynamicsDrift ABI. IDs 0..2 are legacy; 3..20 carry six media × three
// independent drift profiles. Both effects share one renderer.
struct KesshoTextureControls {
  unsigned mode=0;
  float drift_mix=0, depth=0, rate=.3f, damp=.5f, width=.5f, lpg=.5f;
  float env_follow=0, bias=.5f, age=0, resonance=.2f;
  float anti_comb=1;
  float erosion_mix=0, wear=0, wow=0, flutter=0, failure=0, saturation=0;
  float generation=0, alias=0, slow_drift=0, speed=.35f, noise=0, tone=.5f;
  float profile=.65f, corrosion=0, dither=.55f, hp=0, lp=1;
};
constexpr unsigned kTextureModeMax=20;
inline unsigned validatedTextureMode(unsigned mode){return mode<=kTextureModeMax?mode:0u;}
inline unsigned textureProfile(unsigned mode){return mode<3?mode:(mode-3)%3;}
inline unsigned textureMedium(unsigned mode){return mode<3?0:(mode-3)/3;}
inline float textureUnit(float x){return std::isfinite(x)?std::clamp(x,0.f,1.f):0.f;}

} // namespace kessho::core
