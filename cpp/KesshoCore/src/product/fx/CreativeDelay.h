#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <vector>

// The web preview writes one complete control frame between render quanta.
// No allocation, resizing or engine replacement when changing patches.
namespace kessho::product::internal {
struct CreativeDelay {
  // Header: active, morph, crossfeed, modulation phase, medium, drive, age,
  // wow, flutter. Two 32-float banks follow at 16 and 48.
  std::array<float, 80> controls{};
  struct Ring {
    std::vector<float> data;
    int write = 0, filled = 0;
    void prepare(int size) { data.resize(size); }
    void reset() { write = filled = 0; }
    void push(float x) {
      data[write] = std::clamp(x, -3.f, 3.f);
      if (++write == static_cast<int>(data.size())) write = 0;
      if (filled < static_cast<int>(data.size())) ++filled;
    }
    float read(float delay) const {
      delay = std::max(1.f, delay);
      const int i = static_cast<int>(delay);
      if (i > filled) return 0.f;
      int p = write - i;
      const int length = static_cast<int>(data.size());
      if (p < 0) p += length;
      const float a = data[p], b = i == filled ? 0.f : data[p ? p-1 : length-1];
      return a + (b-a)*(delay-i);
    }
  };
  struct Reader {
    float phase = 0;
    float get(const Ring& ring, float delay, float speed, float window) {
      if (speed == 1.f) return ring.read(delay);
      // Complementary triangular windows hide the discontinuity at wrap.
      phase += (1.f-speed)/window;
      if (phase >= 1.f) phase -= 1.f;
      if (phase < 0.f) phase += 1.f;
      const float second = phase < .5f ? phase+.5f : phase-.5f;
      const float weight = 1.f - std::abs(phase*2.f-1.f);
      const float start = std::max(1.f, delay-window*.5f);
      return weight*ring.read(start+phase*window)+(1.f-weight)*ring.read(start+second*window);
    }
  };
  Ring lines[2], alternate[2], tape;
  Reader readers[2][6]{};
  float sr=48000, mix[2]{}, modPhase=0, wowPhase=0, flutterPhase=0, envelope=0;
  float low[2]{}, secondLow[2]{}, crossLow[2]{}, colour=0;
  bool primed[2]{};
  void prepare(float rate) {
    sr=rate;
    const int size=static_cast<int>(rate*5.25f)+4;
    for (auto& ring : lines) ring.prepare(size);
    for (auto& ring : alternate) ring.prepare(size);
    tape.prepare(size);
  }
  void reset(bool stereo) {
    primed[stereo?0:1]=false;
    if (stereo) {
      for (int c=0;c<2;++c) {
        lines[c].reset(); alternate[c].reset();
        low[c]=secondLow[c]=crossLow[c]=0;
      }
      envelope=modPhase=0;
    } else {
      tape.reset(); colour=wowPhase=flutterPhase=0;
    }
    for (auto& bank:readers) for(int i=stereo?0:2;i<(stereo?2:6);++i) bank[i].phase=0;
  }
  bool active(bool stereo) const { return controls[stereo?0:9] == 1.f; }
  static float wrap(float x){return x>=6.283185307f?x-6.283185307f:x;}
  void process(bool stereo,const float* inL,const float* inR,float** left,float** right,
               int frames,const float* params) {
    const float* p=controls.data();
    const int engine=stereo?0:1;
    const float window=sr*.045f, slew=1.f-std::exp(-1.f/(sr*.009f));
    const float fb=std::clamp(params[stereo?3:2],0.f,.85f);
    const float tapeAmount=std::min(p[4],1.f), drum=std::max(0.f,p[4]-1.f);
    const float drive=(tapeAmount+.6f*drum)*p[5]*3.f;
    const float hz=stereo?params[5]:(400.f+11500.f*params[4])*std::exp(-p[6]*(tapeAmount+.3f*drum)*1.6f);
    const float pole=1.f-std::exp(-6.283185307f*hz/sr);
    const float crossPole=stereo?1.f-std::exp(-6.283185307f*params[14]/sr):0.f;
    const float timeScale=sr/1000.f;
    float& t=mix[engine];
    if(!primed[engine]) {t=p[1];primed[engine]=true;}
    for(int i=0;i<frames;++i) {
      t+=slew*(p[1]-t);
      if(std::abs(t-p[1])<.00001f)t=p[1];
      float l=0,r=0;
      if(stereo) {
        float regen[2]{},odd[2]{},audible[2]{};
        const float depth=params[9]*timeScale;
        const float mod[2]={depth*std::sin(modPhase),depth*std::sin(modPhase+p[3])};
        modPhase=wrap(modPhase+6.283185307f*params[8]/sr);
        for(int bank=0;bank<2;++bank) {
          const float w=bank?t:1.f-t;
          if(w<=0)continue;
          const float* q=p+16+32*bank;
          for(int c=0;c<2;++c){
            const float delay=std::clamp(q[c]*timeScale+mod[c],1.f,5.1f*sr);
            const float raw=lines[c].read(delay);
            const float pitched=readers[bank][c].get(lines[c],delay,q[2+c],window);
            const float shifted=raw+(pitched-raw)*q[5+c];
            const bool alt=q[4]==2.f;
            const float even=alt?alternate[c].read(delay):0.f;
            audible[c]+=w*(shifted+even);
            regen[c]+=w*(alt?even:(q[4]==1.f?shifted:raw));
            odd[c]+=w*(alt?raw:0.f);
          }
        }
        const float feed[2]={inL[i],inR[i]};
        for(int c=0;c<2;++c){
          const float cross=regen[c]+p[2]*(regen[1-c]-regen[c]);
          low[c]+=pole*(cross-low[c]);
          secondLow[c]+=pole*(odd[c]+p[2]*(odd[1-c]-odd[c])-secondLow[c]);
          lines[c].push(feed[c]+fb*low[c]);
          alternate[c].push(fb*secondLow[c]);
        }
        const float peak=std::max(std::abs(inL[i]),std::abs(inR[i]));
        envelope=std::max(peak,envelope*(1.f-7.f/sr));
        const float gain=1.f/(1.f+params[11]*8.f*envelope);
        const float mid=.5f*(audible[0]+audible[1]),side=.5f*params[12]*(audible[0]-audible[1]);
        l=(mid+side)*gain;r=(mid-side)*gain;
      } else {
        const float motion=timeScale*tapeAmount*(p[7]*(2.2f+.6f*drum)*std::sin(wowPhase)+.19f*p[8]*std::sin(flutterPhase));
        wowPhase=wrap(wowPhase+(4.5f+6.f*drum)/sr);flutterPhase=wrap(flutterPhase+48.f/sr);
        float feedback=0;
        for(int bank=0;bank<2;++bank) {
          const float w=bank?t:1.f-t;
          if(w<=0)continue;
          for(int h=0;h<4;++h) {
            // delay, signed speed, L/R gains, normalized send, pitched fraction
            const float* q=p+16+32*bank+8+6*h;
            if(q[2]+q[3]+q[4]<=0)continue;
            const float delay=std::clamp(q[0]*timeScale+motion,1.f,5.f*sr);
            const float raw=tape.read(delay);
            feedback+=w*q[4]*raw;
            if(q[2]+q[3]<=0)continue;
            const float pitched=readers[bank][2+h].get(tape,delay,q[1],window);
            const float voice=w*(raw+(pitched-raw)*q[5]);
            l+=voice*q[2];r+=voice*q[3];
          }
        }
        const float x=.5f*(inL[i]+inR[i])+fb*feedback;
        const float sat=drive>0?std::tanh(x*(1.f+drive))/(1.f+drive):x;
        colour+=pole*(sat-colour);tape.push(colour);
      }
      l=std::clamp(l,-1.5f,1.5f);r=std::clamp(r,-1.5f,1.5f);
      left[0][i]=l;right[0][i]=r;
      left[1][i]=l*params[7];right[1][i]=r*params[7];
      if(stereo){
        crossLow[0]+=crossPole*(l-crossLow[0]);crossLow[1]+=crossPole*(r-crossLow[1]);
        left[2][i]=crossLow[0]*params[13];right[2][i]=crossLow[1]*params[13];
      }else{left[2][i]=l*params[9];right[2][i]=r*params[9];}
      left[3][i]=l*params[stereo?15:8];right[3][i]=r*params[stereo?15:8];
      left[4][i]=l*params[stereo?16:24];right[4][i]=r*params[stereo?16:24];
    }
  }
};
}
