import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { instantiateProductWorklet, waitForMessage } from './lib/productWorkletHarness.mjs';
import { createCoreProductSnapshot, encodeCoreProductSnapshot } from '../src/audio/coreProductSnapshot.ts';
import { buildCoreProductSnapshotDiff } from '../src/audio/CoreProductRuntimeAdapter.ts';
import { encodeDrumPrintBank } from '../src/audio/product/synthSequenceVariationEncoder.ts';
import { DEFAULT_GROOVE, encodeGroove } from '../src/audio/groove.ts';
import { receiveGrooveCapture, subscribeGrooveCapture } from '../src/audio/grooveCapture.ts';
import { KESSHO_PRODUCT_EVENT_IDS as Id } from '../src/audio/generated/kesshoProductEvents.ts';
import { commitDrumPrint, EMPTY_KIT, normalizeDrumKits } from '../src/ui/drums/drumKits.ts';
import { DEFAULT_STATE } from '../src/ui/state.ts';

const path = 'public/worklets/kessho-core-product.worklet.js';
const binary = readFileSync('public/worklets/kessho_core.wasm');
const g = { ...DEFAULT_GROOVE, fillEvery: 2, fill: 1, rate: 16,
  roles: DEFAULT_GROOVE.roles.map((r, i) => ({ ...r, fill: i > 0 ? 1 : 0, on: 0x9001 })) };
const kit = { ...EMPTY_KIT, mode: 'groove', groove: g };
const snapshot = player => {
  const result = createCoreProductSnapshot({ ...DEFAULT_STATE, drumEnabled: true, drumEuclidMasterEnabled: true,
    drumEuclid1Enabled: true, drumEuclidTempo: 1, sequencerMasterBPM: 120, padEnabled: false,
    drumKits: normalizeDrumKits([player]) });
  result.transport.bpm = 120;
  result.rng.state = 42;
  for (const lane of result.synthLanes) lane.enabled = false;
  for (const [i, lane] of result.drumLanes.entries()) {
    lane.enabled = i === 0; lane.muted = false; lane.initialStartDelaySeconds = 0;
  }
  return result;
};
const start = async player => {
  const { processor, messages } = instantiateProductWorklet(path, readFileSync(path, 'utf8'),
    binary.buffer.slice(binary.byteOffset, binary.byteOffset + binary.length));
  const result = await waitForMessage(messages, m => m.type === 'ready' || m.type === 'error');
  assert.equal(result.type, 'ready', result.message);
  processor.loadSnapshot(encodeCoreProductSnapshot(snapshot(player)));
  const post = event => processor.handleMessage({ type: 'event', event });
  post({ eventKind: Id.Start });
  const output = [[new Float32Array(128), new Float32Array(128)]];
  const render = blocks => {
    const audio = new Float32Array(blocks * 128);
    for (let i = 0; i < blocks; ++i) {
      processor.process([], output);
      audio.set(output[0][0], i * 128);
    }
    const error = messages.find(m => m.type === 'error');
    assert.ok(!error, error?.message);
    const telemetry = processor.readTelemetry();
    assert.equal(telemetry.generatedSequencerCaptureOverflowCount, 0);
    receiveGrooveCapture(telemetry.generatedSequencerCaptureEvents);
    return audio;
  };
  const commit = (requestId, payload) => processor.handleMessage({
    type: 'sequencer-variation-bank-set', sequencerId: 2, requestId, laneIndex: 0, payload,
  });
  const receipt = id => messages.find(m => m.type === 'sequencer-variation-receipt' && m.requestId === id);
  return { processor, messages, post, render, commit, receipt, control: (index, value) => post({ eventKind: Id.GrooveControl, index, value, targetId: 0, paramId: index + 10 }) };
};
// A kit switched to Steps has no rate. It must still release an armed UI.
const inactive = await start(EMPTY_KIT);
let rejected;
const stopListening = subscribeGrooveCapture(result => { rejected = result; });
inactive.control(1, 1);
inactive.render(2);
stopListening();
assert.deepEqual(rejected, { lane: 0, request: 11, action: 4 });

