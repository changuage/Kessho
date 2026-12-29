import assert from 'node:assert/strict';
import test from 'node:test';
import { CORE_PRODUCT_STEP_TOGGLE_FLAGS, CORE_PRODUCT_STEP_VALUE_FIELDS, createCoreProductSequencerStepValueEvent } from '../../coreProductEvents';
import { createCoreProductSequencerCacheState } from './CoreProductSequencerCacheBridge';
import { applyCoreProductDrumSequencerStepOverrideEvent, rebaseAuthoredDrumPitchOffsets } from './CoreProductSequencerStepOverrideEventBridge';
import { drumPitchBaseMidiFromState } from '../../../ui/sequencer/drumPitchSequencer';
import type { SliderState } from '../../../ui/state';

test('cold authored relative drum pitches rematerialize only their lane against current selected voice', () => {
  const cache=createCoreProductSequencerCacheState();
  const send=(lane:number,step:number,value:number,offset=true)=>{
    const event=createCoreProductSequencerStepValueEvent('drum',lane,step,CORE_PRODUCT_STEP_VALUE_FIELDS.midiNote,value,0);
    event.flags=(event.flags??0)|CORE_PRODUCT_STEP_TOGGLE_FLAGS.stepOverrideState|(offset?CORE_PRODUCT_STEP_TOGGLE_FLAGS.drumPitchOffsetValue:0);
    assert.equal(applyCoreProductDrumSequencerStepOverrideEvent({event,sequencer:'drum',laneIndex:lane,cache,drumBaseMidi:()=>36}).handled,true);
  };
  [24,-24,0].forEach((value,i)=>send(0,i,value));
  send(1,0,64,false); // nonauthored absolute event must not move
  assert.deepEqual(cache.drum.values[0]!.map(x=>x.value),[60,12,36]);
  const state={drumEuclid1TargetKick:false,drumEuclid1TargetClick:true} as SliderState;
  assert.equal(drumPitchBaseMidiFromState(state,0),37);
  assert.deepEqual([4,5].map(i=>drumPitchBaseMidiFromState({} as SliderState,i)),[50,38]);
  assert.equal(rebaseAuthoredDrumPitchOffsets(cache,i=>drumPitchBaseMidiFromState(state,i)),1);
  assert.deepEqual(cache.drum.values[0]!.map(x=>x.value),[61,13,37]);
  assert.deepEqual(cache.drum.values[1]!.map(x=>x.value),[64]);
  assert.equal(rebaseAuthoredDrumPitchOffsets(cache,i=>drumPitchBaseMidiFromState(state,i)),0);
  send(0,0,72,false); // real absolute replacement clears the relative marker
  assert.equal(rebaseAuthoredDrumPitchOffsets(cache,()=>40),1);
  assert.deepEqual(cache.drum.values[0]!.map(x=>x.value),[72,16,40]);
});
