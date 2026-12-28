import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  DEFAULT_STATE,
  RETIRED_ARRANGEMENT_STATE_KEYS,
  decodeStateFromUrl,
  encodeStateToUrl,
  migratePreset,
  serializeState,
} from '../ui/state';
import {
  SYNTH_SEQUENCER_FACE_STATE_VERSION,
  migrationSequencerPartId,
  normalizeSynthSequencerFaceState,
} from '../ui/sequencer/sequencerModeTypes';
import { applyTake, initialVariations, type TakeChange } from '../ui/sequencer/synthPartEditing';
import { autoPrintSynthSequenceVariation } from '../ui/sequencer/synthSequenceVariations';
import { createCoreProductSnapshot } from '../audio/coreProductSnapshot';
import { completeCanonicalPresetState } from './presetStateCompatibility';
import { canonicalizeStoredPresetEntry } from './storedPresetCompatibility';
import { decodeCurrentPresetEntry } from './currentPresetSchema';
import { migrateSynthRandomPresetRecord, migrateSynthRandomSlots } from './synthRandomMigration';

// Asset URL resolution reads window.location; the snapshot builder runs under Node here.
(globalThis as { window?: unknown }).window ??= { location: { origin: 'http://localhost' } };

type Rec = Record<string, unknown>;

function stringWaves(): Rec {
  return JSON.parse(readFileSync('public/presets/StringWaves.json', 'utf8')) as Rec;
}

function noRetiredKeys(record: Rec): void {
  for (const key of RETIRED_ARRANGEMENT_STATE_KEYS) assert.equal(key in record, false, `${key} is dropped`);
}

test('String Waves loads as two Random slots with its original sources and settings', () => {
  const loaded = migratePreset(stringWaves());
  const state = loaded.state as unknown as Rec;
  noRetiredKeys(state);

  const faces = normalizeSynthSequencerFaceState(state.synthSequencerFaces);
  assert.equal(faces.version, SYNTH_SEQUENCER_FACE_STATE_VERSION);
  assert.equal(faces.slots.length, 6);
  assert.deepEqual(faces.slots.map((slot) => slot.mode), ['random', 'random', 'euclid', 'euclid', 'euclid', 'euclid']);

  // Random Chords: slot 2 keeps the generator's source, voices and wave spread.
  assert.equal(state.synthEuclid2Enabled, true);
  assert.equal(state.synthEuclid2Source, 'pad1');
  assert.equal(state.synthEuclid2RandomMode, 'chords');
  assert.equal(state.synthEuclid2RandomVoiceCount, 6);
  assert.equal(state.synthEuclid2RandomWaveSpread, 0.65);
  assert.equal(state.synthEuclid2RandomVoiceMask, 63);
  assert.equal(state.synthEuclid2RandomFitEnvelope, true);
  assert.equal(state.synthEuclid2RandomPadSplit, false);

  // Random Notes: slot 1 keeps the lead source, density, octave and clock.
  assert.equal(state.synthEuclid1Enabled, true);
  assert.equal(state.synthEuclid1Source, 'lead1');
  assert.equal(state.synthEuclid1RandomMode, 'notes');
  assert.equal(state.synthEuclid1RandomDensity, 0.5);
  assert.equal(state.synthEuclid1RandomNotesOctave, 0);
  assert.equal(state.synthEuclid1RandomOctaveRange, 2);
  assert.equal(state.synthEuclid1RandomPhraseSource, 'globalPhrase');
  assert.equal(state.synthEuclid1RandomTensionMode, 'follow');

  // Moving ranges and modes follow the values to the slot keys, and the old keys' metadata is gone.
  assert.deepEqual(loaded.dualRanges?.synthEuclid2RandomWaveSpread, { min: 0.48, max: 1 });
  assert.equal(loaded.sliderModes?.synthEuclid2RandomWaveSpread, 'walk');
  assert.deepEqual(loaded.dualRanges?.synthEuclid1RandomNotesOctave, { min: -1, max: 0 });
  assert.equal(loaded.sliderModes?.synthEuclid1RandomDensity, 'walk');
  assert.equal(loaded.dualRanges?.synthEuclid1RandomOctaveRange?.max, 2);
  for (const key of ['waveSpread', 'lead1Density', 'lead1Octave', 'lead1OctaveRange']) {
    assert.equal(key in (loaded.dualRanges ?? {}), false, `${key} range is dropped`);
    assert.equal(key in (loaded.sliderModes ?? {}), false, `${key} mode is dropped`);
  }
});

