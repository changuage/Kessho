import React, { useEffect, useRef, useState } from 'react';
import { createFixedChord, soundingChordName, type Chord, type ChordNote } from '../../audio/harmony/chord';
import { chordPaletteSaveBlock } from '../../audio/harmony/chordPalette';
import { getLiveChordMidiPlacement, isLiveChordWhiteMidi } from '../harmony/live/liveKeyboardGeometry';
import { ChordEditor, ChordSegment } from '../harmony/chord/ChordEditor';
import PaletteRow from '../harmony/chord/PaletteRow';
import LaneSettingsRow from '../sequencer/lanes/LaneSettingsRow';
import {
  resolveNotesCellArticulation,
  notesCellNotes,
  type LaneDirection,
  type NotesArticulation,
  type NotesCell,
  type NotesCellArticulation,
  type NotesCellKind,
  type NotesLane,
} from '../sequencer/synthSequenceVariations';
import { formatMidiNoteName } from './synthNoteNames';
import { paperChordLabel } from '../cutPaper/PaperChordLabel';
import './notesLane.css';
import { useNotesCellDrag, type NotesDrag } from './useNotesCellDrag';
import { usePatternAttackPulses, type PatternAttackScope } from '../sequencer/usePatternAttackPulses';

const EMPTY_ENTRY = createFixedChord([]);
const DIRECTIONS: readonly LaneDirection[] = ['forward', 'reverse', 'pingpong'];

export interface NotesLanePanelProps {
  lane: NotesLane;
  gridSteps?: number;
  paperPage?: {start:number;count:number};
  cells: readonly NotesCell[];
  patternAttackScope?: PatternAttackScope;
  inactiveSteps: ReadonlyMap<number, number>;
  onEnableSteps: (indices: readonly number[]) => void;
  /** Selected cell indices; the last is the one the editor shows. Empty closes the editor. */
  selected: readonly number[];
  hasClipboard: boolean;
  canUndo: boolean;
  keyRoot: number;
  scaleId: number;
  /** Beats in one grid step, the default for a cell's length. */
  gateMax: number;
  disabled?: boolean;
  onSelect: (index: number, additive: boolean) => void;
  onDragCells: (drag: NotesDrag) => void;
  onClose: () => void;
  onLaneChange: (patch: Partial<NotesLane>) => void;
  onKind: (kind: NotesCellKind) => void;
  onArticulation: (articulation: NotesCellArticulation) => void;
  onChord: (chord: Chord) => void;
  onIntervals: (intervals: ChordNote[]) => void;
  onGate: (beats: number) => void;
  onCopy: () => void;
  onPlace: () => void;
  onUndo: () => void;
  /** Saved chords shared with Global's Harmony card. */
  palette: readonly Chord[];
  onSaveChord: (chord: Chord) => void;
  /** Copies a Palette chip into every selected cell, as one undoable edit. */
  onPlacePalette: (index: number, target?: number) => void;
  onPlayPalette?: (chord: Chord) => void;
  liveDestination?: Chord | null;
  onReturnToEngine?: () => void;
  onRemovePalette: (index: number) => void;
  /** The ARP configuration editor for the shown cell, when it plays as Arp. */
  arpEditor: React.ReactNode;
}

function cellMark(cell: NotesCell, keyRoot: number, scaleId: number): { text: string; stack: boolean; label: string } {
  if (cell.kind === 'rest') return { text: '', stack: false, label: 'rest' };
  if (cell.kind === 'harmony') return { text: 'H', stack: false, label: 'harmony' };
  const notes = notesCellNotes(cell);
  if (cell.chord?.behavior === 'fixed' && notes.length === 1) {
    const text = formatMidiNoteName(notes[0]!.midi);
    return { text, stack: false, label: text };
  }
  const name = cell.chord ? paperChordLabel(cell.chord, keyRoot, scaleId) : '';
  return { text: name, stack: !name, label: (cell.chord?.behavior === 'follow' ? 'follow chord' : notes.length + ' note chord') + ', ' + name };
}

