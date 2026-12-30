import React from 'react';
import type { HarmonyState } from '../../audio/harmony';
import { TEXT_SYMBOLS } from '../../designSystem/textSymbols';
import { formatMidiNoteName } from './anchorWalkerMath';
import { SequencerSlider } from './SequencerSlider';
import { useKeyboardScope } from '../keyboard/useKeyboardScope';
import { OrbitSequencerCanvas } from './OrbitSequencerCanvas';
import { equivalentOrbitSpeedValue, orbitClockedLoopBeats } from './orbitSequencerMath';
import type { OrbitConstellationMode, OrbitDirection, OrbitNoteConfig, OrbitPitchMode, OrbitRuntimeVisualState, OrbitSequencerConfig, OrbitSpeedMode, OrbitTriggerLineCount } from './orbitSequencerTypes';
import {
  ORBIT_BLOOM_NOTE_OPTIONS,
  ORBIT_LOOP_BEAT_OPTIONS,
  ORBIT_QUANTIZED_OFFSET_OPTIONS,
  loopBeatsToBpmPercent,
  loopBeatsFromBpmPercent,
  useOrbitSequencer,
} from './useOrbitSequencer';
import './OrbitSequencer.css';

const ORBIT_CLOCK_RATE_OPTIONS = [25, 50, 100, 200, 400] as const;
type OrbitInvertTarget = 'all' | 'even' | 'odd';

interface OrbitSequencerBodyProps {
  config: OrbitSequencerConfig;
  laneIndex: number;
  color: string;
  harmonyState?: HarmonyState | null;
  isRunning?: boolean;
  clockDivision?: unknown;
  stepCount?: number;
  tempoMultiplier?: number;
  runtimeVisualState?: OrbitRuntimeVisualState | null;
  captureSlot?: React.ReactNode;
  onChange: (config: OrbitSequencerConfig) => void;
}

