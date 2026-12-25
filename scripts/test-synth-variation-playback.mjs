import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { instantiateProductWorklet, waitForMessage } from './lib/productWorkletHarness.mjs';
import { publishCoreProductSequencerVisuals } from '../src/audio/CoreProductHostSequencerVisuals.ts';
import { createCoreProductSnapshot, encodeCoreProductSnapshot } from '../src/audio/coreProductSnapshot.ts';
import { encodeSynthSequenceVariationBank, SYNTH_SEQUENCE_VARIATION_SCHEMA_VERSION_WIRE } from '../src/audio/product/synthSequenceVariationEncoder.ts';
import { createCoreProductJourneyScheduleEnabledEvent, createCoreProductJourneyScheduleEvents }
  from '../src/audio/product/journey/createBackgroundJourneyEvents.ts';
import { createJourneyMovementEvent, createCoreProductHarmonyLiveChordGestureEvents, createCoreProductSequencerLaneParamEvent, createCoreProductModulationRangeEvent,
  createCoreProductTransportTransitionEvent,
  CORE_PRODUCT_MODULATION_RANGE_MODE, resolveCoreProductRangeTargets } from '../src/audio/coreProductEvents.ts';
import { compileProductSceneProgram, createCoreProductScenePositionEvent,
  createCoreProductSceneProgramEvents } from '../src/audio/product/scene/compileProductSceneProgram.ts';
import { buildCoreProductSnapshotDiff } from '../src/audio/CoreProductRuntimeAdapter.ts';
import { KESSHO_PRODUCT_EVENT_IDS } from '../src/audio/generated/kesshoProductEvents.ts';
import { coreProductSequencerClockRejoinMask } from '../src/audio/CoreProductHostSequencerClock.ts';
import { alignSynthParts } from '../src/ui/sequencer/synthPartOrder.ts';
import { KESSHO_PRODUCT_PARAM_IDS } from '../src/audio/generated/kesshoProductParams.ts';
import { SEQUENCER_MODE_IDS } from '../src/audio/coreProductSequencerFaceSnapshot.ts';
import { normalizePresetVersion } from '../src/presets/presetUtils.ts';
import { buildPresetVersionMetadata } from '../src/presets/versionMetadataHelpers.ts';
import { applyTake } from '../src/ui/sequencer/synthPartEditing.ts';
import { autoPrintSynthSequenceVariation, notesCellNotes } from '../src/ui/sequencer/synthSequenceVariations.ts';
import { DEFAULT_STATE, RETIRED_STATE_KEYS, migratePreset } from '../src/ui/state.ts';
import { createEmptyStepOverrides } from '../src/ui/sequencer/stepOverrideSerialization.ts';
import { useSynthPartSelection } from '../src/ui/synth/useSynthPartSelection.ts';
import { useSynthLaneEdits } from '../src/ui/synth/useSynthLaneEdits.ts';
import { mountProbe } from '../src/ui/sequencer/mountSequencerProbe.ts';
import { act, useReducer, useState } from 'react';

// Only the message port and the audio device are simulated. The processor loads the shipping WASM.
const path = 'public/worklets/kessho-core-product.worklet.js';
const binary = readFileSync('public/worklets/kessho_core.wasm');
const lane = 5;
let state = {
  ...DEFAULT_STATE, leadEnabled: true, padEnabled: false, drumEnabled: false,
  synthEuclideanMasterEnabled: true, synthEuclid1Enabled: false, synthEuclid6Enabled: true,
  synthEuclid6Source: 'lead1', sequencerMasterBPM: 60, synthEuclidBaseBPM: 60,
  synthSequenceVariationBanks: Array(6).fill(null),
};
let edits;
function Probe() {
  const [, render] = useReducer(n => n + 1, 0);
  const [activeTab, setActiveTab] = useState(lane);
  const selection = useSynthPartSelection(state, 1, setActiveTab);
  edits = useSynthLaneEdits({
    state, presetVersion: 1,
    onStateChange(change) { state = change(state); render(); },
  }, {
    activeTab, sequencerModels: Array(6).fill({ trigger: { steps: 4, pattern: [true, false, false, false] } }),
    clockDivs: Array(6).fill('1/16'), stepOverrides: createEmptyStepOverrides(6),
    subLaneStates: [], swings: [], linked: [], evolveConfigs: [], pitchSettings: [],
  }, selection);
  return null;
}
async function start(generator, configure, presetState = state) {
  const { processor, messages } = instantiateProductWorklet(path, readFileSync(path, 'utf8'),
    binary.buffer.slice(binary.byteOffset, binary.byteOffset + binary.length));
  const result = await waitForMessage(messages, m => m.type === 'ready' || m.type === 'error');
  assert.equal(result.type, 'ready', result.message);
  // Isolate part six so another clock cannot satisfy the audio or hit assertions.
  const snapshot = createCoreProductSnapshot({ ...presetState, rngSeed: 42 });
  snapshot.harmony.seedMaterial = '2026-12-13T00|[["seedWindow","hour"]]|E_ROOT';
  snapshot.rng.state = 42;
  snapshot.transport.bpm = 60;
  for (const [index, part] of snapshot.synthLanes.entries()) part.enabled = index === lane;
  if (generator) {
    snapshot.transport.barsPerPhrase = 1;
    snapshot.transport.phraseSeconds = 4;
    snapshot.harmony.chordIntervalSeconds = 4;
    snapshot.harmony.phraseLengthSeconds = 4;
    snapshot.harmony.progressionPhraseSeconds = 4;
    snapshot.synthLanes[lane].random.phraseSeconds = 4;
  }
  configure?.(snapshot);
  processor.loadSnapshot(encodeCoreProductSnapshot(snapshot));
  const outputs = [[new Float32Array(128), new Float32Array(128)]];
  function render(blocks, audio, right) {
    let peak = 0;
    for (let b = 0; b < blocks; b++) {
      processor.process([], outputs);
      if (audio) audio.set(outputs[0][0], b * 128);
      if (right) right.set(outputs[0][1], b * 128);
      for (const channel of outputs[0]) for (const sample of channel) peak = Math.max(peak, Math.abs(sample));
    }
    assert.ok(Number.isFinite(peak));
    const runtime = processor.readSequencerVariationRuntime(lane);
    const error = messages.find(message => message.type === 'error');
    assert.ok(!error, error?.message);
    return { ...runtime, peak, hits: processor.readTelemetry().synthSequencerHitCounts[lane] };
  }
  function commit(requestId, payload = encodeSynthSequenceVariationBank(state.synthSequenceVariationBanks[lane])) {
    processor.handleMessage({ type: 'sequencer-variation-bank-set', laneIndex: lane, requestId, payload });
  }
  const receipt = id => messages.find(m => m.type === 'sequencer-variation-receipt' && m.requestId === id);
  const old = encodeSynthSequenceVariationBank(null);
  new DataView(old).setUint32(0, 1, true);
  commit(0, old);
  assert.equal(receipt(0), undefined, 'an ordered bank must not receive a receipt before rendering');
  render(1); // process the validation boundary while transport is still stopped
  assert.equal(receipt(0)?.accepted, false, 'version 1 must be migrated before it reaches the processor');
  if (!generator) commit(1, encodeSynthSequenceVariationBank(presetState.synthSequenceVariationBanks[lane]));
  processor.handleMessage({ type: 'event', event: { eventKind: 3 } });
  return { render, commit, receipt, processor, messages, snapshot };
}

