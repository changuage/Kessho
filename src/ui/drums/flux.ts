import { seqEuclidean } from '../../audio/euclideanPatterns';
import type { SliderState } from '../state';
import { createBitmapTriggerClip } from '../sequencer/triggerClip';
import type { StepOverrides, SubLaneKind, SubLaneState, PitchSettings } from '../sequencer/useEuclideanSequencer';
import { clampDrumPitchOffset, drumPitchBaseMidiFromState } from '../sequencer/drumPitchSequencer';

export const defaults = {
  steps: 16,
  hits: 5,
  rotation: 0,
  x: 34,
  y: 25,
  density: 50,
  tone: 45,
  burst: 35,
  complexity: 55,
  seed: 1,
  frozenCycle: 0,
  frozen: false,
};
export type Flux = typeof defaults;
export function normalizeFlux(raw: Partial<Flux>): Flux {
  const result = {
    ...defaults,
    frozen: raw.frozen === true,
    frozenCycle: Number(raw.frozenCycle) >>> 0,
    seed: Number(raw.seed ?? 1) >>> 0,
  };
  for (const key of ['x', 'y', 'density', 'tone', 'burst', 'complexity'] as const) {
    const n = raw[key];
    if (typeof n === 'number' && Number.isFinite(n)) result[key] = Math.max(0, Math.min(100, n));
  }
  result.steps = Math.max(2, Math.min(32, Math.round(Number(raw.steps) || 16)));
  result.hits = Math.max(0, Math.min(result.steps, Math.round(Number(raw.hits ?? 5) || 0)));
  result.rotation = (Number(raw.rotation) | 0) % result.steps;
  return result;
}

export function phrase(state: SliderState, index: number, cycle = 0) {
  const f = state.drumKits[index]!.flux!;
  if (f.frozen) cycle = f.frozenCycle;
  const { steps: n, hits, rotation } = f;
  const base = seqEuclidean(
    n,
    Math.max(0, Math.min(n, hits + Math.round(((f.density - 50) * n) / 100))),
    rotation,
  );
  const x = f.x / 100,
    y = f.y / 100,
    tone = f.tone / 100,
    chaos = f.complexity / 100;
  let seed = (f.seed + Math.imul(index + 1, 0x9e3779b1)) >>> 0;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const cells = base.map((hit, i) => {
    const mutate = random() < y;
    const stable = (seed + 0x7f4a7c15) >>> 0;
    if (mutate) seed ^= Math.imul(cycle, 0x85ebca6b);
    const flip = random() < (x * 0.48 + y * 0.24) * chaos;
    const active = flip ? !hit : hit;
    const accent = i % 4 === 0 ? 1 : 0.84;
    const cell = {
      active,
      // Keep removed Euclidean hits visible in the paper score.
      skipped: hit && !active,
      expression: accent * (1 - random() * 0.78 * Math.max(x, y)),
      pitch: clampDrumPitchOffset((random() * 2 - 1) * 36 * tone * chaos),
      morph: 0.5 + (random() - 0.5) * tone,
      distance: random() * tone * 0.88,
      nudge: (random() - 0.5) * 0.84 * x * chaos,
      ratchet: random() < ((x * f.burst) / 100) * 0.78 ? 2 + Math.floor(random() * 3) : 1,
    };
    seed = stable;
    return cell;
  });
  return cells;
}

export type FluxCell = ReturnType<typeof phrase>[number];

type Lanes = Record<SubLaneKind, SubLaneState>[];
export const controls = [
  'pitch',
  'expression',
  'morph',
  'distance',
  'nudge',
  'ratchet',
  'probability',
  'trigCondition',
] as const;

// Project a generated phrase at the engine boundary. Only Print writes to authored lanes.
export function projectFlux(
  state: SliderState,
  overrides: StepOverrides,
  lanes: Lanes,
  pitch: PitchSettings[],
  cycles: readonly number[] = [],
  only?: number,
  assigned?: number,
) {
  let out = overrides,
    sub = lanes,
    settings = pitch;
  const phrases: Array<FluxCell[] | undefined> = [];
  state.drumKits?.forEach((kit, i) => {
    if (kit.mode !== 'flux' || !kit.flux || (only !== undefined && only !== i)) return;
    const routed = assigned !== undefined ? assigned & (1 << i)
      : ['Sub', 'Kick', 'Click', 'BeepHi', 'BeepLo', 'Noise', 'Membrane'].some(
        suffix => state['drumEuclid' + (i + 1) + 'Target' + suffix as keyof SliderState],
      );
    if (!routed) return;
    const cells = phrase(state, i, cycles[i]);
    phrases[i] = cells;
    const steps = cells.length;
    const replace = <T>(row: T[], value: T) => row.map((prev, j) => (i === j ? value : prev));
    const clip = createBitmapTriggerClip({
      steps,
      bits: cells.map((c) => c.active),
      origin: 'manual',
      label: 'Flux',
    });
    out = {
      ...out,
      triggerClips: replace(out.triggerClips ?? lanes.map(() => null), clip),
      triggerToggles: replace(out.triggerToggles, new Map()),
      trigCondition: replace(out.trigCondition, null),
      probability: replace(out.probability, null),
    };
    const row = { ...sub[i]! };
    for (const key of controls) {
      const enabled =
        key !== 'trigCondition' &&
        key !== 'probability' &&
        (kit.flux.tone > 0 || !['pitch', 'morph', 'distance'].includes(key));
      row[key] = { enabled, steps, followTriggerHits: false, direction: 'forward', valueMode: 'sequence' };
      if (key !== 'trigCondition' && key !== 'probability')
        out[key] = replace(out[key], enabled ? cells.map((c) => c[key]) : null);
    }
    for (const key of [
      'expressionDirection',
      'pitchDirection',
      'nudgeDirection',
      'distanceDirection',
      'morphDirection',
    ] as const)
      out[key] = replace(out[key], 'forward');
    sub = replace(sub, row);
    settings = replace(settings, {
      mode: 'semitones',
      scale: 'Chromatic',
      root: drumPitchBaseMidiFromState(state, i),
    });
  });
  return { overrides: out, lanes: sub, pitch: settings, phrases };
}