test('the bundled loader path and the state-only path migrate String Waves identically', () => {
  const raw = stringWaves();
  const viaRecord = migrateSynthRandomPresetRecord(raw as { state: Rec }) as Rec;
  const fromRecord = completeCanonicalPresetState(viaRecord.state as Rec) as unknown as Rec;
  const stateOnly = completeCanonicalPresetState(raw.state as Rec) as unknown as Rec;
  assert.deepEqual(
    normalizeSynthSequencerFaceState(fromRecord.synthSequencerFaces).slots.map((slot) => [slot.mode, slot.partId]),
    normalizeSynthSequencerFaceState(stateOnly.synthSequencerFaces).slots.map((slot) => [slot.mode, slot.partId]),
  );
  assert.equal(stateOnly.synthEuclid2RandomWaveSpread, 0.65);
  noRetiredKeys(stateOnly);
  assert.equal(
    (viaRecord.dualRanges as Rec).synthEuclid2RandomWaveSpread !== undefined,
    true,
    'the direct-file path moves the metadata as well',
  );

  const snapshot = createCoreProductSnapshot(stateOnly);
  assert.equal(snapshot.synthLanes[1]!.sequencerMode, 3);
  assert.equal(snapshot.synthLanes[1]!.random.mode, 0);
  assert.equal(snapshot.synthLanes[0]!.sequencerMode, 3);
  assert.equal(snapshot.synthLanes[0]!.random.mode, 1);
  const faces = normalizeSynthSequencerFaceState(stateOnly.synthSequencerFaces);
  assert.equal(snapshot.synthLanes[1]!.random.partId, faces.slots[1]!.partId);
  assert.equal(snapshot.synthLanes[0]!.random.partId, faces.slots[0]!.partId);
});

test('a stored state preset migrates through the canonical storage boundary', () => {
  const raw = stringWaves();
  const entry = canonicalizeStoredPresetEntry({
    id: 'preset-1',
    type: 'state',
    scope: 'global',
    source: 'global',
    name: 'Old',
    author: 'user',
    library: 'user',
    currentVersion: 1,
    createdAt: 1,
    updatedAt: 1,
    versions: [{
      v: 1,
      note: '',
      timestamp: 1,
      data: raw.state,
      dualRanges: raw.dualRanges,
      sliderModes: raw.sliderModes,
    }],
  }) as { versions: Array<{ data: Rec; dualRanges: Rec; sliderModes: Rec }> };
  const version = entry.versions[0]!;
  noRetiredKeys(version.data);
  assert.equal(version.data.synthEuclid2RandomMode, 'chords');
  assert.deepEqual(version.dualRanges.synthEuclid2RandomWaveSpread, { min: 0.48, max: 1 });
  assert.equal('waveSpread' in version.dualRanges, false);
});

