#include "../cpp/KesshoCore/src/product/fx/CreativeDelay.h"
#include <cassert>
#include <cstdio>
using kessho::product::internal::CreativeDelay;

int main() {
  CreativeDelay fx;
  fx.prepare(48000);
  float param[25]{}, input[128]{}, silence[128]{}, l[5][128]{}, r[5][128]{};
  float *left[5], *right[5];
  for(int bus=0;bus<5;bus++){left[bus]=l[bus];right[bus]=r[bus];}
  auto& v=fx.controls;
  v[0]=v[9]=1;v[1]=.5f;
  param[5]=8000;param[12]=1;param[7]=1;
  for(int k: {16,48}){
    v[k]=k==16?125:250;v[k+1]=375;v[k+2]=v[k+3]=1;
    v[k+8]=125;v[k+9]=1;v[k+10]=1;v[k+12]=1;
  }
  input[0]=.5f;
  for(int n=0;n<150;n++){
    fx.process(true,n?silence:input,silence,left,right,128,param);
    for(int j=0;j<128;j++){
      int i=n*128+j;
      assert(l[0][j]==((i==6000||i==12000)?.25f:0.f));
      assert(l[1][j]==l[0][j]);assert(r[0][j]==0);
    }
  }
  param[2]=.75f;param[4]=1;
  float peaks[3]{};
  for(int n=0;n<150;n++){
    fx.process(false,n?silence:input,silence,left,right,128,param);
    for(int j=0;j<128;j++){
      int k=(n*128+j)/6000;
      if(k>0)peaks[k-1]=std::max(peaks[k-1],l[0][j]);
      else assert(l[0][j]==0);
      assert(r[0][j]==0);
    }
  }
  assert(peaks[0]>peaks[1] && peaks[1]>peaks[2] && peaks[2]>0);
  fx.reset(false);v[24]=80;v[25]=-2;v[29]=1;v[4]=1.7f;v[5]=1;v[7]=1;
  float energy=0;
  for(int n=0;n<300;n++){
    for(int i=0;i<128;i++)input[i]=.2f*std::sin(.03f*(n*128+i));
    fx.process(false,input,silence,left,right,128,param);
    for(float x:l[0]){assert(std::isfinite(x));energy+=x*x;}
  }
  assert(energy>1);std::puts("Creative delay DSP passed");
}
