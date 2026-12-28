import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  calibratedCharacter,
  createForm,
  encodeCreativeFx,
  decodeCreativeFx,
  holdCharacter,
  holdFormLayer,
  resolveCharacter,
  resolvedFormEcho,
} from '../../audio/coreProductCreativeFx';
import { automaticSpeeds, characterVoiceId } from './creativeControlValues';

test('A/B and reloaded voices follow the current authored state and pins', () => {
  for (let id = 0; id < 18; id++) {
    const reverb = calibratedCharacter(id);
    assert.equal(characterVoiceId(decodeCreativeFx(encodeCreativeFx({ reverb })).reverb!), id);
    assert.equal(characterVoiceId({ ...reverb, freeze: true }), id);
    assert.equal(characterVoiceId(holdCharacter(reverb, 'size', 7)), -1);
  }
});

const bank = process.env.KESSHO_CHARACTER_BANK_PATH;
if (bank)
  test('native and TypeScript factory voices agree', () => {
    const rows = readFileSync(bank, 'utf8').trim().split('\n');
    assert.equal(rows.length, 18);
    rows.forEach((row, id) => {
      const native = row.split(' ').map(Number);
      const state = calibratedCharacter(id);
      const targets = resolveCharacter(state);
      const values = [state.character, ...targets.macro, ...targets.advanced];
      assert.equal(native.length, values.length);
      values.forEach((v, i) => assert.ok(Math.abs(native[i]! - v) < 1e-5, 'voice ' + id + ' target ' + i));
    });
  });

test('Mosaic uses slot rates and mixed readers include the layer speed', () => {
  const form = { ...createForm(), variant: 0, form: 0 };
  assert.deepEqual(automaticSpeeds(form, 0, 1, 0), { first: 2, multiple: true, label: '1 / 2×' });
  assert.equal(automaticSpeeds({ ...form, variant: 2 }, 0, 1, -12).first, 2);
  assert.equal(automaticSpeeds({ ...form, form: 0.25 }, 0, 1, -12).label, '0.5 / 1 / 2×');
  const cloud = holdFormLayer({ ...form, form: 0.25 }, 0, 'offset', 0.25);
  assert.deepEqual(automaticSpeeds(cloud, 0, 1, -12), { first: 0.5, multiple: false, label: '0.5×' });
});

test('automatic echo feedback is continuous through 70% and respects overrides', () => {
  const form = { ...createForm(), echoOverrideMask: 0 };
  for (const space of [0, 0.25, 0.5, 0.75, 1]) {
    let last = 0;
    for (let n = 0; n <= 1000; n++) {
      const current = resolvedFormEcho({ ...form, space, repeats: n / 1000 }).feedback;
      assert.ok(current >= last && current - last < 0.00151);
      last = current;
    }
    assert.equal(last, 0.45 * (1 - space));
  }
  assert.equal(resolvedFormEcho({ ...form, echoOverrideMask: 4, echoFeedback: 0.123 }).feedback, 0.123);
});