test('a chords-only preset becomes one Random Chords slot in the first free slot', () => {
  const state: Rec = {
    synthChordGeneratorEnabled: true,
    synthChordGeneratorSource: 'both',
    synthChordGeneratorVoiceCount: 4,
    waveSpread: 0.3,
    synthOctave: -1,
    synthVoiceMask: 0b1111,
    pad2VoiceAssign: 0b1100,
    pad2FitEnvelopeToChord: false,
    padFitEnvelopeToChord: true,
    leadRandomEnabled: false,
    lead1Density: 3,
    synthSequencerFaces: { version: 1, slots: [] },
  };
  const target = { state, dualRanges: { lead1Density: { min: 1, max: 4 } } as Rec, sliderModes: {} as Rec };
  assert.equal(migrateSynthRandomSlots(target), true);
  const faces = normalizeSynthSequencerFaceState(state.synthSequencerFaces);
  assert.deepEqual(faces.slots.map((slot) => slot.mode), ['random', 'euclid', 'euclid', 'euclid', 'euclid', 'euclid']);
  assert.equal(state.synthEuclid1Source, 'pad1', '"both" plays on Pad 1 and splits across the pads');
  assert.equal(state.synthEuclid1RandomPadSplit, true);
  assert.equal(state.synthEuclid1RandomVoiceCount, 4);
  assert.equal(state.synthEuclid1RandomWaveSpread, 0.3);
  assert.equal(state.synthEuclid1RandomOctave, -1);
  assert.equal(state.synthEuclid1RandomVoiceMask, 0b1111);
  assert.equal(state.synthEuclid1RandomPad2VoiceAssign, 0b1100);
  assert.equal(state.synthEuclid1RandomFitEnvelope, true, 'a Pad 1 chord uses the Pad 1 fit flag');
  assert.equal('synthEuclid6RandomDensity' in state && state.synthEuclid6RandomDensity !== undefined, false, 'no Notes slot without Random Notes');
  assert.equal(state.synthEuclid6Enabled, undefined);
  noRetiredKeys(state);
  assert.equal('lead1Density' in target.dualRanges, false, 'metadata for a generator that was off is dropped');
});

test('Random Notes alone takes the first free slot, and both generators use Notes 1, Chords 2', () => {
  const notesOnly: Rec = { leadRandomEnabled: true, leadRandomSource: 'piano', lead1Density: 2, leadTensionMode: 'locked', leadTensionValue: 0.4 };
  migrateSynthRandomSlots({ state: notesOnly });
  assert.equal(notesOnly.synthEuclid1RandomMode, 'notes');
  assert.equal(notesOnly.synthEuclid1Source, 'sample1', 'the Piano alias loads as Sample 1');
  assert.equal(notesOnly.synthEuclid1RandomTensionMode, 'locked');
  assert.equal(notesOnly.synthEuclid1RandomTensionValue, 0.4);

  const both: Rec = { synthChordGeneratorEnabled: true, leadRandomEnabled: true };
  migrateSynthRandomSlots({ state: both });
  assert.equal(both.synthEuclid2RandomMode, 'chords');
  assert.equal(both.synthEuclid1RandomMode, 'notes');
});

test('legacy voice sources load as Pad 1 or Pad 2 voices before the global assignment is dropped', () => {
  const state: Rec = {
    pad2Enabled: true,
    pad2VoiceAssign: 0b100,
    synthEuclid1Source: 'synth3',
    synthEuclid2Source: 'synth1',
    synthChordGeneratorEnabled: false,
  };
  migrateSynthRandomSlots({ state });
  assert.equal(state.synthEuclid1Source, 'pad2');
  assert.equal(state.synthEuclid1VoiceMask, 0b100);
  assert.equal(state.synthEuclid2Source, 'pad1');
  assert.equal(state.synthEuclid2VoiceMask, 0b1);
});

test('migrating twice, or migrating a current preset, changes nothing', () => {
  const once = migratePreset(stringWaves()).state as unknown as Rec;
  const snapshot = JSON.stringify(once);
  const twice = migratePreset({ name: 'again', timestamp: 'x', state: JSON.parse(snapshot) }).state as unknown as Rec;
  assert.deepEqual(
    normalizeSynthSequencerFaceState(twice.synthSequencerFaces),
    normalizeSynthSequencerFaceState(once.synthSequencerFaces),
  );
  assert.equal(twice.synthEuclid2RandomWaveSpread, 0.65);
  assert.equal(twice.synthEuclid1Source, 'lead1');
});

test('partId is created once, saved, and survives save and load', () => {
  const faces = normalizeSynthSequencerFaceState(DEFAULT_STATE.synthSequencerFaces);
  const ids = faces.slots.map((slot) => slot.partId);
  assert.equal(new Set(ids).size, 6, 'six distinct ids');
  for (const id of ids) assert.ok(Number.isInteger(id) && id >= 1 && id <= 0xffffffff, 'non-zero uint32');
  assert.deepEqual(
    DEFAULT_STATE.synthSequencerFaces.slots.map((slot) => slot.partId),
    ids,
    'normalising never rewrites a saved id',
  );

  const url = decodeStateFromUrl(`?${encodeStateToUrl(DEFAULT_STATE)}`);
  assert.deepEqual(url?.synthSequencerFaces.slots.map((slot) => slot.partId), ids, 'URL round trip');

  const reloaded = migratePreset(JSON.parse(JSON.stringify({ name: 'saved', timestamp: 'x', state: DEFAULT_STATE })));
  assert.deepEqual(reloaded.state.synthSequencerFaces.slots.map((slot) => slot.partId), ids, 'preset round trip');

  const stored = JSON.parse(serializeState(DEFAULT_STATE)) as Rec;
  assert.ok(stored.synthSequencerFaces, 'ids are part of the saved state');
});

