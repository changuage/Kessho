import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePresetVersion } from '../../presets/presetUtils';
import { DEFAULT_STATE, decodeStateFromUrl, encodeStateToUrl, migratePreset } from '../state';
import { createCoreProductSnapshot } from '../../audio/coreProductSnapshot';
import { buildCoreProductSnapshotDiff } from '../../audio/CoreProductRuntimeAdapter';
import { KESSHO_PRODUCT_EVENT_IDS } from '../../audio/generated/kesshoProductEvents';
import { EMPTY_KIT, storeFluxPrint, recallDrumVariation, kitAt, kitStep, normalizeDrumKits, restoreDrumKits, selectKitVariation, setKitStep, updateKit } from './drumKits';

test('six legacy drum targets still alternate until an explicit voice chord or rest is authored', () => {
  const kits = normalizeDrumKits(null);
  assert.equal(kits.length, 6);
  const a = kitAt(kits, 5);
  assert.equal(kitStep(a, 0, true, 6), 6);
  assert.equal(kitStep(a, 1, false, 6), 0);
  const edited = setKitStep(setKitStep(a, 0, 0), 1, 34);
  assert.equal(kitStep(edited, 0, true, 6), 0);
  assert.equal(kitStep(edited, 1, false, 6), 34);
  assert.equal(kitStep(setKitStep(edited, 0, null), 0, true, 6), 6);
  assert.equal(kitStep(a, 0, true, 6), 6);
});

test('A–D recall, reload and malformed kit input preserve independent voices', () => {
  let drumKits = updateKit(DEFAULT_STATE.drumKits, 5, kit => setKitStep(kit, 3, 5));
  drumKits = updateKit(drumKits, 5, kit => setKitStep(selectKitVariation(kit, 'D'), 3, 64));
  const decoded = decodeStateFromUrl(encodeStateToUrl({ ...DEFAULT_STATE, drumKits }))!;
  const kit = decoded.drumKits[5]!;
  assert.equal(kit.selected, 'D');
  assert.equal(kitStep(kit, 3, false, 0), 64);
  assert.equal(kitStep(selectKitVariation(kit, 'A'), 3, false, 0), 5);
  assert.equal(kitStep(decoded.drumKits[4]!, 3, false, 0), 0);
  assert.deepEqual(normalizeDrumKits([{ selected: 'X', variations: { A: { 64: 1, 0: 256, 63: 7 } } }])[0],
    { selected: 'A', variations: { A: { 63: 7 } } });
});

test('one packed kit edit, no timing reset or other part updates, inherited steps restore cleanly', () => {
  const state = { ...DEFAULT_STATE, drumEnabled: true, drumEuclidMasterEnabled: true,
    drumEuclid6TargetMembrane: true, drumEuclid6Enabled: true, drumEuclid6Solo: true, drumEuclid2Enabled: true };
  const initial = createCoreProductSnapshot(state);
  const drumKits = updateKit(state.drumKits, 5, kit => setKitStep(setKitStep(kit, 0, 34), 1, 0));
  const edited = createCoreProductSnapshot({ ...state, drumKits });
  assert.equal(edited.drumLanes[5]!.muted, false);
  assert.equal(edited.drumLanes[1]!.muted, true);
  assert.equal(edited.drumLanes[1]!.enabled, true);
  assert.deepEqual(Array.from(edited.drumLanes[5]!.kitSteps!.slice(0, 3)), [162, 128, 0]);
  for (const [from, to, value] of [[initial, edited, 162 + 128 * 256], [edited, initial, 0]] as const) {
    const diff = buildCoreProductSnapshotDiff(from, to);
    if (!diff.applied) assert.fail(diff.reason);
    assert.deepEqual(diff.events, [{ eventKind: KESSHO_PRODUCT_EVENT_IDS.SetDrumKitSteps,
      targetId: 5, index: 0, value, value2: 0, value3: 0, value4: 0 }]);
  }
});