function reloadBank() {
  const metadata = buildPresetVersionMetadata({ synthSequenceVariationBanks: state.synthSequenceVariationBanks });
  const saved = JSON.stringify({ v: 1, note: 'variation test', timestamp: Date.now(), data: state, ...metadata });
  const loaded = normalizePresetVersion(JSON.parse(saved));
  assert.ok(loaded?.synthSequenceVariationBanks?.[lane]);
  state = { ...state, synthSequenceVariationBanks: loaded.synthSequenceVariationBanks };
}

// The old pool and Play fields must neither sound nor survive a save.
{
  const clean = migratePreset({ name: 'Clean', state });
  const legacy = migratePreset({ name: 'Legacy', state: { ...state,
    harmonyChordSequenceEnabled: true, harmonyChordSequence: [3, 0, 1, 2],
    harmonyChordSlots: [{ id: 3, chord: { notes: [{ midi: 99 }] } }],
    chordProgressionEnabled: true, chordProgressionSteps: 7, synthPlayConfigs: [{ enabled: true }],
  } });
  const saved = JSON.parse(JSON.stringify(legacy));
  for (const key of RETIRED_STATE_KEYS) assert.ok(!(key in saved.state), 'retired key saved: ' + key);
  const reloaded = migratePreset(saved);
  const play = async preset => {
    const player = await start(true, snapshot => {
      quickHarmony(snapshot);
      Object.assign(snapshot.synthLanes[lane], { muted: false, stepCount: 4, fillCount: 4,
        manualStepMaskLow: 15, manualStepMaskHigh: 0, clockDivision: 16, probability: 1, initialStartDelaySeconds: 0 });
    }, preset.state);
    const audio = new Float32Array(48000);
    assert.ok(player.render(375, audio).peak > 0.0001);
    return audio;
  };
  const expected = await play(clean);
  for (const preset of [legacy, reloaded]) {
    const audio = await play(preset);
    assert.ok(audio.every((v, i) => v === expected[i]), 'retired chord fields changed the seeded output');
  }
  console.log('Legacy chord preset played identically before and after reload, without retired fields');
}

// Exercise a prepared partial edit on the shipping worklet. Each one-second
// window is one whole four-step cycle. Crossing in either direction must not
// restart the playhead or squash the pattern into the live overrides.
{
  const player = await start(true, snapshot => {
    Object.assign(snapshot.synthLanes[lane], {
      stepCount: 4, fillCount: 1, clockDivision: 16, swing: 0, probability: 1,
      manualStepMaskLow: 1, manualStepMaskHigh: 0, muted: false, initialStartDelaySeconds: 0,
    });
  });
  const b = structuredClone(player.snapshot);
  b.synthLanes[lane].manualStepMaskLow = 15;
  b.synthLanes[lane].random.partId = 0xfffedcba;
  const scene = compileProductSceneProgram(player.snapshot, b);
  player.processor.handleMessage({ type: 'events', events: createCoreProductSceneProgramEvents(scene) });
  const hits = [];
  let previous = 0;
  for (const phase of [0, 0.49, 0.5, 1, 0.25]) {
    player.processor.handleMessage({ type: 'event', event: createCoreProductScenePositionEvent(phase) });
    const output = player.render(375);
    assert.ok(output.peak > 0.0001, 'expected audible scene playback at ' + phase);
    hits.push(output.hits - previous);
    previous = output.hits;
  }
  assert.deepEqual(hits, [1, 1, 4, 4, 1]);
  console.log('Prepared scene restored the running trigger pattern in both directions', hits);
}

