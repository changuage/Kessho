import { paperChordLabel } from '../../cutPaper/PaperChordLabel';
import { SequencerSlider } from '../../sequencer/SequencerSlider';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CHORD_MAX_NOTES,
  chordDegreeLabels,
  chordName,
  chordRootName,
  createFixedChord,
  previewChordNotes,
  followFromFixed,
  shapeChordAt,
  type Chord,
  type ChordExtension,
  type ChordNote,
  type ChordQuality,
} from '../../../audio/harmony/chord';
import { subscribeHarmonyMidiCapture } from '../../midiLearn/midiHarmonyCapture';
import { getLiveChordMidiPlacement, isLiveChordWhiteMidi } from '../live/liveKeyboardGeometry';
import '../live/liveChordKeyboard.css';
import './ChordEditor.css';

export interface ChordEditorProps {
  value: Chord;
  onChange: (next: Chord) => void;
  /** The key's root, as a MIDI note or pitch class. */
  keyRoot: number;
  /** Harmony scale id, as `Chord` and the native resolver use it. */
  scaleId: number;
  /** Adds the chord to the Palette; the button shows only when given. */
  onSave?: (chord: Chord) => void;
  /** Why Save is unavailable (Palette full, chord already saved); disables the button. */
  saveBlockedReason?: string | null;
  /** Cap on Fixed notes: 8 for an authored chord, 32 inside a sequencer cell. */
  maxNotes?: number;
  /** A Notes cell can accept its first pitch before it contains a chord. */
  noteEntry?: 'empty' | 'cell';
  /** Note tab replaces the note rather than toggling a chord voice. */
  singleNote?: boolean;
  disabled?: boolean;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const SHAPES: ReadonlyArray<{ quality: ChordQuality; label: string }> = [
  { quality: 'diatonic', label: 'Diatonic' },
  { quality: 'major', label: 'Major' },
  { quality: 'minor', label: 'Minor' },
  { quality: 'sus4', label: 'Sus4' },
];
const EXTENSIONS: ReadonlyArray<{ extension: ChordExtension; label: string }> = [
  { extension: '6', label: '6' },
  { extension: '7', label: '7' },
  { extension: '9', label: '9' },
  { extension: '11', label: '11' },
  { extension: '13', label: '13' },
  { extension: 'dominant', label: 'Dominant' },
];

const noteLabel = (midi: number) => `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Segmented choice in Kessho's 6px control shape; `pressed` is the sage on-state. */
export const ChordSegment: React.FC<{
  label: string;
  options: ReadonlyArray<{ id: string; label: string; disabled?: boolean; ariaLabel?: string }>;
  value: string | null;
  onChange: (id: string) => void;
  disabled?: boolean;
}> = ({ label, options, value, onChange, disabled }) => (
  <div className="chord-segment" role="group" aria-label={label}>
    {options.map((option) => (
      <button
        key={option.id}
        type="button"
        aria-pressed={value === option.id}
        aria-label={option.ariaLabel}
        title={option.ariaLabel}
        disabled={disabled || option.disabled}
        onClick={() => onChange(option.id)}
      >
        {option.label}
      </button>
    ))}
  </div>
);

const Stepper: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}> = ({ label, value, min, max, onChange, disabled }) => (
  <div className="chord-stepper" role="group" aria-label={label}>
    <span>{label}</span>
    <button type="button" aria-label={`${label} down`} disabled={disabled || value <= min} onClick={() => onChange(value - 1)}>-</button>
    <output aria-label={`${label} value`}>{value}</output>
    <button type="button" aria-label={`${label} up`} disabled={disabled || value >= max} onClick={() => onChange(value + 1)}>+</button>
  </div>
);

/**
 * The one editor for a `Chord`: Follow (degree, shape, extensions, voicing) or
 * Fixed (literal notes on a keyboard). Edits apply immediately; Synth's Notes
 * cells and Global's Voicing drawer both host it.
 */
export const ChordEditor: React.FC<ChordEditorProps> = ({
  value,
  onChange,
  keyRoot,
  scaleId,
  onSave,
  saveBlockedReason = null,
  maxNotes = CHORD_MAX_NOTES,
  noteEntry,
  singleNote = false,
  disabled = false,
}) => {
  const fixed = value.behavior === 'fixed';
  const keyPc = ((Math.round(keyRoot) % 12) + 12) % 12;
  const degreeLabels = useMemo(() => chordDegreeLabels(scaleId), [scaleId]);
  const name = useMemo(() => (value.behavior === 'follow'
    ? `${chordName(value, keyPc, scaleId)} (${chordRootName(value, keyPc, scaleId)})`
    : noteEntry ? paperChordLabel(value,keyPc,scaleId) : chordName(value, keyPc, scaleId)), [keyPc, scaleId, value,noteEntry]);
  const shown = useMemo(
    () => fixed ? value.notes.map((note) => note.midi) : value.notes.length > 0 ? value.notes.map((note) => note.midi) : previewChordNotes(value, keyPc, scaleId),
    [fixed, keyPc, scaleId, value],
  );
  const hasNotes = shown.length > 0;
  const lowest = hasNotes ? Math.min(...shown) : 60;
  const noteOctave = clamp(Math.floor(lowest / 12) - 1, -1, 9);
  const [octave, setOctave] = useState(noteOctave);
  // A chord placed from Brain or the Palette may live entirely outside
  // the previous cell's octave. Keep deliberate octave browsing local.
  React.useLayoutEffect(() => {
    if (noteEntry !== 'empty' && hasNotes) setOctave(noteOctave);
  }, [noteEntry, noteOctave, hasNotes]);
  const sectionRef = useRef<HTMLElement | null>(null);
  const [hasFocus, setHasFocus] = useState(false);
  // A wide editor shows two octaves; a phone keeps one with 44px keys and octave buttons.
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const node = sectionRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => setWide((entry?.contentRect.width ?? 0) >= 560));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const range = useMemo(() => {
    const octaves = wide ? 2 : 1;
    // Keep C at the left edge. The final MIDI octave ends early at G9.
    const lowMidi = (octave + 1) * 12;
    const highMidi = Math.min(127, lowMidi + octaves * 12 - 1);
    const midis = Array.from({ length: highMidi - lowMidi + 1 }, (_, index) => lowMidi + index);
    return {
      lowMidi,
      highMidi,
      midis,
      whiteKeyCount: midis.filter(isLiveChordWhiteMidi).length,
    };
  }, [octave, wide]);

  // A Follow voicing is a preview, not a set of literal keys the musician
  // has pressed. The first key in a Notes cell starts a fresh Fixed chord.
  const entered = noteEntry && !fixed ? [] : shown;
  const latest = useRef({ value, onChange, shown: entered, maxNotes });
  latest.current = { value, onChange, shown: entered, maxNotes };

  const pinNotes = useCallback((midis: readonly number[]) => {
    const current = latest.current;
    const sorted = [...new Set(midis.map((midi) => clamp(Math.round(midi), 0, 127)))].sort((a, b) => a - b).slice(0, current.maxNotes);
    const existing = new Map(current.value.notes.map((note) => [note.midi, note]));
    const notes: ChordNote[] = sorted.map((midi) => existing.get(midi) ?? { midi });
    current.onChange({ ...createFixedChord(notes), voicing: current.value.voicing, degree: current.value.degree, quality: current.value.quality, extensions: current.value.extensions });
  }, []);

  // The same shape can be tapped before a root or held while playing it.
  // A held gesture commits once, so releasing the modifier never edits twice.
  const [armed, setArmed] = useState<ChordQuality | null>(null);
  const held = useRef<{ pointer: number; quality: ChordQuality; played: boolean } | null>(null);
  const shapeRoot = useCallback((midi: number) => {
    const quality = held.current?.quality ?? armed;
    if (!quality) return false;
    if (held.current) held.current.played = true;
    setArmed(null);
    latest.current.onChange(shapeChordAt(midi, quality, keyPc, scaleId));
    return true;
  }, [armed, keyPc, scaleId]);

  const toggleNote = useCallback((midi: number) => {
    if (singleNote) { pinNotes([midi]); return; }
    if (shapeRoot(midi)) return;
    const midis = latest.current.shown;
    pinNotes(midis.includes(midi) ? midis.filter((note) => note !== midi) : [...midis, midi]);
  }, [pinNotes, shapeRoot, singleNote]);

  // Held MIDI notes join the chord while the editor has focus.
  useEffect(() => {
    if (!hasFocus || disabled) return undefined;
    return subscribeHarmonyMidiCapture((event) => {
      if (event.kind !== 'noteOn') return;
      if (singleNote) { pinNotes([event.midi]); return; }
      if (shapeRoot(event.midi)) return;
      const midis = latest.current.shown;
      if (!midis.includes(event.midi)) pinNotes([...midis, event.midi]);
    });
  }, [disabled, hasFocus, pinNotes, shapeRoot, singleNote]);

  const setBehavior = (id: string) => {
    if (id === 'fixed' && !fixed) {
      const pinned = value.notes.length > 0 ? value.notes : previewChordNotes(value, keyPc, scaleId).map((midi) => ({ midi }));
      onChange({ ...value, behavior: 'fixed', notes: pinned.slice(0, maxNotes) });
    } else if (id === 'follow' && fixed) {
      onChange(followFromFixed(value, keyPc, scaleId));
    }
  };
  // Follow edits clear the native display cache so the preview always matches.
  const editFollow = (patch: Partial<Chord>) => onChange({ ...value, ...patch, notes: [] });
  const editVoicing = (patch: Partial<Chord['voicing']>) => editFollow({ voicing: { ...value.voicing, ...patch } });
  const toggleExtension = (extension: ChordExtension) => editFollow({
    extensions: value.extensions.includes(extension)
      ? value.extensions.filter((entry) => entry !== extension)
      : [...value.extensions, extension],
  });
  const chooseShape = (quality: ChordQuality) => {
    if (!fixed) editFollow({ quality });
    else if (shown.length) {
      const chord = shown.length === 1 ? shapeChordAt(shown[0]!, quality, keyPc, scaleId)
        : { ...followFromFixed(value, keyPc, scaleId), quality };
      onChange(chord);
    } else setArmed(armed === quality ? null : quality);
  };
  const degreeIndex = ((value.degree % degreeLabels.length) + degreeLabels.length) % degreeLabels.length;
  const shownSet = new Set(shown);
  const outside = shown.filter((midi) => midi < range.lowMidi || midi > range.highMidi).length;

  return (
    <section
      ref={sectionRef}
      className="chord-editor"
      aria-label="Chord editor"
      onFocus={() => setHasFocus(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHasFocus(false); }}
    >
      {noteEntry !== 'empty' && <header className="chord-editor-head">
        <strong className="chord-editor-name" aria-live="polite">{name}</strong>
        <ChordSegment
          label="Chord behaviour"
          value={value.behavior}
          disabled={disabled}
          onChange={setBehavior}
          options={[{ id: 'follow', label: 'Follow' }, { id: 'fixed', label: 'Fixed' }]}
        />
        {onSave ? <button type="button" className="chord-editor-action" disabled={disabled || Boolean(saveBlockedReason)} title={saveBlockedReason ?? undefined} aria-description={saveBlockedReason ?? undefined} onClick={() => onSave(value)}>Save</button> : null}
      </header>}

      {!singleNote && <div className="chord-segment chord-shapes" role="group" aria-label="Shape">
        {SHAPES.map(({ quality, label }) => (
          <button key={quality} type="button" disabled={disabled}
            aria-pressed={armed ? armed === quality : !fixed && value.quality === quality}
            title="Tap to choose a shape, or hold and play a root"
            onPointerDown={event => {
              if (event.button !== 0 || held.current) return;
              held.current = { pointer: event.pointerId, quality, played: false };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerUp={event => {
              const press = held.current;
              if (press?.pointer !== event.pointerId) return;
              const element = document.elementFromPoint(event.clientX, event.clientY);
              const target = element?.closest<HTMLElement>('[data-chord-midi]');
              if (target && sectionRef.current?.contains(target)) shapeRoot(Number(target.dataset.chordMidi));
              held.current = null;
              if (press.played || !event.currentTarget.contains(element)) return;
              chooseShape(quality);
            }}
            onContextMenu={event => event.preventDefault()}
            onLostPointerCapture={event => {
              if (held.current?.pointer === event.pointerId) held.current = null;
            }}
            onClick={event => { if (!event.detail) chooseShape(quality); }}
          >{label}</button>
        ))}
      </div>}

      {fixed || singleNote ? null : (
        <>
          <div className="chord-editor-row" role="group" aria-label="Degree">
            {degreeLabels.map((label, index) => (
              <button key={label} type="button" aria-pressed={degreeIndex === index} disabled={disabled} onClick={() => editFollow({ degree: index })}>{label}</button>
            ))}
          </div>
          <details className="chord-editor-more">
            <summary>Extensions and voicing</summary>
            <div className="chord-editor-row" role="group" aria-label="Extensions">
              {EXTENSIONS.map((entry) => (
                <button key={entry.extension} type="button" aria-pressed={value.extensions.includes(entry.extension)} disabled={disabled} onClick={() => toggleExtension(entry.extension)}>{entry.label}</button>
              ))}
            </div>
            <div className="chord-editor-voicing">
              <Stepper label="Inversion" value={value.voicing.inversion} min={0} max={7} disabled={disabled} onChange={(inversion) => editVoicing({ inversion })} />
              <Stepper label="Register" value={value.voicing.register} min={-3} max={3} disabled={disabled} onChange={(register) => editVoicing({ register })} />
              <SequencerSlider className="chord-editor-spread" label="Spread"
                min={0} max={1} step={0.05} value={value.voicing.spread} disabled={disabled}
                format={spread => Math.round(spread * 100) + '%'}
                onChange={spread => editVoicing({ spread })} />
              <ChordSegment
                label="Bass"
                value={value.voicing.bass === 'root' ? 'root' : value.voicing.bass === 'inversion' ? 'inversion' : null}
                disabled={disabled}
                onChange={(id) => editVoicing({ bass: id === 'root' ? 'root' : 'inversion' })}
                options={[{ id: 'inversion', label: 'Inversion' }, { id: 'root', label: 'Root' }]}
              />
            </div>
          </details>
        </>
      )}

      <div className="chord-editor-keyboard">
        <div className="chord-editor-keys harmony-live-keyboard-keys" role="group" aria-label="Chord keyboard">
          {range.midis.map((midi) => {
            const black = !isLiveChordWhiteMidi(midi);
            const placement = getLiveChordMidiPlacement(midi, range);
            const on = shownSet.has(midi);
            return (
              <div
                key={midi}
                className={`harmony-live-key-slot ${black ? 'harmony-live-black-keys' : 'harmony-live-white-keys'}`}
                style={{ '--live-key-left': `${placement.left}%`, '--live-key-width': `${placement.width}%` } as React.CSSProperties}
              >
                <button
                  type="button"
                  className={`harmony-live-key ${black ? 'black' : 'white'}${on ? ' retained' : ''}`}
                  data-chord-midi={midi}
                  aria-label={noteLabel(midi)}
                  aria-pressed={on}
                  disabled={disabled}
                  onPointerDown={event => {
                    // A touch chord has multiple pointers but only one click.
                    if (event.button === 0) toggleNote(midi);
                  }}
                  onClick={event => { if (!event.detail) toggleNote(midi); }}
                >
                  <strong>{NOTE_NAMES[((midi % 12) + 12) % 12]}</strong>
                  <small>{Math.floor(midi / 12) - 1}</small>
                </button>
              </div>
            );
          })}
        </div>
        <div className="chord-editor-octaves" role="group" aria-label="Keyboard octave">
          <button type="button" aria-label="Octave down" disabled={octave <= -1} onClick={() => setOctave(octave - 1)}>-</button>
          <output aria-label="Keyboard range">{noteLabel(range.lowMidi)}</output>
          <button type="button" aria-label="Octave up" disabled={octave >= 9} onClick={() => setOctave(octave + 1)}>+</button>
          {outside > 0 ? <span className="chord-editor-outside">{outside} more outside this octave</span> : null}
          {fixed && shown.length > 0 ? (
            <button type="button" className="chord-editor-action" disabled={disabled} onClick={() => pinNotes([])}>Clear</button>
          ) : null}
        </div>
      </div>
    </section>
  );
};

export default ChordEditor;
