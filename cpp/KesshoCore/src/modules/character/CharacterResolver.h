// Private deterministic Character R1 study. No audio, no Product/host state,
// no third-party implementation. Stored curves preserve all authored anchors.
#pragma once
#include <array>
#include <algorithm>
#include <cmath>
#include <cstdint>
namespace kessho::reverb_character {
enum Macro : uint8_t { Size,Decay,Distance,Bloom,Tone,Motion,Pre,MacroCount };
enum Advanced : uint8_t { Density,Bass,Width,DriftRate,Trail,Treble,AdvancedCount };
using Macros=std::array<float,MacroCount>;using Adv=std::array<float,AdvancedCount>;
struct Bounds{float lo,hi;};
inline constexpr std::array<Bounds,MacroCount> macroBounds={{{0,100},{.4f,120},{0,100},{-100,100},{-100,100},{0,100},{0,100}}};
inline constexpr std::array<Bounds,AdvancedCount> advBounds={{{0,100},{.5f,1.5f},{0,100},{.05f,1.2f},{0,60},{.15f,1}}};
inline constexpr uint32_t version=1;
struct State {
 uint32_t revision=version;
 float character=50;
 // Full authored immutable curve values (small: 3 x 7 plus 3 x 6);
 // no dependency on a future factory table. Treble anchor holds the
 // pre-Tone coefficient, not a second authored effective value.
 std::array<Macros,3> macroAnchors={{{32,3.3f,30,34,12,14,0},{58,4.82f,87,18,0,26,23},{92,9.8f,8,86,-28,65,0}}};
 std::array<Adv,3> advAnchors={{{78,.96f,94,.32f,8,.64f},{36,1.06f,100,.44f,10,.51f},{18,1.10f,100,.53f,18,.42f}}};
 uint32_t macroPins=0,advPins=0;
 Macros heldMacro{};Adv heldAdv{};
 // Absence preserves the original 13 voices and their signed Bloom response.
 bool contour=false;
 float warp=-1,blend=-1,crossover=250,time=0,feedback=-1; // time: 0 follows Size, ms or negative beats
 bool freeze=false; // latch intent; circulating audio is never serialized
};
struct Targets {
 Macros macro{};Adv advanced{};
 float warp=65,blend=-1,crossover=250,timeMs=0,linger=0; // blend and linger are normalized
};
inline bool extendedVoice(const State& s){
 if(s.contour||s.character>100||s.warp!=-1||s.blend!=-1||s.crossover!=250||s.time!=0||s.feedback!=-1||((s.macroPins&(1u<<Decay))&&s.heldMacro[Decay]>18))return true;
 for(const auto& a:s.macroAnchors)if(a[Decay]>18)return true;
 return false;
}
inline bool in(float v,Bounds b){return std::isfinite(v)&&v>=b.lo&&v<=b.hi;}
inline bool valid(const State& s){
 if(s.revision!=version||!in(s.character,{0,150})||(s.macroPins&~((1u<<MacroCount)-1u))||(s.advPins&~((1u<<AdvancedCount)-1u)))return false;
 if((s.warp!=-1&&!in(s.warp,{0,100}))||(s.blend!=-1&&!in(s.blend,{0,100}))||!in(s.crossover,{100,2000})||
    (s.time!=0&&!in(s.time,{24,1000})&&!in(s.time,{-4,-.0625f}))||(s.feedback!=-1&&!in(s.feedback,{0,100})))return false;
 for(auto& a:s.macroAnchors)for(uint8_t j=0;j<MacroCount;++j)if(!in(a[j],macroBounds[j]))return false;
 for(auto& a:s.advAnchors)for(uint8_t j=0;j<AdvancedCount;++j)if(!in(a[j],advBounds[j]))return false;
 for(uint8_t j=0;j<MacroCount;++j)if((s.macroPins&(1u<<j))&&!in(s.heldMacro[j],macroBounds[j]))return false;
 for(uint8_t j=0;j<AdvancedCount;++j)if((s.advPins&(1u<<j))&&!in(s.heldAdv[j],advBounds[j]))return false;
 return true;
}
inline float lerp(float a,float b,float t){if(t<=0)return a;if(t>=1)return b;return a+(b-a)*t;}
inline float logLerp(float a,float b,float t){if(t<=0)return a;if(t>=1)return b;return std::exp(lerp(std::log(a),std::log(b),t));}
inline float longestMs(float character,float size){
 const float ms=character<=50?lerp(127,199,character/50):character<=100?lerp(199,353.7813f,(character-50)/50):lerp(353.7813f,400,(character-100)/50);
 return ms*(.58f+.42f*size/92);
}
inline float timedMs(float time,float bpm=120){
 return time<0?std::clamp(-time*60000.f/std::max(1.f,bpm),24.f,1000.f):time;
}
inline Targets resolveValid(const State& s){
 Targets out;const bool first=s.character<=50;const int a=first?0:1,b=a+1;const float t=first?s.character/50:(s.character-50)/50;
 constexpr Macros cloud={92,40,45,75,-15,50,0};
 constexpr Adv diffuse={97,.95f,100,.25f,40,.58f};
 const float n=std::max(0.f,(s.character-100)/50);
 for(uint8_t j=0;j<MacroCount;++j)out.macro[j]=(s.macroPins&(1u<<j))?s.heldMacro[j]:(j==Decay?logLerp(s.macroAnchors[a][j],s.macroAnchors[b][j],t):lerp(s.macroAnchors[a][j],s.macroAnchors[b][j],t));
 if(n>0)for(uint8_t j=0;j<MacroCount;++j)if(!(s.macroPins&(1u<<j)))
  out.macro[j]=(j==Decay?logLerp:lerp)(out.macro[j],cloud[j],n);
 out.warp=s.warp<0?65:s.warp;out.crossover=s.crossover;out.timeMs=timedMs(s.time);
 if(s.feedback>=0){
  const float ms=out.timeMs>0?out.timeMs:longestMs(s.character,out.macro[Size]);
  out.macro[Decay]=s.feedback>=100?120:std::clamp(-.003f*ms/std::log10(std::max(.000001f,s.feedback*.01f)),.4f,120.f);
 }
 const float bloom=out.macro[Bloom],decay=out.macro[Decay];
 const float contour=s.contour?1.f:std::max(n,std::clamp((decay-18)/8,0.f,1.f));
 // Keep the original fractional input weight at its native precision.
 out.blend=s.blend>=0?s.blend/100:lerp(std::clamp(.5f-bloom/20,0.f,1.f),std::max(0.f,-bloom/100),contour);
 out.linger=contour*std::clamp((decay-6)/12,0.f,1.f);
 for(uint8_t j=0;j<AdvancedCount;++j){
  float v=lerp(s.advAnchors[a][j],s.advAnchors[b][j],t);
  v=lerp(v,diffuse[j],n);
  if(j==Trail)v=lerp(v,std::max(v,40.f),out.linger);
  if(j==Treble)v=std::clamp(v*std::exp2(out.macro[Tone]/95.f),advBounds[Treble].lo,advBounds[Treble].hi);
  out.advanced[j]=(s.advPins&(1u<<j))?s.heldAdv[j]:v;
 }
 return out;
}
inline bool resolve(const State& s,Targets& out){if(!valid(s))return false;out=resolveValid(s);return true;}
inline bool holdMacro(State& s,Macro key,float physical){if(key>=MacroCount||!in(physical,macroBounds[key])||!valid(s))return false;s.heldMacro[key]=physical;s.macroPins|=1u<<key;return true;}
inline bool holdAdvanced(State& s,Advanced key,float physical){if(key>=AdvancedCount||!in(physical,advBounds[key])||!valid(s))return false;s.heldAdv[key]=physical;s.advPins|=1u<<key;return true;}
inline void followAll(State& s){s.macroPins=s.advPins=0;s.warp=s.blend=s.feedback=-1;s.time=0;s.crossover=250;}
// Original side-work proposed variations, physical parameters only. Not a
// factory release; no global Return, routing or DSP state exists in this model.
inline bool variation(uint8_t id,State& s){
 if(id>=18)return false;
 s=State{};
 switch(id){
 case 0:s.character=0;break;
 case 1:s.character=0;s.macroAnchors[0]={41,3.53f,40,30,6,18,8};s.advAnchors[0][Density]=67;break;
 case 2:s.character=0;s.macroAnchors[0]={55,5.13f,55,24,-5,26,18};s.advAnchors[0][Density]=82;break;
 case 3:s.character=50;s.macroAnchors[1]={43,3.7f,78,22,8,18,16};break;
 case 4:s.character=50;break;
 case 5:s.character=50;s.macroAnchors[1]={76,7.10f,94,12,-14,34,31};break;
 case 6:s.character=100;break;
 case 13:s.character=150;break;
 case 14:s.character=150;holdMacro(s,Decay,120);s.warp=85;break;
 case 15:s.character=138;holdMacro(s,Decay,90);holdMacro(s,Bloom,-100);s.contour=true;break;
 case 16:s.character=120;holdMacro(s,Decay,42);holdMacro(s,Bloom,-65);s.contour=true;holdAdvanced(s,Density,90);break;
 case 17:s.character=50;holdMacro(s,Decay,18);holdMacro(s,Bloom,-50);s.contour=true;break;
 default:s.character=100;holdMacro(s,Bloom,id==7?-10.f:id==8?-50.f:id==10?-100.f:-80.f);
 if(id==11)s.macroAnchors[2][Size]=60;
 if(id==12)s.advAnchors[2][Trail]=40;
 break;
 }return valid(s);
}
inline State movingCurve(const State& a,const State& b,float t){
 State s{};s.character=lerp(a.character,b.character,t);s.freeze=a.freeze;
 s.contour=a.contour||b.contour;
 if(a.warp>=0||b.warp>=0)s.warp=lerp(a.warp<0?65:a.warp,b.warp<0?65:b.warp,t);
 s.crossover=lerp(a.crossover,b.crossover,t);
 if(a.time||b.time||a.blend>=0||b.blend>=0||a.contour!=b.contour){
  auto av=resolveValid(a),bv=resolveValid(b);
  if(a.time<0&&b.time<0)s.time=lerp(a.time,b.time,t);
  else if(a.time||b.time)s.time=lerp(a.time?av.timeMs:longestMs(a.character,av.macro[Size]),b.time?bv.timeMs:longestMs(b.character,bv.macro[Size]),t);
  if(a.blend>=0||b.blend>=0||a.contour!=b.contour)s.blend=100*lerp(av.blend,bv.blend,t);
 }
 for(uint8_t k=0;k<3;++k){for(uint8_t j=0;j<MacroCount;++j)s.macroAnchors[k][j]=j==Decay?logLerp(a.macroAnchors[k][j],b.macroAnchors[k][j],t):lerp(a.macroAnchors[k][j],b.macroAnchors[k][j],t);
 for(uint8_t j=0;j<AdvancedCount;++j)s.advAnchors[k][j]=lerp(a.advAnchors[k][j],b.advAnchors[k][j],t);}
 return s;
}
inline bool morph(const State& a,const State& b,float t,Targets& out){
 if(!valid(a)||!valid(b)||!in(t,{0,1})||a.freeze!=b.freeze)return false;
 if(t==0)return resolve(a,out);
 if(t==1)return resolve(b,out);
 const auto av=resolveValid(a),bv=resolveValid(b);auto s=movingCurve(a,b,t);
 // A pinned endpoint supplies its physical effective value. Neither-pinned
 // controls follow the moving Character curve, not a midpoint mask switch.
 for(uint8_t j=0;j<MacroCount;++j)if(((a.macroPins|b.macroPins)&(1u<<j))||(j==Decay&&(a.feedback>=0||b.feedback>=0)))holdMacro(s,Macro(j),j==Decay?logLerp(av.macro[j],bv.macro[j],t):lerp(av.macro[j],bv.macro[j],t));
 for(uint8_t j=0;j<AdvancedCount;++j)if((a.advPins|b.advPins)&(1u<<j))holdAdvanced(s,Advanced(j),lerp(av.advanced[j],bv.advanced[j],t));
 return resolve(s,out);
}
inline bool captureMidpoint(const State& a,const State& b,float t,State& out){
 Targets wanted;if(!morph(a,b,t,wanted))return false;
 if(t==0){out=a;return true;}if(t==1){out=b;return true;}
 auto s=movingCurve(a,b,t);auto base=resolveValid(s);
 // Pin only audible deviations from the retained moving curve. Re-evaluate
 // advanced values after holding macros, so Tone/treble ownership is explicit.
 for(uint8_t j=0;j<MacroCount;++j)if(std::abs(wanted.macro[j]-base.macro[j])>1e-5f)if(!holdMacro(s,Macro(j),wanted.macro[j]))return false;
 base=resolveValid(s);
 for(uint8_t j=0;j<AdvancedCount;++j)if(std::abs(wanted.advanced[j]-base.advanced[j])>1e-5f)if(!holdAdvanced(s,Advanced(j),wanted.advanced[j]))return false;
 if(!valid(s))return false;
 out=s;return true;
}
} // namespace
