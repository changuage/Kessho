// Private forward Character tank R1; original eight-line normalized FDN.
// No Product integration, no vendor code, no reverse/inverse claim.
// prepare allocates; set/process neither allocate nor clear live history.
#pragma once
#include "CharacterResolver.h"
#include <array>
#include <vector>
#include <algorithm>
#include <cmath>
#include <cstddef>
#include <cstdint>
namespace kessho::reverb_character {
struct Stereo {float l=0,r=0;};
inline constexpr float root8=.3535533905932738f;
inline constexpr double pi=3.14159265358979323846;
// Retire inaudible residuals at -150 dBFS. Ring occupancy still protects
// delayed arrivals and feedback even during long gaps in the output.
inline float clean(float x){return std::abs(x)<3.16228e-8f?0.f:x;}
inline bool validTargets(float character,const Targets& t){
 if(!in(character,{0,150})||!in(t.warp,{0,100})||!in(t.crossover,{100,2000})||
    (t.timeMs!=0&&!in(t.timeMs,{24,1000}))||(t.blend!=-1&&!in(t.blend,{0,1}))||!in(t.linger,{0,1}))return false;
 for(uint8_t j=0;j<MacroCount;++j)if(!in(t.macro[j],macroBounds[j]))return false;
 for(uint8_t j=0;j<AdvancedCount;++j)if(!in(t.advanced[j],advBounds[j]))return false;
 return t.macro[Bloom]>=0; // forward-only private stage; inverse added separately
}
class Line {
 std::vector<float> h;
 size_t mask=0,w=0,occupied=0;
public:
 void prepare(size_t n){size_t cap=4;while(cap<n)cap*=2;h.assign(cap,0);mask=cap-1;w=occupied=0;}
 size_t capacity()const{return h.size();}
 // Sequential ring writes retire the last nonzero sample after exactly
 // one lap. No read-before-write or scan is needed to detect silence.
 void put(float x){
  const float next=clean(x);
  h[w]=next;
  occupied=next!=0?mask+1:occupied-(occupied!=0);
 }
 bool empty()const{return occupied==0;}
 void advance(){w=(w+1)&mask;}
 float readInteger(size_t d)const{return h[(w-d)&mask];}
 float read(float d)const{
  const auto i=static_cast<size_t>(d);
  const float f=d-static_cast<float>(i);
  const float a=h[(w-i)&mask],b=h[(w-i-1)&mask];
  return a+(b-a)*f;
 }
 // Third-order Lagrange fractional delay, at least one full sample
 // of preceding history (all feedback delays meet this requirement).
 // Unlike linear interpolation, the fractional response is maximally flat
 // through the mids. Stationary gain is checked independently.
 float readFeedback(float d)const{
  const auto i=static_cast<size_t>(d);
  const float f=d-static_cast<float>(i);
  const float a=h[(w-i+1)&mask],b=h[(w-i)&mask],c=h[(w-i-1)&mask],e=h[(w-i-2)&mask];
  const float c0=-f*(f-1)*(f-2)/6.f,c1=(f+1)*(f-1)*(f-2)*.5f;
  const float c2=-(f+1)*f*(f-2)*.5f,c3=(f+1)*f*(f-1)/6.f;
  return c0*a+c1*b+c2*c+c3*e;
 }
};
// Exactly two same-buffer reads during a move. Latest pending target waits
// until the current convex fade finishes; no discontinuous third read.
struct Move {
 float from=0,to=0,wanted=0;
 uint32_t age=0,duration=1;
 bool moving=false;
 void init(float x,uint32_t d){from=to=wanted=x;age=0;duration=std::max(1u,d);moving=false;}
 void request(float x){wanted=x;if(!moving&&std::abs(wanted-to)>.0001f){from=to;to=wanted;age=0;moving=true;}}
 float mix()const{return moving?float(age)/float(duration):1.f;}
 float length()const{return from+(to-from)*mix();}
 template<bool feedback=false> float read(const Line& line,float offset=0)const{
  const auto sample=[&](float d){if constexpr(feedback)return line.readFeedback(d);else return line.read(d);};
  if(!moving)return sample(to+offset);
  const float a=sample(from+offset),b=sample(to+offset);
  return a+(b-a)*mix(); // convex, not equal-power, inside feedback
 }
 void advance(){
  if(!moving)return;
  if(++age>=duration){from=to;moving=false;age=0;request(wanted);}
 }
};
struct Slew {
 float value=0,target=0;
 void init(float x){value=target=x;}
 void set(float x){target=x;}
 float next(float c){value+=c*(target-value);return value;}
};
struct Osc {
 double si=0,co=1,ds=0,dc=1;
 void phase(double p){si=std::sin(p);co=std::cos(p);}
 void rate(double hz,double fs){ds=std::sin(2*pi*hz/fs);dc=std::cos(2*pi*hz/fs);}
 void next(){const double s=si*dc+co*ds;co=co*dc-si*ds;si=s;}
 void normalize(){const double n=std::sqrt(si*si+co*co);si/=n;co/=n;}
};
struct Tuning {
 std::array<float,8> delay{},gl{},gm{},gh{},rate{},depth{};
 std::array<float,4> early{};
 float nebula=0,cross=0;
 bool bend=false;
 float spread=0,pre=0,front=0,earlyGain=0,lateGain=0,width=1,lowMix=1,highMix=1,diffusion=0,injection=0,scatterC=root8,scatterS=root8,orbit=0,distanceDelay=0,distanceBlend=0;
};
inline float curve(float character,float p,float h,float o){
 return character<=50?lerp(p,h,character/50):lerp(h,o,(character-50)/50);
}
// Solve the stationary complex one-pole shelf at the center of the
// measured 4–8 kHz band. The authored treble decay refers to that band,
// not to an unrealized infinite-frequency asymptote. Clamp the coefficient
// to the passive interval; no realtime solve or boosted feedback.
inline float trebleShelf(float desired,float fs){
 const double pole=std::exp(-2*pi*5000/fs),omega=2*pi*6000/fs;
 const double re0=1-pole*std::cos(omega),im0=pole*std::sin(omega);
 const double den=re0*re0+im0*im0;
 const double u=(1-pole)*re0/den,v=-(1-pole)*im0/den;
 const double a=(1-u)*(1-u)+v*v,b=2*(u*(1-u)-v*v),c=u*u+v*v-desired*desired;
 const double det=b*b-4*a*c;
 if(det<=0)return 0;
 return float(std::clamp((-b+std::sqrt(det))/(2*a),0.,1.));
}
inline constexpr float baseP[8]={19,29,43,59,71,89,101,127};
inline constexpr float baseH[8]={38,51,67,86,109,137,161,199};
inline constexpr float baseO[8]={28.1042f,31.8958f,34.7708f,39.7292f,111.9687f,197.2188f,263.8437f,353.7813f};
inline Tuning tune(float fs,float character,const Targets& t){
 Tuning q;
 constexpr float baseN[8]={39,63,101,154,203,273,339,400};
 q.nebula=std::max(0.f,(character-100)/50);
 q.bend=character>=100&&(q.nebula>0||t.warp!=65||t.timeMs>0);
 q.cross=1-std::exp(float(-2*pi*t.crossover/fs));
 character=std::min(character,100.f);
 const auto& m=t.macro;const auto& a=t.advanced;
 const float scale=.58f+.42f*m[Size]/92;
 const float distance=m[Distance]/100, motion=m[Motion]/100;
 const float density=a[Density]/100, forward=m[Bloom]/100;
 const float rates[8]={.33f,.49f,.65f,.29f,.42f,.57f,.78f,.36f};
 const float decayMid=m[Decay],decayLow=decayMid*a[Bass],decayHigh=decayMid*a[Treble];
 q.orbit=std::max(0.f,(character-50.f)/50.f);
 // Fade the long output diffuser out of short, tightly gated spaces.
 q.spread=q.orbit*std::clamp((decayMid-3.f)/6.8f,0.f,1.f);
 const float longest=lerp(curve(character,127,199,353.7813f),400,q.nebula);
 for(size_t i=0;i<8;++i){
  const float ms=lerp(curve(character,baseP[i],baseH[i],baseO[i]),baseN[i],q.nebula);
  // Warp changes line spacing around the last tap. Size stays the sole time scale.
  const float warped=t.warp<=65?lerp(longest,ms,t.warp/65):ms*lerp(1,ms/longest,(t.warp-65)/70);
  const float sec=.001f*(t.timeMs>0?t.timeMs/longest:scale)*warped;
  q.delay[i]=sec*fs;
  const float life=1+q.orbit*(i<4?-.30f:.10f);
  q.gl[i]=std::pow(10.f,-3*sec/(decayLow*life));q.gm[i]=std::pow(10.f,-3*sec/(decayMid*life*curve(character,1.04f,1.10f,1.f)));
  const float rawHigh=std::pow(10.f,-3*sec/(decayHigh*life))/q.gm[i];q.gh[i]=lerp(trebleShelf(rawHigh,fs),rawHigh,q.orbit);
  q.rate[i]=rates[i]*a[DriftRate]/.53f;
  q.depth[i]=fs*.00054f*motion; // bounded delay velocity, units seconds
 }
 const float earlyP[4]={8,13,22,31},earlyH[4]={9,29,53,79},earlyO[4]={28,32,35,40};
 for(size_t i=0;i<4;++i)q.early[i]=fs*.001f*scale*curve(character,earlyP[i],earlyH[i],earlyO[i]);
 q.pre=fs*.001f*m[Pre];
 // Distance alters the entrance independently of compensated tank life.
 // A more distant pickup distributes injection between the immediate
 // diffuse entrance and a later tap of the exact same input history.
 q.distanceDelay=fs*scale*(.018f+.075f*distance);
 q.distanceBlend=distance*distance*curve(character,.95f,.8f,.2f);
 q.front=curve(character,0.f,0.f,.396f)*(1-.85f*distance)*(.4f+.7f*forward);
 q.earlyGain=curve(character,.18f,.21f,.035f)*(1-.75f*distance)*(.35f+.65f*density);
 q.lateGain=curve(character,.58f,.64f,.92f);
 q.injection=curve(character,.42f,.42f,.50f);
 q.diffusion=curve(character,.53f,.55f,.72f)*(.5f+.5f*density);
 // Positive Bloom controls the forward contour as well as Orbit's existing
 // direct pickup. Keep the six calibrated clean anchor settings near neutral;
 // the inverse input (forward=0) and full Orbit retain their original coefficients.
 const float forwardShape=(forward-curve(character,.30f,.18f,.86f))*std::min(1.f,forward/.10f)*(1.f-q.orbit);
 q.earlyGain*=1.f+.60f*forwardShape;
 q.diffusion=std::clamp(q.diffusion*(1.f-.28f*forwardShape),0.f,.85f);
 q.front+=curve(character,.06f,.018f,0.f)*(1.f-.85f*distance)*std::max(0.f,(forward-.55f)/.45f);

 q.earlyGain*=1-q.nebula;
 q.front*=1-q.nebula;
 q.diffusion=lerp(q.diffusion,.95f*(.5f+.5f*density),q.nebula);
 // At short explicit times the same T60 means many more trips through
 // the loop. Compensate input power without changing the feedback poles.
 if(decayMid>40)q.injection*=std::sqrt(40/decayMid);
 if(t.timeMs>0&&t.timeMs<longest*scale)q.injection*=std::sqrt(t.timeMs/(longest*scale));
 const float angle=curve(character,45.f,45.f,43.f)*float(pi/180.);
 q.scatterC=std::cos(angle);q.scatterS=std::sin(angle);
 q.width=a[Width]/100;
 q.lowMix=std::clamp(.65f+m[Tone]*.003f,.3f,1.f);
 q.highMix=std::clamp(.7f+m[Tone]*.003f,.35f,1.f);
 return q;
}
class CharacterTank {
 std::array<Line,8> lines;
 std::array<Line,2> pre,early,lateSpread;
 std::array<size_t,2> spreadDelay{};
 Slew spread,nebula,cross;
 bool bending=false;
 // Decorrelate the late pickups outside the feedback matrix. A positive
 // direct coefficient keeps the dry and all-pass paths aligned during morphs.
 float spreadPickup(size_t k,float x,float amount){
  auto& line=lateSpread[k];
  if(amount==0&&line.empty())return x;
  const float input=amount>0?x:0.f;
  const float y=.70f*input+line.readInteger(spreadDelay[k]);
  line.put(input-.70f*y);
  line.advance();
  return x+amount*(lerp(y,1.4f*(y-.70f*input),nebula.value)-x);
 }
 std::array<std::array<Line,4>,2> diffusionLines;
 std::array<std::array<size_t,4>,2> diffusionDelay{};
 std::array<Move,8> delay;
 std::array<Move,4> tap;
 Move predelay,distanceDelay;
 std::array<Slew,8> lowGain,midGain,highGain,depth;
 std::array<Osc,8> oscillator;
 std::array<float,8> low{},high{};
 std::array<float,2> inputLow{},inputHigh{};
 Slew front,earlyGain,lateGain,width,lowMix,highMix,diffusion,injection,sc,ss,orbit,distanceBlend;
 float fs=0,smooth=0,lpLow=0,lpHigh=0;
 uint32_t retime=1,clock=0,slewFrames=0;
 bool initialized=false;
 bool frozen=false;
 Tuning authored{};
 Tuning freezeTuning(Tuning q)const{
  if(frozen)for(size_t i=0;i<8;++i){q.delay[i]=std::round(q.delay[i]);q.gl[i]=q.gm[i]=.99997f;q.gh[i]=1.f;q.depth[i]=0.f;}
  return q;
 }
 void use(const Tuning& q,bool first){
  // After 16 time constants, settle at the exact targets and stop updating
  // 32 per-line coefficients on every sample of a held patch.
  slewFrames=first?0:4*retime;
  if(first){nebula.init(q.nebula);cross.init(q.cross);}
  else{nebula.set(q.nebula);cross.set(q.cross);}
  bending=false;
  for(size_t i=0;i<8;++i){
   if(first){delay[i].init(q.delay[i],retime);lowGain[i].init(q.gl[i]);midGain[i].init(q.gm[i]);highGain[i].init(q.gh[i]);depth[i].init(q.depth[i]);}
   else{
    auto& d=delay[i];
    if(q.bend&&!frozen&&!d.moving){
     d.wanted=q.delay[i];
     bending|=d.to!=d.wanted;
    }else d.request(q.delay[i]);
    lowGain[i].set(q.gl[i]);midGain[i].set(q.gm[i]);highGain[i].set(q.gh[i]);depth[i].set(q.depth[i]);}
   oscillator[i].rate(q.rate[i],fs);
  }
  for(size_t i=0;i<4;++i)if(first)tap[i].init(q.early[i],retime);else tap[i].request(q.early[i]);
  if(first){spread.init(q.spread);predelay.init(q.pre,retime);distanceDelay.init(q.distanceDelay,retime);front.init(q.front);earlyGain.init(q.earlyGain);lateGain.init(q.lateGain);width.init(q.width);lowMix.init(q.lowMix);highMix.init(q.highMix);diffusion.init(q.diffusion);injection.init(q.injection);sc.init(q.scatterC);ss.init(q.scatterS);orbit.init(q.orbit);distanceBlend.init(q.distanceBlend);}
  else{spread.set(q.spread);predelay.request(q.pre);distanceDelay.request(q.distanceDelay);front.set(q.front);earlyGain.set(q.earlyGain);lateGain.set(q.lateGain);width.set(q.width);lowMix.set(q.lowMix);highMix.set(q.highMix);diffusion.set(q.diffusion);injection.set(q.injection);sc.set(q.scatterC);ss.set(q.scatterS);orbit.set(q.orbit);distanceBlend.set(q.distanceBlend);}
 }
 static void scatter(std::array<float,8>& x,float c,float s0){
  for(size_t s=1;s<8;s*=2)for(size_t k=0;k<8;k+=s*2)for(size_t i=0;i<s;++i){
   const float a=x[k+i],b=x[k+i+s];x[k+i]=c*a+s0*b;x[k+i+s]=s0*a-c*b;
  }
 }
public:
 bool prepare(float sampleRate){
  if(!std::isfinite(sampleRate)||sampleRate<44100||sampleRate>96000)return false;
  fs=sampleRate;smooth=1-std::exp(-1.f/(fs*.020f));
  lpLow=1-std::exp(float(-2*pi*250/fs));lpHigh=1-std::exp(float(-2*pi*5000/fs));
  retime=static_cast<uint32_t>(std::lround(fs*.080f));
  // One second at Warp zero, plus modulation and cubic interpolation guards.
  for(auto& line:lines)line.prepare(size_t(std::ceil(fs*1.001f))+4);
  spreadDelay={size_t(std::round(fs*.328f)),size_t(std::round(fs*.361f))};
  for(size_t k=0;k<2;++k)lateSpread[k].prepare(size_t(spreadDelay[k])+1);
  for(auto& l:pre)l.prepare(static_cast<size_t>(std::ceil(fs*.101))+4);
  for(auto& l:early)l.prepare(static_cast<size_t>(std::ceil(fs*.10))+4);
  const float ms[2][4]={{1.83f,3.43f,5.27f,7.33f},{2.11f,3.79f,5.83f,7.91f}};
  for(size_t k=0;k<2;++k)for(size_t i=0;i<4;++i){
   // Static short integer allpass delays preserve lossless diffusion;
   // their sample-rate error is <= half a sample.
   const auto d=size_t(std::round(fs*.001f*ms[k][i]));
   diffusionDelay[k][i]=d;diffusionLines[k][i].prepare(static_cast<size_t>(d)+4);
  }
  low.fill(0);high.fill(0);inputLow.fill(0);inputHigh.fill(0);
  for(size_t i=0;i<8;++i)oscillator[i].phase(2*pi*double(i)/8);
  clock=0;initialized=false;frozen=false;return true;
 }
 bool set(float character,const Targets& t,bool snap=false){
  if(fs==0||!validTargets(character,t))return false;
  authored=tune(fs,character,t);use(freezeTuning(authored),snap||!initialized);initialized=true;return true;
 }
 void setFreeze(bool freeze,bool snap=false){if(!initialized||freeze==frozen)return;frozen=freeze;use(freezeTuning(authored),snap);}
 bool empty()const{
  for(const auto& l:lines)if(!l.empty())return false;
  for(const auto& l:lateSpread)if(!l.empty())return false;
  for(const auto& l:pre)if(!l.empty())return false;
  for(const auto& l:early)if(!l.empty())return false;
  for(const auto& bank:diffusionLines)for(const auto& l:bank)if(!l.empty())return false;
  for(float x:low)if(x!=0)return false;
  for(float x:high)if(x!=0)return false;
  for(float x:inputLow)if(x!=0)return false;
  for(float x:inputHigh)if(x!=0)return false;
  return true;
 }
 size_t bytes()const{
  size_t n=0;for(auto& l:lateSpread)n+=l.capacity();for(auto& l:lines)n+=l.capacity();for(auto& l:pre)n+=l.capacity();for(auto& l:early)n+=l.capacity();for(auto& bank:diffusionLines)for(auto& l:bank)n+=l.capacity();return n*sizeof(float);
 }
 Stereo condition(float left,float right){
  if(!initialized)return {};
  std::array<float,2> x={left,right},p{};
  const float lm=lowMix.next(smooth),hm=highMix.next(smooth);
  for(size_t k=0;k<2;++k){
   inputLow[k]=clean(inputLow[k]+lpLow*(x[k]-inputLow[k]));
   const float v=x[k]+(lm-1)*inputLow[k];
   inputHigh[k]=clean(inputHigh[k]+lpHigh*(v-inputHigh[k]));
   const float prepared=hm*v+(1-hm)*inputHigh[k];
   pre[k].put(prepared);p[k]=predelay.read(pre[k]);pre[k].advance();
  }
  predelay.advance();return {p[0],p[1]};
 }
 Stereo renderWet(Stereo direct,Stereo excitation){
  if(!initialized)return {};
  std::array<float,2> p={direct.l,direct.r},e={excitation.l,excitation.r},diffused{},tankInput{};
  const float wetDiffuse=diffusion.next(smooth);
  for(size_t k=0;k<2;++k){
   float y=e[k];
   for(size_t i=0;i<4;++i){
    auto& line=diffusionLines[k][i];
    const float z=line.readInteger(diffusionDelay[k][i]);
    const float g=i%2==0?.62f:-.62f;
    const float out=z-g*y;line.put(y+g*out);line.advance();y=out;
   }
   diffused[k]=e[k]+wetDiffuse*(y-e[k]);
   early[k].put(diffused[k]);
  }
  const float eg=earlyGain.next(smooth);
  float eL=0,eR=0;
  // Sparse stereo pickup before recirculation. Same input history for taps.
  for(size_t i=0;i<4;++i){
   const float a=tap[i].read(early[0]),b=tap[i].read(early[1]);
   const float g=eg*(i==0?.48f:i==1?.34f:i==2?.20f:.12f);
   eL+=g*(i%2==0?a:-b*.6f);eR+=g*(i%2==0?b:-a*.6f);
   tap[i].advance();
  }
  const float d=distanceBlend.next(smooth);
  for(size_t k=0;k<2;++k)tankInput[k]=lerp(diffused[k],distanceDelay.read(early[k]),d);
  distanceDelay.advance();for(auto& l:early)l.advance();
  std::array<float,8> f{};
  const float norm=injection.next(smooth)*root8;
  const int inputL[8]={1,-1,1,-1,-1,1,-1,1};
  const int inputR[8]={1,1,-1,-1,1,1,-1,-1};
  const int pickupL[8]={1,1,1,1,-1,-1,-1,-1};
  const int pickupR[8]={1,-1,-1,1,1,-1,-1,1};
  float lateL=0,lateR=0;
  const float o=orbit.next(smooth);
  const int commonEarly[4]={1,-1,1,-1};
  if(slewFrames){
   --slewFrames;
   if(slewFrames){nebula.next(smooth);cross.next(smooth);}
   else{nebula.value=nebula.target;cross.value=cross.target;}
   for(size_t i=0;i<8;++i){
    for(auto* v:{&lowGain[i],&midGain[i],&highGain[i],&depth[i]}){
     if(slewFrames)v->next(smooth);else v->value=v->target;
    }
   }
  }
  if(bending){
   // Move one read head for live space gestures. Limit speed so the
   // reader never stalls or reverses, even across a large tempo jump.
   bending=false;
   for(auto& d:delay)if(!d.moving){
    const float delta=d.wanted-d.to;
    // Ease toward the new time, with a one-ULP floor at 96 kHz / 1 s.
    const float speed=std::clamp(std::abs(delta)*smooth,.0078125f,.5f);
    d.to+=std::clamp(delta,-speed,speed);
    bending|=d.to!=d.wanted;
   }
  }
  for(size_t i=0;i<8;++i){
   const float offset=depth[i].value*float(oscillator[i].si);
   oscillator[i].next();
   const float r=delay[i].read<true>(lines[i],offset);
   const float gl=lowGain[i].value,gm=midGain[i].value,gh=highGain[i].value;
   low[i]=clean(low[i]+cross.value*(r-low[i]));
   // Frequency-dependent feedback gains: convex one-pole shelves in
   // frequency domain. Each stationary line has gain <= max(gl,gm).
   const float y=gm*r+(gl-gm)*low[i];
   high[i]=clean(high[i]+lpHigh*(y-high[i]));
   const float ratio=gh; // precomputed high/mid gain ratio; convex by bounds
   f[i]=ratio*y+(1-ratio)*high[i];
   const float oldL=pickupL[i]*root8,oldR=pickupR[i]*root8;
   // Same physical early lines are predominantly common for Orbit;
   // the four longer paths retain independently signed stereo pickups.
   const float newL=i<4?1.1f*commonEarly[i]*root8:1.7f*oldL;
   const float newR=i<4?1.1f*commonEarly[i]*root8:1.7f*oldR;
   lateL+=(oldL+o*(newL-oldL))*r;lateR+=(oldR+o*(newR-oldR))*r;
   delay[i].advance();
  }
  if((clock&4095u)==4095u)for(auto& osc:oscillator)osc.normalize();
  scatter(f,sc.next(smooth),ss.next(smooth));
  const float mid=.5f*(tankInput[0]+tankInput[1]),side=.5f*(tankInput[0]-tankInput[1]);
  for(size_t i=0;i<8;++i){
   const float old=inputL[i]*tankInput[0]+inputR[i]*tankInput[1];
   const float next=i<4?.8f*(commonEarly[i]*mid+inputR[i]*side):1.2f*(inputL[i]*mid+inputR[i]*side);
   lines[i].put(f[i]+norm*(old+o*(next-old)));lines[i].advance();
  }
  float amount=spread.next(smooth);
  if(amount<1e-5f&&spread.target==0)amount=spread.value=0;
  lateL=spreadPickup(0,lateL,amount);
  lateR=spreadPickup(1,lateR,amount);
  const float fg=front.next(smooth),lg=lateGain.next(smooth);
  ++clock;
  return {fg*p[0]+eL+lg*lateL,fg*p[1]+eR+lg*lateR};
 }
 Stereo applyWidth(Stereo wet){
  float w=width.next(smooth);
  if(std::abs(w-width.target)<1e-6f)w=width.value=width.target;
  const float mid=.5f*(wet.l+wet.r),side=.5f*w*(wet.l-wet.r);
  return {clean(mid+side),clean(mid-side)};
 }
 Stereo sample(float left,float right){const auto p=condition(left,right);return applyWidth(renderWet(p,p));}
 void process(const float* l,const float* r,float* ol,float* orr,size_t n){for(size_t i=0;i<n;++i){const auto s=sample(l[i],r[i]);ol[i]=s.l;orr[i]=s.r;}}
};
} // namespace
