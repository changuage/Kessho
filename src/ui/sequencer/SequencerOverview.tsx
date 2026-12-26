import { useElementWidth } from '../sliderSystem/useElementWidth';
import { probabilityKey } from './lanes/stepGestures';
import React, { useEffect, useRef, useState } from 'react';
import { subscribeProductInteractionEvents } from '../../audio/productInteractionEventStore';
import { formatMidiNoteName } from './anchorWalkerMath';
import { appendRecentNotes, type RecentNotes } from './sequencerActivity';
import { probabilityFromDrag } from './lanes/stepOverlayCells';
import './sequencerOverview.css';

export type OverviewSlotType = 'euclid' | 'anchorWalker' | 'orbit' | 'random';
export type OverviewRandomMode = 'chords' | 'notes';

const TYPE_OPTIONS: ReadonlyArray<{ value: OverviewSlotType; label: string }> = [
  { value: 'euclid', label: 'Steps' },
  { value: 'anchorWalker', label: 'Walker' },
  { value: 'orbit', label: 'Orbit' },
  { value: 'random', label: 'Random' },
];

export interface SequencerOverviewRow {
  index: number;
  partId: number;
  name: string;
  color: string;
  enabled: boolean;
  solo: boolean;
  /** Another row is soloed, so this one is not heard. */
  dimmed: boolean;
  sound: string;
  brainToggle?: React.ReactNode;
  /** A kit has multiple voices in place of a single sound destination. */
  kitSetup?: React.ReactNode;
  generator?: boolean;
  /** Walker layers routed to other sounds, shown as "+N" beside the sound. */
  extraRoutes: number;
  type: OverviewSlotType;
  randomMode: OverviewRandomMode;
  /** Steps rows only: the variation playing, from the variations that exist. */
  variation: { value: string; options: readonly string[]; chained: boolean } | null;
  /** Trigger toggles, for Steps and step-grid Walker rows. */
  steps: { pattern: readonly boolean[]; playhead: number; probability?: readonly number[]; locked?: boolean } | null;
  /** One macro for generator rows. */
  macro: React.ReactNode;
  /** Print progress and Keep / Discard, only while this row is printing. */
  printStrip: React.ReactNode;
}

export interface SequencerOverviewProps {
  rows: readonly SequencerOverviewRow[];
  showActivity: boolean;
  soundOptions: ReadonlyArray<{ value: string; label: string; color?: string }>;
  /** The sequencer chain rail, shown above the rows. */
  chainRail?: React.ReactNode;
  /** Print is unavailable (no runtime, or another take is in progress). */
  printDisabled: boolean;
  printTitle?: string;
  onOpen: (row: number) => void;
  onToggleEnabled: (row: number) => void;
  onToggleSolo: (row: number) => void;
  onSound: (row: number, sound: string) => void;
  onType: (row: number, type: OverviewSlotType) => void;
  onRandomMode: (row: number, mode: OverviewRandomMode) => void;
  onVariation: (row: number, variation: string) => void;
  onStep: (row: number, step: number) => void;
  onSetProbability?: (row: number, step: number, probability: number) => void;
  onPrint: (row: number) => void;
}

