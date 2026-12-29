import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseOrbitDragTarget } from './OrbitSequencerCanvas';

test('orbit drag resolves nearest drawn centre; default overlapping node is editable and handles remain reachable',()=>{
  assert.deepEqual(chooseOrbitDragTarget({id:'node',distance:0},{index:0,distance:10}),{type:'note',id:'node'});
  assert.deepEqual(chooseOrbitDragTarget({id:'node',distance:10},{index:0,distance:0}),{type:'handle',index:0});
  assert.deepEqual(chooseOrbitDragTarget({id:'node',distance:3},{index:1,distance:3}),{type:'note',id:'node'});
  assert.deepEqual(chooseOrbitDragTarget(null,{index:2,distance:5}),{type:'handle',index:2});
  assert.equal(chooseOrbitDragTarget(null,null),null);
});
