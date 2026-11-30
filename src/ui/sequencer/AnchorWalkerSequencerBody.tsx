import React, { useEffect, useRef, useState } from 'react';
import type { HarmonyState } from '../../audio/harmony';
import { TEXT_SYMBOLS } from '../../designSystem/textSymbols';
import { ChordSegment } from '../harmony/chord/ChordEditor';
import {
  DEFAULT_WALKER_AUTO_RATE,
  WALK_FEELS,
  WALK_RATES,
  type AnchorWalkerConfig,
  type AnchorWalkerLayerConfig,
  type AnchorWalkerPerformanceEvent,
  type AnchorWalkerRuntimeViewState,
  type WalkFeel,
  type WalkRate,
  type WalkerTriggerMode,
} from './anchorWalkerTypes';
import { formatPitchClassName } from './anchorWalkerMath';
import AnchorWalkerKeyboardVisualizer from './AnchorWalkerKeyboardVisualizer';
import { useAnchorWalkerSequencer } from './useAnchorWalkerSequencer';
import './AnchorWalkerSequencer.css';

interface AnchorWalkerSequencerBodyProps {
  config: AnchorWalkerConfig;
  laneIndex: number;
  color: string;
  harmonyState?: HarmonyState | null;
  runtimeState?: AnchorWalkerRuntimeViewState | null;
  captureSlot?: React.ReactNode;
  /** Shown beneath the Walker surface; the step grid passes its Trigger and Probability lanes here. */
  children?: React.ReactNode;
  onChange: (config: AnchorWalkerConfig) => void;
  onPerformanceEvent?: (event: AnchorWalkerPerformanceEvent) => void;
}

const TRIGGER_OPTIONS: ReadonlyArray<{ id: WalkerTriggerMode; label: string; ariaLabel: string }> = [
  { id: 'gestureHold', label: 'Hold', ariaLabel: 'Hold: walks while a gesture is held' },
  { id: 'stepGrid', label: 'Grid', ariaLabel: "Grid: walks on the slot's trigger steps" },
  { id: 'autoClock', label: 'Auto', ariaLabel: 'Auto: walks on its own clock' },
];

const FEEL_LABELS: Record<WalkFeel, string> = { straight: 'Straight', dotted: 'Dotted', triplet: 'Triplet' };

/** Product source ids; 'follow' plays the slot's own sound. */
const LAYER_SOUND_OPTIONS: ReadonlyArray<{ value: AnchorWalkerLayerConfig['targetSourceId']; label: string }> = [
  { value: 'follow', label: 'Follow slot' },
  { value: 1, label: 'Pad 1' },
  { value: 2, label: 'Pad 2' },
  { value: 3, label: 'Lead 1' },
  { value: 4, label: 'Lead 2' },
  { value: 6, label: 'Sample 1' },
  { value: 8, label: 'Sample 2' },
];

const GESTURE_BUTTONS = [
  { delta: 4, label: '+5th', shortcut: 'H' },
  { delta: -2, label: '-3rd', shortcut: 'S' },
  { delta: 2, label: '+3rd', shortcut: 'G' },
  { delta: -1, label: '-2nd', shortcut: 'D' },
  { delta: 1, label: '+2nd', shortcut: 'F' },
  { delta: -4, label: '-5th', shortcut: 'A' },
] as const;

const KEYBOARD_GESTURES: Readonly<Record<string, number>> = {
  a: -4,
  s: -2,
  d: -1,
  f: 1,
  g: 2,
  h: 4,
};

const PITCH_CLASSES = Array.from({ length: 12 }, (_, index) => index);

function layerSummary(layer: AnchorWalkerConfig['layers'][number]): string {
  if (layer.tuning === 'diatonicOffset') return `${layer.diatonicOffset >= 0 ? '+' : ''}${layer.diatonicOffset} deg`;
  return `${layer.transposeSemitones >= 0 ? '+' : ''}${layer.transposeSemitones} st`;
}

