import { seqEuclidean } from '../../src/audio/euclideanPatterns.ts';
export const voices = ['Kick', 'Snare', 'Tick', 'Wood', 'Glass', 'Static', 'Sub'];
export const colors = ['#b94c2a', '#987029', '#326757', '#466b89', '#895678', '#9b4828', '#394e57'];
export const paths = [
  ['Euclid', 0, 0, 50, 0],
  ['Drift', 19, 37, 48, 25],
  ['Circuit', 59, 8, 47, 51],
  ['Fracture', 75, 65, 57, 79],
  ['Rupture', 100, 100, 66, 100],
];
export const clamp = (n, max = 1, min = 0) => Math.min(max, Math.max(min, n));
export const steps = (n, rot, len) => {
  const a = seqEuclidean(len, n, 0),
    first = Math.max(0, a.indexOf(true));
  return a.map((_, i) => a[(i + first - rot + len * 2) % len]);
};
export const list = (n) => Array.from({ length: n }, (_, i) => i);
export const mod = (a, b) => ((a % b) + b) % b;
export const defs = {
  pitch: ['Pitch', -24, 24, 0, 'st', '#94632b'],
  v: ['Expression', 0, 100, 88, '%', '#456e86'],
  morph: ['Morph', 0, 100, 40, '%', '#8f5377'],
  distance: ['Distance', 0, 100, 15, '%', '#407165'],
  nudge: ['Nudge', -35, 35, 0, 'ms', '#826a51'],
  probability: ['Probability', 0, 100, 100, '%', '#5c732c'],
  ratchet: ['Ratchet', 1, 16, 1, '×', '#af4d29'],
  trig: ['Trig', 0, 7, 0, '', '#6e5680'],
};
export const keys = Object.keys(defs);
export const conditions = ['Always', '1:2', '2:2', '1:3', '2:3', '3:3', '1:4', '4:4'];
export const links = ['Free', 'Follow', 'Avoid', 'Answer', 'Between', 'Mirror'];
export const presets = [
  ['Felt', 'Punch', 'Deep', 'Dust'],
  ['Brush', 'Snap', 'Shell', 'Air'],
  ['Pin', 'Foil', 'Wire', 'Grain'],
  ['Maple', 'Reed', 'Bamboo', 'Clay'],
  ['Chime', 'Prism', 'Bell', 'Ice'],
  ['Hiss', 'Tear', 'Sand', 'Cloth'],
  ['Sine', 'Fold', 'Wool', 'Buzz'],
];
const ref = [0, 1, 2, 3, 4, 5, 6];
export function makeLane(k, flux, n = 16) {
  return {
    length: n,
    advance: 'Steps',
    direction: 'Forward',
    mode: flux ? 'Flux' : 'Manual',
    depth: 45,
    values: Array(n).fill(null),
    pins: {},
    detail: {},
  };
}
function seq(hits, rot, flux) {
  return {
    trigger: flux ? 'Flux' : 'Manual',
    triggerDepth: 50,
    rate: 16,
    hits,
    rot,
    length: 16,
    pattern: steps(hits, rot, 16),
    locks: {},
    lanes: Object.fromEntries(keys.map((k) => [k, makeLane(k, flux)])),
    attacks: {},
    start: 0,
  };
}
export function initial() {
  const parts = [
    [4, 0, 91, 0, 'Free', 0, 0, 0, 10, 5],
    [2, 4, 73, 0, 'Free', 0, 0, 0, 15, 12],
    [8, 2, 77, 0, 'Between', 78, 78, -26, 55, 33],
    [5, 1, 70, 1, 'Answer', 70, 74, 20, 27, 62],
    [3, 3, 61, 0, 'Avoid', 93, 87, 39, 76, 15],
    [2, 7, 60, 1, 'Follow', 66, 100, -18, 85, 80],
  ].map(([hits, rot, level, source, link, strength, burst, pan, x, y], i) => ({
    voice: i,
    mode: i < 2 ? 'Steps' : 'Flux',
    mute: false,
    solo: false,
    level,
    pan,
    source,
    link,
    strength,
    burst: burst || 65,
    flux: seq(hits, rot, true),
    slots: [seq(hits, rot, false), null, null, null],
    slot: 0,
    freeze: null,
    bars: 1,
    memory: 1,
    seed: 27 + i,
    x,
    y,
    density: i === 5 ? 44 : 50,
    tone: [25, 33, 66, 47, 64, 76][i],
    complexity: 50,
    motion: {
      x: { type: 'Manual', depth: 20, period: 8, cc: 16 + i * 2 },
      y: { type: 'Manual', depth: 20, period: 8, cc: 17 + i * 2 },
    },
  }));
  return {
    parts,
    sounds: ref.map((i) => ({
      voice: i,
      a: 0,
      b: 1,
      morph: [18, 43, 48, 36, 55, 41, 20][i],
      distance: 13,
      attack: 1,
      decay: [370, 170, 96, 165, 310, 159, 460][i],
      filter: 89,
      drive: 17,
      tune: 0,
      send: 10,
    })),
    bpm: 126,
    swing: 0,
  };
}
export function current(p) {
  return p.mode === 'Flux' ? p.flux : p.slots[p.slot];
}
export function noise(x) {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
export function axis(p, key, bar) {
  const m = p.motion[key],
    t = bar / m.period,
    n = p.seed + (key === 'x' ? 99 : 415);
  let delta = 0;
  if (m.type === 'LFO') delta = Math.sin(t * Math.PI * 2);
  if (m.type === 'Random') delta = noise(n + Math.floor(t) * 137) * 2 - 1;
  if (m.type === 'Walk') {
    const j = Math.floor(t);
    delta = 2 * (noise(n + j * 137) * (1 - t + j) + noise(n + (j + 1) * 137) * (t - j)) - 1;
  }
  return clamp(p[key] + delta * m.depth, 100);
}
export function audible(state, i, mix) {
  const p = state.parts[i];
  return !p.mute && (mix === 'All' || p.mode === mix) && (!state.parts.some((o) => o.solo) || p.solo);
}
export function connected(s, i, to) {
  for (let k = 0; k < 6; k++) {
    if (i === to) return true;
    const p = s.parts[to];
    if (p.mode === 'Steps' || p.link === 'Free') return false;
    to = p.source;
  }
  return true;
}
export function simple(sound, level = 80, pan = 0) {
  return {
    t: 0,
    pitch: 0,
    v: 88,
    morph: sound.morph,
    distance: sound.distance,
    nudge: 0,
    gate: 1,
    spread: 0,
    crush: 1,
    glide: 0,
    ms: 65,
    curve: 0,
    level,
    pan,
    sound: { ...sound },
  };
}
export function laneIndex(l, step, hit) {
  const n = l.length,
    j = l.advance === 'Hits' ? hit : step;
  if (l.direction === 'Reverse') return n - 1 - mod(j, n);
  if (l.direction === 'Bounce' && n > 1) return n - 1 - Math.abs(n - 1 - mod(j, 2 * n - 2));
  return mod(j, n);
}
function resolve(l, k, at, gen, base) {
  const [, min, max] = defs[k],
    manual = l.values[at] ?? base;
  if (l.pins[at] != null) return l.pins[at];
  if (l.mode === 'Manual') return manual;
  if (l.mode === 'Flux') return gen;
  const value = clamp(manual + ((gen - base) * l.depth) / 100, max, min);
  return k === 'ratchet' || k === 'trig' ? Math.round(value) : value;
}
export function pageOf(q, bar) {
  return mod(bar - q.start, q.take ? q.take.length / q.rate : 1);
}
export const snap = (p, s) => ({
  sound: { ...s.sounds[p.voice] },
  level: p.level,
  pan: p.pan,
  voice: p.voice,
});
export function printTake(p, cells, start, slot, s) {
  // Values are stored once per attack. Per-cell edits override only the requested field.
  const q = seq(0, 0, false);
  q.rate = p.flux.rate;
  q.length = cells.length;
  q.start = start;
  q.take = cells.map((a) => a.map((h) => ({ ...h })));
  q.base = snap(p, s);
  q.pattern = cells.map((a) => !!a.length);
  q.hits = q.pattern.filter(Boolean).length;
  q.lanes = Object.fromEntries(keys.map((k) => [k, makeLane(k, false, cells.length)]));
  p.slots[slot] = q;
  p.slot = slot;
  p.mode = 'Steps';
  p.freeze = null;
  return q;
}
export function stepValue(row, j, k) {
  const a = row[j];
  return k === 'ratchet'
    ? a.length || 1
    : k === 'probability'
      ? 100
      : k === 'trig'
        ? 0
        : (a[0]?.[k] ?? defs[k][3]);
}
function restoreSound(hit, now, base) {
  if (!base) return hit;
  const sound = { ...hit.sound };
  for (const [k, v] of Object.entries(now.sound)) if (v !== base.sound[k]) sound[k] = v;
  const h = { ...hit, sound };
  for (const k of ['morph', 'distance'])
    if (now.sound[k] !== base.sound[k]) h[k] = clamp(hit[k] + now.sound[k] - base.sound[k], 100);
  for (const k of ['level', 'pan']) if (now[k] !== base[k]) h[k] = now[k];
  return h;
}
export function conditionPass(c, bar) {
  if (!c) return true;
  const [a, b] = conditions[c].split(':').map(Number);
  return mod(bar, b) === a - 1;
}
// Hit clocks advance once per accepted parent, including a multi-attack burst.
// Probability and trig use the candidate counter to avoid a 0% deadlock.
export function score(s, bar, starts = []) {
  const rows = [],
    busy = new Set();
  const build = (i) => {
    if (rows[i]) return rows[i];
    const p = s.parts[i],
      flux = p.mode === 'Flux',
      q = current(p),
      len = q.rate,
      now = snap(p, s);
    const frozen = flux && p.freeze;
    if (frozen) {
      const first = mod(bar - frozen.start, frozen.cells.length / len) * len;
      const row = frozen.cells.slice(first, first + len);
      row.meta = row.map((a, j) => ({
        at: j,
        candidate: !!a.length,
        values: Object.fromEntries(keys.map((k) => [k, stepValue(row, j, k)])),
        idx: Object.fromEntries(keys.map((k) => [k, j])),
      }));
      row.end = starts[i] || [0, 0, 0];
      return (rows[i] = row);
    }
    busy.add(i);
    const src = flux && p.link !== 'Free' && !busy.has(p.source) ? build(p.source) : null;
    busy.delete(i);
    const map = src
      ? new Set(src.flatMap((a, k) => (a.length ? [Math.floor((k * len) / src.length)] : [])))
      : new Set();
    const pulses = [...map];
    const between = new Set(
      pulses.map((k, b) => Math.floor((k + (pulses[b + 1] ?? pulses[0] + len)) / 2) % len),
    );
    const x = flux ? axis(p, 'x', bar) / 100 : 0,
      y = flux ? axis(p, 'y', bar) / 100 : 0,
      tone = flux ? p.tone / 100 : 0;
    const epoch = Math.floor(bar / p.memory),
      seed = Math.imul(p.seed + 17, 65537) + i * 15301;
    const f = (j, k) => noise(seed + j * 4177 + k * 17957);
    const rand = (j, k) =>
      f(j, 80 + k) < y ? noise(seed + j * 4177 + k * 17957 + Math.imul(epoch, 27449)) : f(j, k);
    const row = [],
      meta = [],
      local = bar - q.start;
    let [hits, candidates, previous] = starts[i] ?? [0, 0, 0];
    if (!local && !flux) {
      hits = candidates = previous = 0;
    }
    for (let j = 0; j < len; j++) {
      const absolute = local * len + j,
        at = mod(absolute, q.length),
        lock = q.locks[at];
      const beat = j >> 2,
        pos = j % 4,
        r = (k) => rand(j, k),
        phrase = (k) => rand(beat + len, k);
      const twist = (x * p.complexity) / 50;
      let phase = at;
      if (flux && phrase(3) < twist * 0.74)
        phase = mod(at - pos + (phrase(4) < 0.5 ? 3 - pos : pos % 2), q.length);
      let on = q.pattern[phase];
      if (flux) {
        if (r(1) < y * 0.46) on = !on;
        if (src && r(2) < p.strength / 100) {
          if (p.link === 'Follow') on = map.has(j);
          if (p.link === 'Avoid' && map.has(j)) on = false;
          if (p.link === 'Answer') on = map.has(mod(j - 2, len));
          if (p.link === 'Between') on = between.has(j);
          if (p.link === 'Mirror') on = map.has(len - 1 - j);
        }
        const density = (p.density - 50) / 50;
        if (density < 0 && r(6) < -density) on = false;
        if (density > 0 && r(6) < density) on = true;
        if (x > 0.6 && noise(p.seed + beat * 113 + Math.floor(epoch * y) * 571) < (x - 0.6) * 0.52 && pos > 0)
          on = false;
        if (p.link === 'Avoid' && map.has(j) && p.strength === 100) on = false;
        if (q.trigger === 'Manual' || (q.trigger === 'Blend' && r(51) >= q.triggerDepth / 100))
          on = q.pattern[at];
        if (lock && q.trigger !== 'Manual') on = lock === 1;
      }
      const orig = q.take?.[at] || [];
      const source = orig.map((h) => restoreSound(h, now, q.base));
      const burst = (x * p.burst) / 100;
      const idx = {},
        values = {},
        set = {};
      for (const k of keys)
        idx[k] = laneIndex(q.lanes[k], absolute, k === 'probability' || k === 'trig' ? candidates : hits);
      const gen = flux
        ? {
            pitch: Math.round((rand(idx.pitch, 14) * 2 - 1) * tone * 15),
            v: clamp((idx.v % 4 === 0 ? 98 : 79) + (rand(idx.v, 16) - 0.5) * (12 + y * 68), 100, 12),
            morph: clamp(now.sound.morph + (rand(idx.morph, 22) - 0.5) * 155 * tone, 100),
            distance: clamp(now.sound.distance + (rand(idx.distance, 23) - 0.23) * 73 * tone, 100),
            nudge: Math.round((rand(idx.nudge, 12) - 0.5) * x * 32),
            probability: Math.round(100 - y * 16 * rand(idx.probability, 24)),
            ratchet:
              rand(idx.ratchet, 8) < burst * 0.74
                ? 2 + Math.floor(rand(idx.ratchet, 9) ** 2 * 14 * burst)
                : 1,
            trig: y > 0.5 && rand(idx.trig, 25) < y * 0.065 ? 1 + Math.floor(rand(idx.trig, 26) * 7) : 0,
          }
        : null;
      const base = {
        pitch: 0,
        v: j % 4 ? 78 : 95,
        morph: now.sound.morph,
        distance: now.sound.distance,
        nudge: 0,
        probability: 100,
        ratchet: 1,
        trig: 0,
      };
      for (const k of keys) {
        const l = q.lanes[k],
          a = idx[k];
        const mapped = q.take && at !== a && k !== 'trig' && k !== 'probability';
        const ref = mapped ? q.take[a] || [] : source;
        const b = k === 'ratchet' ? ref.length || 1 : (ref[0]?.[k] ?? base[k]);
        values[k] = resolve(l, k, a, gen?.[k] ?? b, b);
        set[k] = mapped || l.pins[a] != null || l.values[a] != null;
      }
      const ok =
        on &&
        ((lock === 1 && q.trigger !== 'Manual') ||
          (conditionPass(values.trig, local) &&
            noise(seed + absolute * 1553 + 17) < values.probability / 100));
      if (on) candidates++;
      const detail = q.lanes.ratchet.detail[idx.ratchet] || {},
        pitch = q.lanes.pitch.detail[idx.pitch] || {};
      const count = values.ratchet;
      const autoBurst =
        flux && q.lanes.ratchet.mode !== 'Manual' && q.lanes.ratchet.pins[idx.ratchet] == null;
      const stretch = detail.spacing ?? (autoBurst ? [0.48, 1, 1.9, 3.3][Math.floor(r(10) * 4)] : 1);
      const span = (detail.span ?? (autoBurst ? 44 + 54 * r(11) : 100)) / 100;
      const per = q.attacks[at] || [];
      const events = [];
      if (ok)
        for (let n = 0; n < count; n++) {
          const t = n / count,
            ratio = n / Math.max(1, count - 1);
          const kept = source[n],
            h = kept ? { ...kept } : simple(now.sound, p.level, p.pan);
          if (!kept || set.ratchet || detail.span != null || detail.spacing != null)
            h.t = span * t ** stretch;
          const offsets = {
            pitch: t * tone * x * (r(15) - 0.5) * 32,
            v: -values.v * t * 0.54,
            morph: (r(28) - 0.5) * tone * 108 * t,
            distance: (r(29) - 0.5) * tone * 75 * t,
            nudge: 0,
          };
          for (const k of ['pitch', 'v', 'morph', 'distance', 'nudge']) {
            const l = q.lanes[k],
              end = l.detail[idx[k]]?.end;
            if (end != null) h[k] = values[k] + (end - values[k]) * ratio ** (l.detail[idx[k]].ramp ?? 1);
            else if (!kept || set[k]) {
              const amount =
                l.mode === 'Manual' || l.pins[idx[k]] != null ? 0 : l.mode === 'Blend' ? l.depth / 100 : 1;
              h[k] = values[k] + amount * offsets[k];
              if (k === 'v' && amount) h.v /= count ** (0.15 * amount);
            }
          }
          if (!kept) {
            h.gate = (1 - x * 0.68 * r(18)) * (count === 1 ? 1 : 0.22 + 1 / count);
            h.spread = (r(19) - 0.5) * x + Math.sin(n * 2) * x * 0.44;
            h.crush = r(20) < tone * x * 0.59 ? 2 + Math.floor(r(21) * 10) : 1;
            h.glide =
              flux && q.lanes.pitch.mode !== 'Manual' && q.lanes.pitch.pins[idx.pitch] == null
                ? (rand(idx.pitch, 30) - 0.5) * tone * 16
                : 0;
          }
          if (pitch.glide != null) h.glide = pitch.glide;
          if (pitch.ms != null) h.ms = pitch.ms;
          if (pitch.curve != null) h.curve = pitch.curve;
          if (pitch.fromLast) {
            h.glide = h.pitch - previous;
            h.pitch = previous;
          }
          if (!kept) {
            for (const key of ['attack', 'decay']) {
              const hi = h.sound[key + 'High'];
              if (hi != null)
                h.sound[key] += Math.round(
                  (hi - h.sound[key]) *
                    noise(seed + absolute * 1051 + n * 177 + (key === 'attack' ? 21 : 42)),
                );
            }
          }
          Object.assign(h, per[n]);
          h.morph = clamp(h.morph, 100);
          h.v = clamp(h.v, 100);
          h.distance = clamp(h.distance, 100);
          previous = h.pitch + h.glide;
          events.push(h);
        }
      if (ok) hits++;
      row.push(events);
      meta.push({ at, candidate: on, idx, values, hits, candidates, previous });
    }
    row.meta = meta;
    row.end = [hits, candidates, previous];
    return (rows[i] = row);
  };
  s.parts.forEach((_, i) => build(i));
  return rows;
}
// A transport tick owns all cells that start in this sixteenth, including triplets.
export function bounds(row, j) {
  return [Math.ceil((j * row.length) / 16), Math.ceil(((j + 1) * row.length) / 16)];
}
export function collect(row, j, target) {
  const [a, b] = bounds(row, j);
  for (let k = a; k < b; k++) target.push(row[k]);
}
