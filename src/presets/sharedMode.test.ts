import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldUseLocalPresetLibrary } from './sharedMode';

test('creative-FX Preview uses its local preset library on the actual bare URL', () => {
  for (const search of ['', '?localPresets=0', '?localPresets=1', '?other=1']) {
    assert.equal(shouldUseLocalPresetLibrary(search, true), true);
  }
});

test('production keeps its ordinary explicit local override only', () => {
  assert.equal(shouldUseLocalPresetLibrary('', false), false);
  assert.equal(shouldUseLocalPresetLibrary('?localPresets=0', false), false);
  assert.equal(shouldUseLocalPresetLibrary('?localPresets=true', false), false);
  assert.equal(shouldUseLocalPresetLibrary('?other=1&localPresets=1', false), true);
});
