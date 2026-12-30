import assert from 'node:assert/strict';
import test from 'node:test';
import { CORE_PRODUCT_STEP_VALUE_FIELDS, CORE_PRODUCT_SUBLANE_DIRECTIONS, type CoreProductEvent } from './coreProductEvents';
import { normalizeSequencerStepValueConfigs } from './CoreProductHostSequencerAdapter';
import { createCoreProductDrumSequencerStepOverrideEvents } from './product/ProductSequencerStepOverrideEvents';
import { createCoreProductSequencerSubLaneEnabledEvents } from './product/ProductSequencerSubLaneEnabledEvents';
import { applyCoreProductSequencerSubLaneEnabledEvent } from './product/host/CoreProductSequencerSubLaneEnabledEventBridge';
import { createCoreProductSequencerCacheState } from './product/host/CoreProductSequencerCacheBridge';
import { syncCoreProductSequencerStepState, coreProductStepValueFieldEnabled } from './product/host/CoreProductSequencerStepPostingBridge';
import { coreProductDrumEvolvePayloadFromLane } from './CoreProductHostSequencerUiState';
import { coreProductSequencerHomePayload } from './CoreProductHostSequencerHome';
import { DRUM_EUCLIDEAN_LANE_COUNT, SYNTH_EUCLIDEAN_LANE_COUNT } from './sequencerLaneCounts';
import type { CoreProductSequencerLaneUiState } from './coreProductTelemetry';

test('authored pitch direction, independent length and On steps replace implicit value array timing',()=>{
  const overrides={pitch:[[24,-24,0,9,10],[4,7]],pitchDirection:['forward','reverse']};
  const sub=[{pitch:{enabled:true,steps:3,direction:'reverse',followTriggerHits:false}},{pitch:{enabled:true}}];
  const rows=normalizeSequencerStepValueConfigs(overrides,[],true,sub);
  assert.deepEqual(rows[0],[{field:CORE_PRODUCT_STEP_VALUE_FIELDS.midiNote,steps:3,direction:CORE_PRODUCT_SUBLANE_DIRECTIONS.reverse,followTriggerHits:false}]);
  assert.deepEqual(rows[1],[{field:CORE_PRODUCT_STEP_VALUE_FIELDS.midiNote,steps:2,direction:CORE_PRODUCT_SUBLANE_DIRECTIONS.reverse,followTriggerHits:true}]);
  const events=createCoreProductDrumSequencerStepOverrideEvents(overrides,sub,[0]);
  const row=events.find(e=>(e.flags!&0xff00)===CORE_PRODUCT_STEP_VALUE_FIELDS.subLaneConfig&&e.paramId===(CORE_PRODUCT_STEP_VALUE_FIELDS.midiNote>>8));
  assert.ok(row); assert.equal(row.value2,3); assert.equal(row.value3,CORE_PRODUCT_SUBLANE_DIRECTIONS.reverse); assert.equal(row.value4,1);
});


test('Drum host retains explicitly enabled Probability, Ratchet and Trig conditions through lane resync', () => {
  const fields = CORE_PRODUCT_STEP_VALUE_FIELDS;
  const synth = [{pitch:true}];
  let drum: Record<string, boolean>[] = [];
  const apply = (states:Record<string, boolean>[]) => {
    const events = createCoreProductSequencerSubLaneEnabledEvents('drum',states);
    for (const event of events) {
      const result = applyCoreProductSequencerSubLaneEnabledEvent({event,sequencer:'drum',laneIndex:event.index!,synthSubLaneEnabled:synth,drumSubLaneEnabled:drum});
      assert.equal(result.handled,true);
      assert.equal(result.synthSubLaneEnabled,synth);
      drum=result.drumSubLaneEnabled;
    }
  };
  const states = Array.from({length:6},(_,i)=>({probability:i===0,ratchet:i===0,trigCondition:i===4,pitch:false,expression:false,morph:false,distance:false,nudge:false}));
  apply(states);
  assert.deepEqual(drum,states);
  const cache=createCoreProductSequencerCacheState();
  cache.drum.values[0]=[{step:0,field:fields.probability,value:0.73},{step:0,field:fields.ratchet,value:3},{step:0,field:fields.trigCondition,value:1,value2:2},{step:0,field:fields.expression,value:0.2}];
  cache.drum.values[4]=[{step:0,field:fields.trigCondition,value:1,value2:2},{step:0,field:fields.probability,value:0.4}];
  const posted:CoreProductEvent[]=[];
  syncCoreProductSequencerStepState({sequencer:'drum',cache,forceClear:true,laneMask:(1<<0)|(1<<4),synthSubLaneEnabled:synth,drumSubLaneEnabled:drum,post:e=>posted.push(e)});
  const paid=posted.filter(e=>[fields.probability,fields.ratchet,fields.trigCondition,fields.expression].some(f=>((e.flags ?? 0)&0xff00)===f));
  assert.deepEqual(paid.map(e=>[e.index,(e.flags??0)&0xff00,e.value,e.value2??0]),[[0,fields.probability,0.73,0],[0,fields.ratchet,3,0],[4,fields.trigCondition,1,2]]);
  apply(states.map((row,i)=>i===0?{...row,probability:false,ratchet:false}:row));
  assert.equal(coreProductStepValueFieldEnabled(synth,drum,'drum',0,fields.probability),false);
  assert.equal(coreProductStepValueFieldEnabled(synth,drum,'drum',0,fields.ratchet),false);
  assert.equal(coreProductStepValueFieldEnabled(synth,drum,'drum',4,fields.trigCondition),true);
  assert.equal(cache.drum.values[0].length,4,'disabling must not delete authored values');
});