function sceneWithChords(snapshot, pitches) {
  const endpoint = structuredClone(snapshot);
  const h = endpoint.harmony;
  h.canonicalProgressionEnabled = true;
  h.canonicalProgressionEventCount = pitches.length;
  h.canonicalProgressionCurrentEvent = 0;
  pitches.forEach((midi, step) => {
    h.canonicalProgressionDurationUnit[step] = 1;
    h.canonicalProgressionDurationValue[step] = 1;
    h.canonicalProgressionSource[step] = 1;
    h.canonicalProgressionChord[step].behavior = 1;
    h.canonicalProgressionNoteCount[step] = 1;
    Object.assign(h.canonicalProgressionNotes[step * 8], { midi, velocity: 1 });
  });
  return endpoint;
}

function quickHarmony(snapshot) {
  Object.assign(snapshot.harmony, { phraseLengthSeconds: 0.25, chordIntervalSeconds: 0.25,
    progressionPhraseSeconds: 0.25, cofEnabled: false });
}

// A scene change replaces the score at 50%. The next clock tick owns the sound.
{
  const { snapshot, processor, render } = await start(true, quickHarmony);
  const a = sceneWithChords(snapshot, [60, 62]);
  const b = sceneWithChords(snapshot, [70.5, 72.5]);
  const scene = compileProductSceneProgram(a, b);
  assert.deepEqual(scene.unsupportedKeys, []);
  const send = events => processor.handleMessage({ type: 'events', events });
  const position = value => send([createCoreProductScenePositionEvent(value)]);
  const pool = () => Array.from(processor.readTelemetry().harmonyNotePoolMidi);
  send(createCoreProductSceneProgramEvents(scene));
  position(0.49);
  render(100);
  assert.deepEqual(pool(), [60], 'first clock tick should use A');
  position(0.5);
  render(20);
  assert.deepEqual(pool(), [60], 'midpoint must not retrigger the chord');
  render(70);
  assert.deepEqual(pool(), [72.5], 'B must continue on the second event');
  position(0.49);
  render(95);
  assert.deepEqual(pool(), [60], 'return to A keeps the clock running');
  const incomplete = createCoreProductSceneProgramEvents(compileProductSceneProgram(a, sceneWithChords(snapshot, [84, 86])))
    .filter(e => !(e.eventKind === KESSHO_PRODUCT_EVENT_IDS.SetSceneProgression && e.targetId === 2 &&
      e.index === 2 && e.flags === 8));
  send(incomplete);
  position(1);
  render(95);
  assert.equal(processor.readTelemetry().sceneProgramRevision, scene.revision);
  assert.deepEqual(pool(), [72.5], 'truncated replacement must preserve the previous score');
  console.log('Prepared scores preserved chord timing A → B → A, incomplete upload retained B');
}

// Exercise the actual browser schedule, including the pause control used by
// the status pill. The worklet keeps playing while Journey gives up the key.
{
  const { snapshot, processor, render } = await start(true, s => {
    quickHarmony(s);
    Object.assign(s.harmony, { rootMidi: 60, morphEndpointRootMidi: [60, 60], morphCofRootPathCount: 0,
      cofHomeRoot: 0, cofCurrentStep: 0, cofEnabled: true,
      cofDriftDirection: 0, cofDriftRate: 2, cofDriftRange: 3 });
  });
  const a = sceneWithChords(snapshot, [61]);
  const b = sceneWithChords(snapshot, [76.5]);
  const holdFrames = 1280n, morphFrames = 51200n;
  const events = createCoreProductJourneyScheduleEvents({
    entries: [{ fromNodeIndex: 0, toNodeIndex: 1, transitionProgramIndex: 0, flags: 0, holdFrames, morphFrames,
      arrival: { cofHomeRoot: 4, cofEnabled: false, cofDriftDirection: 0, cofDriftRate: 1, cofDriftRange: 3 } }],
    transitionPrograms: [compileProductSceneProgram(a, b)], loopStartIndex: null,
    totalFrames: holdFrames + morphFrames, referencedNodeMask: 3, rngStateAfterPlan: 42, revision: 17,
  });
  const send = (...events) => processor.handleMessage({ type: 'events', events });
  const read = () => processor.readTelemetry();
  send(...events, createCoreProductJourneyScheduleEnabledEvent(true));
  render(170);
  assert.equal(read().journeyScheduleRevision, 17);
  assert.equal(read().harmonyRootMidi, 62, 'the C to E route reaches D without additional drift');
  assert.deepEqual(Array.from(read().harmonyNotePoolMidi), [61]);
  send(createJourneyMovementEvent('schedule', false));
  render(1);
  const held = read();
  assert.ok(Math.abs(held.journeyMorphProgress - 0.4) < 0.0001);
  render(117); // cross two phrase boundaries with movement suspended
  const drifted = read();
  assert.equal(drifted.journeyMorphProgress, held.journeyMorphProgress);
  assert.equal(drifted.harmonyRootMidi, 69, 'a paused Journey should allow one fifth of drift');
  assert.deepEqual(Array.from(drifted.harmonyNotePoolMidi), [61], 'a Fixed chord must stay fixed under drift');
  send(createJourneyMovementEvent('schedule', true));
  render(1);
  const resumed = read();
  assert.ok(resumed.journeyMorphProgress > 0.4 && resumed.journeyMorphProgress < 0.405);
  assert.equal(resumed.harmonyRootMidi, 69, 'resume must depart from the effective key');
  render(238);
  assert.ok(read().journeyScheduleRunning, 'pause must extend the deadline');
  assert.deepEqual(Array.from(read().harmonyNotePoolMidi), [76.5]);
  render(2);
  assert.equal(read().journeyScheduleRunning, false);
  assert.equal(read().journeyTransitionCount, 1);
  render(200);
  assert.equal(read().harmonyRootMidi, 64, 'the arrival drift policy must win');
  console.log('Journey held 40%, drifted D → A, resumed from A and arrived in E with the destination score');
}