test('slots without a saved id get a deterministic one from their position, once', () => {
  const filled = normalizeSynthSequencerFaceState({ version: 1, slots: [{ mode: 'euclid' }, { mode: 'orbit' }] });
  assert.equal(filled.slots[0]!.partId, migrationSequencerPartId(0));
  assert.equal(filled.slots[1]!.partId, migrationSequencerPartId(1));
  assert.deepEqual(
    normalizeSynthSequencerFaceState({ version: 1, slots: [] }).slots.map((slot) => slot.partId),
    normalizeSynthSequencerFaceState(undefined).slots.map((slot) => slot.partId),
    'the fill depends on the slot position only',
  );
  const duplicated = normalizeSynthSequencerFaceState({
    version: 2,
    slots: [{ mode: 'random', partId: 77 }, { mode: 'random', partId: 77 }],
  });
  assert.notEqual(duplicated.slots[0]!.partId, duplicated.slots[1]!.partId, 'two slots never share a stream');
});

test('retired generator keys are ignored on load and never saved', () => {
  const url = decodeStateFromUrl(`?${encodeStateToUrl(DEFAULT_STATE)}&waveSpread=0.9&leadRandomEnabled=true&leadRandomSource=lead2`);
  assert.ok(url);
  noRetiredKeys(url as unknown as Rec);
  const encoded = encodeStateToUrl(url!);
  for (const key of RETIRED_ARRANGEMENT_STATE_KEYS) assert.equal(encoded.includes(`${key}=`), false, `${key} is never saved`);
});

test('String Waves keeps both printed parts, B selection and their sounds through a full save and reload', () => {
  const original = migratePreset(stringWaves()).state;
  let state = original;
  for (const laneIndex of [0, 1]) {
    const slot = state.synthSequencerFaces.slots[laneIndex]!;
    assert.equal(slot.mode, 'random');
    const printed = autoPrintSynthSequenceVariation({
      baseLane: { overrides: {}, state: {} }, phraseBeats: 4, targetVariation: 'B', bank: null,
      notes: [{ onsetBeats: 1, durationBeats: 0.5, velocity: 0.7, pitch: 60 + laneIndex }],
    });
    assert.ok(printed.bank);
    const change: TakeChange = { laneIndex, partId: slot.partId, mode: slot.mode, selected: 'A', target: 'B',
      before: null, after: printed.bank };
    state = applyTake(state, change, false);
    assert.equal(state.synthSequencerFaces.slots[laneIndex]?.mode, 'euclid');
  }
  const reloaded = migratePreset({ name: 'Two takes', timestamp: 'x', state: JSON.parse(serializeState(state)) }).state;
  const fromUrl = decodeStateFromUrl('?' + encodeStateToUrl(state));
  assert.ok(fromUrl);
  for (const saved of [reloaded, fromUrl]) {
    assert.deepEqual(initialVariations(saved.synthSequenceVariationBanks), ['B', 'B', 'A', 'A', 'A', 'A']);
    for (const index of [0, 1]) {
      assert.equal(saved.synthSequencerFaces.slots[index]?.partId, original.synthSequencerFaces.slots[index]?.partId);
      assert.equal(saved.synthSequencerFaces.slots[index]?.mode, 'euclid');
      assert.equal(saved.synthSequenceVariationBanks?.[index]?.variations.B?.cells[1]?.chord?.notes[0]?.midi, 60 + index);
    }
    assert.equal(saved.synthEuclid2Source, original.synthEuclid2Source);
    assert.equal(saved.synthEuclid1Source, original.synthEuclid1Source);
    assert.equal(saved.synthEuclid2RandomWaveSpread, original.synthEuclid2RandomWaveSpread);
    assert.equal(saved.synthEuclid1RandomDensity, original.synthEuclid1RandomDensity);
  }
});

