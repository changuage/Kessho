import { PaperMark, PAPER_PITCH_COLORS } from '../global/PaperMark';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useFrameNotes } from './useFrameChordName';
import { chordName, soundingChordName, previewChordNotes, type Chord } from '../../audio/harmony/chord';
import { chordPaletteSaveBlock } from '../../audio/harmony/chordPalette';
import { rankHarmonyDestinations } from '../../audio/harmony/chordSuggestionEngine';
import type { HarmonyProjection } from '../../audio/harmony/harmonyProjection';
import { useKeyboardScope } from '../keyboard/useKeyboardScope';
import { usePerformanceSession } from '../performanceSession';
import { harmonyPerformanceBankIndex, harmonyPerformanceBankTrigger } from './harmonyPerformanceBank';

interface BrainPadsProps {
  projection: HarmonyProjection;
  palette: readonly Chord[];
  selected: number;
  play: (chord: Chord, latched: boolean) => void;
  release: () => void;
  place: (chord: Chord) => void;
  save: (chord: Chord) => void;
}

export function BrainPads({ projection, palette, selected, play, release, place, save }: BrainPadsProps) {
  const { underlyingFrame: frame, liveLayer, liveAvailable, authoringAvailable, tension } = projection;
  const [expanded, setExpanded] = useState(false);
  const guidance = useId();
  const position = projection.position.eventIndex;
  const phrasePosition = position <= 0 ? 'opening' : position === projection.progression.length - 1 ? 'ending' : 'middle';
  // Telemetry refreshes array identities on every display tick. Only rank on musical changes.
  const current = useFrameNotes(frame);
  const next = frame.nextNotePool.join(',');
  const frozen = useRef<Chord[] | null>(null);
  const engaged = !!liveLayer;
  const bank = useMemo(() => {
    if (engaged && frozen.current) return frozen.current;
    const previousChord = current;
    const ranked = rankHarmonyDestinations({
      rootMidi: frame.rootMidi, scaleId: frame.scaleId, tension, phrasePosition,
      previousChord, recentChords: [previousChord], nextChord: next ? next.split(',').map(Number) : [],
    });
    // Put the current degree in All moves, outside the suggested alternatives.
    const now = ranked.find(chord => chord.degree === frame.degree);
    return now ? [...ranked.filter(chord => chord !== now), now] : ranked;
  }, [engaged, current, next, frame.rootMidi, frame.scaleId, frame.degree, tension, phrasePosition]);
  // Root and Palette gestures can also engage the bank. Preserve the last
  // offered list, even if a press and a new engine frame arrive together.
  useEffect(() => { if (!engaged) frozen.current = bank; }, [bank, engaged]);
  const ordered = useMemo(() => [...bank].sort((a, b) => a.degree - b.degree), [bank]);
  const active = liveLayer?.destination;
  const session = usePerformanceSession();
  const target = session?.synth.target;
  const selectedDegree = active?.behavior === 'follow' ? active.degree : -1;
  const visible = expanded ? ordered : bank.slice(0, 3);
  if (!expanded && selectedDegree >= 0 && !visible.some(chord => chord.degree === selectedDegree)) {
    const played = ordered.find(chord => chord.degree === selectedDegree);
    if (played) visible[2] = played;
  }
  const held = useRef<{ id: string; momentary: boolean; timer?: ReturnType<typeof setTimeout> } | null>(null);
  const finish = (id?: string, cancelled = false) => {
    const press = held.current;
    if (!press || (id && press.id !== id)) return;
    clearTimeout(press.timer);
    held.current = null;
    if (press.momentary || cancelled) release();
  };
  const begin = (id: string, chord: Chord, momentary: boolean) => {
    if (!liveAvailable) return;
    clearTimeout(held.current?.timer);
    if (!momentary && chord.degree === selectedDegree) {
      held.current = null;
      release();
      return;
    }
    frozen.current = bank;
    const press: NonNullable<typeof held.current> = { id, momentary };
    held.current = press;
    play(chord, !momentary);
    if (!momentary) press.timer = setTimeout(() => {
      if (held.current !== press) return;
      press.momentary = true;
      play(chord, false);
    }, 380);
  };
  const cleanup = useRef(finish);
  cleanup.current = finish;
  useEffect(() => () => cleanup.current(), []);
  useEffect(() => {
    if (!engaged) {
      clearTimeout(held.current?.timer);
      held.current = null;
    }
  }, [engaged]);
  useKeyboardScope({
    enabled: liveAvailable, priority: 8,
    onKeyDown: event => {
      if (event.ctrlKey || event.metaKey || event.altKey ||
          (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable=true]'))) return;
      const focusedPad = (event.key === ' ' || event.key === 'Enter') &&
        event.target instanceof HTMLButtonElement && event.target.dataset.brainDegree;
      const degree = focusedPad ? Number(focusedPad) : harmonyPerformanceBankIndex(event.code, event.key);
      const chord = ordered.find(candidate => candidate.degree === degree);
      if (!chord) return;
      event.preventDefault();
      if (!event.repeat) begin(event.code, chord, event.shiftKey);
    },
    onKeyUp: event => finish(event.code),
    onBlur: () => finish(),
  });
  const key = projection.activeFrame.rootMidi;
  const currentDegree = active ? selectedDegree : frame.degree;
  const scale = projection.engine.scaleId;
  const reason = active ? chordPaletteSaveBlock(palette, active) : null;
  const cards = useMemo(() => {
    const pitchClasses = new Set(current.map(note => Math.round(note) % 12));
    return ordered.map(chord => ({
      name: soundingChordName(chord, key, scale),
      pitch: ((previewChordNotes(chord, key, scale)[0]??key)%12+12)%12,
      numeral: chordName(chord, key, scale),
      shortcut: harmonyPerformanceBankTrigger(chord.degree),
      stay: previewChordNotes(chord, frame.rootMidi, scale).filter(note => pitchClasses.has(note % 12)).length,
    }));
  }, [ordered, current, key, scale, frame.rootMidi]);
  return <div className="harmony-brain" role="group" aria-label="Brain">
    <div className="brain-head">
      <strong>Brain</strong>
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Suggestions' : 'All moves'}</button>
    </div>
    <small className={liveAvailable ? 'brain-gesture-help' : 'brain-guidance'} id={guidance} role="status">
      {!liveAvailable ? 'Journey transitioning' : selectedDegree >= 0 ? 'Tap the lit pad or Return to release' : 'Tap to latch · Hold or Shift to play briefly'}
    </small>
    <div className="harmony-pads" data-expanded={expanded}>
      {visible.map(chord => {
        const { name, numeral, shortcut, stay, pitch } = cards[chord.degree]!;
        const now = currentDegree === chord.degree;
        return <button type="button" className="brain-play" key={chord.degree} disabled={!liveAvailable}
            data-brain-degree={chord.degree} aria-describedby={guidance}
            aria-label={`Play ${name}, ${numeral}, ${now ? 'current chord' : stay === 1 ? '1 note in common' : stay + ' notes in common'}${shortcut ? ', shortcut ' + shortcut : ''}`}
            title="Tap to latch. Hold or press Shift for momentary play."
            aria-pressed={selectedDegree === chord.degree}
            onPointerDown={event => {
              if (event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              begin('p' + event.pointerId, chord, event.shiftKey);
            }}
            onPointerUp={event => finish('p' + event.pointerId)}
            onPointerCancel={event => finish('p' + event.pointerId, true)}
            onLostPointerCapture={event => finish('p' + event.pointerId, true)}
            onContextMenu={event => event.preventDefault()}
            onClick={event => { if (!event.detail) chord.degree === selectedDegree ? release() : play(chord, true); }}>
            <svg className="cp-brain-mark" viewBox="0 0 48 48" aria-hidden="true"><PaperMark index={[0,5,3,1,2,3,4][chord.degree%7]!} color={PAPER_PITCH_COLORS[pitch]!} x={24} y={24} size={46}/></svg>
            <strong>{name}</strong>
            <small><span>{numeral}</span><span>{now ? 'Now' : stay + ' stay'}</span><kbd>{shortcut}</kbd></small>
          </button>;
      })}
    </div>
    {active && <div className="brain-actions">
      <strong>{soundingChordName(active, key, scale)}</strong>
      <button type="button" disabled={!authoringAvailable} onClick={() => place(active)}>Place in event {selected + 1}</button>
      <button type="button" disabled={!authoringAvailable || !!reason} title={reason ?? 'Save to Palette'} onClick={() => save(active)}>Save to Palette</button>
      {session && target && (
        <button type="button" className="brain-place-synth" disabled={!authoringAvailable}
          onClick={() => {
            session.pending.current = { page: 'synth', placement: { target, chord: structuredClone(active) } };
            session.open('synth');
          }}>
          Place in Synth {session.synth.index + 1} · {target.variation} · {target.cells.length === 1
            ? 'Cell ' + (target.cells[0]! + 1) : target.cells.length + ' cells'}
        </button>
      )}
    </div>}
  </div>;
}