function updateNumeric(value: string, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function noteLabel(note: OrbitNoteConfig): string {
  if (note.pitchMode === 'harmonyBloom') return `Bloom ${Math.round(note.radiusNorm * 100)}%`;
  if (note.pitchMode === 'fixedMidi') return formatMidiNoteName(note.midiNote);
  if (note.pitchMode === 'harmonyDegree') return `D${note.harmonyDegree + 1}`;
  return `${formatMidiNoteName(note.pitchRangeMin)}-${formatMidiNoteName(note.pitchRangeMax)}`;
}

function formatLoopBeats(beats: number): string {
  if (!Number.isFinite(beats)) return '4';
  const rounded = Math.round(beats);
  if (Math.abs(beats - rounded) < 0.001) return String(rounded);
  return beats.toFixed(2).replace(/\.?0+$/, '');
}

function formatClockRateLabel(percent: number): string {
  if (percent === 100) return 'Clock';
  if (percent === 25) return '1/4 Clock';
  if (percent === 50) return '1/2 Clock';
  if (percent < 100) return `${formatLoopBeats(percent / 100)} Clock`;
  return `${formatLoopBeats(percent / 100)}x Clock`;
}

export function OrbitSequencerBody({
  config,
  laneIndex,
  color,
  harmonyState,
  isRunning = false,
  clockDivision = 8,
  stepCount = 16,
  tempoMultiplier = 1,
  runtimeVisualState = null,
  captureSlot,
  onChange,
}: OrbitSequencerBodyProps) {
  const orbit = useOrbitSequencer({ config, onChange });
  const rootRef = React.useRef<HTMLDivElement>(null);
  // Synth transport shortcuts dispatch in window capture. A focused Orbit
  // node owns only its activation keys before the general sequencer scope.
  useKeyboardScope({
    priority: 61,
    onKeyDown: (event) => {
      if (event.defaultPrevented || (event.code !== 'Space' && event.key !== 'Enter')) return;
      if (!(event.target instanceof Element)) return;
      const chip = event.target.closest<HTMLButtonElement>('button[data-orbit-note-id]');
      if (!chip || !rootRef.current?.contains(chip) || document.activeElement !== chip) return;
      const id = chip.dataset.orbitNoteId;
      if (!id || !orbit.config.notes.some(note => note.id === id)) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) orbit.setSelectedNoteId(id);
    },
  });
  const selected = orbit.selectedNote;
  // Match native pitch bounds, including an imported disjoint range.
  const effectivePitchBounds = selected ? [
    Math.max(orbit.config.pitchRangeMin, selected.pitchRangeMin),
    Math.min(orbit.config.pitchRangeMax, selected.pitchRangeMax),
  ].sort((a,b)=>a-b) : null;
  const [invertTarget, setInvertTarget] = React.useState<OrbitInvertTarget>('all');
  const scaleLabel = harmonyState?.scaleFamily.name ?? 'Harmony';
  const freeLoopBeats = loopBeatsFromBpmPercent(orbit.config.bpmPercent);
  const clockRatePercent = Math.max(1, Math.min(800, Math.round(orbit.config.bpmPercent)));
  const clockRateOptions = ORBIT_CLOCK_RATE_OPTIONS.includes(clockRatePercent as (typeof ORBIT_CLOCK_RATE_OPTIONS)[number])
    ? ORBIT_CLOCK_RATE_OPTIONS
    : [...ORBIT_CLOCK_RATE_OPTIONS, clockRatePercent].sort((left, right) => left - right);
  const loopValue = orbit.config.clockMode === 'transport' ? `clock:${clockRatePercent}` : `free:${freeLoopBeats}`;
  const bloomNoteOptions = ORBIT_BLOOM_NOTE_OPTIONS.includes(orbit.config.notes.length as (typeof ORBIT_BLOOM_NOTE_OPTIONS)[number])
    ? ORBIT_BLOOM_NOTE_OPTIONS
    : [...ORBIT_BLOOM_NOTE_OPTIONS, orbit.config.notes.length].sort((left, right) => left - right);
  const quantizedOffsetOptions = ORBIT_QUANTIZED_OFFSET_OPTIONS
    .filter((division) => division >= orbit.config.notes.length || division === orbit.config.quantizedOffset);
  const snapMode = orbit.config.dragQuantize ? 'grid' : 'off';
  const applyInvert = () => {
    if (invertTarget === 'even') {
      orbit.invertEvenDirections();
      return;
    }
    if (invertTarget === 'odd') {
      orbit.invertOddDirections();
      return;
    }
    orbit.invertDirections();
  };

  React.useEffect(() => {
    if (config.globalOffset !== 0) orbit.updateConfig({ globalOffset: 0 });
  }, [config.globalOffset, orbit.updateConfig]);

  return (
    <div
      ref={rootRef}
      className="orbit-sequencer-root"
      style={{ '--lane-color': color } as React.CSSProperties}
      data-lane={laneIndex + 1}
    >
      <div className="orbit-sequencer-top">
        <span className="orbit-label">{TEXT_SYMBOLS.orbit} Orbit</span>
        {captureSlot ? (
          <div className="orbit-capture-row">
            {captureSlot}
          </div>
        ) : null}
        <button
          type="button"
          className={`orbit-toggle${orbit.config.spline.spinEnabled ? ' on' : ''}`}
          onClick={orbit.toggleSplineSpin}
        >
          {orbit.config.spline.spinEnabled ? 'SPIN: ON' : 'SPIN: OFF'}
        </button>
        <button
          type="button"
          className={`orbit-toggle${orbit.config.spline.spinDirection === 'ccw' ? ' on' : ''}`}
          onClick={orbit.toggleSplineDirection}
        >
          {orbit.config.spline.spinDirection === 'ccw' ? 'DIR: CCW' : 'DIR: CW'}
        </button>
        <button type="button" className="orbit-action" onClick={orbit.straightenSpline}>STRT</button>
        <label className="orbit-label">
          Loop
          <select
            className="orbit-select"
            value={loopValue}
            onChange={(event) => {
              if (event.target.value.startsWith('clock:')) {
                const percent = updateNumeric(event.target.value.slice('clock:'.length), 100);
                orbit.updateConfig({
                  clockMode: 'transport',
                  bpmPercent: Math.max(1, Math.min(800, Math.round(percent))),
                });
                return;
              }
              const loopBeats = updateNumeric(event.target.value.slice('free:'.length), freeLoopBeats);
              orbit.updateConfig({
                clockMode: 'freeBpmPercent',
                bpmPercent: loopBeatsToBpmPercent(loopBeats),
              });
            }}
          >
            <optgroup label="Clock">
              {clockRateOptions.map((percent) => {
                const clockedLoopBeats = orbitClockedLoopBeats(stepCount, clockDivision, tempoMultiplier, percent / 100);
                return (
                  <option key={percent} value={`clock:${percent}`}>
                    {formatClockRateLabel(percent)} ({formatLoopBeats(clockedLoopBeats)} beats)
                  </option>
                );
              })}
            </optgroup>
            <optgroup label="Free">
              {ORBIT_LOOP_BEAT_OPTIONS.map((beats) => (
                <option key={beats} value={`free:${beats}`}>{beats} beat{beats === 1 ? '' : 's'}</option>
              ))}
            </optgroup>
          </select>
        </label>
        <SequencerSlider
          className="orbit-bars-control"
          label="Bars" min={1} max={8} step={1} hero={color}
          value={orbit.config.triggerLineCount}
          onChange={value => orbit.setTriggerLineCount(value as OrbitTriggerLineCount)}
        />
        <button
          type="button"
          className={`orbit-toggle${orbit.config.quantizeToHarmony ? ' on' : ''}`}
          onClick={() => orbit.updateConfig({ quantizeToHarmony: !orbit.config.quantizeToHarmony })}
        >
          Pitch Snap
        </button>
        <button type="button" className="orbit-action" onClick={orbit.resetPhase}>Reset Phase</button>
        <label className="orbit-field compact">
          Orbit Pitch Min
          <input type="number" min={0} max={orbit.config.pitchRangeMax} step={1} value={orbit.config.pitchRangeMin}
            onChange={(event) => orbit.updateConfig({ pitchRangeMin: Math.max(0, Math.min(orbit.config.pitchRangeMax, Math.round(updateNumeric(event.target.value, orbit.config.pitchRangeMin)))) })}/>
        </label>
        <label className="orbit-field compact">
          Orbit Pitch Max
          <input type="number" min={orbit.config.pitchRangeMin} max={127} step={1} value={orbit.config.pitchRangeMax}
            onChange={(event) => orbit.updateConfig({ pitchRangeMax: Math.max(orbit.config.pitchRangeMin, Math.min(127, Math.round(updateNumeric(event.target.value, orbit.config.pitchRangeMax)))) })}/>
        </label>
      </div>

      <div className="orbit-bloom-tools">
        <label className="orbit-field compact">
          Nodes
          <select
            value={orbit.config.notes.length}
            onChange={(event) => orbit.setBloomNoteCount(updateNumeric(event.target.value, orbit.config.notes.length))}
          >
            {bloomNoteOptions.map((count) => (
              <option key={count} value={count}>{count}</option>
            ))}
          </select>
        </label>
        <label className="orbit-field compact">
          Shape
          <select
            value={orbit.config.constellationMode}
            onChange={(event) => orbit.setConstellationMode(event.target.value as OrbitConstellationMode)}
          >
            <option value="auto">Curated</option>
            <option value="golden">Golden Spiral</option>
            <option value="fibonacci">Shell</option>
            <option value="pythagorean">Lattice</option>
            <option value="harmonicRose">Rose</option>
            <option value="euclidean">Star</option>
          </select>
        </label>
        <button type="button" className="orbit-action primary" onClick={() => orbit.constellateNotes()}>Constellate</button>
        <label className="orbit-field compact">
          Invert
          <select
            value={invertTarget}
            onChange={(event) => setInvertTarget(event.target.value as OrbitInvertTarget)}
          >
            <option value="all">All</option>
            <option value="even">Even</option>
            <option value="odd">Odd</option>
          </select>
        </label>
        <button type="button" className="orbit-action" onClick={applyInvert}>Invert</button>
        <label className="orbit-field compact">
          Snap
          <select
            value={snapMode}
            onChange={(event) => {
              const enabled = event.target.value === 'grid';
              orbit.updateConfig({ dragQuantize: enabled });
            }}
          >
            <option value="off">Off</option>
            <option value="grid">Grid</option>
          </select>
        </label>
        <label className="orbit-field compact">
          Quantized Offset
          <select
            value={orbit.config.quantizedOffset}
            onChange={(event) => orbit.spaceNotesByQuantizedOffset(updateNumeric(event.target.value, orbit.config.quantizedOffset))}
          >
            {quantizedOffsetOptions.map((division) => (
              <option key={division} value={division}>1/{division}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="orbit-action"
          disabled={!orbit.config.dragQuantize}
          onClick={orbit.quantizeNotesToGrid}
        >
          Snap Nodes
        </button>
        <SequencerSlider hero={color}
          label="Speed Offset"
          min={-1}
          max={1}
          step={0.01}
          value={orbit.config.speedOffset}
          onChange={orbit.setSpeedOffset}
        />
        <SequencerSlider hero={color}
          label="Even Offset"
          min={-1}
          max={1}
          step={0.01}
          value={orbit.config.evenOffset}
          onChange={orbit.setEvenOffset}
        />
        <SequencerSlider hero={color}
          label="Free Offset"
          min={-1}
          max={1}
          step={0.01}
          value={orbit.config.freeOffset}
          onChange={orbit.setFreeOffset}
        />
      </div>

      <div className="orbit-main">
        <OrbitSequencerCanvas
          key={laneIndex}
          config={orbit.config}
          color={color}
          selectedNoteId={orbit.selectedNoteId}
          active={isRunning}
          runtimeVisualState={runtimeVisualState}
          onSelectNote={orbit.setSelectedNoteId}
          onAddNote={orbit.addNote}
          onMoveNote={orbit.moveNote}
          onUpdateSpline={orbit.updateSpline}
        />

        <div className="orbit-inspector">
          <div className="orbit-inspector-title">
            <span>Selected Node</span>
            <span>{selected ? noteLabel(selected) : scaleLabel}</span>
          </div>

          {selected ? (
            <>
              <div className="orbit-field-grid">
                <label className="orbit-field">
                  On
                  <select
                    value={selected.enabled ? 'on' : 'off'}
                    onChange={(event) => orbit.updateNote(selected.id, { enabled: event.target.value === 'on' })}
                  >
                    <option value="on">On</option>
                    <option value="off">Off</option>
                  </select>
                </label>
                <label className="orbit-field">
                  Direction
                  <select
                    value={selected.direction}
                    onChange={(event) => orbit.updateNote(selected.id, { direction: event.target.value as OrbitDirection })}
                  >
                    <option value="cw">CW</option>
                    <option value="ccw">CCW</option>
                  </select>
                </label>
                <label className="orbit-field">
                  Speed
                  <select
                    value={selected.speedMode}
                    onChange={(event) => {
                      const speedMode = event.target.value as OrbitSpeedMode;
                      orbit.updateNote(selected.id, { speedMode, speedValue: equivalentOrbitSpeedValue(selected.speedMode, selected.speedValue, speedMode) });
                    }}
                  >
                    <option value="syncDivisor">Divisor</option>
                    <option value="bpmPercent">BPM %</option>
                  </select>
                </label>
                <label className="orbit-field">
                  Value
                  <input
                    type="number"
                    min={selected.speedMode === 'syncDivisor' ? 0.125 : 1}
                    max={selected.speedMode === 'syncDivisor' ? 64 : 800}
                    step={selected.speedMode === 'syncDivisor' ? 0.125 : 1}
                    value={selected.speedValue}
                    onChange={(event) => {
                      const value = updateNumeric(event.target.value, selected.speedValue);
                      orbit.updateNote(selected.id, { speedValue: selected.speedMode === 'syncDivisor'
                        ? Math.max(0.125, Math.min(64, value)) : Math.max(1, Math.min(800, value)) });
                    }}
                  />
                </label>
                <label className="orbit-field">
                  Pitch
                  <select
                    value={selected.pitchMode}
                    onChange={(event) => orbit.updateNote(selected.id, { pitchMode: event.target.value as OrbitPitchMode })}
                  >
                    <option value="harmonyDegree">Degree</option>
                    <option value="harmonyBloom">Bloom</option>
                    <option value="fixedMidi">Fixed</option>
                    <option value="rangeSnap">Range</option>
                  </select>
                </label>
                {selected.pitchMode === 'rangeSnap' ? <>
                  <label className="orbit-field">
                    Pitch Min
                    <input type="number" min={0} max={selected.pitchRangeMax} step={1} value={selected.pitchRangeMin}
                      onChange={(event) => orbit.updateNote(selected.id, { pitchRangeMin: Math.max(0, Math.min(selected.pitchRangeMax, Math.round(updateNumeric(event.target.value, selected.pitchRangeMin)))) })}/>
                  </label>
                  <label className="orbit-field">
                    Pitch Max
                    <input type="number" min={selected.pitchRangeMin} max={127} step={1} value={selected.pitchRangeMax}
                      onChange={(event) => orbit.updateNote(selected.id, { pitchRangeMax: Math.max(selected.pitchRangeMin, Math.min(127, Math.round(updateNumeric(event.target.value, selected.pitchRangeMax)))) })}/>
                  </label>
                  <small className="orbit-field">Effective {formatMidiNoteName(effectivePitchBounds![0]!)}–{formatMidiNoteName(effectivePitchBounds![1]!)}</small>
                </> : <label className="orbit-field">
                  {selected.pitchMode === 'harmonyBloom' ? 'Scale Pos' : selected.pitchMode === 'harmonyDegree' ? 'Degree' : 'Note'}
                  <input
                    type="number"
                    min={selected.pitchMode === 'harmonyBloom' ? 8 : selected.pitchMode === 'harmonyDegree' ? 1 : 0}
                    max={selected.pitchMode === 'harmonyBloom' ? 100 : selected.pitchMode === 'harmonyDegree' ? 7 : 127}
                    value={selected.pitchMode === 'harmonyBloom' ? Math.round(selected.radiusNorm * 100) : selected.pitchMode === 'harmonyDegree' ? selected.harmonyDegree + 1 : Math.round(selected.midiNote)}
                    onChange={(event) => {
                      const fallback = selected.pitchMode === 'harmonyBloom'
                        ? selected.radiusNorm * 100
                        : selected.pitchMode === 'harmonyDegree'
                          ? selected.harmonyDegree + 1
                          : selected.midiNote;
                      const value = updateNumeric(event.target.value, fallback);
                      orbit.updateNote(selected.id, selected.pitchMode === 'harmonyBloom'
                        ? { radiusNorm: Math.max(0.08, Math.min(1, value / 100)) }
                        : selected.pitchMode === 'harmonyDegree'
                          ? { harmonyDegree: Math.max(0, Math.min(6, Math.round(value - 1))) }
                          : { midiNote: Math.max(0, Math.min(127, Math.round(value))) });
                    }}
                  />
                </label>}
                <label className="orbit-field">
                  Velocity Range
                  <select value={selected.velocityRangeEnabled ? 'range' : 'fixed'}
                    onChange={(event) => orbit.updateNote(selected.id, { velocityRangeEnabled: event.target.value === 'range' })}>
                    <option value="fixed">Fixed</option><option value="range">Range</option>
                  </select>
                </label>
                {selected.velocityRangeEnabled ? <>
                  <label className="orbit-field">
                    Velocity Min
                    <input type="number" min={0} max={selected.velocityMax} step={0.01} value={selected.velocityMin}
                      onChange={(event) => orbit.updateNote(selected.id, { velocityMin: Math.max(0, Math.min(selected.velocityMax, updateNumeric(event.target.value, selected.velocityMin))) })}/>
                  </label>
                  <label className="orbit-field">
                    Velocity Max
                    <input type="number" min={selected.velocityMin} max={1} step={0.01} value={selected.velocityMax}
                      onChange={(event) => orbit.updateNote(selected.id, { velocityMax: Math.max(selected.velocityMin, Math.min(1, updateNumeric(event.target.value, selected.velocityMax))) })}/>
                  </label>
                </> : <div className="orbit-field">
                  <SequencerSlider hero={color}
                    label="Velocity"
                    min={0}
                    max={1}
                    step={0.01}
                    value={selected.velocity}
                    onChange={(value) => orbit.updateNote(selected.id, { velocity: value })}
                  />
                </div>}
                <label className="orbit-field">
                  Gate Range
                  <select value={selected.gateRangeEnabled ? 'range' : 'fixed'}
                    onChange={(event) => orbit.updateNote(selected.id, { gateRangeEnabled: event.target.value === 'range' })}>
                    <option value="fixed">Fixed</option><option value="range">Range</option>
                  </select>
                </label>
                {selected.gateRangeEnabled ? <>
                  <label className="orbit-field">
                    Gate Min
                    <input type="number" min={0.05} max={selected.gateMaxBeats} step={0.05} value={selected.gateMinBeats}
                      onChange={(event) => orbit.updateNote(selected.id, { gateMinBeats: Math.max(0.05, Math.min(selected.gateMaxBeats, updateNumeric(event.target.value, selected.gateMinBeats))) })}/>
                  </label>
                  <label className="orbit-field">
                    Gate Max
                    <input type="number" min={selected.gateMinBeats} max={8} step={0.05} value={selected.gateMaxBeats}
                      onChange={(event) => orbit.updateNote(selected.id, { gateMaxBeats: Math.max(selected.gateMinBeats, Math.min(8, updateNumeric(event.target.value, selected.gateMaxBeats))) })}/>
                  </label>
                </> : <label className="orbit-field">
                  Gate
                  <input
                    type="number"
                    min={0.05}
                    max={8}
                    step={0.05}
                    value={selected.gateBeats}
                    onChange={(event) => orbit.updateNote(selected.id, { gateBeats: updateNumeric(event.target.value, selected.gateBeats) })}
                  />
                </label>}
                <div className="orbit-field">
                  <SequencerSlider hero={color}
                    label="Prob"
                    min={0}
                    max={1}
                    step={0.01}
                    value={selected.probability}
                    onChange={(value) => orbit.updateNote(selected.id, { probability: value })}
                  />
                </div>
                <div className="orbit-field">
                  <SequencerSlider hero={color}
                    label="Radius"
                    min={0.08}
                    max={1}
                    step={0.01}
                    value={selected.radiusNorm}
                    onChange={(value) => orbit.updateNote(selected.id, { radiusNorm: value })}
                  />
                </div>
              </div>
              <div className="orbit-actions">
                <button type="button" className="orbit-action primary" onClick={orbit.duplicateSelected}>Duplicate</button>
                <button type="button" className="orbit-action" onClick={orbit.deleteSelected}>Delete</button>
              </div>
            </>
          ) : (
            <div className="orbit-field">No node</div>
          )}
        </div>
      </div>

      <div className="orbit-node-list">
        {orbit.config.notes.map((note, index) => (
          <button
            key={note.id}
            type="button"
            className={[
              'orbit-node-chip',
              note.id === orbit.selectedNoteId ? 'active' : '',
              note.enabled ? '' : 'off',
            ].filter(Boolean).join(' ')}
            data-orbit-note-id={note.id}
            aria-pressed={note.id === orbit.selectedNoteId}
            onClick={() => orbit.setSelectedNoteId(note.id)}
          >
            {index + 1} {noteLabel(note)}
          </button>
        ))}
      </div>
    </div>
  );
}

export default OrbitSequencerBody;
