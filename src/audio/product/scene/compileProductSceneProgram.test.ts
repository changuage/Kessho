import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { DEFAULT_STATE, migratePreset } from '../../../ui/state';
import { buildCoreProductSnapshotDiff } from '../../CoreProductRuntimeAdapter';
import { KESSHO_PRODUCT_EVENT_IDS as events } from '../../generated/kesshoProductEvents';

import { normalizeChord } from '../../harmony/chord';
import { createCoreProductSnapshot } from '../../coreProductSnapshot';
import { KESSHO_PRODUCT_PARAM_IDS } from '../../generated/kesshoProductParams';
import {
  compileProductSceneProgram,
  createCoreProductScenePositionEvent,
  createCoreProductSceneProgramEvents,
  evaluateProductSceneEntry,
} from './compileProductSceneProgram';

test('compiles paired snapshot diffs into bounded scene entries', () => {
  const endpointA = createCoreProductSnapshot({
    padEnabled: false,
    synthLevel: 0.2,
    reverbMix: 0.1,
  });
  const endpointB = createCoreProductSnapshot({
    padEnabled: true,
    synthLevel: 0.8,
    reverbMix: 0.7,
  });
  endpointA.assetRefs = [7, 3, 9];
  endpointB.assetRefs = [7, 3, 9];
  const program = compileProductSceneProgram(endpointA, endpointB);
  assert.deepEqual(program.unsupportedKeys, []);
  assert.deepEqual(program.requiredAssetIds, [3, 7, 9]);
  const level = program.entries.find((entry) => entry.paramId === KESSHO_PRODUCT_PARAM_IDS.SourceLevel && entry.targetId === 1);
  assert.ok(level);
  assert.equal(level.interpolation, 'linear');
  assert.equal(level.valueA, 0);
  assert.ok(Math.abs(level.valueB - endpointB.sources[0]!.level) < 1e-7);
  const enabled = program.entries.find((entry) => entry.paramId === KESSHO_PRODUCT_PARAM_IDS.SourceEnabled && entry.targetId === 1);
  assert.equal(enabled?.interpolation, 'enable-gate');
  const upload = createCoreProductSceneProgramEvents(program);
  assert.equal(upload.length, 2 + program.entries.length + program.boundaryCommands.length * 2);
  assert.ok(program.revision > 0);
});

test('compiles asset-reference changes into a preloaded union and gain entries', () => {
  const endpointA = createCoreProductSnapshot({ sample1Library: 'piano' });
  const endpointB = createCoreProductSnapshot({ sample1Library: 'strings' });
  endpointA.assetRefs = [1001];
  endpointB.assetRefs = [2001];
  endpointA.assetRefLevels = [0.8];
  endpointB.assetRefLevels = [0.6];
  const program = compileProductSceneProgram(endpointA, endpointB);
  assert.deepEqual(program.unsupportedKeys, []);
  assert.deepEqual(program.requiredAssetIds, [1001, 2001]);
  assert.ok(program.entries.some((entry) => entry.targetId === 0x51000000 + 1001 && entry.valueA === 0.8 && entry.valueB === 0));
  assert.ok(program.entries.some((entry) => entry.targetId === 0x51000000 + 2001 && entry.valueA === 0 && entry.valueB === 0.6));
  assert.doesNotThrow(() => createCoreProductSceneProgramEvents(program));
});

test('switches categorical uint parameters without interpolating through invalid enum values', () => {
  const endpointA = createCoreProductSnapshot({
    sample1Enabled: true,
    sample1LibraryKey: 'piano',
    sample1DynamicMode: 'velocity',
  });
  const endpointB = createCoreProductSnapshot({
    sample1Enabled: true,
    sample1LibraryKey: 'soft-string-spurs',
    sample1DynamicMode: 'fixed',
  });
  endpointA.synthLanes[0]!.stepCount = 8;
  endpointB.synthLanes[0]!.stepCount = 12;
  const program = compileProductSceneProgram(endpointA, endpointB);
  assert.deepEqual(program.unsupportedKeys, []);
  assert.equal(
    program.entries.find((entry) => entry.paramId === KESSHO_PRODUCT_PARAM_IDS.SourceSampleLibraryId)?.interpolation,
    'discrete-a',
  );
  assert.equal(
    program.entries.find((entry) => entry.paramId === KESSHO_PRODUCT_PARAM_IDS.SourceSampleDynamicMode)?.interpolation,
    'discrete-a',
  );
  assert.equal(
    program.entries.find((entry) => entry.paramId === KESSHO_PRODUCT_PARAM_IDS.SequencerLaneStepCount)?.interpolation,
    'linear',
  );
});

