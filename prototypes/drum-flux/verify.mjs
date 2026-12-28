import assert from 'node:assert/strict';
import { initial, score, paths, steps, printTake, current, keys } from './rhythm.js';
import { performanceClock } from './performance.js';
import { mixer, wav } from './sound.js';
for (let n = 2; n <= 32; n++)
  for (let k = 0; k <= n; k++) assert.equal(steps(k, 0, n).filter(Boolean).length, k);
const s = initial(),
  steady = score(s, 0).slice(0, 2);
for (const [name, x, y, density, tone] of paths) {
  s.parts.forEach((p) => Object.assign(p, { x, y, density, tone }));
  const counts = [];
  for (let bar = 0; bar < 16; bar++) {
    const a = score(s, bar);
    assert.deepEqual(a, score(s, bar));
    assert.deepEqual(a.slice(0, 2), steady);
    assert.ok(a.flat().every((events) => events.length <= 16 && events.every((h) => h.t >= 0 && h.t < 1)));
    counts.push(a.slice(2).flat(2).length);
  }
  if (name === 'Euclid') assert.equal(new Set(counts).size, 1);
  if (name === 'Rupture') assert.ok(Math.max(...counts) > 90);
  console.log(name, Math.min(...counts), Math.max(...counts));
}
for (const [rate, bars] of [
  [8, 1],
  [12, 2],
  [16, 4],
  [32, 8],
]) {
  const q = initial(),
    a = q.parts[2];
  a.solo = true;
  a.bars = bars;
  a.flux.rate = rate;
  a.x = a.y = a.tone = a.burst = 100;
  const l = a.flux.lanes;
  l.v.length = 7;
  l.v.advance = 'Hits';
  l.v.direction = 'Reverse';
  l.pitch.detail[0] = { glide: -18, ms: 40, curve: 18 };
  l.trig.pins[3] = 3;
  l.ratchet.pins[2] = 6;
  l.morph.detail[2] = { end: 100 };
  a.flux.attacks[2] = [{ morph: 25, nudge: -10, glide: 11 }];
  let committed = false;
  const c = performanceClock(
    () => q,
    (t, start) => {
      assert.equal(t.cells.length, bars * rate);
      printTake(a, t.cells, start, 1, q);
      committed = true;
    },
  );
  c.arm(2, 1, 0);
  const render = mixer(),
    live = [];
  for (let b = 0; b < bars; b++)
    for (let j = 0; j < 16; j++) {
      if (j % 4 === 0) {
        q.sounds[2].morph = (b * 50 + j * 7) % 101;
        q.sounds[2].a = j % 3;
        q.sounds[2].drive = j * 6;
        a.level = 65 + j;
        a.x = 100 - j;
        a.seed++;
        c.invalidate();
      }
      live.push(render(q, c.render(b, j), j));
    }
  c.render(bars, 0);
  assert.ok(committed);
  assert.equal(a.mode, 'Steps');
  assert.deepEqual(Object.keys(current(a).lanes), keys);
  const replay = mixer();
  let peak = 0,
    power = 0;
  for (let b = 0; b < bars; b++) {
    const rows = score(q, b + bars);
    for (let j = 0; j < 16; j++) {
      const channels = replay(q, rows, j);
      const expected = live[b * 16 + j];
      channels.forEach((v, ch) => {
        for (let k = 0; k < v.length; k++) {
          peak = Math.max(peak, Math.abs(v[k] - expected[ch][k]));
          power += v[k] ** 2;
        }
      });
    }
  }
  console.log(rate, 'steps', bars, 'bars', 'live changes to print · peak error', peak);
  assert.equal(peak, 0);
  assert.ok(power > 0);
}
const m = initial(),
  a = m.parts[2];
a.solo = true;
a.flux.lanes.morph.mode = 'Manual';
m.sounds[2].morph = 0;
const one = wav([m]);
m.sounds[2].morph = 100;
assert.notDeepEqual(one, wav([m]));
const first = score(m, 0);
a.seed++;
a.tone = 100;
a.x = 96;
const next = score(m, 0);
assert.deepEqual(first.slice(3), next.slice(3));
const clock = performanceClock(
  () => m,
  () => {},
);
clock.freeze(2, 0);
const freeze = clock.project(0)[2];
assert.deepEqual([...freeze], [...clock.project(1)[2]]);
console.log('PASS · independence, A/B endpoints, freeze and live printed playback');

const z = initial(),
  q = z.parts[2].flux;
q.lanes.morph.length = 3;
const rows = score(z, 0);
assert.equal(rows[2].meta[0].values.morph, rows[2].meta[3].values.morph);
q.lanes.morph.mode = 'Manual';
q.lanes.morph.values = [20, 45, 95];
q.lanes.morph.direction = 'Reverse';
assert.deepEqual(
  score(z, 0)[2]
    .meta.slice(0, 4)
    .map((m) => m.values.morph),
  [95, 45, 20, 95],
);
q.lanes.morph.advance = 'Hits';
q.lanes.probability.mode = 'Manual';
q.lanes.probability.values[0] = 0;
q.trigger = 'Manual';
q.pattern.fill(true);
const r = score(z, 0)[2];
assert.equal(r[0].length, 0);
assert.equal(r[1][0].morph, 95);
assert.equal(r[2][0].morph, 45);
q.lanes.trig.mode = 'Manual';
q.lanes.trig.values[1] = 2;
assert.equal(score(z, 0)[2][1].length, 0);
assert.ok(score(z, 1)[2][1].length);
const ac = initial(),
  p = ac.parts[2];
p.solo = true;
p.bars = 2;
const tr = performanceClock(
  () => ac,
  (t, start) => printTake(p, t.cells, start, 1, ac),
);
for (let j = 0; j < 32; j++) tr.render(Math.floor(j / 16), j % 16);
tr.freeze(2, 2);
const before = wav([ac, ac]);
tr.arm(2, 1, 2);
assert.deepEqual(before, wav([ac, ac]));
console.log('PASS · changing lane lengths, direction, hit advance, conditions and frozen print');
const dual = initial();
Object.assign(dual.sounds[0],{attack:3,attackHigh:60,decay:90,decayHigh:400});
const hits = score(dual,0)[0].flat();
assert.ok(hits.every(h=>h.sound.attack>=3 && h.sound.attack<=60 && h.sound.decay>=90 && h.sound.decay<=400));
assert.ok(new Set(hits.map(h=>h.sound.attack)).size>1);
assert.deepEqual(hits,score(dual,0)[0].flat());
console.log('PASS · deterministic per-attack envelope ranges');
