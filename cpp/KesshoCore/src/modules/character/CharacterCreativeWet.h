#pragma once
#include "CharacterTank.h"
#include <memory>

namespace kessho::reverb_character {
// One bounded wet history and overlapping causal heads. Only completed
// samples are read; this is a literal backwards accent, not inverse Bloom.
class ReverseAccent {
 struct Head {size_t read=0;uint32_t age=0,length=0;bool active=false;};
 // A head starts only after its whole window has been written. Logical
 // resets invalidate all heads so we never clear 32 seconds of unused audio.
 std::unique_ptr<float[]> stereo;
 std::array<Head,4> heads{};
 size_t cap=0,writer=0,valid=0;
 uint32_t length=0,next=0;
 uint64_t clock=0,lastSignal=0;
 bool seen=false,on=false;
 float fs=0,smooth=0;
 Slew mix;
 void resetLogical(){writer=valid=next=0;clock=lastSignal=0;seen=on=false;heads={};}
 static float envelope(uint32_t age,uint32_t len){
  // Raised smoothstep taper. Two half-overlapped windows are bounded.
  const float p=float(age)/float(std::max(1u,len-1)),u=std::min(1.f,2.f*std::min(p,1.f-p));
  return u*u*(3.f-2.f*u);
 }
public:
 bool prepare(float sr){
  fs=sr;
  const auto capacity=size_t(std::ceil(sr*32.f))+8;
  if(cap!=capacity){stereo.reset(new float[capacity*2]);cap=capacity;}
  smooth=1-std::exp(-1.f/(sr*.025f));mix.init(0);length=uint32_t(sr*2);resetLogical();return true;}
 void set(float amount,float seconds){
  bool active=false;for(const auto& h:heads)active|=h.active;
  if(amount==0&&!active){mix.init(0);resetLogical();}else mix.set(amount);
  length=std::max(2u,std::min(uint32_t(std::lround(seconds*fs)),uint32_t((cap-4)/2)));}
 Stereo sample(Stereo in){
  if(mix.target==0&&mix.value==0&&!on)return in;
  if(!on){resetLogical();on=true;}
  float gain=mix.next(smooth);if(std::fabs(mix.target-gain)<1e-4f){mix.init(mix.target);gain=mix.target;}
  if(gain<1e-5f&&mix.target==0){mix.init(0);resetLogical();return in;}
  ++clock;
  stereo[2*writer]=clean(in.l);stereo[2*writer+1]=clean(in.r);
  if(stereo[2*writer]!=0||stereo[2*writer+1]!=0){seen=true;lastSignal=clock;}
  valid=std::min(valid+1,cap);
  if(next>0)--next;
  // Do not repeatedly launch a reverse reader over a long retired tail.
  if(mix.target>0&&next==0&&valid>=length&&seen&&clock-lastSignal<length){
    for(auto& h:heads)if(!h.active){h={writer,0,length,true};next=std::max(1u,length/2);break;}
  }
  float l=0,r=0,w=0;
  for(auto& h:heads)if(h.active){
   const float e=envelope(h.age,h.length);l+=e*stereo[2*h.read];r+=e*stereo[2*h.read+1];w+=e;
   if(++h.age>=h.length)h.active=false;else h.read=h.read==0?cap-1:h.read-1;
  }
  if(++writer==cap)writer=0;
  const float g=gain/std::max(1.f,w);
  return {clean(in.l+g*l),clean(in.r+g*r)};
 }
 bool pending()const{
  if(!on)return false;
  for(const auto& h:heads)if(h.active)return true;
  return mix.target>0&&seen&&clock-lastSignal<length;
 }
 size_t bytes()const{return 2*cap*sizeof(float);}
};

// Two complementary grains in a short stereo wet-history reader. Its
// local feedback is intentionally bounded; no second reverb tank and no
// unbounded reinjection into the long FDN. Read slope is exactly pitch ratio.
class ShimmerAccent {
 struct Head {float delay=0,ratio=1;uint32_t age=0;bool active=false;};
 std::vector<float> history;
 std::array<float,1025> hann{};
 std::array<Head,2> heads{};
 size_t cap=0,writer=0,valid=0,nonzero=0;
 uint32_t window=0,next=0;
 float fs=0,smooth=0;
 bool on=false;
 Slew amount,ratio,feedback;
 float read(size_t k,float d)const{
  if(d<1.f)return 0.f;
  const auto i=size_t(d);const float f=d-float(i);
  if(i>valid)return 0.f;
  // All alignment candidates are within one turn of the write cursor.
  const size_t index=writer>=i?writer-i:writer+cap-i;
  const float a=history[2*index+k];
  if(f==0.f)return a;
  const float b=i<valid?history[2*(index?index-1:cap-1)+k]:0.f;
  return a+(b-a)*f;
 }
 float weight(float p)const{const float i=p*1024.f;const int a=std::min(1023,int(i));return hann[a]+(hann[a+1]-hann[a])*(i-a);}
 void resetLogical(){writer=valid=nonzero=next=0;heads={};on=false;}
 // Bounded waveform similarity to choose grain starts. This eliminates
 // the severe frequency displacement of a fixed periodic zero-phase read
 // reset on a sustained signal. Actual readers always advance at the
 // authored pitch ratio. Alignment reads only already-written history.
 float align(float reference,float nominal,float search)const{
  constexpr int N=32;
  const float stride=std::max(1.f,std::round(fs*.00025f));
  const float span=(N-1)*stride;
  if(reference+span>float(valid)||nominal+search+span>float(valid))return nominal;
  std::array<float,N> l{},r{};double energy=0;
  for(int k=0;k<N;++k){l[k]=read(0,reference+k*stride);r[k]=read(1,reference+k*stride);energy+=double(l[k])*l[k]+double(r[k])*r[k];}
  if(energy<1e-12)return nominal;
  const auto score=[&](float d){
    double dot=0,other=0;
    for(int k=0;k<N;++k){const float a=read(0,d+k*stride),b=read(1,d+k*stride);dot+=l[k]*a+r[k]*b;other+=double(a)*a+double(b)*b;}
    return other>1e-12?float(dot/std::sqrt(energy*other))-.0015f*std::fabs(d-nominal)/search:-2.f;
  };
  const float coarse=std::max(2.f,std::round(fs*.00033f)),lo=nominal-search,hi=nominal+search;
  float best=nominal,bestScore=score(nominal);
  for(float d=lo;d<=hi;d+=coarse){const float q=score(d);if(q>bestScore){best=d;bestScore=q;}}
  const float start=std::max(lo,best-coarse),end=std::min(hi,best+coarse);
  for(float d=start;d<=end;d+=1.f){const float q=score(d);if(q>bestScore){best=d;bestScore=q;}}
  return best;
 }
 void launch(float r){
  Head* free=nullptr;const Head* reference=nullptr;
  for(auto& h:heads){if(!h.active)free=&h;else reference=&h;}
  if(!free)return;
  const float search=std::max(2.f,std::round(fs*.010f));
  const float minimum=3.f+float(window)*std::max(0.f,r-1.f);
  const float nominal=minimum+search;
  if(valid<size_t(nominal+search+2))return;
  const float d=reference?align(reference->delay,nominal,search):nominal;
  *free={d,r,0,true};next=std::max(1u,window/2);
 }
public:
 bool prepare(float sr){fs=sr;window=uint32_t(std::round(sr*.046f));cap=size_t(std::ceil(sr*.20f))+8;history.assign(cap*2,0.f);smooth=1-std::exp(-1.f/(sr*.025f));
  for(size_t i=0;i<hann.size();++i)hann[i]=float(.5-.5*std::cos(2*pi*double(i)/1024.));
  amount.init(0);ratio.init(2);feedback.init(0);resetLogical();return true;}
 void set(float mix,float pitch,float fb){if(!on&&amount.value==0){ratio.init(std::exp2(pitch/12.f));feedback.init(fb);}else{ratio.set(std::exp2(pitch/12.f));feedback.set(fb);}amount.set(mix);}
 Stereo sample(Stereo in){
  if(amount.target==0&&amount.value==0&&!on)return in;
  if(!on){resetLogical();on=true;}
  const float a=amount.next(smooth),pRatio=ratio.next(smooth),fb=.28f*feedback.next(smooth)*a;
  if(a<1e-5f&&amount.target==0){amount.init(0);resetLogical();return in;}
  if(next>0)--next;
  if(next==0&&amount.target>0&&nonzero)launch(pRatio);
  float l=0,r=0,w=0;
  for(auto& h:heads)if(h.active){
   const float gain=weight(float(h.age)/float(window));l+=gain*read(0,h.delay);r+=gain*read(1,h.delay);w+=gain;
   // A changing pitch is admitted only by a new head; the outgoing head
   // has its own causal slope and never crosses into unwritten memory.
   h.delay+=1.f-h.ratio;if(++h.age>=window)h.active=false;
  }
  l/=std::max(1.f,w);r/=std::max(1.f,w);
  const float values[2]={clean(in.l+fb*l),clean(in.r+fb*r)};
  for(size_t k=0;k<2;++k){auto& old=history[2*writer+k];if(valid==cap&&old!=0)--nonzero;if(values[k]!=0)++nonzero;old=values[k];}
  if(++writer==cap)writer=0;valid=std::min(valid+1,cap);
  return {clean(in.l+.38f*a*l),clean(in.r+.38f*a*r)};
 }
 bool pending()const{return on&&nonzero!=0;}
 size_t bytes()const{return history.size()*sizeof(float);}
};

inline bool validCreativeWet(float reverseAmount,float reverseSeconds,float shimmerAmount,float shimmerPitch,float shimmerFeedback){
 return in(reverseAmount,{0,1})&&in(reverseSeconds,{.5f,16})&&in(shimmerAmount,{0,1})&&in(shimmerPitch,{-24,24})&&in(shimmerFeedback,{0,1});
}
}