/** Semitone buttons for one octave of a Harmony cell's intervals. */
const HarmonyIntervals: React.FC<{
  intervals: readonly ChordNote[];
  disabled?: boolean;
  onChange: (intervals: ChordNote[]) => void;
}> = ({ intervals, disabled, onChange }) => {
  const [octave, setOctave] = useState(0);
  const base = octave * 12;
  const toggle = (interval: number) => {
    const present = intervals.some((note) => note.midi === interval);
    const next = present ? intervals.filter((note) => note.midi !== interval) : [...intervals, { midi: interval, velocity: 1 }];
    onChange([...next].sort((a, b) => a.midi - b.midi));
  };
  return (
    <div className="notes-intervals">
      <div className="cp-harmony-caption"><strong>Harmony</strong><small>Intervals from the part’s note</small></div>
      <div className="chord-editor-keys harmony-live-keyboard-keys cp-harmony-interval-keys" role="group" aria-label="Harmony intervals keyboard">
        {Array.from({length:12},(_,offset)=>{
          const interval=base+offset, midi=60+offset, placement=getLiveChordMidiPlacement(midi,{lowMidi:60,highMidi:71,whiteKeyCount:7,midis:Array.from({length:12},(_,n)=>60+n)}), black=!isLiveChordWhiteMidi(midi);
          const retained=intervals.some(note=>note.midi===interval);
          return <div key={interval} className={`harmony-live-key-slot ${black?'harmony-live-black-keys':'harmony-live-white-keys'}`} style={{'--live-key-left':placement.left+'%','--live-key-width':placement.width+'%'} as React.CSSProperties}><button type="button" className={`harmony-live-key ${black?'black':'white'}${retained?' retained':''}`} aria-pressed={retained} aria-label={`Interval ${interval>0?'+':''}${interval}`} disabled={disabled} onClick={()=>toggle(interval)}><strong>{interval===0?'Root':interval>0?'+'+interval:interval}</strong></button></div>;
        })}
      </div>
      <div className="chord-stepper" role="group" aria-label="Interval octave">
        <span>Octave</span>
        <button type="button" aria-label="Interval octave down" disabled={disabled || octave <= -4} onClick={() => setOctave(octave - 1)}>-</button>
        <output aria-label="Interval octave value">{octave}</output>
        <button type="button" aria-label="Interval octave up" disabled={disabled || octave >= 3} onClick={() => setOctave(octave + 1)}>+</button>
      </div>
    </div>
  );
};

/**
 * The Notes lane: its cells, its settings, and one inline editor beneath it
 * for the selected cell. It owns no musical state; the Synth page applies
 * every change to the selected variation.
 */
