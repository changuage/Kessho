import { PAPER_PITCH_COLORS } from '../global/PaperMark';
import { usePerformanceSession } from '../performanceSession';
import React, { useEffect, useMemo, useState } from 'react';
import type { HarmonyProgression } from '../../audio/harmony/harmonyTypes';
import { soundingChordName, type Chord } from '../../audio/harmony/chord';
import { chordPaletteSaveBlock, placeChordFromPalette, removeChordFromPalette, saveChordToPalette } from '../../audio/harmony/chordPalette';
import { ChordEditor } from './chord/ChordEditor';
import PaletteRow from './chord/PaletteRow';
import { applyHarmonyOverviewAction, overviewFocusTarget, overviewRows, setHarmonyOverviewChord, setHarmonyOverviewSource, updateHarmonyOverviewDuration, virtualizeOverviewRows, type HarmonyOverviewRow } from './harmonyOverviewModel';
import HarmonyCompactChordRow from './shared/HarmonyCompactChordRow';
import { deriveHarmonyPitchAxis } from './shared/harmonyPitchAxis';

export interface HarmonyOverviewSurfaceProps {
  progression: HarmonyProgression;
  /** Key used to name chord events. */
  keyRoot: number;
  scaleId: number;
  selectedIndex?: number;
  readOnly?: boolean;
  onProgressionChange?: (progression: HarmonyProgression, selectedIndex: number) => void;
  /** Saved chords shared with Synth's Notes editor. */
  palette?: readonly Chord[];
  onPaletteChange?: (palette: Chord[]) => void;
  /** The engine's current degree; an Auto event switched to Chord starts there. */
  fallbackDegree?: number;
  onPlayStart?: (notes: readonly number[], relativeOffset?: number) => void;
  onPlayRelease?: () => void;
  currentIndex: number;
  currentChord?: string;
  keyMotion: React.ReactNode;
  performance?: (place: (chord: Chord) => void, selected: number) => React.ReactNode;
  onPlayChord?: (chord: Chord) => void;
  generate: React.ReactNode;
}

