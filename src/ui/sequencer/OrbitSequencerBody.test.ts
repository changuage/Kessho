import assert from 'node:assert/strict';
import test from 'node:test';
import { equivalentOrbitSpeedValue } from './orbitSequencerMath';

test('orbit speed mode switch preserves nominal angular rate within native representable bounds',()=>{
  for (const [percent,divisor] of [[100,1],[50,2],[200,.5],[800,.125],[25,4]] as const) {
    assert.equal(equivalentOrbitSpeedValue('bpmPercent',percent,'syncDivisor'),divisor);
    assert.equal(equivalentOrbitSpeedValue('syncDivisor',divisor,'bpmPercent'),percent);
  }
  assert.equal(equivalentOrbitSpeedValue('bpmPercent',1,'syncDivisor'),64);
  assert.equal(equivalentOrbitSpeedValue('syncDivisor',100,'bpmPercent'),100/64);
});
