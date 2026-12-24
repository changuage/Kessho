import { useFrameChordName } from './useFrameChordName';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { SliderState } from '../state';
import { useSliderHelp } from '../SliderHelpOverlay';
import type { HarmonyState } from '../../audio/harmony';
import { type HarmonyLiveLayerChangeHandler, type HarmonyProjection } from '../../audio/harmony/harmonyProjection';
import { SCALE_FAMILIES } from '../../audio/scales';
import type { ProductManualSynthNote, ProductManualSynthSource } from '../../audio/product/ProductEngineTypes';
import type { ProductLiveNoteEvent } from '../../audio/product/liveNoteEvents';
import type { HarmonyProgression, ResolvedHarmonyFrame } from '../../audio/CoreProductHarmonyControl';
import { createFixedChord, createFollowChord, chordName, chordRootName, type Chord } from '../../audio/harmony/chord';
import { saveChordToPalette } from '../../audio/harmony/chordPalette';
import { BrainPads } from './BrainPads';
import { DEFAULT_HARMONY_SCALE_INTERVALS, HARMONY_SCALE_INTERVALS } from '../../audio/harmony/harmonyScaleIntervals';
import './HarmonyEnginePanel.css';
import LiveChordKeyboard from './live/LiveChordKeyboard';
import HarmonyOverviewSurface from './HarmonyOverviewSurface';
import { useLiveNoteInput } from '../keyboard/liveNoteInput';
import { readHarmonyAuditionSource, writeHarmonyAuditionSource } from './harmonyAuditionPreference';
import { harmonyAuditionVelocity } from './harmonyAuditionLevel';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
type HarmonyBank = 'A' | 'B';
const TENSION_CHARACTER_STOPS = [
  { value: 0, label: 'Resolved', description: 'major and pentatonic scales with simple chord shapes' },
  { value: 0.15, label: 'Dreamy', description: 'Lydian and Mixolydian colors with light suspensions' },
  { value: 0.25, label: 'Warm Min', description: 'minor pentatonic and Dorian warmth' },
  { value: 0.35, label: 'Melancholy', description: 'Aeolian minor color' },
  { value: 0.5, label: 'Dramatic', description: 'harmonic and melodic minor color' },
  { value: 0.7, label: 'Unsettled', description: 'mixed color and high-tension scale choices' },
  { value: 0.9, label: 'High', description: 'octatonic and Phrygian-dominant tension' },
] as const;

const AUDITION_SOURCE_OPTIONS: readonly { value: ProductManualSynthSource; label: string }[] = [
  { value: 'pad1', label: 'Pad 1' },
  { value: 'pad2', label: 'Pad 2' },
  { value: 'lead1', label: 'Lead 1' },
  { value: 'lead2', label: 'Lead 2' },
  { value: 'sample1', label: 'Sample 1' },
  { value: 'sample2', label: 'Sample 2' },
] as const;

