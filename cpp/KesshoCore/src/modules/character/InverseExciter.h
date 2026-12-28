// Private original stereo adaptation of the owner's supplied stripe.h study.
// Distributed allpass entrance, not literal sound reversal. No vendor DSP.
#pragma once
#include "CharacterTank.h"
namespace kessho::reverb_character {
struct InverseMap {float g,scale,feedback,trim;};
inline InverseMap inverseMap(float bloom,float size,float trail){
 constexpr float b[4]={-100,-80,-50,-10};
 constexpr InverseMap a[4]={{.470f,1.006f,.13f,.421f},{.535f,1.008f,.13f,.422f},{.635f,1.010f,.14f,.425f},{.796f,1.005f,.13f,.430f}};
 const int k=bloom<=-80?0:bloom<=-50?1:2;
 const float f=std::clamp((bloom-b[k])/(b[k+1]-b[k]),0.f,1.f);
 InverseMap m{lerp(a[k].g,a[k+1].g,f),lerp(a[k].scale,a[k+1].scale,f),lerp(a[k].feedback,a[k+1].feedback,f),lerp(a[k].trim,a[k+1].trim,f)};
 const float sizeAt80=size>=60&&size<=92?lerp(.815f,1.008f,(size-60)/32):1.008f+(size-92.f)*(.193f/32.f);
 const float trailAt80=trail>=18&&trail<=40?lerp(.13f,.27f,(trail-18)/22):.13f+(trail-18.f)*(.14f/22.f);
 m.scale=std::clamp(sizeAt80+(m.scale-1.008f),.43f,1.07f);
 m.feedback=std::clamp(trailAt80+(m.feedback-.13f),.02f,.36f);
 return m;
}
class InverseExciter {
 static constexpr size_t N=20;
 static constexpr int stereoLengths[N]={1397,3040,1892,2377,3062,1780,2291,2663,1470,3244,2648,2056,1812,2789,3277,2100,2429,1616,2963,2338};
 static constexpr int lengths[N]={1327,3067,1933,2411,2969,1699,2287,2593,1553,3229,2689,2129,1867,2819,3253,2017,2459,1613,3019,2311};
 std::vector<float> history;
 size_t mask=0,w=0,occupied=0;
 uint64_t activeSamples=0,clock=0;
 bool basesReady=false;
 uint32_t quantum=0,position=0,moveLength=0,moveAge=0;
 bool initialized=false,moving=false,monoReference=false;
 float fs=0,ratio=0,smoother=0,fromScale=1,toScale=1,wantedScale=1;
 std::array<float,2> previous{};
 Slew gain,feedback,trim;
 std::array<std::array<float,N>,2> base{},inc{},targetBase{},targetInc{};
 std::array<std::array<double,N>,2> phase{};
 float& row(size_t frame,size_t i,size_t k){return history[(frame&mask)*N*2+i*2+k];}
 float read(float d,size_t i,size_t k){
  const int off=int(d);const float lo=row(w-off,i,k),hi=row(w-off-1,i,k);
  return lo+(hi-lo)*(d-off);
 }
 void beginQuantum(){
  if(!moving&&std::abs(wantedScale-toScale)>1e-6f){fromScale=toScale;toScale=wantedScale;moving=true;moveAge=0;}
  basesReady=false;
 }
 void calculateBases(){
  // Stereo phase uses the internal absolute sample clock, so a dormant
  // quantum requires no trigonometry or forty delay-cursor increments.
  // Reference configuration retains the owner's exact recurrence.
  const double start=double(clock-position)/fs;
  for(size_t k=0;k<2;++k)for(size_t i=0;i<N;++i){
   const double rate=.24+.055*((7*i)%13);
   const int length=monoReference?lengths[i]:stereoLengths[i];
   const float d=length*fromScale*ratio,td=length*toScale*ratio;
   const float depth=15.f*ratio;
   const double p=monoReference?phase[k][i]:i*2.399963+(k?.73:0.)+rate*2*pi*start;
   const double end=p+rate*(2*pi*quantum/fs);
   const double atStart=depth*std::sin(p),atEnd=depth*std::sin(end);
   base[k][i]=d+atStart;
   if(monoReference)phase[k][i]=end;
   inc[k][i]=(d+atEnd-base[k][i])/quantum;
   if(moving){targetBase[k][i]=td+atStart;targetInc[k][i]=(td+atEnd-targetBase[k][i])/quantum;}
  }
  basesReady=true;
 }
public:
 bool prepare(float sr,bool reference=false){
  if(!std::isfinite(sr)||sr<44100||sr>96000)return false;
  fs=sr;ratio=sr/48000;monoReference=reference;smoother=1-std::exp(-1.f/(fs*.020f));
  quantum=uint32_t(std::lround(128*ratio));moveLength=quantum*std::max(1u,uint32_t(std::lround(.080*fs/quantum)));
  size_t cap=4;while(cap<size_t(std::ceil((3277*1.07+15)*ratio))+4)cap*=2;
  history.assign(cap*N*2,0);mask=cap-1;w=position=moveAge=0;occupied=0;activeSamples=clock=0;basesReady=false;initialized=moving=false;previous.fill(0);
  for(size_t k=0;k<2;++k)for(size_t i=0;i<N;++i)phase[k][i]=i*2.399963+(k&&!monoReference?.73:0.);
  return true;
 }
 bool set(float bloom,float size,float trail,bool snap=false){
  if(!fs||!in(bloom,{-100,0})||!in(size,{0,100})||!in(trail,{0,60}))return false;
  const auto q=inverseMap(bloom,size,trail);
  if(snap||!initialized){moving=basesReady=false;moveAge=0;gain.init(q.g);feedback.init(q.feedback);trim.init(q.trim);fromScale=toScale=wantedScale=q.scale;initialized=true;}
  else{gain.set(q.g);feedback.set(q.feedback);trim.set(q.trim);wantedScale=q.scale;}
  return true;
 }
 size_t bytes()const{return history.size()*sizeof(float);}
 bool empty()const{return occupied==0&&previous[0]==0&&previous[1]==0&&!monoReference;}
 uint64_t processedActiveSamples()const{return activeSamples;}
 Stereo sample(float left,float right){
  if(!initialized)return {};
  if(position==0)beginQuantum();
  const float g=gain.next(smoother),fb=feedback.next(smoother),tr=trim.next(smoother);
  const float values[2]={left,right};Stereo out;float wet[2]{};
  const bool active=monoReference||!empty()||left!=0||right!=0;
  const float mix=moving?float(moveAge)/moveLength:0;
  if(active){bool wrote=false;if(!basesReady)calculateBases();++activeSamples;for(size_t k=0;k<2;++k){
   float x=values[k]+fb*previous[k];
   for(size_t i=0;i<N;++i){
    const float d=monoReference?base[k][i]:base[k][i]+inc[k][i]*position;if(monoReference)base[k][i]+=inc[k][i];
    float z=read(d,i,k);
    if(moving){const float td=monoReference?targetBase[k][i]:targetBase[k][i]+targetInc[k][i]*position;if(monoReference)targetBase[k][i]+=targetInc[k][i];z+=mix*(read(td,i,k)-z);}
    const float a=i%2==0?g:-g,y=z-a*x;
    // Keep exact normal-valued impulse math; flush only microscopic subaudible residue.
    auto& dst=row(w,i,k);
    const float next=monoReference?x+a*y:clean(x+a*y);
    wrote|=next!=0;
    dst=next;x=y;
   }
   previous[k]=monoReference?x:clean(x);wet[k]=monoReference?x*tr:clean(x*tr);
  }
   occupied=wrote?mask+1:occupied-(occupied!=0);
  }
  out={wet[0],wet[1]};w=(w+1)&mask;
  if(++position==quantum)position=0;
  ++clock;
  if(moving&&++moveAge>=moveLength){fromScale=toScale;moving=false;moveAge=0;}
  return out;
 }
 void process(const float* l,const float* r,float* ol,float* orr,size_t n){for(size_t i=0;i<n;++i){const auto s=sample(l[i],r[i]);ol[i]=s.l;orr[i]=s.r;}}
};
} // namespace
