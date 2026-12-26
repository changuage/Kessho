import type { CoreProductEvent } from '../../coreProductEvents';
import type { CoreProductSnapshot } from '../../coreProductSnapshot';
import { KESSHO_PRODUCT_EVENT_IDS } from '../../generated/kesshoProductEvents';
import { CHORD_MAX_NOTES } from '../../harmony/chord';

type Harmony = CoreProductSnapshot['harmony'];
type Progression = readonly CoreProductEvent[];
export type SceneProgressions = readonly [Progression, Progression];

const eventKind = KESSHO_PRODUCT_EVENT_IDS.SetSceneProgression;
const integer = (n: number | undefined, min: number, max: number): n is number =>
  n !== undefined && Number.isInteger(n) && n >= min && n <= max;

// The header is followed by each event and its Fixed voices in order.
// Keep notes and voicing floats lossless. Integer metadata uses byte fields
// in the two uint32 words, decoded by ProductSceneProgression.h.
function encode(h: Harmony): Progression | null {
  const count = h.canonicalProgressionEnabled ? h.canonicalProgressionEventCount : 0;
  const current = count ? h.canonicalProgressionCurrentEvent : 0;
  const bars = h.canonicalProgressionBarsPerPhrase ?? 4;
  if (!integer(count, h.canonicalProgressionEnabled ? 1 : 0, 64) ||
      !integer(current, 0, Math.max(0, count - 1)) || !integer(bars, 1, 16)) return null;
  const records: CoreProductEvent[] = [{
    eventKind, index: 0, value: Number(!!count), value2: count, value3: current, value4: bars,
  }];
  for (let i = 0; i < count; ++i) {
    const source = h.canonicalProgressionSource?.[i];
    const c = h.canonicalProgressionChord?.[i];
    const notes = h.canonicalProgressionNoteCount?.[i];
    const unit = h.canonicalProgressionDurationUnit?.[i];
    const duration = h.canonicalProgressionDurationValue?.[i];
    if (!integer(source, 0, 1) || !c || !integer(c.behavior, 0, 1) ||
        !integer(c.quality, 0, 6) || !integer(c.extensions, 0, 63) ||
        !integer(c.inversion, 0, 7) || !integer(c.registerOctave, -3, 3) ||
        !integer(c.degree, -64, 64) || !(c.spread >= 0 && c.spread <= 1) ||
        !integer(c.bassMode, 0, 2) || !integer(c.bassPitchClass, 0, 11) ||
        !integer(notes, 0, source && c.behavior ? CHORD_MAX_NOTES : 0) ||
        !integer(unit, 0, 1) || !duration || ![1, 2, 4, 8].includes(duration)) return null;

    const kind = source ? 1 + c.behavior : 0;
    const bass = c.bassMode | (c.bassPitchClass << 2);
    records.push({
      eventKind, index: 1, flags: i | (notes << 8) | (duration << 16) | (unit << 24),
      paramId: (kind | (c.quality << 8) | (c.extensions << 16) | (bass << 24)) >>> 0,
      value: c.degree, value2: c.inversion, value3: c.registerOctave, value4: c.spread,
    });
    for (let j = 0; j < notes; ++j) {
      const offset = i * CHORD_MAX_NOTES + j;
      const n = h.canonicalProgressionNotes?.[offset];
      if (!n || !(n.midi >= 0 && n.midi <= 127) || !(n.velocity >= 0 && n.velocity <= 1) ||
          !(n.gateBeats >= 0 && Number.isFinite(n.gateBeats)) ||
          !(n.offsetBeats >= 0 && Number.isFinite(n.offsetBeats)) ||
          !integer(n.destinationSourceId, 0, 0xffffffff)) return null;
      records.push({
        eventKind, index: 2, flags: offset, paramId: n.destinationSourceId,
        value: n.midi, value2: n.velocity, value3: n.gateBeats, value4: n.offsetBeats,
      });
    }
  }
  return records;
}

export function compileSceneProgressions(a: Harmony, b: Harmony): SceneProgressions | null | undefined {
  if (!a.canonicalProgressionEnabled && !b.canonicalProgressionEnabled) return undefined;
  const first = encode(a);
  const second = encode(b);
  return first && second ? [first, second] : null;
}

export function appendSceneProgression(events: CoreProductEvent[], records: Progression, targetId: number) {
  for (const record of records) events.push({ ...record, targetId });
}
