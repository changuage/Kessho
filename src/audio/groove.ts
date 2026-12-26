import maps from './grooveMaps.json';

export const ROLE_NAMES = ['Anchor', 'Backbeat', 'Pulse', 'Color'] as const;
export const STYLE_NAMES = maps.map(map => map.name);
export type Rate = 8 | 12 | 16;
export type BarCount = 1 | 2 | 4;
export interface GrooveRole {
  x: number; y: number; density: number; variation: number; accent: number; humanize: number;
  fill: number; voices: number; on: number; off: number;
}
export interface Groove {
  roles: readonly GrooveRole[];
  rate: Rate; memory: BarCount | 8; fillEvery: 2 | 4 | 8; seed: number;
  density: number; variation: number; fill: number; color: number; swing: number;
}
export interface KitHit {
  /** Original lane for a live Loop preview, independent of voice routing. */
  role?: number;
  voices: number; velocity: number; nudge: number; ratchet: number; color: number;
  probability: number; fillProbability: number; every: number;
}
export interface DrumPrint {
  rate: Rate;
  cells: readonly (readonly KitHit[])[];
}
const role = (x: number, y: number, density: number, variation: number, accent: number,
  humanize: number, fill: number, voices: number): GrooveRole =>
  ({ x, y, density, variation, accent, humanize, fill, voices, on: 0, off: 0 });

export const DEFAULT_GROOVE: Groove = {
  roles: [role(.25, .4, .55, .2, .7, .15, 0, 2), role(.3, .42, .5, .2, .6, .2, .3, 32),
    role(.36, .46, .5, .35, .5, .3, 1, 4), role(.45, .4, .62, .5, .4, .35, 1, 16)],
  rate: 16, memory: 2, fillEvery: 4, seed: 0, density: 1, variation: 1, fill: .35, color: 0, swing: .12,
};
const clamp = (x: number, max = 1) => Math.max(0, Math.min(max, x));
const clean = (x: number, fallback: number, max = 1) => Number.isFinite(x) ? clamp(x, max) : fallback;
const rateOf = (x: number): Rate => x === 12 || x === 8 ? x : 16;
export const stepsInBar = (rate: Rate) => rate === 12 ? 12 : 16;

export function normalizeGroove(g: Groove): Groove {
  const d = DEFAULT_GROOVE;
  return {
    rate: rateOf(g.rate), seed: g.seed >>> 0, memory: [1, 2, 4, 8].includes(g.memory) ? g.memory : 2,
    fillEvery: [2, 4, 8].includes(g.fillEvery) ? g.fillEvery : 4,
    density: clean(g.density, 1, 2), variation: clean(g.variation, 1, 2),
    fill: clean(g.fill, d.fill), color: clean(g.color, 0), swing: clean(g.swing, d.swing),
    roles: d.roles.map((base, i) => {
      const row = g.roles?.[i];
      if (!row) return base;
      return { x: clean(row.x, base.x), y: clean(row.y, base.y),
        density: clean(row.density, base.density), variation: clean(row.variation, base.variation),
        accent: clean(row.accent, base.accent), humanize: clean(row.humanize, base.humanize),
        fill: clean(row.fill, base.fill), voices: clean(row.voices, base.voices, 127) | 0,
        on: row.on & 65535, off: row.off & ~row.on & 65535 };
    }),
  };
}
export function normalizePrint(print?: DrumPrint): DrumPrint | undefined {
  if (!print || !Array.isArray(print.cells)) return;
  const rate = rateOf(print.rate);
  if (![1, 2, 4].includes(print.cells.length / stepsInBar(rate))) return;
  return { rate, cells: print.cells.map(cell => Array.isArray(cell) ? cell.slice(0, 4).filter(Boolean).map(hit => ({
    voices: hit.voices & 127, velocity: clean(hit.velocity, .8), nudge: Number.isFinite(hit.nudge) ? Math.max(-.5, Math.min(.775, hit.nudge)) : 0,
    ratchet: hit.ratchet === 2 ? 2 : 1, color: Number.isFinite(hit.color) ? Math.max(-1, Math.min(1, hit.color)) : 0,
    probability: clean(hit.probability, 1), fillProbability: clean(hit.fillProbability, 1),
    every: [2, 4, 8].includes(hit.every) ? hit.every : 0,
  })) : []) };
}

export function moveStyle(g: Groove, index: number, x: number, y: number, all: boolean): Groove {
  const selected = g.roles[index]!;
  const group = all ? g.roles : [selected];
  const delta = (axis: 'x' | 'y', target: number) => {
    const values = group.map(row => row[axis]);
    return Math.max(-Math.min(...values), Math.min(1 - Math.max(...values), target - selected[axis]));
  };
  const dx = delta('x', x), dy = delta('y', y);
  return { ...g, roles: g.roles.map((row, i) => all || index === i ? { ...row, x: row.x + dx, y: row.y + dy } : row) };
}

