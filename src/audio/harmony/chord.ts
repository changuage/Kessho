/** The one authored chord value. Follow chords store intent resolved by the
 * native resolver; Fixed chords store exact notes. Nothing else defines a
 * chord shape. */
import type { CoreProductChordIntent, CoreProductChordNote } from '../coreProductSnapshotTypes';
import { DEFAULT_HARMONY_SCALE_INTERVALS, HARMONY_SCALE_INTERVALS } from './harmonyScaleIntervals';

export type ChordQuality = 'diatonic' | 'major' | 'minor' | 'diminished' | 'augmented' | 'sus2' | 'sus4';
export type ChordExtension = '6' | '7' | '9' | '11' | '13' | 'dominant';
export interface ChordNote {
  midi: number;
  velocity?: number;
  offset?: number;
  gate?: number;
  destination?: number;
}
export interface Chord {
  behavior: 'follow' | 'fixed';
  degree: number;
  quality: ChordQuality;
  extensions: ChordExtension[];
  voicing: { inversion: number; spread: number; register: number; bass: 'inversion' | 'root' | number };
  notes: ChordNote[];
}

export const CHORD_MAX_NOTES = 8;
/** A sequencer cell keeps dense printed attacks as offset notes. */
export const CHORD_MAX_NOTES_PER_CELL = 32;
const CHORD_QUALITIES: readonly ChordQuality[] = ['diatonic', 'major', 'minor', 'diminished', 'augmented', 'sus2', 'sus4'];
/** Canonical order; the index is the native extension bit. */
const CHORD_EXTENSIONS: readonly ChordExtension[] = ['6', '7', '9', '11', '13', 'dominant'];

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const num = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null;
const pc = (value: number) => ((Math.round(value) % 12) + 12) % 12;

/** Validate one note. `range` bounds `midi`: 0..127 for sounding notes, or a
 * semitone interval range (such as -48..48) for Harmony-cell intervals. */
export function normalizeChordNote(value: unknown, range: readonly [number, number] = [0, 127]): ChordNote | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const midi = num(record.midi);
  if (midi === null || midi < range[0] || midi > range[1]) return null;
  const note: ChordNote = { midi };
  const velocity = num(record.velocity);
  if (velocity !== null) note.velocity = clamp(velocity, 0, 1);
  const offset = num(record.offset);
  if (offset !== null && offset >= 0) note.offset = offset;
  const gate = num(record.gate);
  if (gate !== null && gate >= 0) note.gate = gate;
  const destination = num(record.destination);
  if (destination !== null && destination >= 0) note.destination = Math.round(destination);
  return note;
}

/** Validate and clamp an untrusted value; returns null when it is not a chord.
 * `maxNotes` is 8 for authored chords; a sequencer cell holds up to 32. */
export function normalizeChord(value: unknown, options: { maxNotes?: number } = {}): Chord | null {
  const maxNotes = clamp(Math.round(options.maxNotes ?? CHORD_MAX_NOTES), 0, CHORD_MAX_NOTES_PER_CELL);
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const voicing = record.voicing && typeof record.voicing === 'object' ? record.voicing as Record<string, unknown> : {};
  const bass = voicing.bass === 'root' ? 'root' : num(voicing.bass) !== null ? clamp(Math.round(num(voicing.bass)!), 0, 11) : 'inversion';
  const requested = Array.isArray(record.extensions) ? record.extensions : [];
  return {
    behavior: record.behavior === 'fixed' ? 'fixed' : 'follow',
    degree: clamp(Math.round(num(record.degree) ?? 0), -64, 64),
    quality: CHORD_QUALITIES.includes(record.quality as ChordQuality) ? record.quality as ChordQuality : 'diatonic',
    extensions: CHORD_EXTENSIONS.filter((extension) => requested.includes(extension)),
    voicing: {
      inversion: clamp(Math.round(num(voicing.inversion) ?? 0), 0, 7),
      spread: clamp(num(voicing.spread) ?? 0, 0, 1),
      register: clamp(Math.round(num(voicing.register) ?? 0), -3, 3),
      bass,
    },
    notes: (Array.isArray(record.notes) ? record.notes : []).map((note) => normalizeChordNote(note)).filter((n): n is ChordNote => n !== null).slice(0, maxNotes),
  };
}

