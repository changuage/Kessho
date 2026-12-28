#include "KesshoCharacterReverbModule.h"
#include "character/CharacterSpace.h"
#include "character/CalibratedBank.h"
#include <algorithm>
#include <array>
#include <memory>
namespace kessho::core {
namespace {
using namespace kessho::reverb_character;
bool pack(float* out,const State& s){
 Targets t;if(!out||!resolve(s,t))return false;
 out[kCharacterVersionIndex]=1;out[kCharacterIndex]=s.character;out[kCharacterFreezeIndex]=s.freeze?1.f:0.f;
 out[kCharacterWarp]=t.warp;out[kCharacterBlend]=t.blend;out[kCharacterCrossover]=t.crossover;
 out[kCharacterTime]=t.timeMs;out[kCharacterLinger]=t.linger;
 std::copy(t.macro.begin(),t.macro.end(),out+kCharacterMacroIndex);
 std::copy(t.advanced.begin(),t.advanced.end(),out+kCharacterAdvancedIndex);
 return true;
}
class CharacterReverbModule final:public IKesshoModule {
 CharacterSpace space_;
 float sample_rate_=0;
 bool ready_=false,committed_=false;
 std::array<float,kCharacterParamCount> params_{},previous_{};
 bool commit(){
  if(!ready_||params_[kCharacterVersionIndex]!=1)return false;
  if(committed_&&params_==previous_)return true;
  Targets t;
  t.warp=params_[kCharacterWarp];t.blend=params_[kCharacterBlend];t.crossover=params_[kCharacterCrossover];
  t.timeMs=params_[kCharacterTime];t.linger=params_[kCharacterLinger];
  std::copy_n(params_.begin()+kCharacterMacroIndex,MacroCount,t.macro.begin());
  std::copy_n(params_.begin()+kCharacterAdvancedIndex,AdvancedCount,t.advanced.begin());
  if(params_[kCharacterFreezeIndex]!=0.f&&params_[kCharacterFreezeIndex]!=1.f)return false;
  if(!validCreativeWet(params_[13],params_[14],params_[9],params_[10],params_[22]))return false;
  if(!space_.set(params_[kCharacterIndex],t)||!space_.setCreative(params_[13],params_[14],params_[9],params_[10],params_[22]))return false;
  space_.setFreeze(params_[kCharacterFreezeIndex]!=0.f);previous_=params_;committed_=true;return true;
 }
public:
 CharacterReverbModule(){params_[10]=12.f;params_[14]=2.f;State s;calibratedVariation(4,s);pack(params_.data(),s);}
 bool prepare(double sr,int max_block_size)override{
  if(max_block_size<=0||!std::isfinite(sr)||sr<44100||sr>96000)return false;
  sample_rate_=float(sr);ready_=space_.prepare(sample_rate_);committed_=false;return ready_&&commit();
 }
 void reset()override{
  // Existing stopped/reset boundary. prepare at the unchanged rate
  // reuses vector capacity; no new allocation is needed.
  if(!ready_)return;
  ready_=space_.prepare(sample_rate_);committed_=false;commit();
 }
 void processInterleaved(const float* in,float* out,int n)override{
  if(!in||!out||n<=0)return;
  for(int i=0;i<n;++i){const auto s=ready_?space_.sample(in[2*i],in[2*i+1]):Stereo{};out[2*i]=s.l;out[2*i+1]=s.r;}
 }
 void processPlanarStereo(const float* l,const float* r,float* ol,float* orr,int n)override{
  if(!l||!r||!ol||!orr||n<=0)return;
  for(int i=0;i<n;++i){const auto s=ready_?space_.sample(l[i],r[i]):Stereo{};ol[i]=s.l;orr[i]=s.r;}
 }
 int paramCount()const override{return kCharacterParamCount;}
 float* params()override{return params_.data();}
 void commitParams()override{commit();}
 int setIndexedParam(int index,float value)override{
  if(index<0||index>=kCharacterParamCount||(index<=kCharacterVersionIndex&&index!=9&&index!=10&&index!=13&&index!=14&&index!=22))return 0;
  const float old=params_[index];params_[index]=value;
  if(!commit()){params_[index]=old;return 0;}return 1;
 }
 bool usesExplicitTailState()const override{return true;}
 bool hasPendingTail()const override{return ready_&&space_.pendingTail();}
};
}
std::unique_ptr<IKesshoModule> createCharacterReverbModule(){return std::make_unique<CharacterReverbModule>();}
bool configureCharacterReverbModule(IKesshoModule& module,const reverb_character::State& state){
 if(!module.usesExplicitTailState()||module.paramCount()!=kCharacterParamCount||!pack(module.params(),state))return false;
 module.commitParams();return true;
}
}
