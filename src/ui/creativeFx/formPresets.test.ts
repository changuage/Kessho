import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calibratedCharacter, holdFormLayer, validForm } from '../../audio/coreProductCreativeFx';
import { applyCascade, compressVersions, extractCascade, getVersionData } from '../../presets/codec';
import { decodeCurrentPresetEntry } from '../../presets/currentPresetSchema';
import type { PresetEntry } from '../../presets/types';
import { loadGranularFactory } from '../../presets/factoryPresets';
import { GRANULAR_PRESET_OPTIONS } from '../granular/granularPresets';
import { DEFAULT_STATE } from '../state';
import { createStudioFormFactoryCopy } from './formPresets';

test('every explicit Form factory copy remains distinct without changing the Legacy bank or mixer', async () => {
  const bank = await loadGranularFactory();
  assert.equal(bank.length, GRANULAR_PRESET_OPTIONS.length - 1); // Init is a no-op
  const forms = new Set<string>();
  const character = calibratedCharacter(4);
  let state = { ...DEFAULT_STATE, granularLevel: .37, granularPad1Send: .44, reverbCharacterV1: character };
  for (const entry of bank) {
    const original = structuredClone(entry);
    const resolved = createStudioFormFactoryCopy(entry)!;
    assert.notEqual(resolved.name,entry.name);assert.equal(resolved.currentVersion,1);
    const data = getVersionData(decodeCurrentPresetEntry(JSON.parse(JSON.stringify(resolved))))!;
    assert.deepEqual(entry, original);
    assert.equal(getVersionData(entry)!.granularFormV1, undefined);
    assert.ok(validForm(data.granularFormV1), entry.name);
    forms.add(JSON.stringify(data.granularFormV1));
    const next = applyCascade(state, data, 3, 'granular');
    assert.equal(next.granularEnabled, true);
    assert.equal(next.granularLevel, .37);
    assert.equal(next.granularPad1Send, .44);
    assert.equal(next.reverbCharacterV1, character);
    assert.deepEqual(extractCascade(next, 3, 'granular'), data);
    assert.equal(next.granularV1Enabled, true);
    state = { ...next, reverbCharacterV1: character };
  }
  assert.equal(forms.size, bank.length);
});

test('refreshed factory entries resolve, while user versions, explicit Legacy and bad data stay intact', async () => {
  const [stock] = await loadGranularFactory();
  assert.ok(stock);
  const updated = structuredClone(stock);
  updated.currentVersion = 2;
  updated.versions.push({ ...updated.versions[0]!, v: 2, data: { ...updated.versions[0]!.data, granularV1Gain: .25 } });
  compressVersions(updated);
  const data = getVersionData(createStudioFormFactoryCopy(updated)!)!;
  assert.ok(validForm(data.granularFormV1));
  assert.equal(data.granularV1Gain, .25);
  const user = { ...stock, author: 'user' as const, library: 'user' as const };
  assert.equal(createStudioFormFactoryCopy(user), null);
  const custom = holdFormLayer(data.granularFormV1, 2, 'lengthMs', 426);
  for (const form of [custom, null, { form: -1 }]) {
    const authored: PresetEntry = { ...stock, versions: [{ ...stock.versions[0]!, data: { ...data, granularFormV1: form } }] };
    assert.equal(createStudioFormFactoryCopy(authored), null);
  }
});