/** Native KesshoProductChordIntent fields for a chord. */
export function chordIntentFields(chord: Chord): CoreProductChordIntent {
  const { bass } = chord.voicing;
  return {
    behavior: chord.behavior === 'fixed' ? 1 : 0,
    degree: chord.degree,
    quality: CHORD_QUALITIES.indexOf(chord.quality),
    extensions: chord.extensions.reduce((mask, extension) => mask | (1 << CHORD_EXTENSIONS.indexOf(extension)), 0),
    inversion: chord.voicing.inversion,
    spread: chord.voicing.spread,
    registerOctave: chord.voicing.register,
    bassMode: bass === 'inversion' ? 0 : bass === 'root' ? 1 : 2,
    bassPitchClass: typeof bass === 'number' ? bass : 0,
  };
}

/** Native KesshoProductChordNote entries for a note list. */
export function noteListFields(notes: readonly ChordNote[], maxNotes = CHORD_MAX_NOTES): CoreProductChordNote[] {
  return notes.slice(0, maxNotes).map((note) => ({
    midi: note.midi,
    velocity: note.velocity ?? 1,
    gateBeats: note.gate ?? 0,
    offsetBeats: note.offset ?? 0,
    destinationSourceId: note.destination ?? 0,
  }));
}

/** Native KesshoProductChordNote entries. Follow chords send none: native
 * resolves them and `notes` is only a display cache. */
export function chordNoteFields(chord: Chord, maxNotes = CHORD_MAX_NOTES): CoreProductChordNote[] {
  return chord.behavior === 'fixed' ? noteListFields(chord.notes, maxNotes) : [];
}

// Sharps, matching the keyboard's key labels.
const PITCH_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'] as const;
const scaleOf = (scale: number) => HARMONY_SCALE_INTERVALS[Math.round(scale)] ?? DEFAULT_HARMONY_SCALE_INTERVALS;

/** Semitones above the key root of the scale step at (possibly out of range) `degree`. */
function degreeOffset(degree: number, scale: number): number {
  const intervals = scaleOf(scale);
  const octave = Math.floor(degree / intervals.length);
  return intervals[degree - octave * intervals.length]! + 12 * octave;
}

/** Pitch classes above the root for a chord's tones; mirrors the native tone table. */
function chordOffsets(degree: number, quality: ChordQuality, extensions: readonly ChordExtension[], scale: number): number[] {
  const has = (e: ChordExtension) => extensions.includes(e);
  const seventh = has('7');
  const tones: number[] = [];
  if (quality === 'diatonic') {
    const at = (steps: number) => degreeOffset(degree + steps, scale) - degreeOffset(degree, scale);
    tones.push(0, at(2), at(4));
    if (has('6')) tones.push(at(5));
    if (seventh) tones.push(has('dominant') ? 10 : at(6));
    if (has('9')) tones.push(at(8));
    if (has('11')) tones.push(at(10));
    if (has('13')) tones.push(at(12));
  } else {
    const triad = { major: [0, 4, 7], minor: [0, 3, 7], diminished: [0, 3, 6], augmented: [0, 4, 8], sus2: [0, 2, 7], sus4: [0, 5, 7] }[quality];
    tones.push(...triad);
    if (has('6')) tones.push(9);
    if (seventh) tones.push(has('dominant') ? 10 : quality === 'minor' ? 10 : quality === 'diminished' ? 9 : 11);
    if (has('9')) tones.push(14);
    if (has('11')) tones.push(17);
    if (has('13')) tones.push(21);
  }
  return [...new Set(tones.map(pc))].sort((a, b) => a - b);
}

/** Pitch-class name of a Follow chord's root in the given key (sharps). */
export function chordRootName(chord: Chord, keyRoot: number, scale: number): string {
  return PITCH_NAMES[pc(keyRoot + degreeOffset(chord.degree, scale))] ?? 'C';
}

