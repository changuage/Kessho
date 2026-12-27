#pragma once
#include "../KesshoProductEngineInternal.h"
namespace kessho::product::internal {
inline bool configureGranularForm(KesshoProductEngine& e,const GranularFormSettings& next) {
  if(!e.granular_module||!e.granular_module->usesGranularFormModel()||
     !kessho::core::validGranularFormControls(next.controls)||
     !std::isfinite(next.follow)||next.follow<0||next.follow>1||
     !std::isfinite(next.reverb_pre_echo)||next.reverb_pre_echo<0||next.reverb_pre_echo>1)return false;
  if(!e.granular_module->setGranularFormControls(next.controls))return false;
  e.fx.granular_form=next;return true;
}
}
