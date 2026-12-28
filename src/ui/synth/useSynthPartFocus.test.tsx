import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { act, useReducer, useState, type Dispatch, type SetStateAction } from 'react';
import { DEFAULT_STATE, migratePreset, type SliderState } from '../state';
import { mountProbe } from '../sequencer/mountSequencerProbe';
import { SYNTH_LANE_ENABLED_KEYS } from '../sequencer/sequencerTransportPolicy';
import { initialSynthPartIndex, useSynthPartFocus } from './useSynthPartSelection';

function stateWithEnabled(mask: number): SliderState {
  const state = { ...DEFAULT_STATE };
  SYNTH_LANE_ENABLED_KEYS.forEach((key, index) => { state[key] = !!(mask & (1 << index)); });
  return state;
}
function stringWaves(): SliderState {
  return migratePreset(JSON.parse(readFileSync('public/presets/StringWaves.json', 'utf8'))).state;
}

test('all six-part enable masks choose the first enabled authored part; all-off remains editable', () => {
  for (let mask = 0; mask < 64; mask++) {
    const state = stateWithEnabled(mask);
    const before = JSON.stringify(state);
    const expected = mask ? Math.log2(mask & -mask) : 0;
    assert.equal(initialSynthPartIndex(state), expected);
    for (let index = 0; index < 6; index++) assert.equal(initialSynthPartIndex(state, index), index);
    for (const invalid of [-1, 6, 0.5, NaN, Infinity]) assert.equal(initialSynthPartIndex(state, invalid), expected);
    assert.equal(JSON.stringify(state), before);
  }
});

test('the actual bundled String Waves preset opens its first active Random part without rewriting music', () => {
  const state = stringWaves();
  const before = JSON.stringify(state);
  assert.deepEqual(SYNTH_LANE_ENABLED_KEYS.map(key => state[key]), [true, true, false, false, false, false]);
  assert.deepEqual(state.synthSequencerFaces.slots.map(slot => slot.mode), ['random', 'random', 'euclid', 'euclid', 'euclid', 'euclid']);
  assert.equal(state.synthEuclid2Source, 'pad1');
  assert.equal(state.synthEuclid1Source, 'lead1');
  assert.equal(initialSynthPartIndex(state), 0);
  assert.equal(JSON.stringify(state), before);
});

test('actual mounted focus preserves explicit inactive selection and remounts, resets only for a new preset', async () => {
  let state = stringWaves();
  let version = 1;
  let cursor: { index: number; visited?: boolean } = { index: 0 };
  let active!: number;
  let select!: Dispatch<SetStateAction<number>>;
  let redraw!: () => void;
  function Probe() {
    [, redraw] = useReducer(n => n + 1, 0);
    [active, select] = useState(() => initialSynthPartIndex(state, cursor.visited ? cursor.index : undefined));
    useSynthPartFocus(state, version, active, select, cursor);
    return null;
  }
  let cleanup = await mountProbe(Probe);
  try {
    assert.equal(active, 0); assert.deepEqual(cursor, { index: 0, visited: true });
    await act(() => select(2));
    assert.equal(active, 2); assert.equal(cursor.index, 2);
    await act(() => { state = stateWithEnabled(32); redraw(); });
    assert.equal(active, 2); assert.equal(cursor.index, 2);
    await cleanup(); cleanup = await mountProbe(Probe);
    assert.equal(active, 2);
    await act(() => { version++; cursor = { index: 0 }; redraw(); });
    assert.equal(active, 5); assert.deepEqual(cursor, { index: 5, visited: true });
    await act(() => { state = stringWaves(); version++; cursor = { index: 0 }; redraw(); });
    assert.equal(active, 0); assert.equal(cursor.index, 0);
    await act(() => select(5));
    await cleanup(); cleanup = await mountProbe(Probe);
    assert.equal(active, 5);
  } finally { await cleanup(); }
});


test('master-off dormant Pattern and non-solo parts do not hide an eligible Random player', () => {
  const state = stateWithEnabled(0b110001);
  const faces = structuredClone(state.synthSequencerFaces);
  faces.slots[4]!.mode = 'random'; faces.slots[5]!.mode = 'random';
  state.synthSequencerFaces = faces; state.synthEuclideanMasterEnabled = false;
  assert.equal(initialSynthPartIndex(state), 4);
  state.synthEuclid6Solo = true;
  assert.equal(initialSynthPartIndex(state), 5);
  state.synthEuclid6Solo = false; state.synthEuclideanMasterEnabled = true;
  assert.equal(initialSynthPartIndex(state), 0);
  assert.equal(initialSynthPartIndex(state, 3), 3);
});