export interface HarmonyEnginePanelProps {
  state: SliderState;
  harmonyState?: HarmonyState | null;
  /** Shared read-only Harmony context supplied by the runtime host. */
  harmonyProjection: HarmonyProjection;
  onStateChange?: React.Dispatch<React.SetStateAction<SliderState>>;
  onAuditionNote?: (note: ProductManualSynthNote) => void;
  onAuditionNotes?: (notes: readonly ProductManualSynthNote[]) => Promise<void>;
  onLiveNoteStart?: (event: ProductLiveNoteEvent) => Promise<void>;
  onLiveNoteStop?: (event: ProductLiveNoteEvent) => void;
  circle: React.ReactNode;
  keyMotion: React.ReactNode;
  tensionSlider: React.ReactNode;
  onHarmonyLiveLayerChange?: HarmonyLiveLayerChangeHandler;
  isRunning?: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function pitchClass(value: number): number {
  return ((Math.round(value) % 12) + 12) % 12;
}

function midiNoteName(value: number): string {
  const safe = clamp(Math.round(value), 0, 127);
  const note = NOTE_NAMES[safe % 12] ?? 'C';
  const octave = Math.floor(safe / 12) - 1;
  return `${note}${octave}`;
}

function noteName(value: number): string {
  return NOTE_NAMES[pitchClass(value)] ?? 'C';
}

function sourceLabel(source: ResolvedHarmonyFrame['activeSource'] | null): string {
  if (!source) return 'None';
  if (source === 'baseline') return 'Auto Harmony';
  if (source === 'manualControl') return 'Manual';
  if (source === 'presetMorph') return 'Morph';
  return source.charAt(0).toUpperCase() + source.slice(1);
}

function tensionCharacterFor(value: number): typeof TENSION_CHARACTER_STOPS[number] {
  const tension = clamp(value, 0, 1);
  return TENSION_CHARACTER_STOPS.reduce((best, item) => (
    Math.abs(item.value - tension) < Math.abs(best.value - tension) ? item : best
  ), TENSION_CHARACTER_STOPS[0]!);
}

function tensionScaleBandLabel(value: number): string {
  const tension = clamp(value, 0, 1);
  if (tension <= 0.1) return 'Major / Pent';
  if (tension <= 0.2) return 'Lydian / Mix';
  if (tension <= 0.3) return 'Min Pent / Dorian';
  if (tension <= 0.4) return 'Aeolian';
  if (tension <= 0.55) return 'Harm / Mel Min';
  if (tension <= 0.8) return 'Mixed High';
  return 'Oct / Phrygian';
}

function tensionChordBandLabel(value: number): string {
  const chordTension = (clamp(value, 0, 1) % 0.5) * 2;
  if (chordTension < 0.2) return 'Triads';
  if (chordTension < 0.4) return 'Sus / triads';
  if (chordTension < 0.6) return '7ths';
  if (chordTension < 0.8) return '9ths / add';
  return 'Clusters';
}

function progressionKey(bank: HarmonyBank): 'harmonyProgressionA' | 'harmonyProgressionB' {
  return bank === 'B' ? 'harmonyProgressionB' : 'harmonyProgressionA';
}

function auditionDurationMs(source: ProductManualSynthSource): number {
  if (source === 'lead1' || source === 'lead2') return 720;
  return source === 'sample1' || source === 'sample2' ? 1300 : 1600;
}

function frameChordTitle(frame: ResolvedHarmonyFrame): string {
  const chord = createFollowChord(frame.degree);
  return chordRootName(chord, frame.rootMidi, frame.scaleId) + ' ' + chordName(chord, frame.rootMidi, frame.scaleId);
}

function HarmonyNotePoolPills({ notes, compact = false }: { notes: readonly number[]; compact?: boolean }) {
  return (
    <div className={`harmony-note-pills${compact ? ' compact' : ''}`}>
      {notes.length > 0 ? notes.slice(0, compact ? 6 : 8).map((note) => (
        <span key={note}>{midiNoteName(note)}</span>
      )) : (
        <span className="empty">None</span>
      )}
    </div>
  );
}

function HarmonySourceBadge({ source }: { source: ResolvedHarmonyFrame['activeSource'] | null }) {
  return <span className={`harmony-source-badge source-${source ?? 'none'}`}>{sourceLabel(source)}</span>;
}

function harmonyHelpAttrs(helpKey: string, label?: string): Record<string, string> {
  return label
    ? { 'data-harmony-help-key': helpKey, 'data-harmony-help-label': label }
    : { 'data-harmony-help-key': helpKey };
}

function findHarmonyHelpElement(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null;
  return target.closest('[data-harmony-help-key]');
}

function HarmonyStatusTile({
  label,
  title,
  notes,
  source,
  meta,
  helpKey,
  helpLabel,
  locked = false,
  onClick,
}: {
  label: string;
  title: string;
  notes?: readonly number[];
  source?: ResolvedHarmonyFrame['activeSource'] | null;
  meta?: string;
  helpKey?: string;
  helpLabel?: string;
  locked?: boolean;
  onClick?: () => void;
}) {
  const helpProps = helpKey ? harmonyHelpAttrs(helpKey, helpLabel) : {};
  const body = (
    <>
      <span className="harmony-status-label">{label}</span>
      <strong>{title}</strong>
      {notes ? <HarmonyNotePoolPills notes={notes} compact /> : <em>{meta}</em>}
      {source !== undefined && <HarmonySourceBadge source={source} />}
      {locked && <small>Locked during morph</small>}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className={`harmony-status-tile clickable${locked ? ' locked' : ''}`} onClick={onClick} {...helpProps}>
        {body}
      </button>
    );
  }
  return <div className={`harmony-status-tile${locked ? ' locked' : ''}`} {...helpProps}>{body}</div>;
}