test('native Dice and Reset-home payloads retain Drum lanes 5 and 6 without touching neighbors', () => {
  const fields=CORE_PRODUCT_STEP_VALUE_FIELDS;
  const lane={triggerToggles:[[1,true],[2,false]],swing:.2,probability:[.75],ratchet:[3],trigCondition:[[1,2]],midiNote:[62],expression:[.2],expressionRangeSetLow:1,expressionRangeSetHigh:0,expressionRangeMaxes:[.8],stepValueConfigEnabledMask:1<<(fields.expression>>8),stepValueConfigSteps:Array.from({length:16},()=>2),stepValueConfigDirections:Array.from({length:16},()=>CORE_PRODUCT_SUBLANE_DIRECTIONS.reverse)} as unknown as CoreProductSequencerLaneUiState;
  const home={toggles:[{step:1,value:true},{step:2,value:false}],values:[{step:0,field:fields.probability,value:.75},{step:0,field:fields.ratchet,value:3},{step:0,field:fields.trigCondition,value:1,value2:2},{step:0,field:fields.midiNote,value:62},{step:0,field:fields.expression,value:.2,value2:.8,range:true}],configs:[{field:fields.expression,steps:2,direction:CORE_PRODUCT_SUBLANE_DIRECTIONS.reverse,followTriggerHits:false}],swing:.2,pitchSettings:{mode:'semitones' as const,root:60,scale:'Chromatic' as const}};
  for(const index of [0,3,4,5]) {
    const dice=coreProductDrumEvolvePayloadFromLane(lane,index,60,false);
    const reset=coreProductSequencerHomePayload('drum',index,home,60);
    for (const payload of [dice,reset]) {
      const toggles=payload.triggerToggles as Map<number,boolean>[];
      assert.equal(toggles.length,DRUM_EUCLIDEAN_LANE_COUNT);
      assert.deepEqual(toggles[index],new Map([[1,true],[2,false]]));
      assert.ok(toggles.every((row,i)=>i===index||!row?.size));
      for(const [key,value] of [['probability',[.75]],['ratchet',[3]],['trigCondition',[[1,2]]],['pitch',[2]]] as const) {
        const row=payload[key] as unknown[];
        assert.equal(row.length,DRUM_EUCLIDEAN_LANE_COUNT);
        assert.deepEqual(row[index],value);
        assert.ok(row.every((entry,i)=>i===index||entry===null));
      }
      const range=payload.expressionRanges as unknown[];
      assert.equal(range.length,DRUM_EUCLIDEAN_LANE_COUNT);
      assert.deepEqual(range[index],{min:.2,max:.8});assert.ok(range.every((entry,i)=>i===index||entry===null));
    }
    const pitch=reset.pitchSettings as unknown[];
    assert.deepEqual(pitch[index],home.pitchSettings);assert.ok(pitch.every((entry,i)=>i===index||entry===null));
  }
  const synth=coreProductSequencerHomePayload('synth',0,home,60);
  assert.deepEqual(synth.probability,[.75]);assert.deepEqual(synth.expressionRanges,{min:.2,max:.8});
});


test('Synth Reset-home retains saved note-mode pitch settings and scale degrees in every visible slot', () => {
  const fields=CORE_PRODUCT_STEP_VALUE_FIELDS;
  const home={toggles:[{step:0,value:true}],values:[62,66,69].map((value,step)=>({step,field:fields.midiNote,value})),configs:[{field:fields.midiNote,steps:3,direction:CORE_PRODUCT_SUBLANE_DIRECTIONS.forward,followTriggerHits:true}],swing:.14,pitchSettings:{mode:'notes' as const,root:62,scale:'Major' as const}};
  for(let index=0;index<SYNTH_EUCLIDEAN_LANE_COUNT;++index) {
    // The current slot has been changed to semitone/root60, after the home capture.
    const current=Array.from({length:SYNTH_EUCLIDEAN_LANE_COUNT},()=>({mode:'semitones',root:60,scale:'Chromatic'}));
    const reset=coreProductSequencerHomePayload('synth',index,home,60,current);
    // Keep the historical first-four results, and apply identical semantics in slots 5/6.
    assert.deepEqual(reset.pitch,[0,2,4],`slot ${index+1} must restore home scale degrees rather than current semitones`);
    const settings=reset.pitchSettings as unknown[];
    assert.deepEqual(settings[index],home.pitchSettings);assert.ok(settings.every((entry,i)=>i===index||entry===null));
    assert.deepEqual(reset.triggerToggles,new Map([[0,true]]));assert.equal(reset.swing,.14);
  }
});
