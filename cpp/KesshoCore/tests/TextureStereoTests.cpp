#include "../src/modules/KesshoModule.h"
#include "../src/modules/KesshoTextureStereo.h"
#include "kessho_dynamics_drift.h"
#include <cassert>
#include <cmath>
#include <cstdio>
#include <memory>
#include <vector>
#include <chrono>
#include <cstring>
using namespace kessho::core;
static std::pair<float,float> signal(unsigned i,unsigned sr){
  float t=float(i)/sr;
  return {.32f*std::sin(6.2831853f*231.f*t)+.07f*std::sin(6.2831853f*3139.f*t),
          .21f*std::sin(6.2831853f*173.f*t)-.08f*std::sin(6.2831853f*4979.f*t)};
}
static KesshoTextureControls configuration(unsigned mode){
  KesshoTextureControls c{};c.mode=mode;c.drift_mix=.77f;c.lpg=.44f;c.depth=.58f;c.rate=.58f;c.damp=.43f;c.width=.8f;
  c.erosion_mix=.67f;c.wear=.76f;c.wow=.45f;c.flutter=.62f;c.saturation=.2f;c.generation=.48f;c.alias=.7f;c.slow_drift=.35f;
  c.noise=.0f;c.failure=.65f;c.tone=.3f;return c;
}
static void difference(unsigned mode,unsigned sr) {
  TextureStereo p,q,a;
  p.prepare(sr);q.prepare(sr);a.prepare(sr);
  auto c=configuration(mode);
  p.configure(c);q.configure(c);
  c.depth=0;c.lpg=0;c.erosion_mix=0;c.drift_mix=1;c.age=0;c.hp=0;c.lp=1;
  a.configure(c);double energy=0,stereo=0,affected=0;
  for(unsigned i=0;i<sr*2;++i){
    auto [l,r]=signal(i,sr);float pl,pr,ql,qr,al,ar;p.process(l,r,pl,pr);q.process(l,-r,ql,qr);a.process(l,r,al,ar);
    assert(std::isfinite(pl)&&std::isfinite(pr)&&std::abs(pl)<2.f&&std::abs(pr)<2.f);
    assert(al==l && ar==r); // zero motion, no coloration, exact identity
    energy+=pl*pl+pr*pr;stereo+=std::abs(pl-pr);affected+=std::abs(pl-l)+std::abs(pr-r);
    assert(pl==ql); // linked envelope uses absolute amplitude; no cross-channel fold, independent left
    assert(std::abs(pr+qr)<1e-6f || mode>=18); // digital independent dither is deliberate
  }
  assert(energy>1.0&&stereo>10.0&&affected>1.0);
}
static void sideAndReset(unsigned sr){
  auto c=configuration(8);c.noise=0;c.failure=0;
  TextureStereo p;p.prepare(sr);p.configure(c); double energy=0;
  for(unsigned i=0;i<sr;++i){auto [l,r]=signal(i,sr);float a,b;p.process(l,-l,a,b);energy+=a*a+b*b;}
  assert(energy>1.0); // antiphase source no longer cancels
  p.reset();
  for(unsigned i=0;i<sr/5;++i){float a,b;p.process(0,0,a,b);assert(a==0&&b==0);}
  for(unsigned i=0;i<sr/5;++i){float a,b;p.process(i==0?.5f:0.f,0,a,b);assert(b==0);}
}
static void partition(unsigned sr,unsigned mode){
  auto a=createDynamicsDriftModule(false),b=createDynamicsDriftModule(false);
  assert(a->prepare(sr,128)&&b->prepare(sr,128));auto c=configuration(mode);
  assert(a->setTextureControls(c)&&b->setTextureControls(c));assert(a->paramCount()==99&&b->paramCount()==99);
  std::vector<float> in(sr*2),x(sr*2),y(sr*2);
  for(unsigned i=0;i<sr;++i){auto [l,r]=signal(i,sr);in[i*2]=l;in[i*2+1]=r;}
  a->processInterleaved(in.data(),x.data(),sr);
  for(unsigned at=0,n=1;at<sr;n=n%137+1){unsigned run=std::min(n,sr-at);b->processInterleaved(in.data()+2*at,y.data()+2*at,run);at+=run;}
  assert(x==y); // sample clock and randomness independent of host partition
  a->setTextureControls(configuration(mode==3?4:3)); // safe one renderer handoff, bounded
  a->processInterleaved(in.data(),x.data(),sr);
  for(float z:x)assert(std::isfinite(z)&&std::abs(z)<2);
}
int main(){
  assert(validatedTextureMode(21)==0&&validatedTextureMode(UINT32_MAX)==0);
  for(unsigned m=0;m<=20;++m){assert(textureProfile(m)<=2&&textureMedium(m)<=5);}
  unsigned matrix=0;
  for(unsigned sr:{44100,48000,96000}){
    for(unsigned m=3;m<=20;++m){difference(m,sr);++matrix;}
    for(unsigned m:{3u,9u,18u,20u})partition(sr,m);
    sideAndReset(sr);
  }
  std::printf("Stereo mode/rate matrix %u, partition cases 12; identity, side-only, reset, stereo and finite PASS\n",matrix);
}
