import { normalizeFlux, type Flux } from './flux';
import type { GrooveAxisKey } from '../../native/midi/midiMappableParams';
import { DEFAULT_GROOVE, moveStyle, normalizeGroove, normalizePrint, type DrumPrint, type KitHit, type Groove } from '../../audio/groove';
import { DRUM_EUCLIDEAN_LANE_COUNT } from '../../audio/sequencerLaneCounts';
import type { SequencerVariationId } from '../sequencer/SequencerVariationRail';

import type { SerializedStepOverrides } from '../state';
import type { SerializedSequenceLanePresetState } from '../sequencer/sequencePresetLane';
import { deserializeStepOverrides, serializeStepOverrides } from '../sequencer/stepOverrideSerialization';
import { TAKE_DESTINATIONS } from '../sequencer/takeDestination';
export const KIT_VARIATIONS = TAKE_DESTINATIONS;
export type VoiceSteps = Readonly<Record<number, number>>;
export interface DrumVariationLane {
  shape: {preset: string; steps: number; hits: number; rotation: number};
  overrides: SerializedStepOverrides;
  sequence: SerializedSequenceLanePresetState;
}
export interface DrumKit {
  // Flux writes the full authored step lane into a destination, not a Groove program.
  // Stored lane snapshots make changing those A–D destinations non-destructive.
  authoredLanes?: Partial<Record<SequencerVariationId, DrumVariationLane>>;
  selected: SequencerVariationId;
  mode?: 'groove' | 'flux';
  flux?: Flux;
  groove?: Groove;
  prints?: Partial<Record<SequencerVariationId, DrumPrint>>;
  // A missing step uses the existing trigger and its seeded target selection.
  // An authored step is an explicit seven-voice chord. Zero is a rest.
  variations: Partial<Record<SequencerVariationId, VoiceSteps>>;
}
export type DrumKits = readonly DrumKit[];
export const EMPTY_KIT: DrumKit = { selected: 'A', variations: { A: {} } };

export function normalizeDrumKits(value: unknown): DrumKits {
  return Array.from({ length: DRUM_EUCLIDEAN_LANE_COUNT }, (_, index) => {
    const raw = Array.isArray(value) ? value[index] as Partial<DrumKit> | null : null;
    if (!raw?.variations) return EMPTY_KIT;
    const variations: DrumKit['variations'] = { A: {} };
    for (const id of KIT_VARIATIONS) {
      const row = raw.variations[id];
      if (!row || typeof row !== 'object') continue;
      const clean: Record<number, number> = {};
      for (let step = 0; step < 64; ++step) {
        const mask = row[step];
        if (typeof mask === 'number' && Number.isInteger(mask) && mask >= 0 && mask <= 127) clean[step] = mask;
      }
      variations[id] = clean;
    }
    const selected = KIT_VARIATIONS.find(id => id === raw.selected && variations[id]) ?? 'A';
    const kit: DrumKit = { selected, variations };
    if (raw.flux) {
      kit.flux = normalizeFlux(raw.flux);
      if (raw.mode === 'flux') kit.mode = 'flux';
    }
    if (raw.groove) {
      kit.groove = normalizeGroove(raw.groove);
      if (raw.mode === 'groove') kit.mode = 'groove';
    }
    for (const id of KIT_VARIATIONS) {
      const saved = raw.authoredLanes?.[id];
      if (saved && typeof saved === 'object' && saved.shape && saved.sequence && saved.overrides
        && Number.isInteger(saved.shape.steps) && saved.shape.steps >= 1 && saved.shape.steps <= 64
        && Number.isInteger(saved.shape.hits) && saved.shape.hits >= 0 && saved.shape.hits <= saved.shape.steps
        && Number.isInteger(saved.shape.rotation) && typeof saved.shape.preset === 'string') {
        try {
          const cleaned = serializeStepOverrides(deserializeStepOverrides(saved.overrides));
          (kit.authoredLanes ??= {})[id] = {...saved, overrides: cleaned ?? {}};
        } catch { /* malformed imported snapshots stay absent */ }
      }
      const print = normalizePrint(raw.prints?.[id]);
      if (print) (kit.prints ??= {})[id] = print;
    }
    return kit;
  });
}

// Opening a legacy preset must preserve its selected generator and variations.
export function restoreDrumKits(value: unknown): DrumKits {
  return normalizeDrumKits(value);
}

export function selectKitVariation(kit: DrumKit, selected: SequencerVariationId): DrumKit {
  // Copy on write. Each variation retains its own voice edits.
  if (kit.selected === selected) return kit;
  if (kit.variations[selected]) return { ...kit, selected };
  const print = kit.prints?.[kit.selected];
  return { ...kit, selected, variations: { ...kit.variations, [selected]: kit.variations[kit.selected] ?? {} },
    ...(print ? { prints: { ...kit.prints, [selected]: print } } : {}) };
}