function weight(row: GrooveRole, role: number, step: number) {
  const x = row.x * 2, y = row.y * 2;
  const col = Math.min(1, Math.floor(x)), line = Math.min(1, Math.floor(y));
  const read = (offset: number) => maps[line * 3 + col + offset]!.roles[role]![step]!;
  const lerp = (a: number, b: number, fraction: number) => a + (b - a) * fraction;
  return lerp(lerp(read(0), read(1), x - col), lerp(read(3), read(4), x - col), y - line);
}

export function grooveCell(g: Groove, role: number, step: number) {
  const r = g.roles[role]!;
  const count = stepsInBar(g.rate);
  const w = weight(r, role, Math.round(step * 16 / count));
  const bit = 1 << step;
  const lock = r.on & bit ? 1 : r.off & bit ? -1 : 0;
  const fill = step >= count * .75 ? r.fill * g.fill : 0;
  const variation = r.variation * g.variation;
  const probability = (boost: number) => {
    if (lock) return lock > 0 ? 1 : 0;
    const threshold = 1 - clamp(r.density * g.density + boost * .45);
    const p = w === 0 ? 0 : variation === 0 ? Number(w > threshold) : clamp((w + variation / 2 - threshold) / variation);
    return p + (1 - p) * boost * .5;
  };
  return { w, lock, fill, voices: r.voices, velocity: .8 + r.accent * (.7 * Math.max(w, .3) - .5),
    probability: probability(0), fillProbability: probability(fill), nudge: step % 2 ? g.swing * .5 : 0 };
}

export function patternPrint(g: Groove): DrumPrint {
  return { rate: g.rate, cells: Array.from({ length: stepsInBar(g.rate) }, (_, step) =>
    g.roles.flatMap((_, role) => {
      const c = grooveCell(g, role, step);
      if (!c.voices || !c.fillProbability) return [];
      return [{ voices: c.voices, velocity: c.velocity, nudge: c.nudge, ratchet: 1, color: 0,
        probability: c.probability, fillProbability: c.fillProbability, every: c.fill ? g.fillEvery : 0 }];
    })) };
}

// The native engine consumes four 8-byte role records per step. Only a Style
// or macro edit blends the map data. Playback uses a hash and byte thresholds.
// Programs are immutable snapshots. A six-kit snapshot can reuse every
// unchanged program even when the host is updating unrelated controls.
const programs = new WeakMap<Groove | DrumPrint, { part: number; bytes: Uint8Array }>();
export function encodeGroove(part: number, g?: Groove, print?: DrumPrint): Uint8Array | undefined {
  const owner = g ?? print;
  if (!owner) return;
  const cached = programs.get(owner);
  if (cached?.part === part) return cached.bytes;
  const rate = g?.rate ?? print!.rate;
  const count = g ? stepsInBar(rate) : print!.cells.length;
  const bytes = new Uint8Array(8 + count * 32);
  bytes.set([g ? 1 : 2, rate, g?.memory ?? 1, g?.fillEvery ?? 0]);
  new DataView(bytes.buffer).setUint32(4, Math.imul(part + 1, 0x9e3779b9) + (g?.seed ?? 0), true);
  const q = (value: number) => Math.round(clamp(value) * 255);
  for (let step = 0; step < count; ++step) {
    for (let r = 0; r < 4; ++r) {
      const at = 8 + step * 32 + r * 8;
      if (g) {
        const c = grooveCell(g, r, step);
        bytes.set([c.voices, q(c.velocity), Math.round(c.nudge * 200), q(c.fill), q(g.color),
          q(c.probability), q(c.fillProbability), q(g.roles[r]!.humanize)], at);
      } else {
        const hit = print!.cells[step]![r];
        if (hit) bytes.set([hit.voices, q(hit.velocity), Math.round((hit.nudge + .5) * 200), hit.ratchet,
          Math.round(hit.color * 127) + 127, q(hit.probability), q(hit.fillProbability), hit.every], at);
      }
    }
  }
  programs.set(owner, { part, bytes });
  return bytes;
}

export function grooveRandom(seed: number, role: number, step: number, bar: number, channel = 0) {
  let h = seed ^ Math.imul(0x9e3779b9, role + 1) ^ Math.imul(0x85ebca6b, step + 1) ^ Math.imul(0xc2b2ae35, bar + 1) ^ channel;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
