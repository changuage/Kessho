// Private trial factory variants. The approved Character design state,
// macro semantics, and existing product preset IDs remain unchanged.
#pragma once
#include "CharacterResolver.h"
namespace kessho::reverb_character {
inline bool calibratedVariation(uint8_t id,State& s){
 if(!variation(id,s))return false;
 if(id>=6)return true;
 const float distance[6]={60,70,50,10,80,90};
 const float pre[6]={0,12.5f,4.3f,16.7f,23,30};
 const float bass[6]={3.16543f/3.29601f,3.50121f/3.53163f,4.70075f/5.12742f,3.10083f/3.70042f,5.13155f/4.82213f,6.74588f/7.09903f};
 const float treble[6]={2.32568f/3.29601f,2.16732f/3.53163f,2.84166f/5.12742f,2.18980f/3.70042f,2.46310f/4.82213f,2.81532f/7.09903f};
 const uint8_t anchor=id<3?0:1;
 s.macroAnchors[anchor][Distance]=distance[id];s.macroAnchors[anchor][Pre]=pre[id];
 s.advAnchors[anchor][Bass]=bass[id];
 s.advAnchors[anchor][Treble]=treble[id]/std::exp2(s.macroAnchors[anchor][Tone]/95.f);
 return valid(s);
}
}