// Keep the generator and all untouched destination snapshots. Existing voice-only
// variations share the current Steps lane until independently authored.
export function storeFluxPrint(kit: DrumKit, target: SequencerVariationId, before: DrumVariationLane, printed: DrumVariationLane): DrumKit {
  const authoredLanes = {...kit.authoredLanes};
  for (const id of KIT_VARIATIONS) {
    if (kit.variations[id] && !authoredLanes[id]) authoredLanes[id] = before;
  }
  authoredLanes[kit.selected] = before;
  authoredLanes[target] = printed;
  return {...kit, mode: undefined, selected: target, authoredLanes,
    variations: {...kit.variations, [target]: {}}, prints: {...kit.prints, [target]: undefined}};
}

export function recallDrumVariation(kit: DrumKit, target: SequencerVariationId, before: DrumVariationLane) {
  const next = selectKitVariation(kit, target);
  if (!kit.authoredLanes || target === kit.selected) return {kit: next, lane: undefined};
  const lane = kit.authoredLanes[target] ?? before;
  return {kit: {...next, authoredLanes: {...kit.authoredLanes, [kit.selected]: before, [target]: lane}}, lane};
}

export function setKitStep(kit: DrumKit, step: number, voices: number | null): DrumKit {
  const { variations, selected } = kit;
  const row = { ...variations[selected] };
  if (voices === null) delete row[step];
  else row[step] = voices & 127;
  return { ...kit, variations: { ...variations, [selected]: row } };
}

export function kitAt(kits: DrumKits | undefined, index: number): DrumKit {
  return kits?.[index] ?? EMPTY_KIT;
}

export function updateKit(kits: DrumKits | undefined, index: number, edit: (kit: DrumKit) => DrumKit): DrumKits {
  const next = kits ? kits.slice() : normalizeDrumKits(null).slice();
  next[index] = edit(kitAt(kits, index));
  return next;
}

export function kitStep(kit: DrumKit, step: number, trigger: boolean, targets: number) {
  const edited = kit.variations[kit.selected]?.[step];
  if (edited != null) return edited;
  const print = kit.prints?.[kit.selected];
  if (print) return print.cells[step]?.reduce((mask, hit) => mask | hit.voices, 0) ?? 0;
  return trigger ? targets || 2 : 0;
}

export function editPrintedHit(kit: DrumKit, step: number, role: number, patch: Partial<KitHit>): DrumKit {
  const take = kit.prints?.[kit.selected];
  const hit = take?.cells[step]?.[role];
  if (!hit || !take) return kit;
  const cells = take.cells.slice();
  const next = { ...hit, ...patch };
  // No hidden fill modulation on ordinary Steps.
  if (!next.every) next.fillProbability = next.probability;
  cells[step] = cells[step]!.map((h, i) => i === role ? next : h);
  return { ...kit, prints: { ...kit.prints, [kit.selected]: { ...take, cells } } };
}

const voiceMasks = new WeakMap<VoiceSteps, Uint8Array | undefined>();
/** Eight steps per event. Each 16-bit pair travels exactly in a float.
 * The high bit distinguishes an explicit rest from an inherited step. */
export function kitVoiceBytes(kit?: DrumKit): Uint8Array | undefined {
  const steps = kit?.variations?.[kit.selected];
  if (!steps) return;
  if (voiceMasks.has(steps)) return voiceMasks.get(steps);
  let bytes: Uint8Array | undefined;
  for (const key in steps) {
    const index = Number(key);
    const mask = steps[index];
    if (index >= 0 && index < 64 && Number.isInteger(index) && mask !== undefined) {
      (bytes ??= new Uint8Array(64))[index] = 128 | (mask & 127);
    }
  }
  voiceMasks.set(steps, bytes);
  return bytes;
}

export function commitDrumPrint(kit: DrumKit, selected: SequencerVariationId, take: DrumPrint): DrumKit {
  const authoredLanes = kit.authoredLanes ? {...kit.authoredLanes} : undefined;
  if (authoredLanes) delete authoredLanes[selected];
  return { ...kit, ...(authoredLanes ? {authoredLanes}:{}), mode: undefined, selected, variations: { ...kit.variations, [selected]: {} },
    prints: { ...kit.prints, [selected]: take } };
}

export function kitTriggers(kit: DrumKit, pattern: readonly boolean[]) {
  return kit.prints?.[kit.selected]?.cells.map(cell => cell.length > 0) ?? pattern;
}

/** A mapped controller addresses its kit and role even with another tab open. */
export function applyGrooveAxis(kits: DrumKits, key: GrooveAxisKey, value: number): DrumKits {
  const [, lane, role, axis] = key.split('.');
  const index = Number(lane);
  const kit = kits[index];
  const groove = kit?.groove ?? DEFAULT_GROOVE;
  const row = groove.roles[Number(role)];
  if (!kit || !row || (axis !== 'x' && axis !== 'y') || !Number.isFinite(value) || row[axis] === value) return kits;
  const next = moveStyle(groove, Number(role), axis === 'x' ? value : row.x, axis === 'y' ? value : row.y, false);
  return updateKit(kits, index, current => ({ ...current, groove: next }));
}
