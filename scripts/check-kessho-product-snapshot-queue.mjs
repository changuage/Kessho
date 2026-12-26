import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const code = readFileSync(new URL('../public/worklets/kessho-core-product.worklet.js', import.meta.url), 'utf8');
let Processor;
vm.runInNewContext(code, {
  AudioWorkletProcessor: class {}, registerProcessor: (_, ctor) => { Processor = ctor; },
  ArrayBuffer, Uint8Array, Float32Array, DataView, Set,
});
function fixture() {
  const proc = Object.create(Processor.prototype);
  const receipts = [], rendered = [], controls = [];
  Object.assign(proc, {
    ready: true, pendingRenderMessages: [], pendingRenderEventCount: 0, pendingRenderBoundaryCount: 0, pendingSnapshotAck: null,
    renderedFrameCount: 0, current: 0, port: { postMessage: (msg) => receipts.push(msg) },
    loadSnapshot(snapshot) { if (snapshot === -1) throw new Error('invalid'); this.current = snapshot; },
    enqueueEvent(event) { controls.push(event); },
  });
  const send = (id, value = id) => proc.handleMessage({
    type: 'snapshot', snapshot: value, snapshotRequestId: id,
    metadata: { revision: id, encodedSnapshotHash: 'snapshot-' + id },
  });
  const block = () => {
    proc.applyPendingRenderMessages();
    rendered.push(proc.current);
    proc.postPendingSnapshotAck(128);
    proc.renderedFrameCount += 128;
  };
  return { proc, receipts, rendered, controls, send, block };
}
test('snapshot bursts have one honest render boundary each and preserve event ordering', () => {
  const f = fixture();
  f.send(1); f.send(2); f.proc.handleMessage({ type: 'event', event: 'after 2' }); f.send(3);
  assert.equal(f.receipts.length, 0);
  f.block(); f.block();
  assert.equal(f.controls.length, 0);
  f.block();
  assert.deepEqual(f.controls, ['after 2']);
  f.block();
  assert.deepEqual(f.rendered, [1, 2, 2, 3]);
  assert.deepEqual(f.receipts.map(x => [x.requestId, x.appliedAtFrame]), [[1, 128], [2, 256], [3, 512]]);
});
test('invalid snapshot rejects only its own receipt and preserves the previous audible state and later queue', () => {
  const f = fixture(); f.send(1); f.send(2, -1); f.send(3); f.block(); f.block(); f.block();
  assert.deepEqual(f.rendered, [1, 1, 3]);
  assert.deepEqual(f.receipts.map(x => [x.type, x.requestId]), [
    ['snapshot-applied', 1], ['snapshot-rejected', 2], ['snapshot-applied', 3],
  ]);
});
test('snapshot queue is bounded and does not silently acknowledge overflow', () => {
  const f = fixture(); for (let i = 1; i <= 65; i++) f.send(i);
  assert.equal(f.proc.pendingRenderMessages.length, 64);
  assert.equal(f.receipts[0].type, 'snapshot-rejected'); assert.equal(f.receipts[0].requestId, 65);
  f.block(); assert.equal(f.proc.pendingRenderMessages.length, 63);
  assert.equal(f.receipts[1].requestId, 1);
});

test('control events use one atomic ABI call and invalid suffix never calls it', () => {
  const proc = Object.create(Processor.prototype);
  const calls = [];
  Object.assign(proc, {
    engine: 1, eventPtr: 16, view: new DataView(new ArrayBuffer(16 + 4096 * 40)),
    api: { enqueueEvents: (engine, ptr, count) => { calls.push([engine, ptr, count]); return 1; } },
  });
  const start = { eventKind: 3 };
  proc.enqueueEvents([start, start]);
  assert.deepEqual(calls, [[1, 16, 2]]);
  assert.equal(proc.view.getUint32(20, true), 3);
  assert.equal(proc.view.getUint32(60, true), 3);
  assert.throws(() => proc.enqueueEvents([start, { eventKind: 0xffffffff }]));
  assert.throws(() => proc.enqueueEvents(Array(4097).fill(start)));
  assert.equal(calls.length, 1);
});


test('sequencer UI decoder reads independent lane receipts beyond both existing lane arrays', () => {
  const proc = Object.create(Processor.prototype);
  const ptr = 16;
  const view = new DataView(new ArrayBuffer(ptr + 106020));
  view.setUint32(ptr + 4, 17, true);
  for (const [offset, index, revision, kind] of [[105636, 1, 15, 3], [105828, 15, 17, 4]]) {
    view.setUint32(ptr + offset + index * 12, revision, true);
    view.setUint32(ptr + offset + index * 12 + 4, kind, true);
    view.setUint32(ptr + offset + index * 12 + 8, 0xfeed1234, true);
  }
  Object.assign(proc, { view, engine: 1, sequencerUiStatePtr: ptr,
    api: { copySequencerUiState: () => 1 }, readSequencerLaneUiState: offset => offset });
  const state = proc.readSequencerUiState(17);
  assert.equal(state.synthLanes[15], ptr + 36 + 15 * 3300);
  assert.equal(state.drumLanes[15], ptr + 36 + 31 * 3300);
  assert.equal(state.synthLaneChanges[1].revision, 15);
  assert.equal(state.synthLaneChanges[1].changeKind, 3);
  assert.equal(state.drumLaneChanges[15].revision, 17);
  assert.equal(state.drumLaneChanges[15].changeKind, 4);
  assert.equal(state.drumLaneChanges[15].homeCaptureToken, 0xfeed1234);
  assert.equal(state.drumLaneChanges[14].revision, 0);
  proc.api.copySequencerUiState = () => -1;
  assert.equal(proc.readSequencerUiState(18), null);
  assert.equal(proc.lastSequencerUiStateRevision, 17);
});


test('earlier control groups render before a snapshot and group capacity never splits a transaction', () => {
  const f = fixture();
  const posted = [];
  f.proc.enqueueEvents = (events) => posted.push(events.length);
  f.proc.handleMessage({ type: 'events', events: Array(2500).fill({ eventKind: 3 }) });
  f.proc.handleMessage({ type: 'events', events: Array(2000).fill({ eventKind: 3 }) });
  f.send(42);
  assert.deepEqual(posted, [], 'controls belong to render ordering even before a snapshot arrives');
  f.block();
  assert.deepEqual(posted, [2500]);
  assert.equal(f.rendered[0], 0);
  f.block();
  assert.deepEqual(posted, [2500, 2000]);
  assert.equal(f.rendered[1], 0);
  f.block();
  assert.equal(f.rendered[2], 42);
  assert.equal(f.receipts[0].requestId, 42);
});


test('many independent control messages use the ABI capacity, not the snapshot boundary count', () => {
  const f = fixture();
  for (let i = 0; i < 128; i++) f.proc.handleMessage({ type: 'event', event: i });
  assert.equal(f.proc.pendingRenderEventCount, 128);
  assert.equal(f.proc.pendingRenderBoundaryCount, 0);
  f.block();
  assert.equal(f.controls.length, 128);
  assert.equal(f.proc.pendingRenderEventCount, 0);
});