const cleanup = await mountProbe(Probe);
try {
  await act(() => edits.selectVariationForEdit(lane, 'A'));
  const player = await start();
  const a = player.render(90);
  assert.equal(player.receipt(1)?.accepted, true, player.receipt(1)?.error);
  assert.equal(a.activeVariation, 0);
  assert.equal(a.hits, 1);
  assert.ok(a.peak > 0.001);
  assert.equal(a.nextBoundaryFrame, 48000);
  assert.equal(player.processor.view.getUint32(player.processor.sequencerVariationRuntimePtr, true),
    SYNTH_SEQUENCE_VARIATION_SCHEMA_VERSION_WIRE, 'native telemetry and the frontend must agree on the runtime schema');

  await act(() => edits.selectVariationForEdit(lane, 'B'));
  await act(() => edits.updateVariationTrigger(lane, 2));
  player.commit(2);
  // 375 quanta of 128 samples cover the entire first phrase at 60 BPM.
  assert.equal(player.render(375 - 90).activeVariation, 0);
  assert.equal(player.receipt(2), undefined, 'a pending bank must not receive an early acknowledgement');
  const b = player.render(1);
  assert.equal(player.receipt(2)?.accepted, true, player.receipt(2)?.error);
  assert.equal(b.activeVariation, 1);
  assert.equal(b.nextBoundaryFrame, 96000);
  assert.equal(player.render(180).hits, 0);
  assert.equal(player.render(60).hits, 1);

  // The next two phrases isolate an edit to the playing B. Muting the
  // programmed attack must not erase the value when the sublane is disabled.
  await act(() => {
    edits.variationEdits.laneState('probability', { enabled: true, steps: 4 });
    edits.variationEdits.triggerField('probability', 2, 0);
  });
  player.commit(3);
  player.render(375 - 241);
  const muted = player.render(375);
  assert.equal(player.receipt(3)?.accepted, true, player.receipt(3)?.error);
  assert.equal(muted.hits, 0, 'zero probability must skip the third step');
  await act(() => edits.variationEdits.laneState('probability', { enabled: false }));
  player.commit(4);
  const resumed = player.render(240);
  assert.equal(player.receipt(4)?.accepted, true, player.receipt(4)?.error);
  assert.equal(resumed.hits, 1, 'turning off probability must restore the hit');

  reloadBank();
  const savedLane = state.synthSequenceVariationBanks[lane].variations.B.lane;
  assert.equal(savedLane.state.subLaneStates.probability.enabled, false);
  assert.equal(savedLane.overrides.probability[0][2], 0);
  const replay = await start();
  const rest = replay.render(180);
  assert.equal(replay.receipt(1)?.accepted, true, replay.receipt(1)?.error);
  assert.equal(rest.activeVariation, 1);
  assert.equal(rest.hits, 0);
  assert.ok(rest.peak < 1e-6, 'a reloaded B must stay silent until its third step');
  const hit = replay.render(60);
  assert.equal(hit.hits, 1);
  assert.equal(hit.activeStep, 2);
  assert.ok(hit.peak > 0.001, 'the edited step must produce audio after reloading');
  console.log('Synth part 6 passed A to B playback, boundary acknowledgement and preset audio replay');
} finally {
  await cleanup();
}