export const NotesLanePanel: React.FC<NotesLanePanelProps> = ({
  lane, gridSteps = 16, paperPage, cells, selected, patternAttackScope, inactiveSteps, onEnableSteps, onDragCells, hasClipboard, canUndo, keyRoot, scaleId, gateMax, disabled = false,
  onSelect, onClose, onLaneChange, onKind, onArticulation, onChord, onIntervals, onGate, onCopy, onPlace, onUndo, palette, onSaveChord, onPlacePalette, onPlayPalette, liveDestination, onReturnToEngine, onRemovePalette, arpEditor,
}) => {
  const actualAttacks = usePatternAttackPulses(patternAttackScope);
  const lastPlayedCell = actualAttacks[actualAttacks.length - 1]?.cell;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [multiple, setMultiple] = useState(false);
  const [entryMode, setEntryMode] = useState<'note'|'chord'|null>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (!opened.current && !disabled && lane.length > 0) {
      opened.current = true;
      if (selected.length === 0) onSelect(0,false);
    }
  },[disabled,lane.length,onSelect,selected.length]);
  const drag = useNotesCellDrag(cells, multiple, disabled, onDragCells);
  const { preview } = drag;
  const close = () => { setMultiple(false); onClose(); };
  const shownIndex = selected.length > 0 ? selected[selected.length - 1]! : null;
  const shown = shownIndex == null ? null : cells[shownIndex] ?? null;
  useEffect(()=>setEntryMode(null),[shownIndex]);
  const inferredMode = shown?.kind==='chord' && shown.chord?.behavior==='fixed' && shown.chord.notes.length===1 ? 'note' : shown?.kind;
  const cellMode = entryMode ?? inferredMode ?? 'rest';
  const chooseCellMode = (mode:string) => {
    if (mode==='note' || mode==='chord') { setEntryMode(mode); return; }
    setEntryMode(null); onKind(mode as NotesCellKind);
  };
  const offSteps = selected.flatMap(index => {
    const step = inactiveSteps.get(index);
    return step == null ? [] : [step + 1];
  });
  const selectionLabel = selected.length > 1
    ? `Cells ${[...selected].sort((a, b) => a - b).map((index) => index + 1).join(', ')}`
    : shownIndex == null ? '' : `Cell ${shownIndex + 1}`;
  const effective = shown ? resolveNotesCellArticulation(shown, lane) : 'chord';
  const direction = DIRECTIONS.includes(lane.direction) ? lane.direction : 'forward';
  const marks = React.useMemo(() => Array.from({ length: lane.length }, (_, index) => {
    const cell = cells[index];
    return cell ? cellMark(cell, keyRoot, scaleId) : { text: '', stack: false, label: 'rest' };
  }), [cells, lane.length, keyRoot, scaleId]);

  return (
    <div className="notes-lane seq-lane" data-testid="notes-lane" style={{'--cp-notes-grid': (paperPage?.count??Math.max(gridSteps,lane.length))} as React.CSSProperties}>
      <div className="notes-lane-header">
        <span className="notes-lane-title">{preview
          ? (preview.range ? 'Select ' : 'Copy ') + (preview.from + 1) + ' → ' + (preview.to + 1)
          : 'Notes'}</span>
        <input type="number" className="cp-note-length" aria-label="Notes length" min={1} max={32} value={lane.length} disabled={disabled} onChange={event=>{const n=event.currentTarget.valueAsNumber;if(Number.isFinite(n))onLaneChange({length:Math.max(1,Math.min(32,Math.round(n)))});}}/>
        <div className="cp-note-cycle"><button type="button" disabled={disabled} aria-label="Notes advance" title="Toggle actual hit/grid-step advance" onClick={()=>onLaneChange({advance:lane.advance==='hits'?'steps':'hits'})}>{lane.advance==='hits'?'Hits':'Steps'}</button><button type="button" aria-label="Notes direction" disabled={disabled} onClick={()=>onLaneChange({direction:DIRECTIONS[(DIRECTIONS.indexOf(direction)+1)%DIRECTIONS.length]!})}>{direction==='forward'?'→':direction==='reverse'?'←':'↔'}</button></div>
        <button type="button" className="notes-lane-settings-btn" aria-pressed={multiple}
          disabled={disabled} onClick={() => setMultiple(value => !value)}>Multi</button>
        <button
          type="button"
          className="notes-lane-settings-btn"
          aria-expanded={settingsOpen}
          aria-controls="notes-lane-settings"
          onClick={() => setSettingsOpen((open) => !open)}
        >
          Settings
        </button>
      </div>
      <div className="notes-lane-body">
      {settingsOpen ? (
        <div className="notes-lane-settings" id="notes-lane-settings">
          <LaneSettingsRow
            lane="Notes"
            length={lane.length}
            maxLength={32}
            direction={direction}
            advance={lane.advance}
            disabled={disabled}
            onLength={(length) => onLaneChange({ length })}
            onDirection={(next) => onLaneChange({ direction: next })}
            onAdvance={(advance) => onLaneChange({ advance })}
          >
          <span className="notes-setting-label">Articulation</span>
          <ChordSegment
            label="Default articulation"
            value={lane.articulation}
            disabled={disabled}
            onChange={(articulation) => onLaneChange({ articulation: articulation as NotesArticulation })}
            options={[{ id: 'chord', label: 'Chord' }, { id: 'arp', label: 'Arp' }]}
          />
          </LaneSettingsRow>
        </div>
      ) : null}
      <div className="notes-lane-cells" role="group" aria-label="Notes cells" data-multi={multiple || undefined}>
        {marks.map((mark, index) => {
          if(paperPage && (index<paperPage.start || index>=paperPage.start+paperPage.count))return null;
          const isSelected = selected.includes(index);
          const offStep = inactiveSteps.get(index);
          return (
            <button
              key={index}
              data-notes-index={index}
              type="button"
              className="notes-cell"
              {...drag.handlers(index)}
              data-preview={preview && (preview.range
                ? index >= Math.min(preview.from, preview.to) && index <= Math.max(preview.from, preview.to)
                : index === preview.to) || undefined}
              title={multiple ? 'Drag to select a range' : cells[index]?.kind !== 'rest' ? 'Drag to copy' : undefined}
              data-trigger-off={offStep != null || undefined}
              aria-current={index === lastPlayedCell ? 'step' : undefined}
              aria-pressed={isSelected}
              aria-label={`Notes cell ${index + 1}, ${mark.label}${offStep == null ? '' : ', step ' + (offStep + 1) + ' off'}`}
              disabled={disabled}
              onDragOver={event => {
                if (!disabled && event.dataTransfer.types.includes('application/x-kessho-palette')) event.preventDefault();
              }}
              onDrop={event => {
                const chip = event.dataTransfer.getData('application/x-kessho-palette');
                if (disabled || !/^\d+$/.test(chip)) return;
                event.preventDefault();
                onPlacePalette(Number(chip), index);
              }}
              onClick={(event) => {
                if (!event.detail || !drag.skipClick.current) onSelect(index, multiple || event.shiftKey);
              }}
              onKeyDown={event => {
                if (event.key === 'Escape') { if (preview) drag.cancel(); else close(); return; }
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                event.preventDefault();
                const next = index + (event.key === 'ArrowLeft' ? -1 : 1);
                const button = event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('[data-notes-index="'+next+'"]');
                if (!button) return;
                button.focus();
                const additive = multiple || event.shiftKey;
                if (additive ? !selected.includes(next) : selected.length !== 1 || selected[0] !== next) onSelect(next, additive);
              }}
            >
              <span className="notes-cell-mark">{mark.stack ? <span className="notes-cell-stack" aria-hidden="true" /> : mark.text}</span>
              <small>{index + 1}</small>
            </button>
          );
        })}
        {Array.from({length:Math.max(0,paperPage ? paperPage.start+paperPage.count-Math.max(paperPage.start,lane.length) : gridSteps-lane.length)},(_,i)=><span key={'empty-'+i} className="cp-paper-lane-placeholder" aria-hidden="true">·</span>)}
      </div>
      {shown && shownIndex != null ? (
        <section
          className="notes-editor"
          aria-label="Notes cell editor"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              const lane = event.currentTarget.closest('.notes-lane');
              close();
              lane?.querySelector<HTMLButtonElement>('[data-notes-index="'+shownIndex+'"]')?.focus();
              return;
            }
            if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
              const target = event.target as HTMLElement;
              if (target instanceof HTMLInputElement && target.type === 'number') return;
              event.preventDefault();
              onUndo();
            }
          }}
        >
          <header className="notes-editor-head">
            <strong>{selectionLabel.replace('Cell','Notes')}</strong>
            <nav className="cp-note-neighbors" aria-label="Select adjacent Notes cell"><button type="button" disabled={disabled||shownIndex===0} onClick={()=>onSelect(shownIndex!-1,false)} aria-label="Previous Notes cell">‹</button><button type="button" disabled={disabled||shownIndex===lane.length-1} onClick={()=>onSelect(shownIndex!+1,false)} aria-label="Next Notes cell">›</button></nav>
            <ChordSegment label="Cell kind" value={cellMode} disabled={disabled} onChange={chooseCellMode}
              options={[{id:'note',label:'Note'},{id:'chord',label:'Chord'},{id:'harmony',label:'Harmony'},{id:'rest',label:'Rest'}]}/>
            <div className="notes-editor-actions" role="group" aria-label="Cell actions">
              <button type="button" className="chord-editor-action" disabled={disabled} onClick={onCopy}>Copy</button>
              {hasClipboard && <button type="button" className="chord-editor-action" disabled={disabled} onClick={onPlace}>Paste</button>}
              <button type="button" className="chord-editor-action" disabled={disabled || !canUndo} onClick={onUndo}>Undo</button>
              <button type="button" className="chord-editor-action notes-editor-close" onClick={close}>Close</button>
            </div>
          </header>
          {onReturnToEngine && <div className="notes-editor-actions" role="group" aria-label="Live harmony">
            {liveDestination && <button type="button" className="chord-editor-action" disabled={disabled}
              onClick={() => onChord(liveDestination)}>Place {soundingChordName(liveDestination, keyRoot, scaleId)}</button>}
            <button type="button" className="chord-editor-action" onClick={onReturnToEngine}>Return to Engine</button>
          </div>}
          <div className="notes-editor-line">
            {offSteps.length > 0 && (
              <button type="button" className="chord-editor-action notes-enable-steps" disabled={disabled}
                onClick={() => onEnableSteps(selected)}>
                {offSteps.length === 1 ? 'Enable step ' + offSteps[0] : 'Enable ' + offSteps.length + ' steps'}
              </button>
            )}
          </div>
          {cellMode === 'harmony' ? <HarmonyIntervals intervals={shown.intervals ?? []} disabled={disabled} onChange={onIntervals} /> :
            <div className="cp-note-editor-keyboard" data-cp-note-mode={cellMode}>
            <ChordEditor
            key={shownIndex}
            singleNote={cellMode==='note'}
            value={shown.kind === 'chord' && shown.chord ? shown.chord : EMPTY_ENTRY}
            noteEntry={shown.kind === 'chord' ? 'cell' : 'empty'}
            onChange={onChord}
            keyRoot={keyRoot}
            scaleId={scaleId}
            maxNotes={32}
            disabled={disabled}
            onSave={onSaveChord}
            saveBlockedReason={shown.chord ? chordPaletteSaveBlock(palette, shown.chord) : null}
          />
            </div>}
          {shown.kind === 'rest' ? null : (
            <>
              <div className="notes-editor-line">
                <span>Articulation</span>
                <ChordSegment
                  label="Articulation"
                  value={shown.articulation}
                  disabled={disabled}
                  onChange={(articulation) => onArticulation(articulation as NotesCellArticulation)}
                  options={[{ id: 'inherit', label: 'Inherit' }, { id: 'chord', label: 'Chord' }, { id: 'arp', label: 'Arp' }]}
                />
                <label className="notes-editor-gate">
                  <span>Length</span>
                  <input
                    type="number"
                    min={0}
                    max={gateMax}
                    step={0.001}
                    value={Number(shown.gateBeats.toFixed(3))}
                    disabled={disabled}
                    aria-label="Cell length in beats"
                    onChange={(event) => onGate(Number(event.currentTarget.value))}
                  />
                </label>
              </div>
              {effective === 'arp' ? arpEditor : null}
            </>
          )}
          {palette.length > 0 && <PaletteRow
            palette={palette}
            keyRoot={keyRoot}
            scaleId={scaleId}
            targetLabel={selectionLabel.toLowerCase()}
            disabled={disabled}
            onPlay={onPlayPalette}
            onPlace={onPlacePalette}
            onRemove={onRemovePalette}
          />}
        </section>
      ) : null}
      </div>
    </div>
  );
};

export default NotesLanePanel;
