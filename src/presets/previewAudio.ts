import type { SavedPreset, SliderState } from '../ui/state';
import { creativeFlags, encodeCreativeFx } from '../audio/coreProductCreativeFx';
import { createCoreProductSnapshot, encodeCoreProductSnapshot } from '../audio/coreProductSnapshot';
import { CORE_PRODUCT_ASSET_FLAGS, decodeCoreProductAsset, getCoreProductSoundscapeAssetDescriptorsForState } from '../audio/coreProductAssets';
import { coreProductSampleFlags } from '../audio/product/host/CoreProductAssetReadiness';
import { predictedSampleAssetsForState, sampleDescriptorForSlotNote } from '../audio/product/host/CoreProductSampleAssetResolver';
import { withSampleAssetMetadata, type SampleAssetDescriptor } from '../audio/sampleLibraries/sampleAssetDescriptors';
import { CORE_PRODUCT_RUNTIME_ASSET_VERSION } from '../audio/generated/coreProductRuntimeAssetVersion';
import { controlFrame, readDelay } from '../audio/delayStudio.js';
import { getEffectiveSequencerBpm } from '../audio/transport';
import { getPresetStore } from './PresetStore';
import { getVersionData } from './codec';
import { statePresetEntryToSavedPreset } from './statePresetRuntime';
import {prepareJourneySceneSnapshot} from './journeySceneSnapshot';
import type {JourneyConfig} from '../audio/journeyTypes';
import { decodeJourneyPresetData } from './journeyPresetCodec';
import { previewPlan } from './previewPlan';

export async function compositionState(preset: SavedPreset): Promise<SliderState> {
  if (!preset.deferred && preset.state) return preset.state;
  const store=getPresetStore();const entry=preset.id?await store.loadById(preset.id):await store.load('state',preset.name,'global');
  const resolved = entry && statePresetEntryToSavedPreset(entry);
  if (!resolved) throw new Error('Composition unavailable.');
  return resolved.state;
}

export async function journeyStart(name: string, presets: SavedPreset[]) {
  const store=getPresetStore();const entry=name.startsWith('@id:')?await store.loadById(name.slice(4)):await store.load('journey',name);
  const data = entry && getVersionData(entry);
  if (entry && entry.type==='journey' && data) {
    const version = entry.versions.find(v=>v.v===entry.currentVersion) as (typeof entry.versions[number]&{studioJourneyConfig?:JourneyConfig})|undefined;
    const config = version?.studioJourneyConfig??decodeJourneyPresetData(data,version?.refs,entry.name);
    const snapshot=await prepareJourneySceneSnapshot(config,(key)=>{const matches=presets.filter(p=>p.name===key);return Promise.resolve(matches.length===1?matches[0]!:null);});
    for(const node of config.nodes){const match=snapshot.nodes.get(node.id);if(match)return match.state;}
  }
  throw new Error('No playable composition in this Journey.');
}