/** Sounding name for the dial and live pads. Derive quality from the actual intervals. */
export function soundingChordName(chord: Chord, key: number, scale: number): string {
  if (chord.behavior === 'fixed') {
    const notes = chord.notes.map(note => note.midi);
    if (!notes.length) return '—';
    const match = recognizeChord(notes, key, scale);
    if (match) return soundingChordName({ ...chord, ...match, behavior: 'follow' }, key, scale);
    return PITCH_NAMES[pc(notes[0]!)] + (notes.length > 1 ? ' +' + (notes.length - 1) : '');
  }
  const tones = chordOffsets(chord.degree, chord.quality, chord.extensions, scale);
  const minor = tones.includes(3);
  const quality = minor ? (tones.includes(6) ? '°' : 'm') :
    tones.includes(4) ? (tones.includes(8) ? '+' : '') : tones.includes(5) ? 'sus4' : tones.includes(2) ? 'sus2' : '';
  const extension = ['13', '11', '9', '7', '6'].find(e => chord.extensions.includes(e as ChordExtension)) ?? '';
  return chordRootName(chord, key, scale) + quality + (extension && tones.includes(11) ? 'maj' : '') + extension;
}

/** Roman numeral plus quality for Follow, pitch names for Fixed. */
export function chordName(chord: Chord, keyRoot: number, scale: number): string {
  if (chord.behavior === 'fixed') {
    return chord.notes.map((note) => `${PITCH_NAMES[pc(note.midi)]}${Math.floor(Math.round(note.midi) / 12) - 1}`).join(' ') || 'Empty';
  }
  const intervals = scaleOf(scale);
  const octave = Math.floor(chord.degree / intervals.length);
  const index = chord.degree - octave * intervals.length;
  const offsets = chordOffsets(chord.degree, chord.quality, [], scale);
  const lower = chord.quality === 'minor' || chord.quality === 'diminished' || (chord.quality === 'diatonic' && offsets.includes(3));
  const numeral = ROMAN[index % ROMAN.length] ?? String(index + 1);
  let name = lower ? numeral.toLowerCase() : numeral;
  const diminished = chord.quality === 'diminished' || (chord.quality === 'diatonic' && offsets.includes(6) && offsets.includes(3));
  if (diminished) name += '°';
  if (chord.quality === 'augmented') name += '+';
  if (chord.quality === 'sus2' || chord.quality === 'sus4') name += chord.quality;
  const has = (e: ChordExtension) => chord.extensions.includes(e);
  if (has('6')) name += '6';
  const top = (['13', '11', '9'] as const).find(has);
  if (top) name += top;
  else if (has('7')) name += has('dominant') || lower || diminished ? '7' : 'maj7';
  const { bass } = chord.voicing;
  if (bass === 'root') name += `/${PITCH_NAMES[pc(keyRoot + degreeOffset(chord.degree, scale))]}`;
  else if (typeof bass === 'number') name += `/${PITCH_NAMES[pc(bass)]}`;
  return name;
}

const RECOGNIZED_EXTENSIONS: readonly ChordExtension[][] = [[], ['7'], ['7', 'dominant'], ['6']];

type Recognition = Pick<Chord, 'degree' | 'quality' | 'extensions'>;
type Candidate = Recognition & { root: number; score: number };
// The same pitch-class sets recur in every cell, key and octave. Build the
// candidates once per shared scale table and apply the bass preference on lookup.
const recognitionTables = new WeakMap<readonly number[], Map<number, Candidate[]>>();

function recognitionTable(scale: number) {
  const intervals = scaleOf(scale);
  const existing = recognitionTables.get(intervals);
  if (existing) return existing;
  const table = new Map<number, Candidate[]>();
  intervals.forEach((root, degree) => {
    for (const extensions of RECOGNIZED_EXTENSIONS) {
      CHORD_QUALITIES.forEach((quality, index) => {
        let mask = 0;
        for (const offset of chordOffsets(degree, quality, extensions, scale)) mask |= 1 << pc(root + offset);
        const candidates = table.get(mask) ?? [];
        candidates.push({ root: pc(root), degree, quality, extensions, score: -index - extensions.length * 10 });
        table.set(mask, candidates);
      });
    }
  });
  recognitionTables.set(intervals, table);
  return table;
}