test('validates scene position at the host boundary', () => {
  assert.equal(createCoreProductScenePositionEvent(0.375).value, 0.375);
  assert.throws(() => createCoreProductScenePositionEvent(1.01), RangeError);
});

test('matches the production morph oracle at seven boundary-focused positions', () => {
  const endpointA = createCoreProductSnapshot({
    padEnabled: false,
    synthLevel: 0.2,
    pad1ReverbSend: 0.4,
    sample1LibraryKey: 'piano',
  });
  const endpointB = createCoreProductSnapshot({
    padEnabled: true,
    synthLevel: 0.8,
    pad1ReverbSend: 0.6,
    sample1LibraryKey: 'soft-string-spurs',
  });
  const program = compileProductSceneProgram(endpointA, endpointB);
  assert.deepEqual(program.unsupportedKeys, []);
  const sourceLevel = program.entries.find((entry) => (
    entry.paramId === KESSHO_PRODUCT_PARAM_IDS.SourceLevel && entry.targetId === 1
  ));
  const sourceEnabled = program.entries.find((entry) => (
    entry.paramId === KESSHO_PRODUCT_PARAM_IDS.SourceEnabled && entry.targetId === 1
  ));
  const sampleLibrary = program.entries.find((entry) => (
    entry.paramId === KESSHO_PRODUCT_PARAM_IDS.SourceSampleLibraryId
  ));
  assert.ok(sourceLevel && sourceEnabled && sampleLibrary);
  const positions = [0, 0.25, 0.49, 0.5, 0.51, 0.75, 1];
  for (const position of positions) {
    assert.ok(Math.abs(evaluateProductSceneEntry(sourceLevel, position) - 0.8 * position) < 1e-6);
    assert.equal(evaluateProductSceneEntry(sourceEnabled, position), position === 0 ? 0 : 1);
    assert.equal(
      evaluateProductSceneEntry(sampleLibrary, position),
      position < 0.5 ? sampleLibrary.valueA : sampleLibrary.valueB,
    );
  }
});

test('prepared Journey keeps Freeze active while its return fades and does not interpolate capture commands', () => {
  const endpointA = createCoreProductSnapshot({ spectralFreezeEnabled: false, spectralFreezeActive: true, spectralFreezeMix: 1, spectralFreezeCaptureSerial: 4 });
  const endpointB = createCoreProductSnapshot({ spectralFreezeEnabled: true, spectralFreezeActive: true, spectralFreezeMix: 0.8, spectralFreezeCaptureSerial: 9 });
  const program = compileProductSceneProgram(endpointA, endpointB);
  assert.deepEqual(program.unsupportedKeys, []);
  const active = program.entries.find((entry) => entry.paramId === KESSHO_PRODUCT_PARAM_IDS.FxSpectralFreezeActive)!;
  const mix = program.entries.find((entry) => entry.paramId === KESSHO_PRODUCT_PARAM_IDS.FxSpectralFreezeMix)!;
  assert.ok(active && mix);
  assert.equal(active.interpolation, 'enable-gate');
  assert.equal(evaluateProductSceneEntry(active, 0), 0);
  assert.equal(evaluateProductSceneEntry(active, 0.01), 1);
  assert.equal(evaluateProductSceneEntry(mix, 0), 0);
  assert.ok(Math.abs(evaluateProductSceneEntry(mix, 0.5) - 0.4) < 1e-6);
  assert.equal(program.entries.some((entry) => entry.paramId === KESSHO_PRODUCT_PARAM_IDS.FxSpectralFreezeCaptureSerial), false);
  assert.equal(program.boundaryCommands.some(({ event }) => event.paramId === KESSHO_PRODUCT_PARAM_IDS.FxSpectralFreezeCaptureSerial), false);
});

