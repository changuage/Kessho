#include <cassert>
#include <cmath>
#include <memory>
#include "ProductSnapshotTestHelpers.h"

namespace {
constexpr uint32_t frames = 128u;
class Probe final : public kessho::core::IKesshoModule {
 public:
  int calls = 0;
  bool prepare(double, int) override { return true; }
  void reset() override {}
  void processInterleaved(const float*, float*, int) override { assert(false); }
  void processPlanarStereo(const float* l, const float* r, float* out_l, float* out_r, int n) override {
    ++calls; std::copy_n(l, n, out_l); std::copy_n(r, n, out_r);
  }
  void processPlanarStereoTaps(const float* l, const float* r, float* const* ol, float* const* orr, uint32_t taps, int n) override {
    ++calls; for (uint32_t t=0;t<taps;++t) { std::copy_n(l,n,ol[t]); std::copy_n(r,n,orr[t]); }
  }
};
void mute(KesshoProductEngine& e, uint32_t row, float gain) {
  auto& r=e.routing_mute_groups.rows[row];
  r.start_gain=gain; r.target_gain=gain; r.start_frame=0; r.end_frame=0; r.runtime_muted=(gain==0.0f);
  e.routing_mute_groups.non_unity_row_mask |= 1u << row;
}
void delaySendsMute(uint8_t node,uint32_t row) {
  auto e=std::make_unique<KesshoProductEngine>(48000,frames,0);
  e->routing.clearFxGraph();
  e->fx.delay_a_enabled=e->fx.delay_b_enabled=true;
  e->fx.delay_a_mix=e->fx.delay_b_mix=1.0f;
  auto probe=std::make_unique<Probe>();
  (node==kFxNodeDelayA ? e->delay_a_module : e->delay_b_module)=std::move(probe);
  assert(e->routing.setFxRoute(node,kFxNodeReverb,1,true));
  assert(e->routing.setFxRoute(node,kFxNodeGranular,1,true));
  assert(e->routing.setFxRoute(node,kFxNodeDegrade,1,true));
  std::fill_n(node==kFxNodeDelayA?e->delay_a_bus_l:e->delay_b_bus_l,frames,0.2f);
  std::fill_n(node==kFxNodeDelayA?e->delay_a_bus_r:e->delay_b_bus_r,frames,0.2f);
  mute(*e,row,0.0f);
  float l[frames]{},r[frames]{};
  e->graph_taps_enabled=true;
  e->renderFxGraph(l,r,0,frames);
  for(uint32_t i=0;i<frames;++i) {
    assert(e->fx_node_output_l[node][i]==0.0f);
    assert(e->reverb_bus_l[i]==0.0f && e->granular_bus_l[i]==0.0f && e->degrade_bus_l[i]==0.0f);
  }
}
void granularModulatedSendAndHeld() {
  auto e=std::make_unique<KesshoProductEngine>(48000,frames,0);
  e->routing.clearFxGraph();
  e->fx.granular_enabled=true;
  e->fx.granular_mix=0.0f; e->granular_mix_gain=0.0f;
  auto probe=std::make_unique<Probe>(); auto* raw=probe.get(); e->granular_module=std::move(probe);
  assert(e->routing.setFxRoute(kFxNodeGranular,kFxNodeReverb,0.0f,true));
  e->routing.setFxRouteModulation(kFxNodeGranular,kFxNodeReverb,1u,0.5f,0.5f);
  std::fill_n(e->granular_bus_l,frames,0.2f);std::fill_n(e->granular_bus_r,frames,0.2f);
  std::fill_n(e->module_tap_l[1],frames,-999.0f);std::fill_n(e->module_tap_r[1],frames,-999.0f);
  e->graph_taps_enabled=true;
  float l[frames]{},r[frames]{};
  e->renderFxGraph(l,r,0,frames);
  const float before=e->graph_granular_reverb_send_l[frames-1];
  assert(before>0.0f && before<1.0f);
  std::fill_n(e->reverb_bus_l,frames,0);std::fill_n(e->reverb_bus_r,frames,0);
  mute(*e,kRoutingMuteRowGranular,0);
  e->renderFxGraph(l,r,0,frames);
  for(uint32_t i=0;i<frames;++i) assert(e->graph_granular_reverb_send_l[i]==0.0f);
  const int count=raw->calls;
  std::fill_n(e->granular_bus_l,frames,0);std::fill_n(e->granular_bus_r,frames,0);
  e->fx_node_tail_frames[kFxNodeGranular]=0; e->fx.granular_freeze=true;
  e->renderFxGraph(l,r,0,frames); assert(raw->calls==count+1);
}
void reverbDemandAndRampClock() {
  auto e=std::make_unique<KesshoProductEngine>(48000,frames,0);
  e->routing.clearFxGraph();
  e->fx.reverb_mix=0.0f;
  auto probe=std::make_unique<Probe>(); auto* raw=probe.get(); e->reverb_module=std::move(probe);
  std::fill_n(e->reverb_bus_l,frames,0.1f);std::fill_n(e->reverb_bus_r,frames,0.1f);
  float l[frames]{},r[frames]{};
  e->renderFxGraph(l,r,0,frames); assert(raw->calls==0);
  assert(e->routing.setFxRoute(kFxNodeReverb,kFxNodeDegrade,0.5f,true));
  e->renderFxGraph(l,r,0,frames); assert(raw->calls==1);
  auto& row=e->routing_mute_groups.rows[kRoutingMuteRowReverb];
  row.start_gain=0.0f;row.target_gain=1.0f;row.start_frame=100;row.end_frame=200;
  e->routing_mute_groups.non_unity_row_mask|=1u<<kRoutingMuteRowReverb;
  e->transport.sample_frame=100;e->transport.running=true;
  e->captureFxMuteGains(0,100);
  e->transport.sample_frame=200;e->captureFxMuteGains(100,28);
  e->transport.sample_frame=228;e->fx_mute_gains_prepared=true;
  assert(e->fxMuteGain(kFxNodeReverb,0,0)==0.0f);
  assert(std::fabs(e->fxMuteGain(kFxNodeReverb,50,50)-0.5f)<1e-6f);
  assert(e->fxMuteGain(kFxNodeReverb,100,100)==1.0f);
}
void natureOverlapSingleClockAndExclusiveInsert() {
  auto e = std::make_unique<KesshoProductEngine>(48000, frames, 0);
  e->routing.clearFxGraph();
  e->graph_taps_enabled = true;
  auto& nature = e->sources[KESSHO_PRODUCT_SOURCE_SOUNDSCAPE - 1u];
  nature.enabled = true; nature.enabled_gain = nature.enabled_gain_target = 1.0f;
  nature.dry_gain = 1.0f; nature.reverb_send = 0.6f; nature.delay_a_send = 0.5f;
  nature.granular_send = 0.4f; nature.diffuse_send=0.25f;
  nature.soundscape_texture_param_count = kSoundscapeTextureParamCount;
  nature.soundscape_module_param_count = kSoundscapeProductModuleParamCount;
  nature.soundscape_module_params[kSoundscapeModuleNatureMasterEnabledParam] = 1.0f;
  nature.soundscape_module_params[kSoundscapeModuleEarthLevelParam] = 0.5f;
  const uint32_t slot = 0, offset = kSoundscapeTextureParamStart;
  nature.soundscape_texture_params[offset + kSoundscapeTextureParamAssetId] = kSoundscapeAssetOcean;
  nature.soundscape_texture_params[offset + kSoundscapeTextureParamEnabled] = 1.0f;
  nature.soundscape_texture_params[offset + kSoundscapeTextureParamLevel] = 0.5f;
  auto& runtime = e->soundscape_texture_runtimes[slot];
  runtime.asset_id = kSoundscapeAssetOcean; runtime.initialized=true;
  e->configureSoundscapeTextureSpatialRuntime(kSoundscapeAssetOcean, runtime);
  runtime.output_level = runtime.output_level_target = 0.5f;
  float samples[1024]; std::fill_n(samples, 1024, 0.1f);
  auto& asset=e->assets[0]; asset.active=true;asset.asset_id=kSoundscapeAssetOcean;
  asset.channels[0]=samples; asset.channel_count=1; asset.frame_count=1024; asset.sample_rate=48000;
  for(uint32_t i=0;i<2;++i){
    auto& voice=e->voices[i];voice.active=true;voice.source_id=KESSHO_PRODUCT_SOURCE_SOUNDSCAPE;
    voice.sample_voice=true;voice.soundscape_texture_voice=true;voice.soundscape_texture_slot=slot;
    voice.soundscape_texture_sample_hold_triggered=true;voice.soundscape_layer=kSoundscapeLayerNature;
    voice.asset_slot=0;voice.sample_step=1.0;voice.remaining_frames=voice.total_frames=1024;
    voice.amplitude=1.0f;voice.envelope_attack_frames=voice.envelope_release_frames=0;
  }
  e->markActiveVoiceListDirty();
  float l[frames]{},r[frames]{};
  e->renderSampleVoices(l,r,0,frames);
  assert(e->soundscape_texture_delay_index[slot]==frames); // two voices still advance once
  assert(std::fabs(e->graph_soundscape_layer_dry_l[kSoundscapeLayerNature][frames-1])>1e-6f);
  assert(std::fabs(l[frames-1] - e->graph_soundscape_layer_dry_l[kSoundscapeLayerNature][frames-1]*0.5f)<1e-6f);
  assert(std::fabs(e->diffuse_bus_l[frames-1])>1e-6f);
  e->clearOutput(l,r,frames); e->routing.dynamics_routes[kDynamicsRouteNature]=kDynamicsBusEq1;
  e->renderSampleVoices(l,r,0,frames);
  assert(e->soundscape_texture_delay_index[slot]==2*frames);
  assert(std::fabs(e->dynamics_eq1_bus_l[frames-1])>1e-6f);
  for(uint32_t i=0;i<frames;++i) {
    assert(e->reverb_bus_l[i]==0.0f && e->delay_a_bus_l[i]==0.0f &&
        e->granular_bus_l[i]==0.0f && e->diffuse_bus_l[i]==0.0f);
    assert(e->graph_soundscape_layer_reverb_send_l[kSoundscapeLayerNature][i]==0.0f);
  }
  // With both voices ended, the shared slot's actual short delay drains at
  // the same real sample rate, rather than freezing its write head.
  e->voices[0].active=e->voices[1].active=false;e->markActiveVoiceListDirty();
  assert(runtime.spatial_tail_frames>0u);
  const uint32_t last=e->soundscape_texture_delay_index[slot];
  e->clearOutput(l,r,frames); e->renderSampleVoices(l,r,0,frames);
  assert(e->soundscape_texture_delay_index[slot]==last+frames);
}

void independentSampleDynamicsRouting() {
  auto e = std::make_unique<KesshoProductEngine>(48000, frames, 0);
  auto snap = std::make_unique<KesshoProductSnapshotV2>();
  snap->version=KESSHO_PRODUCT_SNAPSHOT_VERSION;
  snap->schema_hash=KESSHO_PRODUCT_SNAPSHOT_SCHEMA_HASH;
  snap->transport.bpm=120.0f;
  kessho::product::tests::applyGeneratedSourceDefaults(*snap);
  auto& s1=snap->sources[KESSHO_PRODUCT_SOURCE_SAMPLE1-1u];
  auto& s2=snap->sources[KESSHO_PRODUCT_SOURCE_SAMPLE2-1u];
  s1.enabled=s2.enabled=1u; s1.level=s2.level=1.0f;
  s1.dry_gain=s2.dry_gain=1.0f; s1.reverb_send=s2.reverb_send=0.5f;
  s1.delay_a_send=s2.delay_a_send=0.25f;
  snap->routing.dynamics_piano_bus=kDynamicsBusSidechain;
  assert(e->loadSnapshot(*snap)==KESSHO_PRODUCT_OK);
  assert(e->dynamicsBusForSource(KESSHO_PRODUCT_SOURCE_SAMPLE1)==kDynamicsBusSidechain);
  assert(e->dynamicsBusForSource(KESSHO_PRODUCT_SOURCE_SAMPLE2)==kDynamicsBusSidechain);
  s1.sample_dynamics_bus=kDynamicsBusEq1+1u; s2.sample_dynamics_bus=kDynamicsBusEq2+1u;
  assert(e->loadSnapshot(*snap)==KESSHO_PRODUCT_OK);
  auto bad=std::make_unique<KesshoProductSnapshotV2>(*snap);
  bad->sources[KESSHO_PRODUCT_SOURCE_SAMPLE2-1u].sample_dynamics_bus=7u;
  assert(e->loadSnapshot(*bad)==KESSHO_PRODUCT_ERROR_INVALID_SNAPSHOT);
  assert(e->dynamicsBusForSource(KESSHO_PRODUCT_SOURCE_SAMPLE1)==kDynamicsBusEq1);
  assert(e->dynamicsBusForSource(KESSHO_PRODUCT_SOURCE_SAMPLE2)==kDynamicsBusEq2);
  float signal[1024]; std::fill_n(signal,1024,0.125f);
  auto& asset=e->assets[0]; asset.active=true;asset.asset_id=10001u;
  asset.channels[0]=signal;asset.channel_count=1;asset.frame_count=1024;asset.sample_rate=48000;
  for(uint32_t i=0;i<2;++i){
    const uint32_t id=i==0?KESSHO_PRODUCT_SOURCE_SAMPLE1:KESSHO_PRODUCT_SOURCE_SAMPLE2;
    auto& source=e->sources[id-1u];source.enabled=true;source.enabled_gain=source.enabled_gain_target=1.0f;
    auto& v=e->voices[i];v.active=true;v.source_id=id;v.sample_voice=true;v.asset_slot=0;
    v.sample_step=1.0;v.remaining_frames=v.total_frames=1024;v.amplitude=1.0f;
    v.envelope_attack_frames=v.envelope_release_frames=0;
  }
  e->markActiveVoiceListDirty(); e->graph_taps_enabled=true;
  float l[frames]{},r[frames]{}; e->renderSampleVoices(l,r,0,frames);
  assert(std::fabs(e->dynamics_eq1_bus_l[frames-1])>1e-6f);
  assert(std::fabs(e->dynamics_eq2_bus_l[frames-1])>1e-6f);
  assert(e->reverb_bus_l[frames-1]==0.0f && e->delay_a_bus_l[frames-1]==0.0f);
  KesshoProductEvent event{}; event.event_kind=KESSHO_PRODUCT_EVENT_KIND_SET_PARAM;
  event.param_id=KESSHO_PRODUCT_PARAM_SOURCE_SAMPLE_DYNAMICS_BUS_ID;
  event.target_id=KESSHO_PRODUCT_SOURCE_SAMPLE1;event.value=kDynamicsBusSkip+1u;
  assert(e->validateEvent(event)==KESSHO_PRODUCT_OK);e->applyControlEvent(event);
  assert(e->voices[0].active && e->voices[1].active);
  e->clearOutput(l,r,frames);e->renderSampleVoices(l,r,0,frames);
  assert(e->dynamics_eq1_bus_l[frames-1]==0.0f);
  assert(std::fabs(e->dynamics_eq2_bus_l[frames-1])>1e-6f);
  assert(std::fabs(e->reverb_bus_l[frames-1])>1e-6f && std::fabs(e->delay_a_bus_l[frames-1])>1e-6f);
  assert(e->graph_sample2_reverb_send_l[frames-1]==0.0f);
  assert(e->loadSnapshot(*snap)==KESSHO_PRODUCT_OK);
  assert(e->dynamicsBusForSource(KESSHO_PRODUCT_SOURCE_SAMPLE1)==kDynamicsBusEq1);
  assert(e->dynamicsBusForSource(KESSHO_PRODUCT_SOURCE_SAMPLE2)==kDynamicsBusEq2);
}

void sparsePadTapsMatchAllTaps() {
  auto all = kessho::core::createPadModule();
  auto sparse = kessho::core::createPadModule();
  assert(all->prepare(48000,frames) && sparse->prepare(48000,frames));
  // Two independent Pad voices, both actual dry/prefader paths.
  for (auto* module : {all.get(), sparse.get()}) {
    assert(module->noteOn(220.0f,0.65f,0.0f,0)>0);
    assert(module->noteOn(330.0f,0.55f,0.0f,4)>0);
  }
  constexpr uint32_t taps=KESSHO_MODULE_PAD_OUTPUT_TAP_COUNT;
  float al[taps][frames]{}, ar[taps][frames]{}, sl[taps][frames]{}, sr[taps][frames]{},zero[frames]{};
  float *alp[taps]{}, *arp[taps]{}, *slp[taps]{}, *srp[taps]{};
  for(uint32_t t=0;t<taps;++t){alp[t]=al[t];arp[t]=ar[t];if(t>=KESSHO_MODULE_TAP_PREFADER_PAD1){slp[t]=sl[t];srp[t]=sr[t];}}
  float peak=0.0f;
  for(uint32_t block=0;block<32u;++block){
    all->processPlanarStereoTaps(zero,zero,alp,arp,taps,frames);
    sparse->processPlanarStereoTaps(zero,zero,slp,srp,taps,frames);
    for(uint32_t t=KESSHO_MODULE_TAP_PREFADER_PAD1;t<taps;++t){
      for(uint32_t i=0;i<frames;++i){assert(al[t][i]==sl[t][i] && ar[t][i]==sr[t][i]);peak=std::max(peak,std::abs(sl[t][i]));}
    }
  }
  assert(peak>1.0e-6f);
}
void realSidechainGraphRoutesAndDucks() {
  auto e=std::make_unique<KesshoProductEngine>(48000,frames,0);
  e->routing.clearFxGraph();e->fx.sidechain_enabled=true;
  e->fx.sidechain_key_a=kSidechainKeyKick;e->fx.sidechain_key_a_weight=1.0f;
  e->fx.sidechain_amount=1.0f;e->fx.sidechain_mix=1.0f;e->fx.sidechain_threshold=-60.0f;
  e->fx.sidechain_ratio=20.0f;e->fx.sidechain_attack_ms=0.1f;e->fx.sidechain_hold_ms=20.0f;
  e->fx.sidechain_release_ms=50.0f;
  std::fill_n(e->dynamics_sidechain_bus_l,frames,0.1f);std::fill_n(e->dynamics_sidechain_bus_r,frames,0.2f);
  e->triggerSidechainDuck(1u,1.0f);e->renderSidechainGains(0,frames);
  float l[frames]{},r[frames]{};e->renderFxGraph(l,r,0,frames);
  assert(e->sidechain_bus_gains[frames-1]<0.5f);
  assert(std::fabs(e->fx_node_output_l[kFxNodeSidechain][frames-1]-0.1f*e->sidechain_bus_gains[frames-1])<1.0e-7f);
  assert(std::fabs(l[frames-1]-e->fx_node_output_l[kFxNodeSidechain][frames-1])<1.0e-7f);
  e->clearOutput(l,r,frames);e->fx.sidechain_enabled=false;e->renderSidechainGains(0,frames);
  std::fill_n(e->dynamics_sidechain_bus_l,frames,0.1f);std::fill_n(e->dynamics_sidechain_bus_r,frames,0.2f);
  e->renderFxGraph(l,r,0,frames);assert(std::fabs(l[frames-1]-0.1f)<1.0e-7f);
}

}
int main() {
  delaySendsMute(kFxNodeDelayA,kRoutingMuteRowDelayA);
  delaySendsMute(kFxNodeDelayB,kRoutingMuteRowDelayB);
  granularModulatedSendAndHeld();
  reverbDemandAndRampClock();
  natureOverlapSingleClockAndExclusiveInsert();
  independentSampleDynamicsRouting();
  sparsePadTapsMatchAllTaps();
  realSidechainGraphRoutesAndDucks();
}