test('legacy Scatter data is dropped without losing authored kit edits or routing', () => {
  const old = { drumScatterState: { active: true, formatVersion: 1 }, drumEuclid2TargetClick: true,
    drumKits: updateKit(DEFAULT_STATE.drumKits, 4, kit => setKitStep(kit, 6, 9)) };
  const migrated = migratePreset({ name: 'Old kit', drumScatterState: old.drumScatterState, state: old });
  const version = normalizePresetVersion({ v: 1, drumScatterState: old.drumScatterState, data: old })!;
  for (const data of [migrated, migrated.state, version, version.data]) assert.ok(!('drumScatterState' in data));
  assert.equal(migrated.state.drumEuclid2TargetClick, true);
  assert.deepEqual(migrated.state.drumKits, old.drumKits);
  assert.ok(old.drumScatterState.active);
});

test('two lanes can share Kick across an empty slot and detach independently', () => {
  const state = { ...DEFAULT_STATE, drumEnabled: true, drumEuclidMasterEnabled: true,
    drumEuclid1Enabled: true, drumEuclid2TargetBeepHi: false, drumEuclid2Enabled: true,
    drumEuclid3Enabled: true, drumEuclid3TargetKick: true, drumEuclid3Steps: 13 };
  const saved = decodeStateFromUrl(encodeStateToUrl(state))!;
  const lanes = createCoreProductSnapshot({ ...saved }).drumLanes;
  assert.equal(lanes[1]!.enabled, false);
  assert.equal(lanes[1]!.muted, true);
  for (const index of [0, 2]) {
    assert.equal(lanes[index]!.enabled, true);
    assert.equal(lanes[index]!.muted, false);
    assert.equal((lanes[index]!.seed >>> 24) & 127, 2);
  }
  const changed = createCoreProductSnapshot({ ...saved, drumEuclid1TargetKick: false }).drumLanes;
  assert.equal(changed[0]!.enabled, false);
  assert.deepEqual(changed[2], lanes[2]);
});

test('opening legacy Groove preserves the generator and all authored variations, including full A–D', () => {
  const prior = { mode: 'groove', groove: {}, selected: 'A', variations: { A: { 0: 2 } } };
  const restored = restoreDrumKits([prior])[0]!;
  assert.equal(restored.mode, 'groove');
  assert.equal(restored.selected, 'A');
  assert.ok(restored.groove);
  assert.equal(restored.prints, undefined);
  assert.deepEqual(restored.variations.A, prior.variations.A);
  const variations = { ...prior.variations, B: {}, C: {}, D: {} };
  const full = restoreDrumKits([{ ...prior, variations }])[0]!;
  assert.deepEqual(full.variations, variations);
  assert.equal(full.mode, 'groove');
  const state = {...DEFAULT_STATE, drumKits: restoreDrumKits([{ ...prior, variations }])};
  const saved = decodeStateFromUrl(encodeStateToUrl(state))!;
  assert.equal(saved.drumKits[0]!.mode, 'groove');
  assert.ok(createCoreProductSnapshot({...saved, drumEuclid1TargetKick:true}).drumLanes[0]!.grooveProgram);
});

test('Flux print selects an explicit destination and preserves existing independent variation lane data', () => {
  const before = {shape:{preset:'custom',steps:16,hits:4,rotation:0},overrides:{},sequence:{}};
  const printed = {shape:{preset:'custom',steps:8,hits:2,rotation:1},overrides:{},sequence:{}};
  const kit = {...EMPTY_KIT, mode:'flux' as const, variations:{A:{0:2},B:{1:4},C:{2:8}}};
  const next=storeFluxPrint(kit,'B',before,printed);
  assert.equal(kit.mode,'flux');
  assert.equal(next.mode,undefined);
  assert.equal(next.selected,'B');
  assert.deepEqual(next.variations.A,kit.variations.A);
  assert.deepEqual(next.variations.C,kit.variations.C);
  assert.deepEqual(next.variations.B,{});
  assert.deepEqual(next.authoredLanes?.B,printed);
  const recall=recallDrumVariation(next,'A',printed);
  assert.deepEqual(recall.lane,before);
  assert.deepEqual(recallDrumVariation(recall.kit,'B',before).lane,printed);
  const round=normalizeDrumKits([recall.kit])[0]!;
  assert.deepEqual(round.authoredLanes?.B,printed);
});
