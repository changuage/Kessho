import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STATE, decodeStateFromUrl, encodeStateToUrl } from '../state';
import { seqEuclidean } from '../../audio/euclideanPatterns';
import { defaults, normalizeFlux, projectFlux, phrase } from './flux';
import { updateKit, storeFluxPrint, recallDrumVariation } from './drumKits';
import {
  createEmptyStepOverrides,
  serializeStepOverrides,
  deserializeStepOverrides,
} from '../sequencer/stepOverrideSerialization';
import { copySequenceLaneForPreset, copySequenceLaneStateForPreset, applySequencePresetOverrides, applySequencePresetSubLaneStates, applySequencePresetPitchSettings } from '../sequencer/sequencePresetLane';
import { normalizeSubLaneStates, normalizeSequencerEvolveConfigs, type PitchSettings } from '../sequencer/useEuclideanSequencer';
import { stepOverridesForEngineSubLaneState } from '../sequencer/engineStepOverrides';
import { DRUM_VOICE_BASE_MIDI } from '../../audio/drumVoiceMidi';
import { drumPitchBounds, drumPitchUiValuesToEngineOffsets } from '../sequencer/drumPitchSequencer';

test('drum pitch editors cover the audible two octaves either side of every voice', () => {
  for (const root of Object.values(DRUM_VOICE_BASE_MIDI)) {
    const chromatic: PitchSettings = { mode: 'semitones', root, scale: 'Chromatic' };
    const major: PitchSettings = { ...chromatic, scale: 'Major' };
    const notes: PitchSettings = { ...chromatic, mode: 'notes' };
    assert.deepEqual(drumPitchBounds(chromatic, root), { low: -24, high: 24 });
    assert.deepEqual(drumPitchBounds(major, root), { low: -14, high: 14 });
    assert.deepEqual(drumPitchBounds(notes, root), { low: root - 24, high: root + 24 });
    assert.deepEqual(drumPitchUiValuesToEngineOffsets([root - 12, root, root + 12], notes, root), [-12, 0, 12]);
    assert.deepEqual(drumPitchUiValuesToEngineOffsets([-15, -7, 0, 7, 15], major, root), [-24, -12, 0, 12, 24]);
  }
});

const state = {
  ...DEFAULT_STATE,
  drumEuclid6TargetMembrane: true,
  drumKits: updateKit(DEFAULT_STATE.drumKits, 5, (kit) => ({
    ...kit,
    mode: 'flux',
    flux: { ...defaults, steps: 13, hits: 5, x: 100, y: 100, tone: 100, burst: 100, complexity: 100 },
  })),
};
test('Flux preserves its Euclidean floor, and mutation is seeded and freezable', () => {
  const base = {
    ...state,
    drumKits: updateKit(state.drumKits, 5, (kit) => ({ ...kit, flux: { ...kit.flux!, x: 0, y: 0 } })),
  };
  assert.deepEqual(
    phrase(base, 5, 35).map((c) => c.active),
    seqEuclidean(13, 5, 0),
  );
  assert.notDeepEqual(phrase(state, 5, 35), phrase(state, 5, 36));
  const held = {
    ...state,
    drumKits: updateKit(state.drumKits, 5, (kit) => ({
      ...kit,
      flux: { ...kit.flux!, frozen: true, frozenCycle: 35 },
    })),
  };
  const restored = decodeStateFromUrl(encodeStateToUrl(held))!;
  assert.deepEqual(phrase(restored, 5, 80), phrase(state, 5, 35));
  assert.equal(normalizeFlux({ steps: 45, hits: 55 }).hits, 32);
});
test('native drum projection and printed Step sequence match without touching other parts', () => {
  const raw = createEmptyStepOverrides(6);
  raw.pitch[0] = [1, 2, 3];
  const lanes = normalizeSubLaneStates(undefined, 6);
  const settings = Array.from({ length: 6 }, (): PitchSettings => ({
    mode: 'semitones',
    root: 48,
    scale: 'Chromatic',
  }));
  const empty = projectFlux({ ...state, drumEuclid6TargetMembrane: false }, raw, lanes, settings);
  assert.equal(empty.overrides, raw);
  const live = projectFlux(state, raw, lanes, settings, [0, 0, 0, 0, 0, 5]);
  assert.equal(raw.triggerClips?.[5], null);
  assert.equal(live.overrides.pitch[0], raw.pitch[0]);
  assert.equal(live.lanes[5]?.morph.steps, 13);
  assert.ok(new Set(live.overrides.morph[5]).size > 1);
  const print = projectFlux(state, raw, lanes, settings, [0, 0, 0, 0, 0, 5], 5);
  const restored = deserializeStepOverrides(serializeStepOverrides(print.overrides))!;
  const engine = stepOverridesForEngineSubLaneState(live.overrides, live.lanes);
  const saved = stepOverridesForEngineSubLaneState(restored, print.lanes);
  assert.ok(engine.pitch[5]?.every((value) => Math.abs(value) <= 24));
  assert.equal(engine.triggerToggles[5]?.size, 13);
  for (const field of ['triggerToggles', 'expression', 'pitch', 'ratchet', 'morph', 'nudge', 'distance'] as const)
    assert.deepEqual(saved[field][5], engine[field][5]);
});

