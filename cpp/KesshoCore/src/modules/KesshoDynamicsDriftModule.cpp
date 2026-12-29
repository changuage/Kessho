#include "KesshoModule.h"
#include "KesshoTextureStereo.h"

#include <algorithm>
#include <cstring>
#include <memory>

#include "kessho_dynamics_drift.h"

namespace kessho::core {
namespace {

class DynamicsDriftModule final : public IKesshoModule {
public:
  explicit DynamicsDriftModule(bool master_only) : master_only_(master_only) {}

  ~DynamicsDriftModule() override {
    dynamics_drift_instance_destroy(instance_);
  }

  bool prepare(double sample_rate, int max_block_size) override {
    sample_rate_ = sample_rate;
    max_block_size_ = std::max(1, max_block_size);
    dynamics_drift_instance_destroy(instance_);
    instance_ = nullptr;
    instance_ = dynamics_drift_instance_create_with_role(
        static_cast<float>(sample_rate_), master_only_ ? 1 : 0);
    if (!master_only_) {
      stereo_.prepare(static_cast<float>(sample_rate_));
      fade_samples_=std::max(1,static_cast<int>(sample_rate_*.006));
      rendered_=false; transition_=0; wet_gain_=1;
    }
    return instance_ != nullptr;
  }

  void reset() override {
    if (instance_ != nullptr) {
      dynamics_drift_instance_reset(instance_, static_cast<float>(sample_rate_));
    }
    if(!master_only_){stereo_.reset();active_=requested_;
      if(active_.mode>=3)stereo_.configure(active_);
      rendered_=false;transition_=0;wet_gain_=1;}
  }

  void legacyInterleaved(const float* input_interleaved, float* output_interleaved, int frames) {
    if (instance_ == nullptr || input_interleaved == nullptr || output_interleaved == nullptr || frames <= 0) {
      return;
    }

    int rendered = 0;
    while (rendered < frames) {
      const int block = std::min(
          KESSHO_DYNAMICS_DRIFT_MAX_BLOCK_SIZE,
          std::min(max_block_size_, frames - rendered));
      float* input = dynamics_drift_instance_get_input_ptr(instance_);
      float* output = dynamics_drift_instance_get_output_ptr(instance_);
      const int sample_count = block * 2;
      std::memcpy(input, input_interleaved + rendered * 2, static_cast<size_t>(sample_count) * sizeof(float));
      dynamics_drift_instance_process_block(instance_, block);
      std::memcpy(output_interleaved + rendered * 2, output, static_cast<size_t>(sample_count) * sizeof(float));
      rendered += block;
    }
  }

  void legacyPlanar(
      const float* input_l,
      const float* input_r,
      float* output_l,
      float* output_r,
      int frames) {
    if (
        instance_ == nullptr ||
        input_l == nullptr ||
        input_r == nullptr ||
        output_l == nullptr ||
        output_r == nullptr ||
        frames <= 0) {
      return;
    }

    int rendered = 0;
    while (rendered < frames) {
      const int block = std::min(
          KESSHO_DYNAMICS_DRIFT_MAX_BLOCK_SIZE,
          std::min(max_block_size_, frames - rendered));
      float* input = dynamics_drift_instance_get_input_ptr(instance_);
      float* output = dynamics_drift_instance_get_output_ptr(instance_);
      for (int i = 0; i < block; ++i) {
        input[i * 2] = input_l[rendered + i];
        input[i * 2 + 1] = input_r[rendered + i];
      }
      dynamics_drift_instance_process_block(instance_, block);
      for (int i = 0; i < block; ++i) {
        output_l[rendered + i] = output[i * 2];
        output_r[rendered + i] = output[i * 2 + 1];
      }
      rendered += block;
    }
  }

  void processInterleaved(const float* input, float* output, int frames) override {
    if (!input || !output || frames<=0) return;
    if(active_.mode<3 && transition_==0){legacyInterleaved(input,output,frames);rendered_=true;return;}
    render(frames, [&](int n,bool r){return input[2*n+(r?1:0)];},
        [&](int n,float l,float r){output[2*n]=l;output[2*n+1]=r;});
  }

  void processPlanarStereo(const float* input_l,const float* input_r,
      float* output_l,float* output_r,int frames) override {
    if (!input_l || !input_r || !output_l || !output_r || frames<=0) return;
    if(active_.mode<3 && transition_==0){legacyPlanar(input_l,input_r,output_l,output_r,frames);rendered_=true;return;}
    render(frames,[&](int n,bool r){return r?input_r[n]:input_l[n];},
        [&](int n,float l,float r){output_l[n]=l;output_r[n]=r;});
  }

