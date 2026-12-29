import assert from 'node:assert/strict';
import test from 'node:test';
import { CORE_PRODUCT_STEP_VALUE_FIELDS, CORE_PRODUCT_SUBLANE_DIRECTIONS } from './coreProductEvents';
import { normalizeSequencerStepValueConfigs } from './CoreProductHostSequencerAdapter';
import { createCoreProductDrumSequencerStepOverrideEvents } from './product/ProductSequencerStepOverrideEvents';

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