test('destination print stores full projected lane and recall restores the same engine overrides after preset URL roundtrip', () => {
  const raw=createEmptyStepOverrides(6);
  raw.pitch[0]=[1,2,3];
  raw.pitch[5]=[3,7,-2];
  const lanes=normalizeSubLaneStates(undefined,6);
  const pitch=Array.from({length:6},():PitchSettings=>({mode:'semitones',root:48,scale:'Chromatic'}));
  const take=projectFlux(state,raw,lanes,pitch,[0,0,0,0,0,5],5);
  const config={laneIdx:5,clockDivs:[],swings:[],linked:[],evolveConfigs:normalizeSequencerEvolveConfigs('drum',undefined,6)};
  const before={shape:{preset:'custom',steps:16,hits:4,rotation:0},
    overrides:serializeStepOverrides(copySequenceLaneForPreset(raw,5))??{},
    sequence:copySequenceLaneStateForPreset({...config,subLaneStates:lanes,pitchSettings:pitch})};
  const printed={shape:{preset:'custom',steps:13,hits:5,rotation:0},
    overrides:serializeStepOverrides(copySequenceLaneForPreset(take.overrides,5))??{},
    sequence:copySequenceLaneStateForPreset({...config,subLaneStates:take.lanes,pitchSettings:take.pitch})};
  const drumKits=updateKit(state.drumKits,5,kit=>storeFluxPrint(kit,'B',before,printed));
  const imported=decodeStateFromUrl(encodeStateToUrl({...state,drumKits}))!;
  const selected=imported.drumKits[5]!;
  assert.equal(selected.selected,'B');
  const a=recallDrumVariation(selected,'A',printed);
  assert.deepEqual(a.lane,before);
  const b=recallDrumVariation(a.kit,'B',before);
  assert.ok(b.lane);
  const restored=applySequencePresetOverrides(raw,b.lane.overrides,5);
  const restoredLanes=applySequencePresetSubLaneStates(lanes,b.lane.sequence,5,b.lane.overrides);
  const restoredPitch=applySequencePresetPitchSettings(pitch,b.lane.sequence,5);
  const live=stepOverridesForEngineSubLaneState(take.overrides,take.lanes);
  const recalled=stepOverridesForEngineSubLaneState(restored,restoredLanes);
  for(const field of ['triggerToggles','expression','pitch','ratchet','morph','nudge','distance'] as const)
    assert.deepEqual(recalled[field][5],live[field][5]);
  assert.deepEqual(restoredPitch[5],take.pitch[5]);
  assert.deepEqual(restored.pitch[0],raw.pitch[0]);
});
