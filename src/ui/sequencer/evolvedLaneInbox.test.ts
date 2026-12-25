import assert from 'node:assert/strict';
import { createEvolvedLaneInbox, createSequencerHomeCaptureFence } from './evolvedLaneInbox';
import { selectChangedSequencerLanes } from './sequencerTriggerPatternSyncKey';
import { createCoreProductSynthSequencerStepOverrideEvents, createCoreProductDrumSequencerStepOverrideEvents } from '../../audio/product/ProductSequencerStepOverrideEvents';

const inbox = createEvolvedLaneInbox(4);
inbox.push({ laneIndex: 0, version: 1, data: { expression: [[0.8]] }, subLaneStates: { expression: { steps: 4 } } });
inbox.push({ laneIndex: 1, version: 2, data: { probability: [null, [0.5]] }, swing: 0.2 });
inbox.push({ laneIndex: 0, version: 3, data: { pitch: [[2]] }, subLaneStates: { expression: { direction: 'reverse' } } });
inbox.push({ laneIndex: 4, version: 4, data: {} });
let delivered = inbox.drain();
assert.deepEqual(delivered.map(x => x.laneIndex), [1, 0]);
assert.deepEqual(delivered[1]?.data, { expression: [[0.8]], pitch: [[2]] });
assert.deepEqual(delivered[1]?.subLaneStates?.expression, { steps: 4, direction: 'reverse' });
assert.deepEqual(inbox.drain(), []);
inbox.push({ laneIndex: 0, version: 5, data: { pitch: [[8]] } });
delivered = inbox.drain();
assert.deepEqual(delivered[0]?.data, { pitch: [[8]] }, 'consumed fields cannot replay over later edits');

const previous = ['old dice', 'old authored', 'unchanged'];
const echo = ['new dice', null, null];
assert.deepEqual(selectChangedSequencerLanes(['new dice', 'new authored', 'unchanged'], previous, echo), [1]);
assert.deepEqual(previous, ['new dice', 'new authored', 'unchanged']);
assert.deepEqual([...echo], [null, null, null]);
assert.deepEqual(selectChangedSequencerLanes(previous, previous, echo), []);
echo[0] = 'older expected';
assert.deepEqual(selectChangedSequencerLanes(['user newer', 'new authored', 'unchanged'], previous, echo), [0]);
assert.equal(echo[0], null);
const events = createCoreProductSynthSequencerStepOverrideEvents({
  triggerToggles: [new Map([[0, true]]), new Map([[2, true]]), new Map([[3, true]])],
  expression: [[0.2], [0.4], [0.6]],
}, undefined, [1]);
assert(events.length > 0);
assert(events.every(event => event.index === 1), 'authored neighbor must not clear Dice lane');
const fence = createSequencerHomeCaptureFence(4);
const first = fence.begin(1);
assert.equal(fence.acceptMutation(1, undefined), false, 'new UI load owns its raw lane before native dispatch');
assert.equal(fence.acceptMutation(2, undefined), true, 'adjacent lane remains live');
const second = fence.begin(1);
assert.notEqual(first.token, second.token);
assert.equal(fence.acceptMutation(1, first.token), false);
assert.equal(fence.pending(1), true, 'old receipt must not open the newer load');
first.cancel();
assert.equal(fence.pending(1), true, 'older failed command must not cancel newer load');
assert.equal(fence.acceptMutation(1, second.token), false, 'receipt is not an edit');
assert.equal(fence.acceptMutation(1, undefined), true, 'real subsequent data now owns the lane');
const failed = fence.begin(1);
failed.cancel();
assert.equal(fence.pending(1), false);

const drum = createCoreProductDrumSequencerStepOverrideEvents({
  triggerToggles: [new Map([[0, true]]), new Map([[2, true]]), new Map([[3, true]])],
  pitch: [[0], [1], [2]],
}, undefined, [1]);
assert(drum.length > 1);
assert(drum.slice(0, -1).every(event => event.index === 1), 'Drum edit must not clear neighboring lanes');
assert.equal(drum[drum.length - 1]?.paramId, 2, 'Drum host commit carries one exact lane mask');
console.log('bounded lane inbox / actual home request ownership / exact echo and scoped native event routing PASS');
