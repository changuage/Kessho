import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadBundledPresetByName, statePresetEntryToSavedPreset } from './statePresetRuntime';
import { loadStateFactory, refreshBundledFactoryEntry } from './factoryPresets';
import { completeCanonicalPresetState } from './presetStateCompatibility';

const assetPath = resolve('public/presets/StringWaves.json');
const assetBytes = readFileSync(assetPath);
const asset = JSON.parse(assetBytes.toString('utf8')) as {
  id: string;
  name: string;
  timestamp: string;
  currentVersion: number;
  state: Record<string, unknown>;
};

assert.equal(
  createHash('sha256').update(assetBytes).digest('hex'),
  '22d24a9e5c2c87e95f6c819740ee60bf758f978f25894a9f1c982b57aebb388f',
  'the bundled fallback must remain the canonical String Waves v17 snapshot',
);

const originalFetch = globalThis.fetch;
const fetchCalls: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  fetchCalls.push(url);
  if (url === '/presets/manifest.json') {
    return new Response(JSON.stringify({ files: ['StringWaves.json'] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (url === '/presets/StringWaves.json') {
    return new Response(assetBytes, {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  throw new Error(`unexpected network request while loading local fallback: ${url}`);
}) as typeof fetch;

try {
  const preset = await loadBundledPresetByName('String Waves');
  assert.ok(preset, 'String Waves should load from the local bundled manifest');
  assert.equal(preset.id, asset.id);
  assert.equal(preset.name, 'String Waves');
  assert.equal(preset.timestamp, '2026-07-29T22:23:34.190Z');
  assert.equal(preset.currentVersion, 17);
  assert.equal(preset.state.nature1SampleId, 'ghetary-waves');
  assert.equal(preset.state.nature1Level, 0.23);
  assert.equal(preset.state.natureReverbSend, 0.18);
  assert.equal(preset.state.oceanSampleEnabled, false);
  assert.deepEqual(preset.dualRanges?.nature1Level, { min: 0, max: 0.33 });
  assert.equal(preset.dualRanges?.oceanSampleLevel, undefined);
  assert.equal(preset.sliderModes?.oceanSampleLevel, undefined);
  assert.equal(preset.dualSliderConfigs?.oceanSampleLevel, undefined);
  assert.equal(preset.source, 'bundled', 'local fallback must not retain cloud provenance');
  assert.deepEqual(
    preset.state,
    completeCanonicalPresetState(asset.state),
    'local fallback must preserve authored values and fill every additive current-contract field',
  );
  assert.equal(
    Object.keys(preset.state).length,
    Object.keys(completeCanonicalPresetState(asset.state)).length,
  );
  assert.deepEqual(fetchCalls, ['/presets/manifest.json', '/presets/StringWaves.json']);
  const [entry] = await loadStateFactory();
  assert.ok(entry, 'the local morph picker must include the same direct-file preset');
  const loaded = statePresetEntryToSavedPreset(entry);
  assert.ok(loaded);
  assert.equal(loaded.name, preset.name);
  assert.deepEqual(loaded.state.synthSequencerFaces, preset.state.synthSequencerFaces);
  assert.deepEqual(loaded.sliderModes, preset.sliderModes);
  assert.deepEqual(loaded.dualRanges, preset.dualRanges);
  assert.deepEqual(loaded.dualSliderConfigs, preset.dualSliderConfigs);

  const old = structuredClone(entry);
  delete old.versions[0]!.sliderModes;
  const refreshed = refreshBundledFactoryEntry(old, entry);
  assert.ok(refreshed, 'a metadata-only correction must refresh the stock preset');
  assert.equal(refreshed.currentVersion, 2);
  assert.equal(refreshed.versions[0]!.sliderModes, undefined);
  const restored = statePresetEntryToSavedPreset(refreshed);
  assert.deepEqual(restored?.sliderModes, preset.sliderModes);
  assert.deepEqual(restored?.dualSliderConfigs, preset.dualSliderConfigs);
  assert.equal(refreshBundledFactoryEntry(refreshed, entry), null);
  assert.equal(refreshBundledFactoryEntry({ ...old, author: 'user' }, entry), null);
} finally {
  globalThis.fetch = originalFetch;
}

console.log('Bundled String Waves fallback regression passed');