// The tempo grid, probability gate and Notes cursor use different clocks.
// Compare the browser callbacks with the first differing stereo sample in
// otherwise identical renders, so tails from earlier notes cannot fool us.
{
  const phrase = (id, steps, nudges) => {
    const print = autoPrintSynthSequenceVariation({
      notes: steps.map(step => ({
        onsetBeats: step / 4, durationBeats: 0.0625, velocity: 0.8, pitch: 65 + step, sourceId: 3,
      })),
      baseLane: { overrides: {}, state: { clockDiv: '1/16' } },
      targetVariation: id, phraseBeats: 1, bank: null, clockDiv: '1/16',
    });
    assert.ok(print.accepted, print.message);
    const part = print.bank.variations[id].lane;
    const sub = { enabled: true, steps: 4, direction: 'forward', followTriggerHits: false, valueMode: 'sequence' };
    Object.assign(part.state.subLaneStates, { nudge: sub, probability: sub });
    part.overrides.nudge[0] = nudges;
    part.overrides.probability[0][2] = 0;
    return print.bank;
  };
  const bank = phrase('A', [1, 2, 3], [0, -0.25, 0, 0.125]);
  bank.variations.B = phrase('B', [0], [-0.25, 0, 0, 0]).variations.B;
  Object.assign(bank, { chainEnabled: true, chainOrder: ['A', 'B'], phraseBeats: 2 });
  const render = async (mute, blocks, observe = false) => {
    const preset = structuredClone(state);
    const copy = structuredClone(bank);
    if (mute) copy.variations[mute[0]].lane.overrides.probability[0][mute[1]] = 0;
    preset.synthSequenceVariationBanks[lane] = copy;
    const player = await start(false, undefined, preset);
    const left = new Float32Array(blocks * 128);
    const right = new Float32Array(blocks * 128);
    const changes = [];
    let last = '';
    const announcements = [];
    if (!observe) player.render(blocks, left, right);
    else for (let b = 0; b < blocks; b++) {
      const cursor = player.render(1, left.subarray(b * 128), right.subarray(b * 128));
      player.processor.postVisualTelemetry();
      const visual = player.messages.pop();
      assert.equal(visual.type, 'visual-telemetry', visual.message);
      if (player.messages.at(-1)?.type === 'sequencer-variation-runtime') {
        announcements.push(player.messages.pop().activeSynthSequenceVariationIndices[lane]);
      }
      assert.equal(announcements.at(-1), cursor.activeVariation, 'late visual handoff at block ' + b);
      const { telemetry } = visual;
      publishCoreProductSequencerVisuals({
        telemetry, snapshot: player.snapshot, state: preset, synthVisibleLaneCount: 6, drumVisibleLaneCount: 6,
        sampleRate: 48000, hasCallback: name => name === 'synthStepPosition',
        publish: (_, steps, hits, _arp, gates, attacks) => {
          const values = [cursor.activeVariation, steps[lane], gates[lane], hits[lane], attacks[lane]];
          if (last !== values.join()) changes.push([b * 128, ...values]);
          last = values.join();
          assert.equal(cursor.hits, hits[lane]);
          assert.equal(cursor.activeStep, steps[lane]);
        },
      });
    }
    if (observe) assert.deepEqual(announcements, [0, 1, 0], 'only publish changes in the active bank');
    return { left, right, changes };
  };
  const live = await render(null, 830, true);
  // Start frame of the containing block, bank, grid, candidates, hit phase, source step.
  const attacks = live.changes.filter((row, i, all) =>
    row[4] && (all[i - 1]?.[1] !== row[1] || all[i - 1]?.[4] !== row[4]));
  assert.deepEqual(attacks, [
    [8960, 0, 0, 0, 1, 1],
    [37376, 0, 3, 3, 2, 3],
    [44928, 1, 0, 0, 1, 0],
    [104960, 0, 0, 0, 1, 1],
  ], JSON.stringify(live.changes));
  assert.ok(live.changes.some(([, id, grid, gate, hits, source]) =>
    id === 0 && grid === 2 && gate === 2 && hits === 1 && source === 1), 'rejection must advance only the gate');
  assert.ok(live.changes.some(([frame, id, , , hits, source]) =>
    frame >= 96000 && id === 0 && !hits && source === -1), 'wrap must clear the old attack');
  const offsets = [];
  for (const [id, step, expected] of [['A', 1, 9000], ['A', 3, 37500], ['B', 0, 45000]]) {
    const control = await render([id, step], Math.ceil((expected + 4096) / 128));
    const first = control.left.findIndex((value, i) => value !== live.left[i] || control.right[i] !== live.right[i]);
    assert.equal(first, expected, id + step + ' first differing stereo sample');
    offsets.push(first - expected);
  }
  console.log('Synth Notes cursor matched early, rejected, late, handoff and wrap blocks. Stereo offsets:', offsets);
}

// Run the shipped worklet decoder and native voice path. A live print must sound
// identical to a print shifted once, and an opted-out part must stay bit-identical.
{
  const makePlayer = async (pitch, mask, phase = 0) => {
    const printed = autoPrintSynthSequenceVariation({
      notes: [{ onsetBeats: 0.25, durationBeats: 0.125, velocity: 0.75, pitch, sourceId: 3 }],
      baseLane: { overrides: {}, state: { clockDiv: '1/16' } },
      targetVariation: 'A', phraseBeats: 1, bank: null, clockDiv: '1/16',
    });
    assert.ok(printed.accepted, printed.message);
    state.synthSequenceVariationBanks[lane] = printed.bank;
    const player = await start(false, ({ harmony }) => {
      Object.assign(harmony, {
        morphEndpointCount: 2, morphEndpointRootMidi: [60, 69], morphEndpointScaleId: [1, 2],
        morphCofRootPathCount: 4, morphCofRootPath: [60, 67, 62, 69], morphPlanPhase: phase,
        cofEnabled: true, cofHomeRoot: [0, 7, 2, 9][Math.round(phase * 3)],
        cofCurrentStep: 0, cofDriftRate: 1, cofDriftDirection: 0, cofDriftRange: 3,
        chordIntervalSeconds: 0.125, phraseLengthSeconds: 0.125, progressionPhraseSeconds: 0.125,
      });
    });
    if (mask) player.processor.handleMessage({ type: 'events', events:
      createCoreProductHarmonyLiveChordGestureEvents({
        kind: 'harmony-live', rootOffset: 3, destination: null, latched: true,
      }, 1, mask),
    });
    const output = new Float32Array(48000);
    assert.ok(player.render(375, output).peak > 0.001);
    return output;
  };
  const dry = await makePlayer(69, 0);
  const shifted = await makePlayer(72, 0);
  for (const phase of [0, 0.25, 0.5, 0.75, 1]) {
    const responds = await makePlayer(69, 32, phase);
    assert.ok(responds.every((v, i) => v === shifted[i]), 'Brain must move part six exactly once at ' + phase);
  }
  const ignores = await makePlayer(69, 2);
  assert.ok(dry.some((v, i) => v !== shifted[i]), 'control prints must differ');
  assert.ok(ignores.every((v, i) => v === dry[i]), 'part two must not affect part six');
  console.log('Brain applied once at 0/25/50/75/100% with drift and exact opt-out audio');
}