test('shared links preserve Pad 1 and Pad 2 and canonicalize legacy destinations', () => {
  const decoded = decodeStateFromUrl('?synthEuclid1Source=pad&synthEuclid2Source=piano&synthEuclid3Source=lead'
    + '&synthEuclid4Source=sample2&synthEuclid5Source=pad1&synthEuclid6Source=pad2');
  assert.ok(decoded);
  assert.deepEqual([decoded.synthEuclid1Source, decoded.synthEuclid2Source, decoded.synthEuclid3Source,
    decoded.synthEuclid4Source, decoded.synthEuclid5Source, decoded.synthEuclid6Source],
  ['pad1', 'sample1', 'lead1', 'sample2', 'pad1', 'pad2']);
});

test('stored shared pad sends split before strict decoding without overwriting authored sends', () => {
  const raw = {
    type: 'state', versions: [{
      data: { synthReverbSend: 0.4, pad1ReverbSend: 0.1, padDelayASend: 0.6, padDelayBSend: 0.7 },
      dualRanges: { synthReverbSend: { min: 0.2, max: 0.8 } },
      sliderModes: { padDelayASend: 'walk' },
      dualSliderConfigs: { padDelayBSend: { source: 'b', range: [0.2, 0.8] } },
    }],
  };
  const migrated = canonicalizeStoredPresetEntry(raw) as { versions: Array<Record<string, Rec>> };
  const { data, dualRanges, sliderModes, dualSliderConfigs } = migrated.versions[0]!;
  assert.equal(data!.pad1ReverbSend, 0.1);
  assert.equal(data!.pad2ReverbSend, 0.4);
  assert.equal(data!.pad1DelayASend, 0.6);
  assert.equal(data!.pad2DelayBSend, 0.7);
  assert.equal('synthReverbSend' in data!, false);
  assert.deepEqual(dualRanges!.pad1ReverbSend, raw.versions[0]!.dualRanges.synthReverbSend);
  assert.notEqual(dualRanges!.pad1ReverbSend, dualRanges!.pad2ReverbSend);
  assert.equal(sliderModes!.pad2DelayASend, 'walk');
  assert.deepEqual(dualSliderConfigs!.pad1DelayBSend, { source: 'b', range: [0.2, 0.8] });
});


