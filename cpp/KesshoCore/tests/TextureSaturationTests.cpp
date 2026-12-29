#include "KesshoCore/ProductSaturationKernel.h"
#include <cassert>
#include <cstdio>
#include <initializer_list>
#include <cmath>
using namespace kessho::product::saturation;
float rms(uint32_t mode,unsigned quality,float drive,float tone,float bias,unsigned sr,float hz) {
  State s{};Params p{mode,quality,drive,tone,bias};double sum=0;unsigned n=sr;
  for(unsigned i=0;i<n;++i){const float x=.001f*std::sin(6.28318530718f*hz*i/sr);const float y=process(x,p,s,sr);assert(std::isfinite(y));if(i>=n/2)sum+=y*y;}
  return std::sqrt(sum/(n/2));
}
int main(){
 unsigned measured=0,dc=0;
 for(unsigned sr:{44100u,48000u,96000u})for(unsigned m=0;m<5;++m)for(unsigned q=0;q<3;++q){
  const float drive=.6f;
  double low0=rms(m,q,drive,.5f,.5f,sr,200.f),high0=rms(m,q,drive,.5f,.5f,sr,8000.f);
  double low1=rms(m,q,drive,1.f,.5f,sr,200.f),high1=rms(m,q,drive,1.f,.5f,sr,8000.f);
  double low2=rms(m,q,drive,0.f,.5f,sr,200.f),high2=rms(m,q,drive,0.f,.5f,sr,8000.f);
  assert(low0>0&&high0>0&&low1/low0<.99&&high1/high0>1.10);
  assert(low2/low0>1.01&&high2/high0<.90);
  ++measured;
  for(float bias:{0.f,.2f,.8f,1.f}){
    for(float d:{.2f,.75f}){
      State s{};Params p{m,q,d,.8f,bias};
      for(unsigned i=0;i<256;++i)assert(process(0,p,s,sr)==0.f);
      for(unsigned i=0;i<sr/5;++i){float y=process(.25f*std::sin(6.2831853f*231.f*i/sr),p,s,sr);assert(std::isfinite(y));}
      float y=0;for(unsigned i=0;i<sr/2;++i)y=process(0,p,s,sr);
      assert(std::abs(y)<1e-6f);++dc;
    }
  }
  State s{};Params p{m,q,0.f,1.f,1.f};assert(process(.3125f,p,s,sr)==.3125f);
 }
 std::printf("Saturation actual spectral tilt matrix %u, biased silence/drain %u; finite and zero-drive identity PASS\n",measured,dc);
}