test('prepared Journey enables compatible FX routes for continuous fades and rejects a cyclic union', () => {
  const activeFx = { granularEnabled: true, reverbEnabled: true };
  const empty = createCoreProductSnapshot({ ...activeFx, fxRoutingGraph: { version: 1, edges: [] } });
  const forward = createCoreProductSnapshot({ ...activeFx, fxRoutingGraph: { version: 1, edges: [{ from: 'granular', to: 'reverb', amount: 1 }] } });
  const reverse = createCoreProductSnapshot({ ...activeFx, fxRoutingGraph: { version: 1, edges: [{ from: 'reverb', to: 'granular', amount: 1 }] } });
  const program = compileProductSceneProgram(empty, forward);
  assert.deepEqual(program.unsupportedKeys, []);
  const enabled = program.entries.find((entry) => entry.paramId === KESSHO_PRODUCT_PARAM_IDS.RoutingFxRouteEnabled)!;
  assert.ok(enabled);
  assert.equal(evaluateProductSceneEntry(enabled, 0.01), 1);
  assert.equal(evaluateProductSceneEntry(enabled, 0), 0);
  assert.ok(compileProductSceneProgram(forward, reverse).unsupportedKeys.includes('fx-route-union-cycle'));
});

test('prepares real String Waves in both directions with its own parts and source patches', t => {
  const host = globalThis as { window?: unknown };
  if (!host.window) {
    host.window = { location: { origin: 'http://localhost' } };
    t.after(() => { delete host.window; });
  }
  const bundle = migratePreset(JSON.parse(readFileSync('public/presets/StringWaves.json', 'utf8')));
  const waves = createCoreProductSnapshot({ ...DEFAULT_STATE, ...bundle.state });
  const current = createCoreProductSnapshot({ ...DEFAULT_STATE });
  const old = structuredClone(waves);
  assert.equal(buildCoreProductSnapshotDiff(waves, current).applied, false);
  for (const [a, b] of [[waves, current], [current, waves]] as const) {
    const program = compileProductSceneProgram(a, b);
    assert.deepEqual(program.unsupportedKeys, []);
    assert.ok(program.requiredAssetIds.includes(7101));
    assert.ok(program.revision > 0 && program.revision <= 0xffffff);
    const upload = createCoreProductSceneProgramEvents(program);
    const notes = program.entries.filter(e => e.paramId === KESSHO_PRODUCT_PARAM_IDS.SequencerOrbitNoteVelocity);
    assert.ok(notes.some(e => e.itemIndex && e.itemIndex > 0));
    for (const note of notes) {
      const flags = upload[1 + program.entries.indexOf(note)]!.flags!;
      assert.equal((flags >> 8) & 255, note.index);
      assert.equal(flags >> 16, note.itemIndex ?? 0);
      assert.equal(note.interpolation, 'discrete-a');
    }
    for (const direction of ['forward', 'reverse'] as const) {
      const target = direction === 'forward' ? b : a;
      const cmds = program.boundaryCommands.filter(c => c.direction === direction).map(c => c.event);
      assert.equal(cmds.find(c => c.eventKind === events.SetSourcePreset && c.targetId === 1 && c.index === 1)?.value,
        target.sources[0]!.sourcePresetAId);
      const overrides = cmds.filter(c => c.eventKind === events.SetSourceOverride && c.targetId === 1);
      assert.equal(overrides.length, target.sources[0]!.padOverrideCount + 1);
      assert.equal(overrides[overrides.length - 1]?.index, target.sources[0]!.padOverrideCount);
      const part = cmds.find(c => c.eventKind === events.SetSequencerStep && c.targetId === 1 && c.index === 5);
      assert.equal(part?.paramId, target.synthLanes[5]!.random.partId);
    }
  }
  assert.deepEqual(waves, old);
});

test('scene mask restores all 64 steps and rejects an invalid sparse patch', () => {
  const a = createCoreProductSnapshot({ ...DEFAULT_STATE });
  const b = structuredClone(a);
  Object.assign(b.synthLanes[0]!, { manualStepMaskLow: 0xffff0001, manualStepMaskHigh: 0x8000ffff, stepCount: 64 });
  const program = compileProductSceneProgram(a, b);
  assert.deepEqual(program.unsupportedKeys, []);
  const event = program.boundaryCommands.find(c => c.direction === 'forward')!.event;
  assert.deepEqual([event.value, event.value2, event.value3, event.value4], [1, 65535, 65535, 32768]);
  assert.equal(program.entries.find(e => e.paramId === KESSHO_PRODUCT_PARAM_IDS.SequencerLaneStepCount)?.interpolation, 'discrete-a');
  Object.assign(b.sources[0]!, { padOverrideCount: 1, padOverrideIndices: [999], padOverrideValues: [0.42] });
  assert.throws(() => createCoreProductSceneProgramEvents(compileProductSceneProgram(a, b)), /pad-override-change/);
});