test('legacy front placement retains part IDs, all authored dormant fields, metadata and chain references', () => {
  const raw = stringWaves() as { state: Rec; [key: string]: any };
  const oldFaces = normalizeSynthSequencerFaceState(raw.state.synthSequencerFaces);
  const oldOrder = [5, 4, 0, 1, 2, 3];
  const migrated = migrateSynthRandomPresetRecord(raw);
  const faces = normalizeSynthSequencerFaceState(migrated.state.synthSequencerFaces);
  assert.deepEqual(faces.slots.map(slot => slot.partId), oldOrder.map(from => oldFaces.slots[from]!.partId));
  // Every original old numbered key stays on its original part, apart from the
  // existing voice-source normalization, where the fixture uses lead aliases.
  for (const [key, value] of Object.entries(raw.state)) {
    const match = /^synthEuclid([1-4])(?=[A-Z])/.exec(key);
    if (!match) continue;
    const moved = `synthEuclid${Number(match[1]) + 2}${key.slice(match[0].length)}`;
    assert.deepEqual(migrated.state[moved], value, key);
  }
  assert.deepEqual(migrated.synthClockDivs.slice(2), raw.synthClockDivs);
  assert.deepEqual(migrated.synthEvolveConfigs.slice(2), raw.synthEvolveConfigs);
  assert.deepEqual(migrated.synthSwings.slice(2), raw.synthSwings);
  assert.deepEqual(migrated.synthLinked.slice(2), raw.synthLinked);
  assert.deepEqual(migrated.synthClockDivs.slice(0, 2), ['1/4', '1/4']);

  const mixed: Rec = { synthChordGeneratorEnabled: true, leadRandomEnabled: true,
    synthEuclid1Enabled: true, synthEuclid1Hits: 9, synthEuclid4Enabled: true, synthEuclid4NoteMin: 53,
    synthEuclid4ClockSource: 'localBeat', synthEuclid2Solo: true,
    synthSequencerFaces: { version: 1, slots: [{ partId: 99, mode: 'orbit' }, { partId: 121, mode: 'euclid' }] },
    synthSequencerChain: { version: 1, enabled: true, entries: [{ laneIndex: 0, repeats: 3 }, { laneIndex: 3, repeats: 1 }] },
    synthSequenceVariationBanks: ['a','b','c','d'],
  };
  const metadata: Rec = { synthClockDivs: ['1/16', '1/8', '1/4', '1/8T'],
    synthSwings: [.1,.2,.3,.4], synthLinked: [true,false,true,false],
    synthStepOverrides: { pitch: [[3], [4], [5], [6]], probability: [[.1], [.2], [.3], [.4]] },
  };
  const dualRanges: Rec = { synthEuclid1Level: { min: .2, max: .7 }, waveSpread: { min: .1, max: .5 } };
  const sliderModes: Rec = { synthEuclid1Level: 'walk' };
  const dualSliderConfigs: Rec = { synthEuclid1Level: { source: 'b', range: [.2,.7] } };
  migrateSynthRandomSlots({state:mixed,metadata,dualRanges,sliderModes,dualSliderConfigs});
  assert.equal(mixed.synthEuclid3Enabled,true); assert.equal(mixed.synthEuclid3Hits,9);
  assert.equal(mixed.synthEuclid6Enabled,true); assert.equal(mixed.synthEuclid6NoteMin,53);
  assert.equal(mixed.synthEuclid6ClockSource,'localBeat'); assert.equal(mixed.synthEuclid4Solo,true);
  assert.deepEqual((mixed.synthSequencerFaces as any).slots.slice(2,4).map((slot:any)=>[slot.partId,slot.mode]),[[99,'orbit'],[121,'euclid']]);
  assert.deepEqual(mixed.synthSequencerChain,{version:1,enabled:true,entries:[{laneIndex:2,repeats:3},{laneIndex:5,repeats:1}]});
  assert.deepEqual(mixed.synthSequenceVariationBanks,[null,null,'a','b','c','d']);
  assert.deepEqual(metadata.synthClockDivs,['1/4','1/4','1/16','1/8','1/4','1/8T']);
  assert.deepEqual(metadata.synthSwings,[0,0,.1,.2,.3,.4]);
  assert.deepEqual(metadata.synthLinked,[false,false,true,false,true,false]);
  assert.deepEqual(metadata.synthStepOverrides,{pitch:[null,null,[3],[4],[5],[6]],probability:[null,null,[.1],[.2],[.3],[.4]]});
  assert.deepEqual(dualRanges,{synthEuclid3Level:{min:.2,max:.7},synthEuclid2RandomWaveSpread:{min:.1,max:.5}});
  assert.deepEqual(sliderModes,{synthEuclid3Level:'walk'});
  assert.deepEqual(dualSliderConfigs,{synthEuclid3Level:{source:'b',range:[.2,.7]}});
  const before = JSON.stringify({mixed,metadata,dualRanges,sliderModes,dualSliderConfigs});
  assert.equal(migrateSynthRandomSlots({state:mixed,metadata,dualRanges,sliderModes,dualSliderConfigs}),false);
  assert.equal(JSON.stringify({mixed,metadata,dualRanges,sliderModes,dualSliderConfigs}),before);
});