// Compare the actual output, not merely the stored Evolve settings. Only
// variation B can drift, and only after two completed visits to that bank.
{
  const printed = autoPrintSynthSequenceVariation({
    notes: [{ onsetBeats: 0.25, durationBeats: 0.125, velocity: 0.75, pitch: 69, sourceId: 3 }],
    baseLane: { overrides: {}, state: { clockDiv: '1/16' } },
    targetVariation: 'A', phraseBeats: 1, bank: null, clockDiv: '1/16',
  });
  assert.ok(printed.accepted, printed.message);
  const bank = printed.bank;
  bank.variations.A.lane.state.swing = 0.4;
  bank.variations.B = { ...structuredClone(bank.variations.A), id: 'B' };
  bank.chainEnabled = true;
  bank.chainOrder = ['A', 'B'];
  bank.phraseBeats = 2;
  state.synthSequenceVariationBanks[lane] = bank;
  state.synthSequencerFaces = structuredClone(state.synthSequencerFaces);
  state.synthSequencerFaces.slots[lane].partId = 106;
  const reference = await start();
  bank.variations.B.lane.state.evolveConfig = {
    enabled: true, evolution: 1, everyBars: 2, writeOffset: 0, mutationMode: 'biased',
    methods: { swingDrift: true, valueDrift: false },
  };
  reloadBank();
  const evolved = await start();
  const dry = new Float32Array(48000);
  const wet = new Float32Array(48000);
  let firstDifference = -1;
  for (let pass = 0; pass < 24; pass++) {
    const a = reference.render(375, dry);
    const b = evolved.render(375, wet);
    assert.ok(a.peak > 0.001 && b.peak > 0.001);
    assert.equal(a.activeVariation, pass % 2);
    assert.equal(b.activeVariation, a.activeVariation);
    if (wet.some((value, i) => value !== dry[i])) {
      firstDifference = pass;
      break;
    }
  }
  assert.ok(firstDifference >= 5 && firstDifference % 2 === 1,
    'the first changed audio must be B after two complete visits, got pass ' + firstDifference);
  console.log('Printed B Evolve changed audio on pass', firstDifference + 1, 'with identical earlier output');
}

// Compare a live reorder with a parallel, untouched render through both the
// queued boundary and the next loop. Include an independent, audible 7-step
// part and simultaneous source and Random-slot modulation.
{
  const bank = structuredClone(state.synthSequenceVariationBanks[lane]);
  bank.chainEnabled = false;
  bank.playVariation = 0;
  bank.variations.B.lane.state.swing = 0;
  bank.variations.B.lane.state.evolveConfig = undefined;
  state.synthSequenceVariationBanks[lane] = bank;
  const nextBank = { ...bank, playVariation: 1 };
  state.synthSequencerFaces.slots.forEach((slot, i) => { slot.partId = 101 + i; });
  const configure = snapshot => {
    Object.assign(snapshot.synthLanes[0], { enabled: true, muted: false, stepCount: 7, fillCount: 5,
      clockDivision: 12, probability: 1, targetSourceId: snapshot.synthLanes[lane].targetSourceId });
  };
  const control = await start(false, configure);
  const moved = await start(false, configure);
  const mode = CORE_PRODUCT_MODULATION_RANGE_MODE.randomWalk;
  const [level] = resolveCoreProductRangeTargets('lead1Level', mode);
  const [density] = resolveCoreProductRangeTargets('synthEuclid5RandomDensity', mode);
  for (const player of [control, moved]) {
    player.processor.handleMessage({ type: 'events', events: [
      createCoreProductModulationRangeEvent(level, { min: 0.3, max: 0.9 }, mode, 0.6),
      createCoreProductModulationRangeEvent(density, { min: 2, max: 8 }, mode, 5),
    ] });
    player.render(90);
    player.commit(2, encodeSynthSequenceVariationBank(nextBank, 106));
    player.render(23);
    assert.equal(player.receipt(2), undefined);
  }
  const next = structuredClone(moved.snapshot);
  [next.synthLanes[4], next.synthLanes[5]] = [next.synthLanes[5], next.synthLanes[4]];
  const reference = structuredClone(state);
  reference.synthSequencerFaces.slots.reverse();
  const reordered = alignSynthParts(reference, { state }).state;
  assert.equal(coreProductSequencerClockRejoinMask(state, reordered).synth, 0);
  const diff = buildCoreProductSnapshotDiff(moved.snapshot, next);
  assert.ok(diff.applied, diff.reason);
  assert.deepEqual(diff.synthPartOrder, [0, 1, 2, 3, 5, 4]);
  assert.deepEqual(diff.events, [{ eventKind: KESSHO_PRODUCT_EVENT_IDS.SwapSynthParts, index: 4, paramId: 5 }]);
  moved.processor.handleMessage({ type: 'events', events: diff.events });
  let firstHits;
  for (const blocks of [375 - 113, 1, 374, 375]) {
    const stereo = () => [new Float32Array(blocks * 128), new Float32Array(blocks * 128)];
    const dry = stereo(), wet = stereo();
    const expected = control.render(blocks, ...dry);
    moved.render(blocks, ...wet);
    const actual = moved.processor.readSequencerVariationRuntime(4);
    assert.equal(actual.activeVariation, expected.activeVariation);
    assert.equal(actual.nextBoundaryFrame, expected.nextBoundaryFrame);
    assert.equal(moved.receipt(2)?.accepted, control.receipt(2)?.accepted);
    for (const ch of [0, 1]) assert.equal(wet[ch].findIndex((value, i) => value !== dry[ch][i]), -1, 'stereo samples must match');
    const before = control.processor.readTelemetry();
    const after = moved.processor.readTelemetry();
    for (const key of ['synthSequencerCurrentSteps', 'synthSequencerCandidateCounts', 'synthSequencerHitCounts']) {
      assert.equal(after[key][0], before[key][0], key);
      assert.equal(after[key][4], before[key][5], key);
    }
    firstHits ??= after.synthSequencerHitCounts[0];
    assert.equal(after.modulationRangeCount, 2);
    const range = after.productModulationDebug.randomWalk.find(item => item.controlId === density.controlId);
    assert.equal(range?.targetId, density.targetId + 1);
  }
  assert.equal(moved.receipt(2)?.accepted, true);
  assert.equal(moved.processor.readSequencerVariationRuntime(4).activeVariation, 1);
  assert.ok(moved.processor.readTelemetry().synthSequencerHitCounts[0] > firstHits);
  console.log('Live 6 → 5 move preserved queued B, modulation, independent 7-step phase and stereo samples');
}