function HarmonySummaryCard({
  bank,
  rootLabel,
  scaleName,
  resolvedFrame,
  manualLocked,
  chordSequenceEnabled,
  tension,
  rootNote,
  scaleMode,
  manualScale,
  onTensionChange,
  onRootNoteChange,
  onScaleModeChange,
  onManualScaleChange,
  tensionSlider,
}: {
  bank: HarmonyBank;
  rootLabel: string;
  scaleName: string;
  resolvedFrame: ResolvedHarmonyFrame;
  manualLocked: boolean;
  chordSequenceEnabled: boolean;
  tension: number;
  rootNote: number;
  scaleMode: string;
  manualScale: string;
  onTensionChange?: (tension: number) => void;
  onRootNoteChange?: (rootNote: number) => void;
  onScaleModeChange?: (mode: string) => void;
  onManualScaleChange?: (scale: string) => void;
  tensionSlider: React.ReactNode;
}) {
  const tensionCharacter = tensionCharacterFor(tension);
  const scaleBand = tensionScaleBandLabel(tension);
  const chordBand = tensionChordBandLabel(tension);
  const controlMeta = manualLocked
    ? 'Endpoint edits unavailable'
    : resolvedFrame.activeStepIndex !== null
      ? `Step ${resolvedFrame.activeStepIndex + 1}`
      : chordSequenceEnabled
        ? 'Sequence armed'
        : 'Using auto harmony';

  return (
    <div className="harmony-summary-card">
      <div className="harmony-engine-header">
        <div>
          <div className="harmony-engine-title">Chord Harmony</div>
          <div className="harmony-engine-meta">
            {rootLabel} {scaleName} · Bank {bank} · Morph {Math.round(resolvedFrame.morphPercent)}%
          </div>
        </div>
      </div>
      <div className="harmony-tension-strip" title={`Tension still drives scale selection and chord complexity. Scale: ${scaleBand}. Chords: ${chordBand}. Character: ${tensionCharacter.label} (${tensionCharacter.description}).`}>
        <fieldset disabled={!onTensionChange}>{tensionSlider}</fieldset>
        <div className="harmony-tension-character" {...harmonyHelpAttrs('harmonyTensionCharacter')}>
          <span>Scale</span>
          <strong>{scaleBand}</strong>
          <span>Chords</span>
          <strong>{chordBand}</strong>
        </div>
        <div className="harmony-tension-stops" aria-label="Tension character stops">
          {TENSION_CHARACTER_STOPS.map((item) => (
            <button
              key={item.label}
              type="button"
              className={item.label === tensionCharacter.label ? 'active' : ''}
              onClick={onTensionChange ? () => onTensionChange(item.value) : undefined}
              disabled={!onTensionChange}
              title={`${item.label}: ${item.description}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div className="harmony-palette-strip">
        <div className="harmony-palette-row">
          <label className="harmony-palette-select" {...harmonyHelpAttrs('harmonyRootNote')}>
            <span>Root</span>
            <select value={rootNote} onChange={onRootNoteChange ? (e) => onRootNoteChange(Number(e.target.value)) : undefined} disabled={!onRootNoteChange}>
              {NOTE_NAMES.map((name, i) => <option key={i} value={i}>{name}</option>)}
            </select>
          </label>
          <label className="harmony-palette-select" {...harmonyHelpAttrs('harmonyScaleMode')}>
            <span>Scale</span>
            <select value={scaleMode} onChange={onScaleModeChange ? (e) => onScaleModeChange(e.target.value) : undefined} disabled={!onScaleModeChange}>
              <option value="auto">Auto</option>
              <option value="manual">Manual</option>
            </select>
          </label>
          {scaleMode === 'manual' && (
            <label className="harmony-palette-select harmony-palette-select--wide" {...harmonyHelpAttrs('harmonyManualScale')}>
              <span>Family</span>
              <select value={manualScale} onChange={onManualScaleChange ? (e) => onManualScaleChange(e.target.value) : undefined} disabled={!onManualScaleChange}>
                {SCALE_FAMILIES.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
              </select>
            </label>
          )}
        </div>
      </div>
      <div className="harmony-summary-grid">
        <HarmonyStatusTile
          label="Now"
          title={frameChordTitle(resolvedFrame)}
          notes={resolvedFrame.currentNotePool}
          source={resolvedFrame.activeSource}
          helpKey="harmonySummaryNow"
        />
        <HarmonyStatusTile
          label="Next"
          title={resolvedFrame.nextStepIndex !== null ? `Step ${resolvedFrame.nextStepIndex + 1}` : sourceLabel(resolvedFrame.nextSource)}
          notes={resolvedFrame.nextNotePool}
          source={resolvedFrame.nextSource}
          helpKey="harmonySummaryNext"
        />
        <HarmonyStatusTile
          label="Control"
          title={sourceLabel(resolvedFrame.activeSource)}
          meta={controlMeta}
          locked={manualLocked}
          helpKey="harmonySummaryControl"
        />
      </div>
    </div>
  );
}

export function HarmonyEnginePanel({
  state, harmonyProjection: projection, onStateChange, onAuditionNote, onLiveNoteStart,
  onLiveNoteStop, circle, keyMotion, tensionSlider, onHarmonyLiveLayerChange,
}: HarmonyEnginePanelProps) {
  const [auditionSource, setAuditionSource] = useState<ProductManualSynthSource>(readHarmonyAuditionSource);
  const { announceHelp } = useSliderHelp();
  const lastHelpTargetRef = useRef<string>('');
  useEffect(() => writeHarmonyAuditionSource(auditionSource), [auditionSource]);

  const announceHarmonyHelp = useCallback((target: EventTarget | null) => {
    const helpElement = findHarmonyHelpElement(target);
    if (!helpElement) return;
    const helpKey = helpElement.dataset.harmonyHelpKey;
    if (!helpKey) return;
    const helpLabel = helpElement.dataset.harmonyHelpLabel;
    const helpToken = `${helpKey}\u0000${helpLabel ?? ''}`;
    if (lastHelpTargetRef.current === helpToken) return;
    lastHelpTargetRef.current = helpToken;
    announceHelp(helpKey, helpLabel ? { page: 'global', label: helpLabel } : { page: 'global' });
  }, [announceHelp]);

  const [auditionError, setAuditionError] = useState<string | null>(null);
  const liveNoteHandlers = (failure: string) => ({
    start: onLiveNoteStart ?? (async (event: ProductLiveNoteEvent) => {
      onAuditionNote?.({
        source: event.instrument as ProductManualSynthSource,
        midi: event.note,
        velocity: event.velocity,
        durationMs: auditionDurationMs(event.instrument as ProductManualSynthSource),
      });
    }),
    stop: onLiveNoteStop ?? (() => undefined),
    onStartFailure: ({ error }: { error: Error }) => setAuditionError(`${failure}: ${error.message}`),
  });
  const liveNoteInput = useLiveNoteInput(liveNoteHandlers('Could not start preview'));
  const frame = projection.underlyingFrame;
  const currentChord = useFrameChordName(frame);
  const progression = projection.canonicalProgression;
  const editable = projection.authoringAvailable && !!onStateChange;
  const patch = (change: Partial<SliderState>) => {
    if (editable) onStateChange(previous => ({ ...previous, ...change }));
  };
  const commitProgression = (next: HarmonyProgression) => {
    patch({ [progressionKey(projection.bank)]: next });
  };
  const play = (destination: Chord, latched = true) => {
    if (projection.liveAvailable) onHarmonyLiveLayerChange?.({
      kind: 'harmony-live', rootOffset: projection.liveLayer?.rootOffset ?? 0, destination, latched,
    });
  };
  const release = () => onHarmonyLiveLayerChange?.(null);
  const playNotes = (notes: readonly number[]) => {
    if (notes.length) play(createFixedChord(notes.slice(0, 8).map(midi => ({ midi }))), false);
  };
  const held = useRef(new Map<string, number>());
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const palette = state.harmonyPalette ?? [];
  return (
    <div className="harmony-engine-panel"
      onMouseOver={event => announceHarmonyHelp(event.target)}
      onPointerDownCapture={event => announceHarmonyHelp(event.target)}
      onFocusCapture={event => announceHarmonyHelp(event.target)}>
      {auditionError && <div role="alert">{auditionError}</div>}
      <HarmonyOverviewSurface
        progression={progression} keyRoot={frame.rootMidi} scaleId={frame.scaleId}
        currentIndex={projection.position.eventIndex} currentChord={currentChord} readOnly={!editable}
        palette={palette} onPaletteChange={editable ? harmonyPalette => patch({ harmonyPalette }) : undefined}
        fallbackDegree={frame.degree} onProgressionChange={commitProgression}
        onPlayStart={playNotes} onPlayRelease={release}
        onPlayChord={projection.liveAvailable ? play : undefined}
        keyMotion={keyMotion}
        performance={(place, selected) => <div className="harmony-performance">
          <div className="harmony-circle">{circle}</div>
          <BrainPads projection={projection} palette={palette} place={place} selected={selected} play={play}
            release={() => onHarmonyLiveLayerChange?.(null, { explicitStop: true })}
            save={chord => patch({ harmonyPalette: saveChordToPalette(palette, chord).palette })} />
        </div>}
        generate={<>
          <HarmonySummaryCard
            bank={projection.bank} rootLabel={noteName(frame.rootMidi)} scaleName={projection.engine.scaleName}
            resolvedFrame={frame} manualLocked={!editable} chordSequenceEnabled={progression.enabled}
            tension={projection.tension} rootNote={state.rootNote} scaleMode={state.scaleMode} manualScale={state.manualScale}
            onTensionChange={editable ? tension => patch({ tension }) : undefined}
            onRootNoteChange={editable ? rootNote => patch({ rootNote, cofCurrentStep: 0 }) : undefined}
            onScaleModeChange={editable ? mode => patch({ scaleMode: mode as SliderState['scaleMode'] }) : undefined}
            onManualScaleChange={editable ? manualScale => patch({ manualScale }) : undefined}
            tensionSlider={tensionSlider}
          />
          <details onToggle={event => setKeyboardOpen(event.currentTarget.open)}>
            <summary>Live keyboard</summary>
            <label>Preview sound <select value={auditionSource} onChange={event => setAuditionSource(event.target.value as ProductManualSynthSource)}>
              {AUDITION_SOURCE_OPTIONS.map(option => <option value={option.value} key={option.value}>{option.label}</option>)}
            </select></label>
            {keyboardOpen && <LiveChordKeyboard scope={{ kind: 'harmony-live' }}
              disabled={!projection.liveAvailable} rootNote={frame.rootMidi} scaleRootMidi={frame.rootMidi}
              scaleIntervals={HARMONY_SCALE_INTERVALS[frame.scaleId] ?? DEFAULT_HARMONY_SCALE_INTERVALS}
              semanticNotes={projection.activeFrame.currentNotePool}
              onNoteDown={(midi, velocity, source) => {
                setAuditionError(null);
                const id = 'harmony-live:' + source + ':' + midi;
                held.current.set(id, midi);
                playNotes([...held.current.values()]);
                if (source !== 'midi') liveNoteInput.noteOn(id, {
                  source: source === 'qwerty' ? 'computer-keyboard' : 'ui-pad',
                  instrument: auditionSource, note: midi, velocity: harmonyAuditionVelocity(auditionSource, velocity),
                });
              }}
              onNoteUp={(midi, source) => {
                const id = 'harmony-live:' + source + ':' + midi;
                if (source !== 'midi') liveNoteInput.noteOff(id);
                if (!held.current.delete(id)) return;
                if (held.current.size) playNotes([...held.current.values()]);
                else release();
              }}
              onReleaseAll={() => {
                liveNoteInput.releaseAll();
                if (held.current.size) release();
                held.current.clear();
              }}
            />}
          </details>
        </>}
      />
    </div>
  );
}

export default HarmonyEnginePanel;