// An independent worklet has no product host, transport callbacks, recorder,
// MIDI output or preset writer. Cancel before awaiting a different library entry.
let cancelActive: (()=>void) | undefined;
export function playPreview(read:()=>Promise<SliderState>, scope:string, done:(error?:string)=>void) {
  cancelActive?.();
  const context = new AudioContext();
  const gain = context.createGain();
  gain.gain.value=0;
  gain.connect(context.destination);
  const abort = new AbortController();
  let stopped=false;
  const timers:number[]=[];
  const cancel=(error?:string)=>{
    if (stopped) return;
    stopped=true;
    abort.abort();
    cancelActive=undefined;
    timers.forEach(t=>window.clearTimeout(t));
    gain.gain.cancelScheduledValues(context.currentTime);
    gain.gain.setTargetAtTime(0,context.currentTime,.009);
    window.setTimeout(()=>void context.close().catch(()=>{}),65);
    done(error);
  };
  const stop=()=>cancel();
  cancelActive=stop;
  const setupTimeout=window.setTimeout(()=>cancel('Preview timed out. Try again.'),15000);
  timers.push(setupTimeout);
  const assetUrl=(path:string)=>new URL('worklets/'+path+'?v='+CORE_PRODUCT_RUNTIME_ASSET_VERSION,
    new URL(import.meta.env?.BASE_URL ?? '/',window.location.origin)).href;
  const wasmUrl=assetUrl('kessho_core.wasm');
  async function start() {
    const [input,wasmBinary]=await Promise.all([read(),fetch(wasmUrl,{signal:abort.signal}).then(response=>{
      if(!response.ok) throw new Error('Preview engine unavailable.');
      return response.arrayBuffer();
    }),context.resume(),context.audioWorklet.addModule(assetUrl('kessho-core-product.worklet.js'))]);
    if(stopped)return;
    const {state,events,duration}=previewPlan(input,scope);
    const snapshot=createCoreProductSnapshot({...state});
    const creativeFx=snapshot.creativeFx;
    const node=new AudioWorkletNode(context,'kessho-core-product',{
      numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],
      processorOptions:{wasmBinary,wasmUrl,creativeFxFlags:creativeFx?creativeFlags(creativeFx):0},
    });
    node.onprocessorerror=()=>cancel('Preview engine stopped.');
    node.connect(gain);
    // Keep at most two decoded assets in transit. Resolve sample zones by the
    // same rules as project playback, including manual-only sample patches.
    const queue: {assetId:number;url:string;sample?:SampleAssetDescriptor}[] = [];
    if (['journey','global','earthKit'].includes(scope)) {
      queue.push(...getCoreProductSoundscapeAssetDescriptorsForState({...state}));
      const samples = new Map(predictedSampleAssetsForState({...state}).map(d=>[d.assetId,d]));
      for (const slot of ['sample1','sample2'] as const) {
        if (!state[slot==='sample1'?'sample1Enabled':'sample2Enabled']) continue;
        const zone = sampleDescriptorForSlotNote({...state},slot,60,.65);
        if (zone) samples.set(zone.assetId,zone);
      }
      for (const sample of samples.values()) queue.push({assetId:sample.assetId,url:sample.url,sample});
    }
    const pending = new Set<number>();
    const begin=()=>{
      if(stopped)return;
      window.clearTimeout(setupTimeout);
      node.port.postMessage({type:'snapshot',snapshot:encodeCoreProductSnapshot(snapshot),
        creativeFx:creativeFx?encodeCreativeFx(creativeFx):undefined});
      const delay=readDelay(state.delayStudioV1);
      if(delay)node.port.postMessage({type:'delay-studio',frame:controlFrame(delay,getEffectiveSequencerBpm(state))});
      gain.gain.linearRampToValueAtTime(.55,context.currentTime+.018);
      for(const {at,event} of events)timers.push(window.setTimeout(()=>node.port.postMessage({type:'event',event}),at+40));
      timers.push(window.setTimeout(stop,duration));
    };
    const transfer = () => {
      if (stopped) return;
      if (!queue.length && !pending.size) return begin();
      while (queue.length && pending.size < 2) {
        const {assetId,url,sample} = queue.shift()!;
        pending.add(assetId);
        const flags = sample ? coreProductSampleFlags(sample)
          : CORE_PRODUCT_ASSET_FLAGS.soundscape | CORE_PRODUCT_ASSET_FLAGS.loop;
        void decodeCoreProductAsset(context,assetId,url,flags).then(decoded=>{
          if (stopped) return;
          const asset = sample ? withSampleAssetMetadata(decoded,sample) : decoded;
          node.port.postMessage({type:'register-asset',...asset},asset.channels.map(channel=>channel.buffer));
        }).catch(()=>cancel('A sample could not be prepared.'));
      }
    };
    node.port.onmessage=({data})=>{
      if(stopped)return;
      if(data.type==='error'||data.type==='asset-registration-failed')return cancel('This preset could not be previewed.');
      if(data.type==='ready' || (data.type==='asset-registration-complete' && pending.delete(data.assetId))) transfer();
    };
  }
  void start().catch(error=>cancel(error instanceof Error?error.message:'Preview unavailable.'));
  return stop;
}
