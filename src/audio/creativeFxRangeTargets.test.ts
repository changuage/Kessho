import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CREATIVE_RANGE_TARGET,creativeRangeSpecs,characterRangeSpecs,formRangeSpecs,authoredCreativeRangeValue,setAuthoredCreativeRangeValue } from './creativeFxRangeTargets';
import { createCharacter,createForm,resolveCharacter,holdCharacter } from './coreProductCreativeFx';
import { createCoreProductModulationRangeEvent,CORE_PRODUCT_MODULATION_RANGE_MODE,CORE_PRODUCT_MODULATION_RANGE_FLAGS,resolveCoreProductRangeTargets,isCoreProductRuntimeWalkStatePatchKey } from './coreProductEvents';
import { DEFAULT_STATE,type SliderState,getParamInfo,quantize } from '../ui/state';
import { getSliderCapability } from '../ui/sliderSystem/sliderCapabilities';
import { isRuntimeModulationKeyEligible } from '../ui/runtimeModulationEligibility';
import { buildParameterBehaviorInstances } from '../presets/parameterBehaviorContent';
import { parameterBehaviorScope } from '../presets/ParamRegistry';
import { prepareMorphPair,evaluatePreparedMorphPair } from '../app/morphInterpolation';
import { updateCoreProductSampleHoldTriggerFeedback,createCoreProductSampleHoldDebugState } from './product/host/CoreProductSampleHoldFeedbackBridge';
const state=()=>({...DEFAULT_STATE,reverbEnabled:true,granularEnabled:true,reverbCharacterV1:createCharacter(),granularFormV1:createForm()});
const rec=(s:unknown)=>s as Record<string,unknown>;
test('25 metadata-only controls share actual stable Product range events and physical units',()=>{
 const s=state(),ids=new Set<number>(),keys=new Set<string>();
 for(const spec of creativeRangeSpecs){
  assert.ok(!ids.has(spec.paramId)&&!keys.has(spec.key));ids.add(spec.paramId);keys.add(spec.key);
  assert.equal(getSliderCapability(spec.key),'dual');assert.equal(parameterBehaviorScope(spec.key),spec.owner);
  const info=getParamInfo(spec.key as keyof SliderState)!;assert.equal(info.min,spec.min);assert.equal(info.max,spec.max);
  assert.ok(Math.abs(quantize(spec.key as keyof SliderState,-1e5)-info.min)<1e-9);assert.ok(Math.abs(quantize(spec.key as keyof SliderState,1e5)-info.max)<1e-9);
  const base=authoredCreativeRangeValue(rec(s),spec.key)!;assert.ok(base>=spec.min&&base<=spec.max);
  assert.equal(isRuntimeModulationKeyEligible(spec.key,s as never),true);
  assert.equal(isRuntimeModulationKeyEligible(spec.key,{...s,granularFormV1:undefined,reverbCharacterV1:undefined} as never),false);
  assert.equal(isCoreProductRuntimeWalkStatePatchKey(spec.key),false);
  const [target]=resolveCoreProductRangeTargets(spec.key);assert.equal(target!.targetId,CREATIVE_RANGE_TARGET);assert.equal(target!.paramId,spec.paramId);
  const ev=createCoreProductModulationRangeEvent(target!,{min:spec.min,max:spec.max},CORE_PRODUCT_MODULATION_RANGE_MODE.randomWalk,base,{runtimeModulation:{mode:'walk',source:'b',relationship:'link',speed:1}});
  assert.equal(ev.value,spec.min/spec.factor);assert.equal(ev.value2,spec.max/spec.factor);assert.equal(ev.value4,base/spec.factor);
  assert.ok(ev.flags!&CORE_PRODUCT_MODULATION_RANGE_FLAGS.modulationSourceB);assert.ok(ev.flags!&CORE_PRODUCT_MODULATION_RANGE_FLAGS.randomWalkGlobal);
  const h=createCoreProductModulationRangeEvent(target!,{min:spec.min,max:spec.max},CORE_PRODUCT_MODULATION_RANGE_MODE.sampleHold,base);
  assert.ok(h.flags!&(spec.owner==='reverbEngine'?1<<11:1<<10));
  const next=setAuthoredCreativeRangeValue(rec(s),spec.key,spec.max);assert.ok(!Object.prototype.hasOwnProperty.call(next,spec.key));assert.equal(authoredCreativeRangeValue(next,spec.key),spec.max);
  assert.equal(authoredCreativeRangeValue(rec(s),spec.key),base);
 }
 assert.equal(ids.size,25);assert.equal(characterRangeSpecs.length,16);assert.equal(formRangeSpecs.length,9);
});
test('A/B metadata preserves physical scope and actual structured Journey endpoint without scalar aliases',()=>{
 const a=state(),b=state();b.reverbCharacterV1=holdCharacter(b.reverbCharacterV1,'decay',11);
 const key='reverbCharacterDecay',g='granularFormSpace';
 const configs={[key]:{source:'b' as const,range:[4,12] as const},[g]:{source:'a' as const,range:[10,80] as const}};
 const scopes=buildParameterBehaviorInstances({dualSliderConfigs:configs} as never);
 assert.deepEqual(scopes.map(s=>s.content.scope),['granular','reverbEngine']);
 assert.equal((scopes[1]!.content.behaviors as Record<string,{mode:string}>)[key]!.mode,'modB');
 const pair=prepareMorphPair({state:a,dualSliderConfigs:configs},{state:b});const out=evaluatePreparedMorphPair(pair,50);
 assert.equal(out.dualRanges[key as keyof SliderState]!.min,7.5);assert.equal(out.dualRanges[key as keyof SliderState]!.max,11.5);
 assert.equal(out.dualConfigs[key]?.source,'b');assert.ok(!Object.prototype.hasOwnProperty.call(out.state,key));
 assert.equal(resolveCharacter(evaluatePreparedMorphPair(pair,100).state.reverbCharacterV1!).macro[1],11);
});
test('structured FX sample-hold telemetry is generic feedback, never a fake drum voice',()=>{
 const publish:unknown[][]=[];
 updateCoreProductSampleHoldTriggerFeedback({telemetry:{productModulationDebug:{sampleHold:[{controlName:'reverbCharacterSize',controlId:4,targetId:CREATIVE_RANGE_TARGET,paramId:characterRangeSpecs[1]!.paramId,triggerCounter:1,normalizedPosition:.75}]}} as never,triggerCounters:new Map(),debugState:createCoreProductSampleHoldDebugState(),publish:(...a:unknown[])=>{publish.push(a)},publishFeedback:true});
 assert.equal(publish.some(a=>a[0]==='drumParamSH'||a[0]==='drumMorph'),false);assert.ok(publish.some(a=>JSON.stringify(a).includes('reverbCharacterSize')));
});

test('new MIDI mapping ids keep physical bounds and no scalar aliases',async()=>{const {getMidiMappableParam}=await import('../native/midi/midiMappableParams');for(const spec of creativeRangeSpecs){const p=getMidiMappableParam(spec.key as keyof SliderState)!;assert.ok(p&&p.isPerformanceSafe);assert.equal(p.min,spec.min);assert.equal(p.max,spec.max);const next=setAuthoredCreativeRangeValue(rec(state()),spec.key,spec.max);assert.ok(!Object.prototype.hasOwnProperty.call(next,spec.key));}});