  bool setTextureControls(const KesshoTextureControls& c) override {
    if (master_only_ || c.mode>kTextureModeMax) return false;
    requested_=c;
    if (!rendered_ || (active_.mode<3 && c.mode<3)) {
      active_=c;
      if(c.mode>=3)stereo_.configure(c);
      if(!rendered_){wet_gain_=1;transition_=0;}
    } else if(active_.mode==c.mode) {
      active_=c;
      if(c.mode>=3)stereo_.configure(c);
      if(transition_<0)transition_=1;  // rapid reversal does not reset a renderer
    } else if(transition_>=0) {
      transition_=-1;
    }
    return true;
  }

  int paramCount() const override {
    return KESSHO_DYNAMICS_DRIFT_PARAM_COUNT;
  }

  float* params() override {
    return instance_ != nullptr ? dynamics_drift_instance_get_params_ptr(instance_) : nullptr;
  }

  void commitParams() override {
    if (instance_ != nullptr) {
      dynamics_drift_instance_commit_params(instance_);
    }
  }

private:
  // Never run two full wet processors concurrently. An unavoidable external
  // renderer or profile change fades to the actual input, installs/resets one
  // processor, then fades back. The normal UI and morph gate prevent a live
  // cross-version transition altogether; this also makes direct API loads safe.
  void changeRenderer() {
    active_=requested_;
    if(active_.mode>=3){stereo_.configure(active_);stereo_.reset();}
    else if(instance_){
      // Reset clears stale delay history. Preserve the just-committed authored
      // parameter block even if the legacy reset reinitializes its storage.
      std::array<float,KESSHO_DYNAMICS_DRIFT_PARAM_COUNT> authored{};
      std::copy_n(dynamics_drift_instance_get_params_ptr(instance_),authored.size(),authored.begin());
      dynamics_drift_instance_reset(instance_,static_cast<float>(sample_rate_));
      std::copy(authored.begin(),authored.end(),dynamics_drift_instance_get_params_ptr(instance_));
      dynamics_drift_instance_commit_params(instance_);
    }
    transition_=1;
  }
  template<class Read,class Write>
  void render(int frames,Read read,Write write) {
    if(!instance_ || frames<=0)return;
    const float step=1.f/static_cast<float>(fade_samples_);
    int offset=0;
    while(offset<frames){
      int block=std::min(KESSHO_DYNAMICS_DRIFT_MAX_BLOCK_SIZE,std::min(max_block_size_,frames-offset));
      if(transition_<0)block=std::min(block,std::max(1,static_cast<int>(std::ceil(wet_gain_*fade_samples_))));
      const bool version2=!master_only_ && active_.mode>=3;
      float* input=dynamics_drift_instance_get_input_ptr(instance_);
      float* output=dynamics_drift_instance_get_output_ptr(instance_);
      if(!version2){
        for(int i=0;i<block;++i){input[2*i]=read(offset+i,false);input[2*i+1]=read(offset+i,true);}
        dynamics_drift_instance_process_block(instance_,block);
      }
      for(int i=0;i<block;++i){
        float l,r,in_l,in_r;
        if(version2){in_l=read(offset+i,false);in_r=read(offset+i,true);stereo_.process(in_l,in_r,l,r);}
        else{in_l=input[2*i];in_r=input[2*i+1];l=output[2*i];r=output[2*i+1];}
        if(transition_!=0){
          wet_gain_=std::clamp(wet_gain_+step*static_cast<float>(transition_),0.f,1.f);
          l=in_l+(l-in_l)*wet_gain_;r=in_r+(r-in_r)*wet_gain_;
          if(transition_>0 && wet_gain_>=1.f)transition_=0;
        }
        write(offset+i,l,r);
      }
      offset+=block;
      if(transition_<0 && wet_gain_<=step*.001f){wet_gain_=0;changeRenderer();}
    }
    rendered_=true;
  }
  KesshoTextureControls active_{},requested_{};
  TextureStereo stereo_;
  int transition_=0,fade_samples_=288;
  float wet_gain_=1.f;
  bool rendered_=false;
  double sample_rate_ = 48000.0;
  int max_block_size_ = KESSHO_DYNAMICS_DRIFT_MAX_BLOCK_SIZE;
  bool master_only_ = false;
  KesshoDynamicsDriftInstance* instance_ = nullptr;
};

} // namespace

std::unique_ptr<IKesshoModule> createDynamicsDriftModule(bool master_only) {
  return std::make_unique<DynamicsDriftModule>(master_only);
}

} // namespace kessho::core