export function HarmonyOverviewSurface({ progression, keyRoot, scaleId, selectedIndex: selectedIndexProp = 0, readOnly = false, palette = [], fallbackDegree = 0, onPaletteChange, onProgressionChange, onPlayStart, onPlayRelease, currentIndex, currentChord, keyMotion, generate, performance, onPlayChord }: HarmonyOverviewSurfaceProps) {
  const cursor = usePerformanceSession()?.global;
  const [drawer, setDrawer] = useState<'Arrange' | 'Voicing' | 'Generate' | null>(cursor?.drawer ?? null);
  const [selection, setSelectedIndex] = useState(cursor?.event ?? selectedIndexProp);
  const selectedIndex = Math.max(0, Math.min(progression.events.length - 1, selection));
  const [focusedRowId, setFocusedRowId] = useState<string | null>(null);
  const [playingIndex, setPlayingIndex] = useState<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const previousSelection = React.useRef(selectedIndexProp);
  useEffect(() => {
    if (previousSelection.current !== selectedIndexProp) setSelectedIndex(selectedIndexProp);
    previousSelection.current = selectedIndexProp;
  }, [selectedIndexProp]);
  React.useLayoutEffect(() => {
    if (cursor) { cursor.event = selectedIndex; cursor.drawer = drawer; }
  }, [cursor, selectedIndex, drawer]);
  const rows = useMemo(() => overviewRows(progression, { rootPitchClass: ((Math.round(keyRoot) % 12) + 12) % 12, scaleId }), [progression, keyRoot, scaleId]);
  const visibleWindow = useMemo(() => virtualizeOverviewRows(rows, scrollTop, 380, 80), [rows, scrollTop]);
  const selectedRow = rows[Math.max(0, Math.min(rows.length - 1, selectedIndex))] ?? rows[0];
  const stableFocusId = overviewFocusTarget(rows, focusedRowId, selectedIndex);
  const visibleFocusId = visibleWindow.rows.some((row) => row.id === stableFocusId) ? stableFocusId : visibleWindow.rows[0]?.id ?? null;
  const axis = useMemo(() => deriveHarmonyPitchAxis(rows.map((row) => row.exactMidiNotes)), [rows]);

  const publish = (next: HarmonyProgression, nextIndex: number) => {
    if (readOnly) return;
    setSelectedIndex(nextIndex);
    onProgressionChange?.(next, nextIndex);
  };
  const applyAction = (action: 'add' | 'duplicate' | 'moveUp' | 'moveDown' | 'delete') => {
    if (readOnly) return;
    const result = applyHarmonyOverviewAction(progression, selectedIndex, action);
    if (!result.ok) { setError(result.error ?? 'Overview action failed'); return; }
    setError(null);
    publish(result.progression, result.selectedIndex);
  };
  const setSource = (index: number, type: 'auto' | 'chord') => {
    if (!readOnly) publish(setHarmonyOverviewSource(progression, index, type, fallbackDegree), index);
  };
  const updateDuration = (row: HarmonyOverviewRow, unit: 'bar' | 'phrase', value: 1 | 2 | 4 | 8) => {
    if (!readOnly) publish(updateHarmonyOverviewDuration(progression, row.index, unit, value), row.index);
  };
  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (readOnly || event.target !== event.currentTarget || !selectedRow) return;
    if (event.altKey && event.key === 'ArrowUp') { event.preventDefault(); applyAction('moveUp'); return; }
    if (event.altKey && event.key === 'ArrowDown') { event.preventDefault(); applyAction('moveDown'); return; }
  };
  return <section className="harmony-progression" aria-label="Harmony progression">
    {performance?.(chord => publish(setHarmonyOverviewChord(progression, selectedIndex, chord), selectedIndex), selectedIndex)}
    <div className="harmony-sequence-row">
    <button type="button" className="progression-toggle" role="switch" aria-label="Progression"
      aria-checked={progression.enabled} disabled={readOnly}
      onClick={() => publish({ ...progression, enabled: !progression.enabled }, selectedIndex)}>
      Progression <span>{progression.enabled ? 'On' : 'Off'}</span>
    </button>
    {keyMotion}
    <div className="harmony-strip" role="group" aria-label="Progression events">
      {rows.map(row => (
        <button type="button" key={row.id} style={row.exactMidiNotes.length?{'--paper-chord-pigment':PAPER_PITCH_COLORS[((row.exactMidiNotes[0]!%12)+12)%12]} as React.CSSProperties:undefined} title={row.label + ' · ' + row.duration.value + ' ' + row.duration.unit} aria-pressed={selectedIndex === row.index}
          aria-current={row.index === currentIndex ? 'step' : undefined}
          onDragOver={event => {
            if (!readOnly && event.dataTransfer.types.includes('application/x-kessho-palette')) event.preventDefault();
          }}
          onDrop={event => {
            const index = event.dataTransfer.getData('application/x-kessho-palette');
            if (readOnly || !/^\d+$/.test(index)) return;
            event.preventDefault();
            const chord = placeChordFromPalette(palette, Number(index));
            if (chord) publish(setHarmonyOverviewChord(progression, row.index, chord), row.index);
          }}
          onClick={() => { setSelectedIndex(row.index); setFocusedRowId(row.id); }}>
          <small>{row.source.type === 'chord' ? (row.source.chord.behavior === 'fixed' ? 'Fixed' : 'Follow') : 'Auto'}</small>
          <span>{row.source.type === 'chord' ? soundingChordName(row.source.chord, keyRoot, scaleId)
            : row.index === currentIndex && currentChord ? currentChord
            : row.duration.value + (row.duration.unit === 'bar' ? 'B' : 'P')}</span>
        </button>
      ))}
    </div>
    </div>
    <div className="harmony-palette-tools">
    <PaletteRow
      palette={palette} keyRoot={keyRoot} scaleId={scaleId} onPlay={onPlayChord}
      targetLabel={selectedRow ? `event ${selectedRow.index + 1}` : null}
      disabled={readOnly || !onPaletteChange}
      onPlace={index => {
        const chord = placeChordFromPalette(palette, index);
        if (chord && selectedRow) publish(setHarmonyOverviewChord(progression, selectedRow.index, chord), selectedRow.index);
      }}
      onRemove={index => onPaletteChange?.(removeChordFromPalette(palette, index))}
    />
    <div className="harmony-drawer-triggers" role="group" aria-label="Harmony editors">
      {(['Arrange', 'Voicing', 'Generate'] as const).map(name => (
        <button type="button" key={name} aria-expanded={drawer === name} aria-controls="harmony-editor"
          onClick={() => { setDrawer(drawer === name ? null : name); setScrollTop(0); setError(null); }}>
          {name}
        </button>
      ))}
    </div>
    </div>
    <div id="harmony-editor" hidden={!drawer}>
    {drawer === 'Generate' && generate}
    {drawer === 'Arrange' && <section className="harmony-overview-surface" aria-label="Arrange" tabIndex={0} onKeyDown={handleKeyDown}>
      <div className="harmony-overview-action-bar" aria-label="Progression actions">
        <button type="button" onClick={() => applyAction('add')} disabled={readOnly || rows.length >= 64}>Add</button>
        <button type="button" onClick={() => applyAction('duplicate')} disabled={readOnly || !selectedRow || rows.length >= 64}>Duplicate</button>
        <button type="button" onClick={() => applyAction('moveUp')} disabled={readOnly || selectedIndex <= 0}>Move up</button>
        <button type="button" onClick={() => applyAction('moveDown')} disabled={readOnly || selectedIndex >= rows.length - 1}>Move down</button>
        <button type="button" onClick={() => applyAction('delete')} disabled={readOnly || rows.length <= 1}>Delete</button>
      </div>
    <div className="harmony-overview-row-viewport" data-virtualized={rows.length > 24 || undefined} onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}>
      {visibleWindow.totalHeight > 0 && <div className="harmony-compact-chord-list" style={{ height: rows.length > 24 ? visibleWindow.totalHeight : undefined, position: 'relative' }}>
        {visibleWindow.rows.map((row) => (
          <HarmonyCompactChordRow
            key={row.id}
            indexLabel={`E${row.index + 1}`}
            slotLabel={row.source.type === 'auto' ? 'Auto' : row.source.chord.behavior === 'fixed' ? 'Fixed' : 'Follow'}
            title={row.label}
            notes={row.exactMidiNotes}
            axis={axis}
            sourceValue={row.source.type}
            sourceOptions={[{ value: 'auto', label: 'Auto' }, { value: 'chord', label: 'Chord' }]}
            durationUnit={row.duration.unit}
            durationValue={row.duration.value}
            relationship={row.relation?.summary}
            selected={selectedIndex === row.index}
            playing={playingIndex === row.index}
            disabled={readOnly}
            tabIndex={visibleFocusId === row.id ? 0 : -1}
            style={{ position: rows.length > 24 ? 'absolute' : 'relative', top: rows.length > 24 ? row.index * 80 : undefined }}
            onFocus={() => setFocusedRowId(row.id)}
            onSelect={() => { setSelectedIndex(row.index); setFocusedRowId(row.id); }}
            onSourceChange={(value) => setSource(row.index, value === 'chord' ? 'chord' : 'auto')}
            onDurationChange={(unit, value) => updateDuration(row, unit, value)}
            onPlayStart={() => { setPlayingIndex(row.index); onPlayStart?.(row.exactMidiNotes); }}
            onPlayEnd={() => { setPlayingIndex(null); onPlayRelease?.(); }}
          />
        ))}
      </div>}
    </div>
    </section>}
    {drawer === 'Voicing' && selectedRow ? <section className="harmony-voicing" aria-label={`Voicing, event ${selectedRow.index + 1}`}>
      <div className="harmony-voicing-head">
        <strong>{`E${selectedRow.index + 1}`}</strong>
      </div>
      {selectedRow.source.type === 'chord' ? <ChordEditor
        key={selectedRow.id}
        value={selectedRow.source.chord}
        keyRoot={keyRoot}
        scaleId={scaleId}
        disabled={readOnly}
        onChange={(chord) => publish(setHarmonyOverviewChord(progression, selectedRow.index, chord), selectedRow.index)}
        onSave={onPaletteChange ? (chord) => onPaletteChange(saveChordToPalette(palette, chord).palette) : undefined}
        saveBlockedReason={chordPaletteSaveBlock(palette, selectedRow.source.chord)}
      /> : <button type="button" disabled={readOnly} onClick={() => setSource(selectedRow.index, 'chord')}>
        Use a chord for this Auto event
      </button>}
    </section> : null}
    </div>
    {error && <div className="harmony-overview-error" role="alert">{error}</div>}
  </section>;
}

export default HarmonyOverviewSurface;
