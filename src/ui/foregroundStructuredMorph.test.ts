import assert from 'node:assert/strict';
import test from 'node:test';
import { createForegroundMorphClock, requiresForegroundStructuredMorph } from './foregroundStructuredMorph';
import { DEFAULT_STATE } from './state';
import { createForm } from '../audio/coreProductCreativeFx';
test('current structured FX uses foreground owner, legacy does not',()=>{
  assert.equal(requiresForegroundStructuredMorph(DEFAULT_STATE),false);
  assert.equal(requiresForegroundStructuredMorph({...DEFAULT_STATE,granularFormV1:createForm()}),true);
  assert.equal(requiresForegroundStructuredMorph({...DEFAULT_STATE,textureModel:'cassette'}),true);
});
test('foreground cycle reaches both endpoints and pauses elapsed time while hidden',()=>{
  const c=createForegroundMorphClock(0,0,()=>({phraseMs:1000,playMs:1000,morphMs:2000}));
  assert.equal(c.tick(0).position,0); assert.equal(c.tick(1000).position,0); assert.equal(c.tick(2000).position,50);
  c.pauseFor(10000); assert.equal(c.tick(12000).position,50); assert.equal(c.tick(13000).position,100); assert.equal(c.tick(14000).position,100); assert.equal(c.tick(15000).position,50); assert.equal(c.tick(16000).position,0);
});