test('resolved mute scenes follow legacy parts; opaque hashed scenes retain original order without guessing', () => {
  const state: Rec = { synthChordGeneratorEnabled:true, leadRandomEnabled:true, synthEuclid1Enabled:false };
  const metadata: Rec = { routingMuteGroups:{schemaVersion:3,slots:[{mutedSourceIds:[],statePatch:{synthEuclid1Enabled:false,synthEuclid2Solo:true,granularEnabled:true}},{activeStateKeys:['synthEuclid4Enabled','padEnabled']}]}};
  migrateSynthRandomSlots({state,metadata});
  assert.deepEqual(metadata.routingMuteGroups,{schemaVersion:3,slots:[{mutedSourceIds:[],statePatch:{synthEuclid3Enabled:false,synthEuclid4Solo:true,granularEnabled:true}},{activeStateKeys:['synthEuclid6Enabled','padEnabled']}]});
  const opaque: Rec = {synthChordGeneratorEnabled:true,leadRandomEnabled:true,synthEuclid1Enabled:false};
  const linked: Rec = {routingMuteGroups:{schemaVersion:4,slots:[{sceneHash:'opaque-known-ref'},null]}};
  const before=JSON.stringify(linked);
  migrateSynthRandomSlots({state:opaque,metadata:linked});
  assert.deepEqual(normalizeSynthSequencerFaceState(opaque.synthSequencerFaces).slots.map(slot=>slot.mode),['euclid','euclid','euclid','euclid','random','random']);
  assert.equal(opaque.synthEuclid5RandomMode,'chords'); assert.equal(opaque.synthEuclid6RandomMode,'notes');
  assert.equal(JSON.stringify(linked),before);
});


test('legacy mixed audible Pattern arrangement retains physical seed ownership instead of reordering', () => {
  const mixed: Rec = {synthEuclideanMasterEnabled:true,synthEuclid1Enabled:true,synthEuclid1Hits:7,synthChordGeneratorEnabled:true,leadRandomEnabled:true};
  migrateSynthRandomSlots({state:mixed});
  assert.equal(mixed.synthEuclid1Hits,7);
  assert.equal(mixed.synthEuclid5RandomMode,'chords'); assert.equal(mixed.synthEuclid6RandomMode,'notes');
  assert.deepEqual(normalizeSynthSequencerFaceState(mixed.synthSequencerFaces).slots.map(slot=>slot.mode),['euclid','euclid','euclid','euclid','random','random']);
});


test('valid top-level-only legacy variation bank survives direct and stored preset migration', () => {
  const printed = autoPrintSynthSequenceVariation({baseLane:{overrides:{},state:{}},phraseBeats:4,targetVariation:'B',bank:null,
    notes:[{onsetBeats:1,durationBeats:.5,velocity:.7,pitch:72}]});
  assert.ok(printed.bank);
  const raw = stringWaves() as {state:Rec;[key:string]:any};
  delete raw.state.synthSequenceVariationBanks;
  raw.synthSequenceVariationBanks = [printed.bank,null,null,null];
  const before = JSON.stringify(raw);
  const direct = migratePreset(raw);
  assert.equal(direct.state.synthSequenceVariationBanks[2]?.variations.B?.cells[1]?.chord?.notes[0]?.midi,72);
  assert.deepEqual(direct.synthSequenceVariationBanks,direct.state.synthSequenceVariationBanks);
  assert.equal(JSON.stringify(raw),before);
  const bundle = migrateSynthRandomPresetRecord(raw);
  assert.equal(bundle.synthSequenceVariationBanks[2]?.variations.B?.cells[1]?.chord?.notes[0]?.midi,72);
  assert.deepEqual((bundle.state.synthSequenceVariationBanks as any[])[2],bundle.synthSequenceVariationBanks[2]);
  const stored = canonicalizeStoredPresetEntry({id:'s',type:'state',scope:'global',name:'Legacy',author:'user',library:'user',currentVersion:1,createdAt:1,updatedAt:1,
    versions:[{v:1,note:'',timestamp:1,data:{synthChordGeneratorEnabled:true,leadRandomEnabled:true,synthEuclid1Enabled:false,synthEuclideanMasterEnabled:false},synthSequenceVariationBanks:raw.synthSequenceVariationBanks,synthEvolveConfigs:raw.synthEvolveConfigs,synthClockDivs:raw.synthClockDivs}]});
  const entry = decodeCurrentPresetEntry(stored);
  assert.equal(entry.versions[0]!.synthSequenceVariationBanks?.[2]?.variations.B?.cells[1]?.chord?.notes[0]?.midi,72);
  assert.deepEqual(entry.versions[0]!.synthEvolveConfigs?.slice(2),raw.synthEvolveConfigs);
  assert.deepEqual(entry.versions[0]!.synthClockDivs?.slice(2),raw.synthClockDivs);
});
