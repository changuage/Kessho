import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_GROOVE, encodeGroove, grooveCell, grooveRandom, moveStyle, normalizeGroove, patternPrint, stepsInBar } from './groove';
import { createEmptyMidiRoutingProfileV2, createMidiBindingFromMessage, parseMidiRoutingProfileV2, routeMidiMessageToParameter } from '../native/midi/midiRoutingProfile';
import { getMidiMappableParam, isGrooveAxis, MIDI_MAPPABLE_PARAMS } from '../native/midi/midiMappableParams';
import { applyGrooveAxis, commitDrumPrint, editPrintedHit, kitVoiceBytes, EMPTY_KIT, normalizeDrumKits, selectKitVariation, setKitStep } from '../ui/drums/drumKits';

test('Density only adds hits across every map, role, rate and fill position', () => {
  for (const rate of [8, 12, 16] as const) for (let style = 0; style < 9; ++style) {
    const roles = DEFAULT_GROOVE.roles.map(role => ({ ...role, x: (style % 3) / 2, y: Math.floor(style / 3) / 2 }));
    for (let role = 0; role < roles.length; ++role) for (let step = 0; step < stepsInBar(rate); ++step) {
      let before = 0, beforeFill = 0;
      for (let d = 0; d <= 20; ++d) {
        const c = grooveCell({ ...DEFAULT_GROOVE, roles, rate, density: d / 10 }, role, step);
        assert.ok(c.probability >= before && c.fillProbability >= beforeFill);
        if (step < stepsInBar(rate) * .75 || role === 0) assert.equal(c.probability, c.fillProbability);
        before = c.probability; beforeFill = c.fillProbability;
      }
    }
  }
});

test('Moving one Style preserves other roles. Move all stops together at the boundary', () => {
  const g = DEFAULT_GROOVE;
  const one = moveStyle(g, 1, .94, .72, false);
  const a = encodeGroove(0, g)!, b = encodeGroove(0, one)!;
  for (let i = 8; i < a.length; i++) if (((i - 8) % 32) >> 3 !== 1) assert.equal(a[i], b[i]);
  const all = moveStyle(g, 2, 1, 0, true);
  all.roles.forEach((role, i) => {
    assert.ok(Math.abs((role.x - g.roles[i]!.x) - (all.roles[0]!.x - g.roles[0]!.x)) < 1e-8);
    assert.ok(Math.abs((role.y - g.roles[i]!.y) - (all.roles[0]!.y - g.roles[0]!.y)) < 1e-8);
    assert.ok(role.x >= 0 && role.y >= 0 && role.x <= 1 && role.y <= 1);
  });
});

test('Reroll keeps locks. Pattern print converts probabilities, fills and rests and preserves siblings', () => {
  const g = normalizeGroove({ ...DEFAULT_GROOVE, variation: 0, fill: 1,
    roles: DEFAULT_GROOVE.roles.map(r => ({ ...r, density: 0, on: 2, off: 1 })) });
  const a = encodeGroove(5, g)!;
  const b = encodeGroove(5, { ...g, seed: 1 })!;
  assert.notDeepEqual(a, b);
  assert.deepEqual(a.slice(8), b.slice(8));
  assert.equal(a[13], 0);
  assert.equal(a[45], 255);
  const print = patternPrint(g);
  assert.equal(print.cells[0]!.length, 0);
  assert.equal(print.cells[1]!.length, 4);
  assert.ok(print.cells.slice(12).some(cell => cell.some(h => h.probability === 0 && h.fillProbability > 0 && h.every === 4)));
  const kit = { ...setKitStep(EMPTY_KIT, 4, 33), groove: g, mode: 'groove' as const };
  const rendered = commitDrumPrint(kit, 'B', print);
  assert.ok(!rendered.mode);
  assert.equal(selectKitVariation(rendered, 'A').variations.A?.[4], 33);
  const [loaded] = normalizeDrumKits(JSON.parse(JSON.stringify([{ ...rendered, loop: true }])));
  assert.deepEqual(loaded, JSON.parse(JSON.stringify(rendered)));
  assert.deepEqual(loaded!.groove, g);
  assert.ok(!('loop' in loaded!));
});

test('Pattern probabilities match the long-run rate under the per-role hash', () => {
  for (const p of [.05, .2, .5, .82, .97]) {
    let count = 0;
    for (let bar = 0; bar < 50000; ++bar) if (grooveRandom(455, 2, 7, bar) < p) ++count;
    assert.ok(Math.abs(count / 50000 - p) < .008);
  }
});

test('editing one printed hit preserves the other roles and invalidates only the changed program', () => {
  const take = patternPrint(DEFAULT_GROOVE);
  const kit = commitDrumPrint(setKitStep(EMPTY_KIT, 0, 2), 'C', take);
  const step = take.cells.findIndex(cell => cell.length > 1);
  assert.ok(step >= 0);
  const before = encodeGroove(5, undefined, take);
  assert.equal(encodeGroove(5, undefined, take), before);
  const changed = editPrintedHit(kit, step, 0, { velocity: .4, probability: .25, every: 0, nudge: -.06, ratchet: 2 });
  const result = changed.prints!.C!;
  assert.equal(kitVoiceBytes(kit), kitVoiceBytes(changed));
  assert.equal(result.cells[step]![1], take.cells[step]![1]);
  assert.equal(result.cells[(step + 1) % 16], take.cells[(step + 1) % 16]);
  assert.equal(changed.variations.A, kit.variations.A);
  const after = encodeGroove(5, undefined, result)!;
  assert.notEqual(after, before);
  const offset = 8 + step * 32;
  assert.deepEqual(Array.from(after.slice(offset + 1, offset + 4)), [102, 88, 2]);
  assert.deepEqual(Array.from(after.slice(offset + 5, offset + 8)), [64, 64, 0]);
  assert.equal(editPrintedHit(changed, 99, 0, {}), changed);
  assert.equal(encodeGroove(5, undefined, take), before);
});

test('MIDI profile reload keeps all 48 independent kit Style axes addressable', () => {
  const keys = MIDI_MAPPABLE_PARAMS.map(param => param.key).filter(isGrooveAxis);
  assert.equal(new Set(keys).size, 48);
  assert.equal(getMidiMappableParam('groove.6.1.x'), null);
  const message = { kind: 'controlChange' as const, timestamp: 0, status: 176, channel: 1, data1: 11,
    data2: 96, rawBytes: [176, 11, 96] };
  const binding = createMidiBindingFromMessage(message, 'groove.5.2.y')!;
  const profile = parseMidiRoutingProfileV2({ ...createEmptyMidiRoutingProfileV2(), bindings: [binding] })!;
  const update = routeMidiMessageToParameter(message, profile.bindings[0]!)!;
  assert.ok(isGrooveAxis(update.key));
  const kits = normalizeDrumKits(null);
  const result = applyGrooveAxis(kits, update.key, update.value);
  const roles = result[5]!.groove!.roles;
  assert.equal(roles[2]!.y, 96 / 127);
  assert.equal(roles[2]!.x, DEFAULT_GROOVE.roles[2]!.x);
  assert.equal(roles[1], DEFAULT_GROOVE.roles[1]);
  assert.equal(result[0], kits[0]);
  assert.equal(result[5]!.mode, undefined);
});
