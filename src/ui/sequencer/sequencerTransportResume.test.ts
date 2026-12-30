import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type SetStateAction } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_STATE, type SliderState } from '../state';
import { useProductRuntimeStopAction } from '../useProductRuntimeStopAction';
import { applySequencerTransportPlan, planSynthSequencerTransportToggle, planDrumSequencerTransportToggle } from './sequencerTransportPolicy';

// The legacy hook consumed setState and forcibly cleared both master flags. Keep the
// old injected setter in this test so that regression would mutate the authored state.
for (const synth of [false,true]) for (const drums of [false,true]) test(`global Stop preserves authored masters ${synth}/${drums}`, () => {
  const before = {...DEFAULT_STATE, synthEuclideanMasterEnabled:synth, drumEuclidMasterEnabled:drums,
    synthEuclid1Enabled:true,synthEuclid2Enabled:false,drumEuclid2Enabled:true,drumEuclid1Enabled:false};
  let authored: SliderState=before, stop!:()=>void, writes=0;
  const calls:string[]=[];
  const options={stopProductPlayback:()=>calls.push('clock-stop'),isJourneyPlaying:true,
    stopJourney:()=>calls.push('journey-stop'),stopJourneyMorphPlayback:(reset:boolean)=>calls.push('morph:'+reset),
    setIsJourneyPlaying:(next:SetStateAction<boolean>)=>calls.push('journey:'+next),resetPlaybackTimer:()=>calls.push('timer'),
    setState:(next:SetStateAction<SliderState>)=>{writes++;authored=typeof next==='function'?next(authored):next;}};
  function Probe(){stop=useProductRuntimeStopAction(options);return null;}
  renderToStaticMarkup(createElement(Probe));stop();
  assert.equal(writes,0); assert.strictEqual(authored,before);
  assert.deepEqual(calls,['clock-stop','journey-stop','morph:true','journey:false','timer']);
});

test('paused armed local transport resumes clock without changing silent routes or lanes',()=>{
  const armed={...DEFAULT_STATE,synthEuclideanMasterEnabled:true,drumEuclidMasterEnabled:true,
    synthEuclid1Enabled:false,synthEuclid2Enabled:false,synthEuclid3Enabled:false,synthEuclid4Enabled:false,synthEuclid5Enabled:false,synthEuclid6Enabled:false,
    drumEuclid1Enabled:false,drumEuclid2Enabled:false,drumEuclid3Enabled:false,drumEuclid4Enabled:false,drumEuclid5Enabled:false,drumEuclid6Enabled:false,
    drumEnabled:false,leadEnabled:false};
  for(const plan of [planSynthSequencerTransportToggle(armed,2,false),planDrumSequencerTransportToggle(armed,1,true,false)]){
    assert.deepEqual(plan,{starting:true,patch:{}});let starts=0,writes=0;
    applySequencerTransportPlan(plan,()=>{writes++;},patch=>{starts++;assert.deepEqual(patch,{});});
    assert.equal(starts,1);assert.equal(writes,0);
  }
  assert.deepEqual(planSynthSequencerTransportToggle(armed,2,true),{starting:false,patch:{synthEuclideanMasterEnabled:false}});
  assert.deepEqual(planDrumSequencerTransportToggle(armed,1,true,true),{starting:false,patch:{drumEuclidMasterEnabled:false}});
});

test('explicit local start when its group is disarmed retains the existing activation policy',()=>{
  const empty={...DEFAULT_STATE,synthEuclideanMasterEnabled:false,drumEuclidMasterEnabled:false,drumEnabled:false,
    synthEuclid1Enabled:false,synthEuclid2Enabled:false,synthEuclid3Enabled:false,synthEuclid4Enabled:false,synthEuclid5Enabled:false,synthEuclid6Enabled:false,
    drumEuclid1Enabled:false,drumEuclid2Enabled:false,drumEuclid3Enabled:false,drumEuclid4Enabled:false,drumEuclid5Enabled:false,drumEuclid6Enabled:false};
  assert.equal(planSynthSequencerTransportToggle(empty,2,false).patch.synthEuclid3Enabled,true);
  assert.equal(planDrumSequencerTransportToggle(empty,2,false,false).patch.drumEuclid3Enabled,true);
  assert.equal(planDrumSequencerTransportToggle(empty,2,true,false).patch.drumEuclid3Enabled,undefined);
});