// Exercise the real transport with precisely placed tap events. An actual
// Random pass below covers the native generator, whose attacks are sparse.
for (const bpm of [120, 30]) {
  const { processor, messages, render } = await start(true);
  const tempo = bpm => processor.handleMessage({ type: 'event', event:
    createCoreProductTransportTransitionEvent({ bpm, beatsPerBar: 4, barsPerPhrase: 1, phraseSeconds: 240 / bpm }),
  });
  render(375); // Arm on beat one. The next downbeat is beat four.
  const origin = 96000 + 2 * 48000 * 60 / bpm;
  const middle = origin + 2 * 48000 * 60 / bpm;
  const end = middle + 96000;
  const attacks = [origin - 1, origin, middle - 1, middle, end - 1, end];
  const read = processor.readGeneratedSequencerCaptureEvents.bind(processor);
  processor.readGeneratedSequencerCaptureEvents = () => {
    const result = read();
    const sample = processor.captureClock.sample;
    while (attacks.length && attacks[0] < sample) {
      result.events.push({ absoluteSample: attacks.shift(), sourceMode: 'randomNotes',
        midiNote: 60, velocity: 1, gateSeconds: 0.1, eventId: 6 - attacks.length });
    }
    return result;
  };
  processor.handleMessage({ type: 'recorded-capture-control', request: {
    action: 'start', sessionToken: 'tempo', source: 'randomNotes', sourceLaneIndex: lane, targetLaneIndex: lane,
    policy: 'fixed', durationBeats: 4, beatsPerBar: 4,
  } });
  render(375);
  tempo(bpm);
  render((middle - 96000) / 128);
  tempo(60);
  render(752);
  const batches = messages.filter(m => m.type === 'recorded-capture-batch').map(m => m.batch);
  const notes = batches.flatMap(b => b.events);
  assert.equal(batches.at(-1)?.phase, 'ready');
  assert.equal(batches.at(-1).originBeat, 4);
  assert.equal(batches.at(-1).finalEventId, 4, JSON.stringify(notes));
  const expected = [0, 2 - bpm / (60 * 48000), 2, 4 - 1 / 48000];
  notes.forEach((note, i) => {
    assert.ok(Math.abs(note.onsetBeats - expected[i]) < 1e-8, JSON.stringify(note));
    assert.ok(Math.abs(note.durationBeats - 0.1 * (i < 2 ? bpm / 60 : 1)) < 1e-8);
  });
  console.log('Fixed Print retained the first and last samples through 60 →', bpm, '→ 60 BPM');
}

