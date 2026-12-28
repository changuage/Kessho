#pragma once
#include "../KesshoProductEngineInternal.h"
#include "KesshoCore/KesshoProductCreativeFx.h"
namespace kessho::product::internal {
inline constexpr uint32_t creativeRangeTarget=0x7ffffff1u,creativeRangeBase=0x4b520000u;
inline constexpr uint32_t characterRangeCount=3+kessho::reverb_character::MacroCount+kessho::reverb_character::AdvancedCount;
inline constexpr uint32_t formRangeStart=16,formRangeCount=9;
inline bool characterRange(uint32_t p){return p>=creativeRangeBase&&p<creativeRangeBase+characterRangeCount;}
inline bool formRange(uint32_t p){return p>=creativeRangeBase+formRangeStart&&p<creativeRangeBase+formRangeStart+formRangeCount;}
inline bool creativeRangeBounds(uint32_t p,kessho::reverb_character::Bounds& b){
 using namespace kessho::reverb_character;
 if(characterRange(p)){const auto x=p-creativeRangeBase;if(!x)b={0,150};else if(x>=14)b={0,100};else if(x<=MacroCount)b=macroBounds[x-1];else b=advBounds[x-1-MacroCount];return true;}
 if(formRange(p)){const auto x=p-creativeRangeBase-formRangeStart;b=x==1?Bounds{20,4000}:x==6?Bounds{-1,1}:Bounds{0,1};return true;}
 return false;
}
inline bool validCreativeRangeEvent(uint32_t flags,const KesshoProductEvent& e){
 using namespace kessho::reverb_character;
 Bounds b{};
 if(e.target_id!=creativeRangeTarget||!e.index||!creativeRangeBounds(e.param_id,b))return false;
 if(characterRange(e.param_id)&&!(flags&KESSHO_PRODUCT_FX_CHARACTER_FLAG))return false;
 if(formRange(e.param_id)&&!(flags&KESSHO_PRODUCT_FX_FORM_FLAG))return false;
 const bool active=(e.flags&KESSHO_PRODUCT_MODULATION_RANGE_ACTIVE)!=0u;
 if(!active)return e.value3==KESSHO_PRODUCT_MODULATION_RANGE_OFF;
 if(e.value3==KESSHO_PRODUCT_MODULATION_RANGE_SAMPLE_HOLD&&(e.flags&KESSHO_PRODUCT_MODULATION_RANGE_TRIGGER_MASK)!=(characterRange(e.param_id)?KESSHO_PRODUCT_MODULATION_RANGE_TRIGGER_REVERB:KESSHO_PRODUCT_MODULATION_RANGE_TRIGGER_GRANULAR))return false;
 return (e.value3==KESSHO_PRODUCT_MODULATION_RANGE_SAMPLE_HOLD||e.value3==KESSHO_PRODUCT_MODULATION_RANGE_RANDOM_WALK||e.value3==KESSHO_PRODUCT_MODULATION_RANGE_SHAPE_LFO)&&in(e.value,b)&&in(e.value2,b)&&in(e.value4,b);
}
inline kessho::reverb_character::State effectiveCreativeCharacter(const KesshoProductEngine& e){
 using namespace kessho::reverb_character;
 auto s=e.fx.reverb_character;
 for(uint32_t i=0;i<e.active_modulation_range_count;++i){const auto& range=e.modulation_ranges[e.active_modulation_range_indices[i]];
  if(!range.active||range.target_id!=creativeRangeTarget||!characterRange(range.param_id))continue;
  const auto x=range.param_id-creativeRangeBase;const float v=range.current_value;
  if(x==0){if(in(v,{0,150}))s.character=v;}
  else if(x==14)s.warp=v;
  else if(x==15)s.blend=v;
  else if(x<=MacroCount){
   if(x==Size+1)s.time=0;
   if(x==Decay+1)s.feedback=-1;
   holdMacro(s,Macro(x-1),v);
  }
  else holdAdvanced(s,Advanced(x-1-MacroCount),v);
 }
 return s;
}
inline GranularFormSettings effectiveCreativeForm(const KesshoProductEngine& e){
 auto s=e.fx.granular_form;auto& c=s.controls;
 for(uint32_t i=0;i<e.active_modulation_range_count;++i){const auto& range=e.modulation_ranges[e.active_modulation_range_indices[i]];
  if(!range.active||range.target_id!=creativeRangeTarget||!formRange(range.param_id))continue;
  const float v=range.current_value;
  switch(range.param_id-creativeRangeBase-formRangeStart){
   case 0:c.form=v;break;case 1:c.time_ms=v;break;case 2:c.activity=v;break;case 3:c.repeats=v;break;case 4:c.shape=v;break;case 5:c.space=v;break;case 6:c.filter=v;break;case 7:s.follow=v;break;case 8:s.reverb_pre_echo=v;break;
  }
 }
 return s;
}
} // namespace