/** All six slots, one compact row each, shaped by what each type uses. Selecting a row's name opens it in Part. */
export const SequencerOverview: React.FC<SequencerOverviewProps> = ({
  rows, soundOptions, chainRail, printDisabled, printTitle, showActivity,
  onOpen, onToggleEnabled, onToggleSolo, onSound, onType, onRandomMode, onVariation, onStep, onSetProbability, onPrint,
}) => {
  const panel = useRef<HTMLDivElement>(null);
  const width = useElementWidth(panel);
  const [settings, setSettings] = useState<number | null>(null);
  const [firstSteps, setFirstSteps] = useState<Record<number, number>>({});
  // Reserve space for the range picker only when the full pattern won't fit.
  // Paging affects the visible buttons alone, never the sequencer cursor.
  const compact = width > 0 && width < 660;
  const [touch] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);
  const pitch = compact || touch ? 46 : 34;
  // One gesture for the whole grid. Pointer capture keeps a drag on its starting cell.
  const suppressClick = useRef(false);
  const drag = useRef<{ id: number; x: number; y: number; initial: number; last: number; moved: boolean } | null>(null);
  const [recent, setRecent] = useState<RecentNotes>({});
  const activityMask = showActivity ? rows.reduce((mask, row) =>
    !row.steps && row.enabled && !row.dimmed ? mask | (1 << row.index) : mask, 0) : 0;
  const identities = rows.map(row => [row.partId, row.type, row.randomMode].join('/')).join(',');
  useEffect(() => {
    setRecent({});
    if (!activityMask) return;
    return subscribeProductInteractionEvents(events => {
      setRecent(previous => appendRecentNotes(previous, events, activityMask));
    });
  }, [activityMask, identities]);

  return (
    <div className="sov" ref={panel}>
      {chainRail}
      {rows.map((row) => {
        const sound = soundOptions.find((option) => option.value === row.sound);
        const narrow = compact && !row.kitSetup;
        const showSettings = !narrow || settings === row.partId;
        const count = row.steps?.pattern.length ?? 0;
        const paged = !row.kitSetup && width > 0 && count * pitch - 2 > width;
        const size = paged ? Math.max(4, Math.floor((width - 80) / (4 * pitch)) * 4) : Math.max(1, count);
        const first = paged ? Math.floor(Math.min(firstSteps[row.partId] ?? 0, count - 1) / size) * size : 0;
        return (
          <section
            key={row.partId}
            className={`sov-row${row.enabled ? '' : ' off'}${row.dimmed ? ' dim' : ''}`}
            style={{ '--sc': row.color } as React.CSSProperties}
            aria-label={row.name}
            data-row={row.index}
            data-layout={row.kitSetup ? 'kit' : narrow ? 'compact' : 'wide'}
          >
            <div className="sov-head">
              <button
                type="button"
                className="sov-name"
                aria-label={`Open ${row.name} in Part`}
                onClick={() => onOpen(row.index)}
              >
                {row.name}
              </button>
              {narrow && (
                <button type="button" className="sov-btn sov-summary" aria-expanded={showSettings}
                  aria-label={`${row.name} settings, ${sound?.label ?? row.sound}, ${row.type}`}
                  onClick={() => setSettings(showSettings ? null : row.partId)}>
                  <span>{TYPE_OPTIONS.find(option => option.value === row.type)?.label}
                    {row.type === 'random' ? (row.randomMode === 'notes' ? ' · Notes' : ' · Chords') : ''}</span>
                  <span>{sound?.label ?? row.sound}{row.extraRoutes ? ' +' + row.extraRoutes : ''} ▾</span>
                </button>
              )}
              <button
                type="button"
                className="sov-btn"
                aria-pressed={row.enabled}
                aria-label={`${row.name} on`}
                onClick={() => onToggleEnabled(row.index)}
              >
                {row.enabled ? 'On' : 'Off'}
              </button>
              <button
                type="button"
                className="sov-btn"
                aria-pressed={row.solo}
                aria-label={`Solo ${row.name}`}
                onClick={() => onToggleSolo(row.index)}
              >
                S
              </button>
              {row.variation ? (
                <select
                  className="sov-select sov-variation"
                  aria-label={`${row.name} variation`}
                  value={row.variation.chained ? 'chain' : row.variation.value}
                  disabled={row.variation.chained || row.variation.options.length < 2}
                  onChange={(event) => onVariation(row.index, event.target.value)}
                >
                  {row.variation.chained ? <option value="chain">Chain</option> : null}
                  {row.variation.options.map((id) => <option key={id} value={id}>{id}</option>)}
                </select>
              ) : null}
              <button
                type="button"
                className="sov-btn"
                aria-label={`${row.type === 'euclid' && !row.generator ? 'Record' : 'Print'} ${row.name}`}
                title={printTitle}
                disabled={printDisabled}
                onClick={() => onPrint(row.index)}
              >
                {row.type === 'euclid' && !row.generator ? 'Record' : 'Print'}
              </button>
            </div>
            {showSettings && <div className="sov-setup">
              {row.kitSetup ?? <>
              <span className="sov-sound">
                <select
                  className="sov-select"
                  aria-label={`${row.name} sound`}
                  value={row.sound}
                  style={sound?.color ? { color: sound.color } : undefined}
                  onChange={(event) => onSound(row.index, event.target.value)}
                >
                  {soundOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
                {row.extraRoutes > 0 ? (
                  <span className="sov-extra" title={`${row.extraRoutes} Walker layer${row.extraRoutes === 1 ? '' : 's'} play other sounds`}>
                    +{row.extraRoutes}
                  </span>
                ) : null}
              </span>
              <select
                className="sov-select"
                aria-label={`${row.name} type`}
                value={row.type}
                onChange={(event) => onType(row.index, event.target.value as OverviewSlotType)}
              >
                {TYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
              {row.type === 'random' ? (
                <select
                  className="sov-select"
                  aria-label={`${row.name} random mode`}
                  value={row.randomMode}
                  onChange={(event) => onRandomMode(row.index, event.target.value as OverviewRandomMode)}
                >
                  <option value="chords">Chords</option>
                  <option value="notes">Notes</option>
                </select>
              ) : null}
              {row.brainToggle}
              </>}
            </div>}
            {row.steps || row.macro ? (
              <div className="sov-play">
                {row.steps ? (
                  <div className="sov-steps" role="group" aria-label={`${row.name} triggers`}>
                    {paged && <select className="sov-select" aria-label={row.name + ' visible triggers'}
                      value={first} onChange={event => {
                        const start = Number(event.currentTarget.value);
                        setFirstSteps(previous => ({ ...previous, [row.partId]: start }));
                      }}>
                      {Array.from({ length: Math.ceil(count / size) }, (_, index) => {
                        const start = index * size;
                        return <option key={start} value={start}>{start + 1}–{Math.min(count, start + size)}</option>;
                      })}
                    </select>}
                    {row.steps.pattern.map((hit, step) => {
                      if (step < first || step >= first + size) return null;
                      const probability = row.steps!.probability?.[step] ?? 1;
                      const editable = hit && !!row.steps!.probability && !!onSetProbability;
                      return <button
                        key={step}
                        type="button"
                        className={`sov-step${step === row.steps!.playhead ? ' playing' : ''}`}
                        aria-pressed={hit}
                        aria-label={`${row.name} trigger ${step + 1}`}
                        disabled={row.steps!.locked}
                        style={editable ? { touchAction: 'pan-y' } : undefined}
                        title={editable ? `Probability ${Math.round(probability * 100)}%` : undefined}
                        onPointerDown={event => {
                          if (!event.isPrimary || event.button !== 0) return;
                          suppressClick.current = false;
                          drag.current = null;
                          if (!editable) return;
                          event.currentTarget.setPointerCapture(event.pointerId);
                          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY,
                            initial: probability, last: probability, moved: false };
                        }}
                        onPointerMove={event => {
                          const start = drag.current;
                          if (!start || start.id !== event.pointerId || !event.buttons) return;
                          const deltaX = event.clientX - start.x;
                          const deltaY = event.clientY - start.y;
                          const { pointerType } = event;
                          if (!start.moved && pointerType === 'touch' && Math.abs(deltaX) <= Math.abs(deltaY)) return;
                          const probabilityDelta = pointerType === 'touch' ? deltaX : -deltaY;
                          if (!start.moved && Math.abs(probabilityDelta) < 5) return;
                          start.moved = true;
                          const next = probabilityFromDrag(start.initial, probabilityDelta);
                          if (next === start.last) return;
                          start.last = next;
                          onSetProbability?.(row.index, step, next);
                        }}
                        onKeyDown={event => {
                          if (editable) probabilityKey(event, probability, next => onSetProbability?.(row.index, step, next));
                        }}
                        onPointerUp={event => {
                          const start = drag.current;
                          if (start?.id !== event.pointerId) return;
                          suppressClick.current = start.moved;
                          if (start.moved) {
                            const delta = event.pointerType === 'touch' ? event.clientX - start.x : start.y - event.clientY;
                            const next = probabilityFromDrag(start.initial, delta);
                            if (next !== start.last) onSetProbability?.(row.index, step, next);
                          }
                          drag.current = null;
                        }}
                        onPointerCancel={() => { drag.current = null; }}
                        onLostPointerCapture={event => {
                          if (drag.current?.id === event.pointerId) drag.current = null;
                        }}
                        onClick={event => {
                          if (event.detail === 0 || !suppressClick.current) onStep(row.index, step);
                          suppressClick.current = false;
                        }}
                      >{editable && probability < 1 ? Math.round(probability * 100) : null}</button>;
                    })}
                  </div>
                ) : null}
                {!row.steps && !row.kitSetup && (
                  <div className="sov-recent" role="group" aria-label={row.name + ' recent notes'}>
                    {(recent[row.index] ?? []).map((pitch, index) => (
                      <span key={index}>{formatMidiNoteName(pitch)}</span>
                    ))}
                  </div>
                )}
                {row.macro ? <div className="sov-macro">{row.macro}</div> : null}
              </div>
            ) : null}
            {row.printStrip ? <div className="sov-print">{row.printStrip}</div> : null}
          </section>
        );
      })}
    </div>
  );
};

export default SequencerOverview;
