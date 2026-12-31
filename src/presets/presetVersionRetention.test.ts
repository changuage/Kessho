import assert from 'node:assert/strict';
import test from 'node:test';
import { compressVersions, getVersionData } from './codec';
import type { PresetEntry } from './types';

test('local compaction retains eight exact versions, precision, and removed ordinary fields', () => {
  const versions = Array.from({ length: 8 }, (_, i) => ({
    v: i + 1,
    note: '',
    timestamp: i + 1,
    data: i === 3 ? { value: 0.12345671 + i * 0.00000001 }
      : { value: 0.12345671 + i * 0.00000001, retained: 17 },
  }));
  const original = structuredClone(versions.map(v => v.data));
  const entry = {
    type: 'engine', scope: 'pad1', name: 'Precision retention', author: 'user', library: 'user',
    createdAt: 1, updatedAt: 8, currentVersion: 3, versions,
  } as PresetEntry;
  compressVersions(entry);
  compressVersions(entry);
  assert.equal(entry.versions.length, 8);
  assert.equal(entry.currentVersion, 3);
  assert.deepEqual(entry.versions.map(v => getVersionData(entry, v.v)), original);
});

import { encodeExactPresetJson, hashExactPresetJson } from './presetExactEncoding';
import { hashCanonicalJson } from './presetStorageV2';

test('new exact content encoding preserves precision without changing legacy V2 digest', async () => {
  const a = { z: [0.12345671, -0, 1e-12], a: { x: 'å' } };
  const b = { a: { x: 'å' }, z: [0.12345672, -0, 1e-12] };
  assert.equal(await hashCanonicalJson(a), await hashCanonicalJson(b), 'legacy V2 collision retained for compatibility');
  assert.notEqual(await hashExactPresetJson(a), await hashExactPresetJson(b));
  const exact = encodeExactPresetJson(a);
  assert.deepEqual(JSON.parse(exact), a);
  assert.equal(exact, encodeExactPresetJson({ a: a.a, z: a.z }));
  assert.notEqual(await hashExactPresetJson(a), await hashExactPresetJson({ ...a, z: [...a.z].reverse() }));
  assert.throws(() => encodeExactPresetJson({ bad: NaN }), /finite/);
  assert.throws(() => encodeExactPresetJson([, 1]), /sparse/);
  assert.throws(() => encodeExactPresetJson({ bad: undefined }), /JSON values/);
});