for (const mode of ['chords', 'notes']) {
  state = { ...state, synthSequencerFaces: structuredClone(DEFAULT_STATE.synthSequencerFaces),
    synthEuclid6RandomMode: mode, synthEuclid6RandomDensity: 8, synthEuclid6RandomVoiceCount: 3,
    synthSequenceVariationBanks: Array(6).fill(null) };
  // Each stream depends on the part ID as well as the transport seed.
  state.synthSequencerFaces.slots.forEach((slot, index) => { slot.partId = 100 + index; });
  state.synthSequencerFaces.slots[lane].mode = 'random';
  const player = await start(true);
  const source = mode === 'notes' ? 'randomNotes' : 'randomChords';
  const request = {
    action: 'start', enabled: true, sessionToken: source, source, sourceLaneIndex: lane, targetLaneIndex: lane,
    policy: 'fixed', mode: 'replace', durationBeats: 4, beatsPerBar: 4, gridSteps: 16,
  };
  player.processor.handleMessage({ type: 'recorded-capture-control', request });
  const result = player.render(1510);
  const batches = player.messages.filter(m => m.type === 'recorded-capture-batch').map(m => m.batch);
  assert.ok(result.peak > 0.001);
  assert.equal(batches.at(-1)?.phase, 'ready');
  assert.ok(batches.every(batch => batch.overflowCount === 0));
  const notes = batches.flatMap(batch => batch.events);
  assert.ok(notes.length > 0 && notes.every(note => note.source === source && note.sourceId === 3));
  const printed = autoPrintSynthSequenceVariation({
    notes, baseLane: { overrides: {}, state: { clockDiv: '1/16' } },
    targetVariation: 'A', phraseBeats: 4, bank: null,
  });
  assert.ok(printed.accepted, printed.message);
  const change = {
    laneIndex: lane, partId: state.synthSequencerFaces.slots[lane].partId, mode: 'random',
    before: null, after: printed.bank, selected: 'A', target: 'A',
  };
  player.commit(1, encodeSynthSequenceVariationBank(printed.bank));
  player.render(5);
  assert.equal(player.receipt(1)?.accepted, true, player.receipt(1)?.error);
  const kept = applyTake(state, change, false);
  assert.equal(kept.synthSequencerFaces.slots[lane].mode, 'euclid');
  const publishMode = next => {
    const modeId = SEQUENCER_MODE_IDS[next.synthSequencerFaces.slots[lane].mode];
    const event = createCoreProductSequencerLaneParamEvent('synth', lane, KESSHO_PRODUCT_PARAM_IDS.SequencerLaneMode, modeId);
    player.processor.handleMessage({ type: 'event', event });
  };
  publishMode(kept);
  // Joining mid-phrase waits until the next bar. Sample the hit counter
  // before the following phrase resets it.
  player.render(1500 - 15); // 10 quanta past capture end plus 5 for the acknowledgement.
  const steps = player.render(1499);
  assert.equal(steps.activeVariation, 0);
  assert.ok(steps.hits > 0);
  player.commit(2, encodeSynthSequenceVariationBank(change.before));
  player.render(1501);
  assert.equal(player.receipt(2)?.accepted, true, player.receipt(2)?.error);
  const restored = applyTake(kept, change, true);
  assert.deepEqual(restored, state);
  publishMode(restored);
  const sessionToken = source + '-undo';
  player.processor.handleMessage({ type: 'recorded-capture-control', request: { ...request, sessionToken, durationBeats: 8 } });
  player.render(4510);
  const afterUndo = player.messages.filter(m => m.type === 'recorded-capture-batch' && m.batch.sessionToken === sessionToken);
  assert.equal(afterUndo.at(-1)?.batch.phase, 'ready');
  assert.ok(afterUndo.every(m => m.batch.overflowCount === 0));
  assert.ok(afterUndo.some(m => m.batch.events.some(note => note.source === source)), 'Undo must resume the generator');
  state = kept;
  reloadBank();
  const variation = state.synthSequenceVariationBanks[lane].variations.A;
  const attacks = variation.cells.flatMap((cell, step) => notesCellNotes(cell).map(note => ({
    pitch: note.midi, sourceId: note.destination, velocity: note.velocity, durationBeats: note.gate,
    onsetBeats: step * variation.spanBeats / variation.steps + (note.offset ?? 0),
  })));
  const sortByTime = (a, b) => a.onsetBeats - b.onsetBeats || a.pitch - b.pitch;
  const captured = notes.map(({ pitch, sourceId, velocity, durationBeats, onsetBeats }) =>
    ({ pitch, sourceId, velocity, durationBeats, onsetBeats })).sort(sortByTime);
  assert.equal(attacks.length, captured.length);
  attacks.sort(sortByTime).forEach((attack, index) => {
    for (const key of Object.keys(attack)) {
      assert.ok(Math.abs(attack[key] - captured[index][key]) < 1e-5, key + ' changed during Print or reload');
    }
  });
  const replay = await start();
  const audio = replay.render(1500);
  assert.ok(audio.peak > 0.001);
  assert.equal(replay.receipt(1)?.accepted, true, replay.receipt(1)?.error);
  assert.equal(audio.activeVariation, 0);
  assert.ok(audio.hits > 0);
  console.log(source, 'passed Print, Undo and preset playback with', attacks.length, 'attacks');
}

// A foreground morph sends a stream of running snapshots. A snapshot is not a
// new Play: the loaded part's next Random phrase and Harmony tick must survive.
{
  const playback = await start(true, s => {
    quickHarmony(s);
    s.transport.running = true;
    const part = s.synthLanes[lane];
    for (const source of s.sources) source.enabled = source.sourceId === part.targetSourceId;
    part.sequencerMode = SEQUENCER_MODE_IDS.random;
    Object.assign(part.random, {
      mode: 1, // Random Notes; distinct from Harmony-triggered Random Chords.
      partId: 0x4b455353,
      phraseSeconds: 0.25,
      initialDelaySeconds: 0.20,
      density: 8,
      holdSeconds: 0.08,
    });
  });
  const heldChords = new Set([Array.from(playback.processor.readTelemetry().harmonyChordMidi).join(',')]);
  let audible = 0;
  let earlyPeak = 0;
  for (let frame = 0; frame < 42; ++frame) {
    // ~31 Hz, shorter than both timers; only an unrelated effect amount moves.
    const { peak } = playback.render(12);
    if (frame < 5) earlyPeak = Math.max(earlyPeak, peak);
    if (peak > 0.00005) ++audible;
    heldChords.add(Array.from(playback.processor.readTelemetry().harmonyChordMidi).join(','));
    playback.snapshot.fx.granularFeedback = 0.1 + frame * 0.001;
    playback.processor.loadSnapshot(encodeCoreProductSnapshot(playback.snapshot));
  }
  assert.ok(earlyPeak < 0.00001, 'the isolated Random part must honor its own first-note delay');
  assert.ok(audible >= 4, 'running FX snapshots must not starve the same Random part');
  assert.ok(heldChords.size >= 2, 'the unchanged Harmony clock must tick during the same snapshots');
  console.log('Running FX snapshots preserved Random audio and the Harmony clock');
}