export function AnchorWalkerSequencerBody({
  config,
  laneIndex,
  color,
  harmonyState,
  runtimeState,
  captureSlot,
  children,
  onChange,
  onPerformanceEvent,
}: AnchorWalkerSequencerBodyProps) {
  const walker = useAnchorWalkerSequencer({ config, harmonyState, onChange, onPerformanceEvent, runtimeState });
  const gestureDownRef = useRef(walker.gestureDown);
  const gestureUpRef = useRef(walker.gestureUp);
  const latchManualAnchorRef = useRef(walker.latchManualAnchor);
  const releaseManualAnchorRef = useRef(walker.releaseManualAnchor);
  const heldKeysRef = useRef(new Set<string>());
  // Pointer capture does not guarantee a final pointerup when the surface is
  // unmounted (for example, while navigating away). Keep ownership locally so
  // cleanup can always release a held Walker gesture.
  const heldPointersRef = useRef(new Set<number>());
  const [activeGestureDeltas, setActiveGestureDeltas] = useState<Set<number>>(() => new Set());
  gestureDownRef.current = walker.gestureDown;
  gestureUpRef.current = walker.gestureUp;
  latchManualAnchorRef.current = walker.latchManualAnchor;
  releaseManualAnchorRef.current = walker.releaseManualAnchor;
  const chordLabel = harmonyState
    ? (walker.config.snapSource === 'customPitchClasses' ? 'Custom Scale' : harmonyState.scaleFamily.name)
    : 'Harmony';

  useEffect(() => {
    const editableSelector = 'input, select, textarea, [contenteditable="true"]';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest(editableSelector)) return;
      if (event.code === 'Space' && config.anchorSource === 'manualLatch') {
        if (heldKeysRef.current.has('space')) return;
        heldKeysRef.current.add('space');
        latchManualAnchorRef.current();
        event.preventDefault();
        return;
      }
      const key = event.key.toLowerCase();
      const delta = KEYBOARD_GESTURES[key];
      if (delta == null || heldKeysRef.current.has(key)) return;
      heldKeysRef.current.add(key);
      setActiveGestureDeltas((current) => {
        const next = new Set(current);
        next.add(delta);
        return next;
      });
      gestureDownRef.current(delta);
      event.preventDefault();
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') {
        if (!heldKeysRef.current.delete('space')) return;
        if (config.anchorSource === 'manualLatch' && heldPointersRef.current.size === 0) {
          releaseManualAnchorRef.current();
          event.preventDefault();
        }
        return;
      }
      const key = event.key.toLowerCase();
      if (!heldKeysRef.current.delete(key)) return;
      const delta = KEYBOARD_GESTURES[key];
      if (delta == null) return;
      setActiveGestureDeltas((current) => {
        const next = new Set(current);
        next.delete(delta);
        return next;
      });
      if (heldKeysRef.current.size === 0 && heldPointersRef.current.size === 0) {
        gestureUpRef.current(delta);
      }
      event.preventDefault();
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      if (heldKeysRef.current.size > 0 || heldPointersRef.current.size > 0) {
        gestureUpRef.current();
        heldKeysRef.current.clear();
        heldPointersRef.current.clear();
        setActiveGestureDeltas(new Set());
      }
    };
  }, [config.anchorSource]);

  const markGestureActive = (delta: number, active: boolean) => {
    setActiveGestureDeltas((current) => {
      const next = new Set(current);
      if (active) next.add(delta);
      else next.delete(delta);
      return next;
    });
  };

  const setTriggerMode = (triggerMode: WalkerTriggerMode) => {
    walker.updateConfig({
      triggerMode,
      mode: 'hybrid',
      ...(triggerMode === 'autoClock' && walker.config.autoRate === 'off' ? { autoRate: DEFAULT_WALKER_AUTO_RATE } : {}),
    });
  };

  const setLayerSound = (index: number, targetSourceId: AnchorWalkerLayerConfig['targetSourceId']) => {
    walker.updateConfig({
      layers: walker.config.layers.map((item, layerIndex) => (
        layerIndex === index ? { ...item, targetSourceId } : item
      )),
    });
  };

  const setScaleSource = (snapSource: AnchorWalkerConfig['snapSource']) => {
    if (snapSource === 'customPitchClasses' && walker.config.snapSource !== 'customPitchClasses') {
      walker.updateConfig({ snapSource, customPitchClasses: walker.runtime.activeSnapPitchClasses });
      return;
    }
    walker.updateConfig({ snapSource });
  };

  const toggleCustomPitchClass = (pitchClass: number) => {
    const current = new Set(walker.config.customPitchClasses);
    if (current.has(pitchClass)) {
      if (current.size > 1) current.delete(pitchClass);
    } else {
      current.add(pitchClass);
    }
    walker.updateConfig({
      snapSource: 'customPitchClasses',
      customPitchClasses: [...current],
    });
  };

  return (
    <div
      className="anchor-walker-root"
      style={{ '--lane-color': color } as React.CSSProperties}
      data-lane={laneIndex + 1}
    >
      <div className="anchor-walker-top">
        <div className="anchor-walker-trigger">
          <span className="anchor-walker-trigger-label">Trigger</span>
          <ChordSegment
            label="Walker trigger"
            value={walker.config.triggerMode}
            options={TRIGGER_OPTIONS}
            onChange={(id) => setTriggerMode(id as WalkerTriggerMode)}
          />
        </div>
        {walker.config.triggerMode === 'autoClock' ? (
          <>
            <label className="anchor-walker-label">
              Rate
              <select
                className="anchor-walker-select"
                aria-label="Walker auto rate"
                value={walker.config.autoRate}
                onChange={(event) => walker.updateConfig({ autoRate: event.target.value as WalkRate })}
              >
                {WALK_RATES.filter((rate) => rate !== 'off').map((rate) => (
                  <option key={rate} value={rate}>{rate}</option>
                ))}
              </select>
            </label>
            <label className="anchor-walker-label">
              Feel
              <select
                className="anchor-walker-select"
                aria-label="Walker auto feel"
                value={walker.config.autoFeel}
                onChange={(event) => walker.updateConfig({ autoFeel: event.target.value as WalkFeel })}
              >
                {WALK_FEELS.map((feel) => (
                  <option key={feel} value={feel}>{FEEL_LABELS[feel]}</option>
                ))}
              </select>
            </label>
          </>
        ) : null}
        <label className="anchor-walker-label">
          Scale
          <select
            className="anchor-walker-select"
            aria-label="Walker scale"
            value={walker.config.snapSource}
            onChange={(event) => setScaleSource(event.target.value as AnchorWalkerConfig['snapSource'])}
          >
            <option value="harmonyEngine">Harmony</option>
            <option value="customPitchClasses">Custom</option>
          </select>
        </label>
        <label className="anchor-walker-label">
          {TEXT_SYMBOLS.anchor} Anchor
          <select
            className="anchor-walker-select"
            value={walker.config.anchorSource}
            onChange={(event) => walker.updateConfig({ anchorSource: event.target.value as AnchorWalkerConfig['anchorSource'] })}
          >
            <option value="harmonyRoot">Root</option>
            <option value="manualLatch">Latch</option>
          </select>
        </label>
        <label className="anchor-walker-label">
          Boundary
          <select
            className="anchor-walker-select"
            value={walker.config.boundaryMode}
            onChange={(event) => walker.updateConfig({ boundaryMode: event.target.value as AnchorWalkerConfig['boundaryMode'] })}
          >
            <option value="fold">Fold</option>
            <option value="wrap">Wrap</option>
            <option value="clamp">Clamp</option>
          </select>
        </label>
        {captureSlot ? (
          <div className="anchor-walker-capture-row">
            {captureSlot}
          </div>
        ) : null}
      </div>

      <div className="anchor-walker-main">
        <div className="anchor-walker-card">
          <div className="anchor-walker-card-title">
            <span>{chordLabel}</span>
            <span>Anchor {walker.anchorLabel} / Cursor {walker.cursorLabel}</span>
          </div>
          {walker.config.snapSource === 'customPitchClasses' ? (
            <div className="anchor-walker-scale-editor" aria-label="Custom Walker scale">
              {PITCH_CLASSES.map((pitchClass) => {
                const active = walker.config.customPitchClasses.includes(pitchClass);
                return (
                  <button
                    key={pitchClass}
                    type="button"
                    className={`anchor-walker-scale-note${active ? ' active' : ''}`}
                    onClick={() => toggleCustomPitchClass(pitchClass)}
                  >
                    {formatPitchClassName(pitchClass)}
                  </button>
                );
              })}
            </div>
          ) : null}
          <AnchorWalkerKeyboardVisualizer
            anchorMidi={walker.runtime.anchorMidi}
            cursorMidi={walker.runtime.cursorMidi}
            previousCursorMidi={walker.runtime.previousCursorMidi}
            snapPitchClasses={walker.runtime.activeSnapPitchClasses}
            layerOutputMidis={walker.runtime.layerOutputMidis}
            linkedOutputMidis={[]}
            outputRangeMin={walker.config.outputRangeMin}
            outputRangeMax={walker.config.outputRangeMax}
            range="oneOctave"
            direction={walker.runtime.direction}
            boundaryEvent={walker.runtime.boundaryEvent}
            color={color}
            onAnchorSelect={(midi) => walker.setManualAnchor(midi)}
          />
        </div>

        <div className="anchor-walker-card">
          <div className="anchor-walker-card-title">
            <span>{TEXT_SYMBOLS.walker} Gesture Pad</span>
            <button type="button" className="anchor-walker-toggle" onClick={walker.resetCursor}>Reset</button>
          </div>
          <div className="anchor-walker-gesture-pad">
            {GESTURE_BUTTONS.map((button) => (
              <button
                key={button.delta}
                type="button"
                className={`anchor-walker-pad-button${activeGestureDeltas.has(button.delta) ? ' active' : ''}`}
                data-delta={button.delta}
                onPointerDown={(event) => {
                  event.preventDefault();
                  if (heldPointersRef.current.has(event.pointerId)) return;
                  heldPointersRef.current.add(event.pointerId);
                  event.currentTarget.setPointerCapture(event.pointerId);
                  markGestureActive(button.delta, true);
                  walker.gestureDown(button.delta);
                }}
                onPointerUp={(event) => {
                  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                    event.currentTarget.releasePointerCapture(event.pointerId);
                  }
                  heldPointersRef.current.delete(event.pointerId);
                  markGestureActive(button.delta, false);
                  if (heldPointersRef.current.size === 0) walker.gestureUp(button.delta);
                }}
                onPointerCancel={(event) => {
                  heldPointersRef.current.delete(event.pointerId);
                  markGestureActive(button.delta, false);
                  if (heldPointersRef.current.size === 0) walker.gestureUp(button.delta);
                }}
                onBlur={() => {
                  markGestureActive(button.delta, false);
                  // Blur is a defensive release path, but another captured
                  // pointer may still own the gesture.
                  if (heldPointersRef.current.size === 0) walker.gestureUp(button.delta);
                }}
              >
                <span>{button.label}</span>
                <kbd>{button.shortcut}</kbd>
              </button>
            ))}
          </div>
        </div>
      </div>

      {children}

      <div className="anchor-walker-card">
        <div className="anchor-walker-card-title">
          <span>{TEXT_SYMBOLS.layers} Layers</span>
          <label className="anchor-walker-label">
            Preset
            <select
              className="anchor-walker-select"
              value={walker.config.layerPreset}
              onChange={(event) => walker.setLayerPreset(event.target.value)}
            >
              {walker.layerPresets.map((preset) => (
                <option key={preset.id} value={preset.id}>{preset.label}</option>
              ))}
            </select>
          </label>
          <label className="anchor-walker-label">
            Spread {Math.round(walker.config.spreadMs)}ms
            <input
              className="anchor-walker-range"
              type="range"
              min={0}
              max={140}
              step={5}
              value={walker.config.spreadMs}
              onChange={(event) => walker.setSpreadMs(Number(event.target.value))}
            />
          </label>
        </div>
        <div className="anchor-walker-layer-stack">
          {walker.config.layers.map((layer, index) => (
            <div key={layer.id} className={`anchor-walker-layer${layer.enabled ? ' on' : ''}`}>
              <button
                type="button"
                onClick={() => walker.updateConfig({
                  layers: walker.config.layers.map((item, layerIndex) => (
                    layerIndex === index ? { ...item, enabled: !item.enabled } : item
                  )),
                })}
              >
                {layer.enabled ? '1' : '0'}
              </button>
              <span><strong>{layer.label}</strong> {layerSummary(layer)} / {Math.round(layer.delayMs)}ms</span>
              <span>{Math.round(layer.velocityScale * 100)}%</span>
              <select
                className="anchor-walker-select anchor-walker-layer-sound"
                aria-label={`Layer ${layer.label} sound`}
                value={String(layer.targetSourceId)}
                onChange={(event) => setLayerSound(
                  index,
                  event.target.value === 'follow' ? 'follow' : Number(event.target.value),
                )}
              >
                {LAYER_SOUND_OPTIONS.map((option) => (
                  <option key={String(option.value)} value={String(option.value)}>{option.label}</option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </div>

    </div>
  );
}

export default AnchorWalkerSequencerBody;
