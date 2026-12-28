#pragma once
#include "../ProductFxState.h"
#include "../../modules/character/CharacterVoiceWire.h"
#include "KesshoCore/KesshoProductCreativeFx.h"
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstring>
namespace kessho::product::internal {
inline constexpr uint32_t creativeMagic=0x3158464bu; // KFX1
inline constexpr uint32_t formMagic=0x3146474bu; // KGF1
inline constexpr uint32_t formLayerMagic=0x3246474bu; // KGF2
inline constexpr size_t formWireBytes=84,formLayerBytes=212,creativeHeaderBytes=16;
using CreativeWire=std::array<uint8_t,KESSHO_PRODUCT_CREATIVE_FX_MAX_BYTES>;
struct CreativeFxDecoded {
 uint32_t flags=0;
 GranularFormSettings granular{};
 kessho::reverb_character::State reverb{};
};
inline bool validGranularFormSettings(const GranularFormSettings& s){
 return kessho::core::validGranularFormControls(s.controls)&&std::isfinite(s.follow)&&s.follow>=0&&s.follow<=1&&std::isfinite(s.reverb_pre_echo)&&s.reverb_pre_echo>=0&&s.reverb_pre_echo<=1;
}
inline bool validCreativeFx(const CreativeFxDecoded& e){
 return !(e.flags&~KESSHO_PRODUCT_FX_CREATIVE_MASK)&&
  (!(e.flags&KESSHO_PRODUCT_FX_FORM_FLAG)||validGranularFormSettings(e.granular))&&
  (!(e.flags&KESSHO_PRODUCT_FX_CHARACTER_FLAG)||kessho::reverb_character::valid(e.reverb));
}
inline bool extendedForm(const kessho::core::KesshoGranularFormControls& c){
 if(c.echo_time_ms>682.f)return true;
 for(const auto& l:c.layers)if(l.mask)return true;
 return false;
}
inline uint32_t creativeSize(uint32_t flags,bool layers=false,bool frozen=false,bool space=false){
 if(!flags)return 0;
 return creativeHeaderBytes+((flags&KESSHO_PRODUCT_FX_FORM_FLAG)?(layers?formLayerBytes:formWireBytes):0)+((flags&KESSHO_PRODUCT_FX_CHARACTER_FLAG)?(space?kessho::reverb_character::spaceWireBytes:frozen?kessho::reverb_character::frozenWireBytes:kessho::reverb_character::wireBytes):0);
}
inline bool encodeCreativeFx(const CreativeFxDecoded& e,CreativeWire& out,uint32_t& size){
 if(!validCreativeFx(e))return false;
 CreativeWire b{};size_t p=0;const bool layers=(e.flags&KESSHO_PRODUCT_FX_FORM_FLAG)&&extendedForm(e.granular.controls);const bool frozen=(e.flags&KESSHO_PRODUCT_FX_CHARACTER_FLAG)&&e.reverb.freeze;const bool space=kessho::reverb_character::extendedVoice(e.reverb);uint32_t n=creativeSize(e.flags,layers,frozen,space);
 if(n==0){out=b;size=0;return true;}
 const auto u=[&](uint32_t x){for(int i=0;i<4;++i)b[p++]=uint8_t(x>>(8*i));};
 const auto f=[&](float x){u(kessho::reverb_character::floatBits(x));};
 u(creativeMagic);u(KESSHO_PRODUCT_CREATIVE_FX_VERSION);u(n);u(e.flags);
 if(e.flags&KESSHO_PRODUCT_FX_FORM_FLAG){
  auto& c=e.granular.controls;u(layers?formLayerMagic:formMagic);u(layers?2:1);u(layers?formLayerBytes:formWireBytes);
  f(c.form);f(c.time_ms);f(c.activity);f(c.repeats);f(c.shape);f(c.space);f(c.filter);
  u(uint32_t(c.variant));u(uint32_t(c.echo_override_mask));f(c.echo_time_ms);f(c.echo_amount);f(c.echo_feedback);
  for(float x:c.rates)f(x);
  f(e.granular.reverb_pre_echo);f(e.granular.follow);
  if(layers)for(const auto& l:c.layers){u(l.mask);u(l.direction);const float values[]={l.position,l.length_ms,l.renewal_ms,l.motion,l.scatter,l.offset};for(size_t i=0;i<6;++i)if(l.mask&(2u<<i))f(values[i]);else u(0);}
 }
 if(e.flags&KESSHO_PRODUCT_FX_CHARACTER_FLAG){
  const size_t width=space?kessho::reverb_character::spaceWireBytes:frozen?kessho::reverb_character::frozenWireBytes:kessho::reverb_character::wireBytes;
  if(!kessho::reverb_character::encodeVoiceRecord(e.reverb,b.data()+p,width))return false;
  p+=width;
 }
 if(p!=n)return false;
 out=b;size=n;return true;
}
inline bool decodeCreativeFx(const uint8_t* b,size_t n,CreativeFxDecoded& out){
 if(n==0){out=CreativeFxDecoded{};return true;}
 if(!b||n<creativeHeaderBytes||n>KESSHO_PRODUCT_CREATIVE_FX_MAX_BYTES)return false;
 size_t p=0;CreativeFxDecoded e{};
 const auto u=[&](){return kessho::reverb_character::readU32(b,p);};
 const auto f=[&](){return kessho::reverb_character::bitsFloat(u());};
 if(u()!=creativeMagic||u()!=KESSHO_PRODUCT_CREATIVE_FX_VERSION||u()!=n)return false;
 e.flags=u();if(e.flags==0||(e.flags&~KESSHO_PRODUCT_FX_CREATIVE_MASK))return false;
 const auto baseSize=creativeSize(e.flags);
 if(n<baseSize)return false;
 const auto extra=n-baseSize;
 const bool layers=(e.flags&KESSHO_PRODUCT_FX_FORM_FLAG)&&extra>=128;
 const bool frozen=(e.flags&KESSHO_PRODUCT_FX_CHARACTER_FLAG)&&(extra==4||extra==132);
 const bool space=(e.flags&KESSHO_PRODUCT_FX_CHARACTER_FLAG)&&(extra==24||extra==152);
 if(n!=creativeSize(e.flags,layers,frozen,space))return false;
 if(e.flags&KESSHO_PRODUCT_FX_FORM_FLAG){
  if(u()!=(layers?formLayerMagic:formMagic)||u()!=(layers?2u:1u)||u()!=(layers?formLayerBytes:formWireBytes))return false;
  auto& c=e.granular.controls;
  c.form=f();c.time_ms=f();c.activity=f();c.repeats=f();c.shape=f();c.space=f();c.filter=f();
  const auto variant=u(),mask=u();if(variant>5||mask>7)return false;c.variant=int(variant);c.echo_override_mask=int(mask);
  c.echo_time_ms=f();c.echo_amount=f();c.echo_feedback=f();for(float& x:c.rates)x=f();
  e.granular.reverb_pre_echo=f();e.granular.follow=f();
  if(layers)for(auto& l:c.layers){l.mask=u();l.direction=u();l.position=f();l.length_ms=f();l.renewal_ms=f();l.motion=f();l.scatter=f();l.offset=f();const float values[]={l.position,l.length_ms,l.renewal_ms,l.motion,l.scatter,l.offset};for(size_t i=0;i<6;++i)if(!(l.mask&(2u<<i))&&kessho::reverb_character::floatBits(values[i])!=0)return false;}
  if(extendedForm(c)!=layers)return false;
 }
 if(e.flags&KESSHO_PRODUCT_FX_CHARACTER_FLAG){
  const size_t width=space?kessho::reverb_character::spaceWireBytes:frozen?kessho::reverb_character::frozenWireBytes:kessho::reverb_character::wireBytes;
  if(kessho::reverb_character::decodeVoiceRecord(b+p,width,e.reverb)!=kessho::reverb_character::VoiceDecode::Character)return false;
  p+=width;
 }
 if(p!=n||!validCreativeFx(e))return false;
 out=e;return true;
}
} // namespace