test('inactive progression edits stay with their preset and never block automatic playback', () => {
  const a = createCoreProductSnapshot({ ...DEFAULT_STATE });
  const b = structuredClone(a);
  b.harmony.canonicalProgressionEventCount = 9;
  b.harmony.canonicalProgressionDurationValue![1] = 2;
  const draft = structuredClone(b.harmony);
  assert.deepEqual(compileProductSceneProgram(a, b).unsupportedKeys, []);
  assert.deepEqual(b.harmony, draft);
  assert.equal(buildCoreProductSnapshotDiff(a, b).applied, false);
  b.harmony.canonicalProgressionEnabled = true;
  const scene = compileProductSceneProgram(a, b);
  assert.deepEqual(scene.unsupportedKeys, []);
  assert.equal(scene.progressions?.[0].length, 1);
  assert.equal(scene.progressions?.[1][0]?.value2, 9);
  b.harmony.canonicalProgressionDurationValue![1] = 3;
  assert.ok(compileProductSceneProgram(a, b).unsupportedKeys.includes('invalid-harmony-progression'));
});

test('scene endpoints keep all 64 events, eight Fixed voices, Follow intent and Auto', () => {
  const fixed = normalizeChord({ behavior: 'fixed', notes: Array.from({ length: 8 }, (_, j) => ({
    midi: 60.5 + j, velocity: 0.75, gate: 1.5, offset: 0.125, destination: 7,
  })) })!;
  const follow = normalizeChord({ behavior: 'follow', degree: -2, quality: 'major', extensions: ['7', 'dominant'],
    voicing: { inversion: 2, spread: 0.75, register: -1, bass: 11 } })!;
  const a = createCoreProductSnapshot({ ...DEFAULT_STATE, harmonyProgression: {
    version: 2, enabled: true, currentEventIndex: 1, events: [
      { id: 'follow', source: { type: 'chord', chord: follow }, duration: { unit: 'bar', value: 2 } },
      { id: 'auto', source: { type: 'auto' }, duration: { unit: 'phrase', value: 4 } },
    ],
  } });
  const b = createCoreProductSnapshot({ ...DEFAULT_STATE, harmonyProgression: {
    version: 2, enabled: true, currentEventIndex: 63, events: Array.from({ length: 64 }, (_, i) => ({
      id: String(i), source: { type: 'chord' as const, chord: fixed }, duration: { unit: 'phrase' as const, value: 8 as const },
    })),
  } });
  assert.equal(buildCoreProductSnapshotDiff(a, b).applied, false);
  const scene = compileProductSceneProgram(a, b);
  assert.deepEqual(scene.unsupportedKeys, []);
  const upload = createCoreProductSceneProgramEvents(scene);
  assert.equal(upload[0]?.paramId, 0x0201);
  const endpoint = (id: number) => upload.filter(e => e.eventKind === events.SetSceneProgression && e.targetId === id);
  const [header, first, auto] = endpoint(1);
  assert.ok(header && first && auto);
  assert.deepEqual([header.value2, header.value3], [2, 1]);
  assert.deepEqual([first.paramId, first.flags, first.value, first.value2, first.value3, first.value4],
    [0x2e220101, 2 << 16, -2, 2, -1, 0.75]);
  assert.equal(auto.paramId! & 255, 0);
  const full = endpoint(2);
  assert.equal(full.length, 1 + 64 * 9);
  assert.deepEqual([full[0]?.value2, full[0]?.value3, full[full.length - 9]?.flags], [64, 63, 0x0108083f]);
  assert.deepEqual(full[full.length - 1], { eventKind: events.SetSceneProgression, targetId: 2, index: 2,
    flags: 511, paramId: 7, value: 67.5, value2: 0.75, value3: 1.5, value4: 0.125 });
  const finalNote = b.harmony.canonicalProgressionNotes?.[511];
  assert.ok(finalNote);
  finalNote.midi = 68;
  assert.notEqual(compileProductSceneProgram(a, b).revision, scene.revision);
  finalNote.velocity = NaN;
  assert.ok(compileProductSceneProgram(a, b).unsupportedKeys.includes('invalid-harmony-progression'));
});
