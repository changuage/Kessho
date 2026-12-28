// Private signed Bloom wiring study. One existing eight-line circulating
// tank, one input exciter, shared conditioning and pre-delay. No Product API.
#pragma once
#include "InverseExciter.h"
#include "CharacterCreativeWet.h"
namespace kessho::reverb_character {
class CharacterSpace {
 CharacterTank tank;InverseExciter inverse;Slew inputInverse,admission,tailSend;
 ReverseAccent reverse;ShimmerAccent shimmer;
 float smoothing=0;
 bool initialized=false,processed=false;
public:
 bool prepare(float sr){if(!tank.prepare(sr)||!inverse.prepare(sr)||!reverse.prepare(sr)||!shimmer.prepare(sr))return false;smoothing=1-std::exp(-1.f/(sr*.020f));admission.init(1.f);initialized=processed=false;return true;}
 bool set(float character,const Targets& t){
  if(smoothing==0)return false;
  Targets forward=t;
  if(!in(t.macro[Bloom],macroBounds[Bloom]))return false;
  forward.macro[Bloom]=std::max(0.f,t.macro[Bloom]);
  if(!validTargets(character,forward))return false;
  // A skipped graph cannot advance a crossfade. Only retime live tails.
  const bool snap=!processed||!pendingTail();
  if(!tank.set(character,forward,snap)||!inverse.set(std::min(0.f,t.macro[Bloom]),t.macro[Size],t.advanced[Trail],snap))return false;
  // Only new input crossfades. The inverse's already-written history,
  // and all circulating tank history, stay audible across zero.
  const float weight=t.blend<0?std::clamp(.5f-t.macro[Bloom]/20.f,0.f,1.f):t.blend;
  const float send=lerp(.075f,1.f,t.linger);
  if(snap)tailSend.init(send);else tailSend.set(send);
  if(snap){inputInverse.init(weight);initialized=true;}else inputInverse.set(weight);
  return true;
 }
 bool setCreative(float reverseAmount,float reverseSeconds,float shimmerAmount,float shimmerPitch,float shimmerFeedback){
  if(!validCreativeWet(reverseAmount,reverseSeconds,shimmerAmount,shimmerPitch,shimmerFeedback))return false;
  reverse.set(reverseAmount,reverseSeconds);shimmer.set(shimmerAmount,shimmerPitch,shimmerFeedback);return true;
 }
 void setFreeze(bool freeze){const bool snap=!processed||!pendingTail();if(snap)admission.init(freeze?0.f:1.f);else admission.set(freeze?0.f:1.f);tank.setFreeze(freeze,snap);}
 Stereo sample(float l,float r){
  if(!initialized)return {};
  processed=true;float admit=admission.next(smoothing);if(std::abs(admit-admission.target)<.0001f)admit=admission.value=admission.target;
  const auto p=tank.condition(l*admit,r*admit);float i=inputInverse.next(smoothing);
  if(std::abs(i-inputInverse.target)<1e-5f)i=inputInverse.value=inputInverse.target;
  const Stereo forward={p.l*(1-i),p.r*(1-i)};
  const auto swell=inverse.sample(p.l*i,p.r*i);
  // Keep the crest intact. Long inverse voices excite the same diffuse
  // tank after the swell instead of relying on exciter feedback for decay.
  const float send=tailSend.next(smoothing);
  const Stereo excitation={(forward.l+send*swell.l)*admit,(forward.r+send*swell.r)*admit};
  const auto wet=tank.renderWet(forward,excitation);
  return tank.applyWidth(reverse.sample(shimmer.sample({wet.l+swell.l,wet.r+swell.r})));
 }
 size_t bytes()const{return tank.bytes()+inverse.bytes()+reverse.bytes()+shimmer.bytes();}
 uint64_t inverseActiveSamples()const{return inverse.processedActiveSamples();}
 bool inverseEmpty()const{return inverse.empty();}
 bool pendingTail()const{return !tank.empty()||!inverse.empty()||reverse.pending()||shimmer.pending();}
};
}