/** Exact pitch set, preferring the bass as root, then diatonic and fewer extensions. */
export function recognizeChord(notes: readonly number[], keyRoot: number, scale: number): Recognition | null {
  if (!notes.length) return null;
  let mask = 0;
  let bass = Infinity;
  for (const note of notes) {
    mask |= 1 << pc(pc(note) - pc(keyRoot));
    bass = Math.min(bass, note);
  }
  const matches = recognitionTable(scale).get(mask);
  if (!matches) return null;
  const root = pc(pc(bass) - pc(keyRoot));
  let best: Candidate | undefined;
  let bestScore = -Infinity;
  for (const candidate of matches) {
    const score = candidate.score + (candidate.root === root ? 100 : 0);
    if (score > bestScore) { best = candidate; bestScore = score; }
  }
  return best ? { degree: best.degree, quality: best.quality, extensions: [...best.extensions] } : null;
}

/** An explicit shape gesture chooses the closest scale degree in the played register. */
export function shapeChordAt(midi: number, quality: ChordQuality, keyRoot: number, scale: number): Chord {
  let nearest = 0;
  let distance = Infinity;
  scaleOf(scale).forEach((offset, index) => {
    const delta = pc(midi - keyRoot - offset);
    const steps = Math.min(delta, 12 - delta);
    if (steps < distance) { nearest = index; distance = steps; }
  });
  const result = createFollowChord(nearest, quality);
  const root = 48 + pc(keyRoot + degreeOffset(nearest, scale));
  result.voicing.register = clamp(Math.round((midi - root) / 12), -3, 3);
  return result;
}

/** Restore the authored intent when the notes still match the pinned voicing. */
export function followFromFixed(value: Chord, keyRoot: number, scale: number): Chord {
  const follow: Chord = { ...value, behavior: 'follow', notes: [] };
  const notes = value.notes.map(note => note.midi);
  if (!notes.length) return follow;
  const pinned = previewChordNotes(follow, keyRoot, scale);
  if (pinned.length === notes.length && pinned.every((midi, i) => midi === notes[i])) return follow;
  const recognized = recognizeChord(notes, keyRoot, scale);
  return recognized ? { ...follow, ...recognized } : shapeChordAt(Math.min(...notes), 'diatonic', keyRoot, scale);
}

/** Degree labels for a key's scale steps, as the editor's picker shows them. */
export function chordDegreeLabels(scale: number): string[] {
  return scaleOf(scale).map((_, index) => ROMAN[index] ?? String(index + 1));
}

/**
 * Display-only voicing of a chord in a key: for a Follow chord the picker shows
 * what its degree, quality and extensions spell, and Follow to Fixed pins it.
 * It is never sent to native, which resolves Follow chords itself, so it may
 * differ in register or spread from what plays. A Fixed chord returns its notes.
 */
export function previewChordNotes(chord: Chord, keyRoot: number, scale: number): number[] {
  if (chord.behavior === 'fixed') return chord.notes.map((note) => note.midi);
  const rootPc = pc(keyRoot + degreeOffset(chord.degree, scale));
  const rootMidi = 48 + rootPc;
  let tones = chordOffsets(chord.degree, chord.quality, chord.extensions, scale).map((offset) => rootMidi + offset);
  for (let turn = 0; turn < Math.min(chord.voicing.inversion, tones.length - 1); turn += 1) {
    tones = [...tones.slice(1), tones[0]! + 12];
  }
  if (chord.voicing.bass === 'root') tones.unshift(rootMidi - 12);
  else if (typeof chord.voicing.bass === 'number') tones.unshift(48 + chord.voicing.bass - 12);
  return [...new Set(tones.map((midi) => clamp(midi + 12 * chord.voicing.register, 0, 127)))].sort((a, b) => a - b);
}

/** A Follow chord on a scale degree. */
export function createFollowChord(degree: number, quality: ChordQuality = 'diatonic'): Chord {
  return {
    behavior: 'follow', degree, quality, extensions: [],
    voicing: { inversion: 0, spread: 0, register: 0, bass: 'inversion' }, notes: [],
  };
}

/** A Fixed chord: exact absolute notes, no harmony intent. */
export function createFixedChord(notes: ChordNote[]): Chord {
  return { ...createFollowChord(0), behavior: 'fixed', notes };
}
