#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <vector>
#include "KesshoTextureControls.h"

namespace kessho::core {
// One pre-allocated stereo history per serial stage; no mono folding, no
// allocation, coefficient exponentiation or transcendental oscillator work
// inside the sample loop. Each stochastic clock advances in samples, not blocks.
class TextureStereo {
  struct Stereo { float l=0,r=0; };
  struct History {
    std::vector<Stereo> data;
    size_t mask=0,w=0,filled=0;
    void prepare(size_t n) {size_t size=1;while(size<n)size<<=1;data.assign(size,{});mask=size-1;reset();}
    void reset(){w=filled=0;}
    void push(Stereo x){data[w]=x;w=(w+1)&mask;filled=std::min(filled+1,data.size());}
    float read(float delay,bool right) const {
      float d=std::clamp(delay,0.f,float(data.size()-2));
      auto k=static_cast<size_t>(d); const float frac=d-float(k);
      const auto sample=[&](size_t back){if(back>=filled)return 0.f;const auto& s=data[(w-1-back)&mask];return right?s.r:s.l;};
      return sample(k)+(sample(k+1)-sample(k))*frac;
    }
  };
  struct Rand {
    uint32_t s=0x9e3779b9u;
    float next(){s^=s<<13;s^=s>>17;s^=s<<5;return static_cast<float>(s>>8)*(1.f/16777216.f);}
    float signedValue(){return 2.f*next()-1.f;}
  };
  struct Motion {
    Rand rng; unsigned countdown=0; float target=0,value=0;
    float step(float hz, float coeff, float sr) {
      if(countdown==0){target=rng.signedValue();countdown=std::max(1u,static_cast<unsigned>(sr/hz*(.55f+.9f*rng.next())));}
      --countdown;value+=(target-value)*coeff;return value;
    }
  };
  static float lerp(float a,float b,float m){return a+(b-a)*m;}
  static float smooth(float x){return x*x*(3.f-2.f*x);}
  static float triangle(float p){const float x=1.f-std::abs(2.f*p-1.f);return 2.f*smooth(x)-1.f;}
  static float soft(float x,float gain){const float y=x*gain;return y/(1.f+std::abs(y));}
  float coefficient(float hz) const {return 1.f-std::exp(-6.28318530718f*hz/sr_);}
  float timeCoeff(float sec) const {return 1.f-std::exp(-1.f/(sr_*sec));}
  static float denormal(float v){return std::abs(v)<1e-20f?0.f:v;}
  float tick(Stereo& z, bool r,float x,float coeff){float& v=r?z.r:z.l;v=denormal(v+(x-v)*coeff);return v;}
  void advancePhase(float& p,float step){p+=step;if(p>=1.f)p-=1.f;}
  void updateParameters() {
    const auto profile=textureProfile(c_.mode), medium=textureMedium(c_.mode);
    // Mean rate is musically useful across the entire knob, with true depth 0.
    drift_hz_=.08f*std::pow(25.f,textureUnit(c_.rate));
    drift_lag_=timeCoeff(.025f+.29f*textureUnit(c_.damp));
    const float profile_span[3]{3.5f,5.5f,9.f};
    drift_span_=textureUnit(c_.depth)*profile_span[profile]*sr_*.001f;
    drift_width_=textureUnit(c_.width);
    lpg_closed_=coefficient((profile==0?2800.f:profile==1?520.f:350.f)*(.25f+.75f*textureUnit(c_.bias)));
    lpg_open_=coefficient(std::min(sr_*.43f,18000.f-10000.f*textureUnit(c_.damp)));
    const float speed=.6f+1.4f*textureUnit(c_.speed);
    wow_step_=.42f*speed/sr_;flutter_step_=7.2f*speed/sr_;
    wow_span_=textureUnit(c_.wow)*5.f*sr_*.001f;
    flutter_span_=textureUnit(c_.flutter)*.65f*sr_*.001f;
    slow_span_=textureUnit(c_.slow_drift)*1.5f*sr_*.001f;
    const float media_cut[6]{19000.f,12500.f,8400.f,4700.f,6800.f,15000.f};
    const float media_hp[6]{25.f,55.f,95.f,125.f,155.f,25.f};
    wear_=textureUnit(c_.wear);
    const float media_weight=wear_*textureUnit(c_.profile);
    const float cutoff=std::min(sr_*.44f,lerp(19000.f,media_cut[medium],media_weight)*
        (1.f-.52f*wear_-.25f*textureUnit(c_.generation))*(.50f+textureUnit(c_.tone)));
    media_lp_=coefficient(std::max(550.f,cutoff));
    media_hp_=coefficient(lerp(20.f,media_hp[medium],media_weight));
    media_blend_=std::max(wear_,std::max(textureUnit(c_.generation),std::abs(textureUnit(c_.tone)-.5f)*2.f));
    media_drive_=1.f+textureUnit(c_.saturation)*3.f;
    failure_=textureUnit(c_.failure)*(.20f+.80f*textureUnit(c_.corrosion));
    noise_=textureUnit(c_.noise)*(.0005f+.008f*wear_);
    digital_=medium==5;
    const float damage=textureUnit(c_.alias);
    digital_rate_=1.f/(1.f+damage*7.f+textureUnit(c_.generation)*2.f);
    digital_steps_=std::pow(2.f,16.f-8.f*damage);
    hp_shared_=coefficient(20.f*std::pow(18.f,textureUnit(c_.hp)));
    lp_shared_=coefficient(std::min(sr_*.44f,900.f*std::pow(22.f,textureUnit(c_.lp))));
    param_smooth_=timeCoeff(.015f);
  }
  KesshoTextureControls c_{};
  float sr_=48000;
  History drift_,erosion_;
  Motion common_,left_,right_,slow_;
  Rand events_,noise_rng_,dither_rng_;
  Stereo lpg_,media_lp_z_,media_hp_z_,shared_hp_z_,shared_lp_z_,held_;
  float env_=0,wow_phase_=0,flutter_phase_=0,hold_phase_=1;
  float drift_hz_=.5f,drift_lag_=0,drift_span_=0,drift_width_=.5f;
  float lpg_closed_=0,lpg_open_=0,env_attack_=0,env_release_=0;
  float wow_step_=0,flutter_step_=0,wow_span_=0,flutter_span_=0,slow_span_=0;
  float wear_=0,media_lp_=0,media_hp_=0,media_blend_=0,media_drive_=1,failure_=0,noise_=0;
  float digital_rate_=1,digital_steps_=65536,hp_shared_=0,lp_shared_=1,param_smooth_=0;
  float drift_mix_=0,erosion_mix_=0,smooth_depth_=0,smooth_wow_=0,smooth_flutter_=0,smooth_slow_=0;
  float failure_env_=0,noise_gate_=0,fade_coeff_=0;
  unsigned failure_left_=0,after_failure_=0;
  bool digital_=false,initialized_=false;
public:
  void prepare(float sr){sr_=std::isfinite(sr)?std::clamp(sr,8000.f,192000.f):48000.f;const auto n=static_cast<size_t>(std::ceil(sr_*.075f))+3;drift_.prepare(n);erosion_.prepare(n);
    env_attack_=timeCoeff(.004f);env_release_=timeCoeff(.12f);fade_coeff_=timeCoeff(.006f);updateParameters();reset();}
  void reset(){drift_.reset();erosion_.reset();common_={{0x60663b51u}};left_={{0x7f4a7c15u}};right_={{0x84b9b445u}};slow_={{0x5c8cb93fu}};
    events_={0x4abc75bdu};noise_rng_={0x21752ba7u};dither_rng_={0x15312fbbu};lpg_=media_lp_z_=media_hp_z_=shared_hp_z_=shared_lp_z_=held_={};
    env_=wow_phase_=flutter_phase_=failure_env_=noise_gate_=0;hold_phase_=1;failure_left_=after_failure_=0;initialized_=false;}
  void configure(const KesshoTextureControls& c){c_=c;c_.mode=validatedTextureMode(c_.mode);updateParameters();}
  void process(float in_l,float in_r,float& out_l,float& out_r) {
    if(!initialized_){drift_mix_=textureUnit(c_.drift_mix);erosion_mix_=textureUnit(c_.erosion_mix);smooth_depth_=drift_span_;smooth_wow_=wow_span_;smooth_flutter_=flutter_span_;smooth_slow_=slow_span_;initialized_=true;}
    drift_mix_=denormal(lerp(drift_mix_,textureUnit(c_.drift_mix),param_smooth_));erosion_mix_=denormal(lerp(erosion_mix_,textureUnit(c_.erosion_mix),param_smooth_));
    smooth_depth_=denormal(lerp(smooth_depth_,drift_span_,param_smooth_));smooth_wow_=denormal(lerp(smooth_wow_,wow_span_,param_smooth_));smooth_flutter_=denormal(lerp(smooth_flutter_,flutter_span_,param_smooth_));smooth_slow_=denormal(lerp(smooth_slow_,slow_span_,param_smooth_));
    Stereo x{in_l,in_r};drift_.push(x);
    const float amplitude=std::max(std::abs(in_l),std::abs(in_r));env_=denormal(lerp(env_,amplitude,amplitude>env_?env_attack_:env_release_));
    const float common=common_.step(drift_hz_,drift_lag_,sr_);
    const float dl=lerp(common,left_.step(drift_hz_,drift_lag_,sr_),drift_width_);
    const float dr=lerp(common,right_.step(drift_hz_,drift_lag_,sr_),drift_width_);
    const float center=smooth_depth_*(1.f+.3f*textureUnit(c_.anti_comb));
    const float lpg=textureUnit(c_.lpg), follow=textureUnit(c_.env_follow);
    const float filter=lerp(lpg_closed_,lpg_open_,textureUnit((.5f+4.f*env_)*( .3f+.7f*follow)));
    const float resonance=textureUnit(c_.resonance),age=textureUnit(c_.age);
    for(int channel=0;channel<2;++channel){
      const bool r=channel==1;float& val=r?x.r:x.l;
      float wet=drift_.read(center+smooth_depth_*(r?dr:dl),r);
      // A linked envelope shapes tone, while histories and output are stereo.
      const float color=tick(lpg_,r,wet,filter);
      wet=lerp(wet,color,lpg);wet+=(wet-color)*(.12f*resonance*lpg);
      wet=lerp(wet,soft(wet,1.f+age*2.f),age*.40f);
      val=lerp(val,wet,drift_mix_);
    }
    erosion_.push(x);
    advancePhase(wow_phase_,wow_step_);advancePhase(flutter_phase_,flutter_step_);
    const float swing=smooth_wow_*triangle(wow_phase_)+smooth_flutter_*triangle(flutter_phase_)
        +smooth_slow_*slow_.step(.17f,drift_lag_,sr_);
    const float base=smooth_wow_+smooth_flutter_+smooth_slow_;
    if(after_failure_)--after_failure_;
    if(!after_failure_ && !failure_left_ && failure_>0.f && events_.next()<failure_*.85f/sr_){
      failure_left_=static_cast<unsigned>(sr_*(.012f+.08f*events_.next()));after_failure_=static_cast<unsigned>(sr_*.16f);}
    failure_env_=denormal(lerp(failure_env_,failure_left_?failure_:0.f,fade_coeff_));if(failure_left_)--failure_left_;
    noise_gate_=denormal(lerp(noise_gate_,textureUnit(env_*9.f),env_release_));
    const bool quantize=digital_ && digital_rate_<.999999f;
    bool capture=false;
    if(quantize){hold_phase_+=digital_rate_;capture=hold_phase_>=1.f;if(capture)hold_phase_-=std::floor(hold_phase_);}
    for(int channel=0;channel<2;++channel){
      const bool r=channel==1;float& val=r?x.r:x.l;
      float wet=erosion_.read(base+swing*(r?.86f:1.f),r);
      const float color=tick(media_lp_z_,r,wet,media_lp_)-tick(media_hp_z_,r,wet,media_hp_);
      wet=lerp(wet,color,media_blend_);
      wet=lerp(wet,soft(wet,media_drive_),textureUnit(c_.saturation));
      if(quantize){
        float& h=r?held_.r:held_.l;
        if(capture){const float d=(dither_rng_.next()-dither_rng_.next())*textureUnit(c_.dither);h=std::round(wet*digital_steps_+d)/digital_steps_;}
        wet=h;
      }
      wet*=1.f-.88f*failure_env_;
      if(noise_>0.f)wet+=noise_*noise_gate_*noise_rng_.signedValue();
      val=lerp(val,wet,erosion_mix_);
      // Common pre-routing HP/LP, neutral endpoints exact.
      const float hp=tick(shared_hp_z_,r,val,hp_shared_);
      val=lerp(val,val-hp,textureUnit(c_.hp));
      const float lp=tick(shared_lp_z_,r,val,lp_shared_);
      val=lerp(val,lp,1.f-textureUnit(c_.lp));
    }
    out_l=x.l;out_r=x.r;
  }
};
} // namespace kessho::core