const takes = [];
const unsubscribe = subscribeGrooveCapture(result => { takes[result.action] = result.take; });
const live = await start(kit);
live.control(2, 2);
live.control(1, 2);
const played = live.render(1500);
assert.ok(played.some(x => Math.abs(x) > 1e-5), 'Groove must produce audio');
assert.equal(takes[2]?.cells.length, 32, 'two bars captured');
assert.deepEqual(takes[1], takes[2], 'frozen loop differs from performance');
const hits = takes[2].cells.flat();
assert.ok(hits.some(h => h.nudge !== 0), 'humanize or swing missing');
assert.ok(hits.every(h => h.color === 0), 'default Color changed timbre');
assert.ok(hits.some(h => h.ratchet === 2), 'fixture must contain a fill ratchet');
const diff = buildCoreProductSnapshotDiff(snapshot(kit), snapshot({ ...kit, groove: { ...g, density: 0, seed: 3 } }));
assert.ok(diff.applied && diff.events.some(e => e.eventKind === Id.SetGrooveProgram));
for (const event of diff.events) live.post(event);
live.control(3, 0);
live.render(2);
assert.deepEqual(takes[3], takes[2], 'editing the generator changed the loop');
live.control(0, 0);
live.render(748);
assert.equal(takes[0]?.cells.length, 0, 'Release missing');
const printed = commitDrumPrint(kit, 'B', takes[2]);
const replay = await start(JSON.parse(JSON.stringify(printed)));
const reproduced = replay.render(1500);
let peakError = 0;
for (let i = 0; i < played.length; ++i) peakError = Math.max(peakError, Math.abs(played[i] - reproduced[i]));
assert.ok(peakError < 1e-6, 'Performance print changed the audio. Peak error ' + peakError);
const transactional = await start(kit);
const program = encodeGroove(0, undefined, takes[2]);
const invalid = program.slice();
invalid[1] = 15;
transactional.commit(1, encodeDrumPrintBank(3, invalid));
// The preview queues control messages until the render boundary.
transactional.processor.applyPendingRenderMessages();
assert.equal(transactional.receipt(1)?.accepted, false, 'bad rate must leave a retryable take');
transactional.commit(2, encodeDrumPrintBank(3, program));
assert.equal(transactional.receipt(2), undefined, 'cannot acknowledge a staged take');
const committed = transactional.render(1500);
const accepted = transactional.receipt(2);
assert.equal(accepted?.accepted, true, accepted?.error);
assert.equal(accepted.activeRevision, accepted.revision);
assert.deepEqual(committed, reproduced, 'bank handoff changed the printed audio');
const simultaneous = await start(kit);
simultaneous.processor.handleMessage({ type: 'recorded-capture-control', request: {
  action: 'start', enabled: true, sessionToken: 'parallel', source: 'randomChords', sourceLaneIndex: 0,
  targetLaneIndex: 0, policy: 'fixed', mode: 'replace', durationBeats: 16, beatsPerBar: 4, gridSteps: 16,
} });
simultaneous.control(2, 1);
simultaneous.render(800);
const receipts = simultaneous.messages.filter(m => m.type === 'groove-capture');
assert.ok(receipts.length, 'active synth capture consumed drum events');
for (const batch of receipts) receiveGrooveCapture(batch.events);
assert.equal(takes[2].cells.length, 16);
assert.ok(simultaneous.messages.filter(m => m.type === 'recorded-capture-batch').every(m =>
  !m.batch.events?.length), 'drum events leaked into the synth recorder');
unsubscribe();
console.log('Groove worklet PASS, 2 bars, ' + hits.length + ' role hits, loop, live edits, release and performance replay, peak error ' + peakError);
