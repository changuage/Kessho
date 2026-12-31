import { CutIcon } from '../cutPaper/CutIcon';
import { useValues } from '../cutPaper/EffectControls';
import { characterDiagramSize, characterDiagramTarget, editCharacterDiagram, shiftCharacterDiagramRange, type CharacterDiagramField } from './characterDiagram';
import { getTransportMetrics } from '../../audio/transport';
import { canEnableFxRoute } from '../../audio/fxRoutingGraph';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SliderPrimitive, type SliderRendererProps, type SliderRuntimeRendererProps } from '../sliderSystem';
import type { SliderState } from '../state';
import {
  characterRangeSpecs,
  formRangeSpecs,
  type CreativeRangeSpec,
} from '../../audio/creativeFxRangeTargets';
import { useMidiLearn } from '../midiLearn/useMidiLearn';
import { getRuntimeSliderPosition, subscribeRuntimeSliderKeys } from '../runtimeSliderState';
import { PresetDropdown, type PresetDropdownProps } from '../../presets/PresetDropdown';
import {
  advancedBounds,
  advancedNames,
  calibratedCharacter,
  followAllCharacter,
  holdCharacter,
  macroBounds,
  macroNames,
  resolveCharacter,
  resolvedFormEcho,
  validCharacter,
  validForm,
  holdFormLayer,
  emptyFormLayer,
  formLayerKeys,
  formLayerBounds,
  type CharacterState,
  type CharacterAdvanced,
  type FormState,
  type FormLayerKey,
} from '../../audio/coreProductCreativeFx';
import { reverbTargetTrace } from './characterTrace';
import { automaticSpeeds, characterVoiceId, characterVoices } from './creativeControlValues';
import { TailDiagram } from '../cutPaper/PaperReverb';
import { Readers, type BufferData } from '../cutPaper/PaperGranular';
import './creativeFxLayout.css';

export type CreativePresetBehavior = Pick<
  PresetDropdownProps,
  'sliderModes' | 'dualSliderRanges' | 'dualSliderConfigs' | 'onDualStateChange'
>;
const reverbBehaviorKeys = characterRangeSpecs.map((s) => s.key),
  formBehaviorKeys = formRangeSpecs.map((s) => s.key);
type CommonProps = {
  presetBehavior?: CreativePresetBehavior;
  state: SliderState;
  isMobile: boolean;
  onStateChange?: React.Dispatch<React.SetStateAction<SliderState>>;
  onParamChange: (key: keyof SliderState, value: number) => void;
  sliderProps: (key: keyof SliderState) => SliderRuntimeRendererProps<keyof SliderState>;
  SliderComponent: React.ComponentType<SliderRendererProps<keyof SliderState>>;
};
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const macroLabels = ['Size', 'Decay', 'Distance', 'Bloom', 'Tone', 'Mod depth', 'Pre-delay'];
const macroUnits = ['%', 's', '%', '', '', '%', 'ms'];
const advancedLabels = ['Density', 'Bass time', 'Width', 'Mod rate', 'Inverse feedback', 'Treble time'];
const advancedUnits = ['%', '×', '%', 'Hz', '', '×'];
function Pin({ held, label, onToggle }: { held: boolean; label: string; onToggle: () => void }) {
  return (
    <button
      className="creative-fx-pin"
      type="button"
      title={held ? 'Release to authored curve' : 'Hold independently of the curve'}
      aria-label={`${held ? 'Release' : 'Hold'} ${label}`}
      aria-pressed={held}
      onClick={onToggle}
    >
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path
          d="M6 3.5h8l-1.6 5 2.4 3H5.2l2.4-3L6 3.5ZM10 11.5v5"
          fill={held ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
/** Use the application's one shared slider primitive. Only physical value
 * mapping and typed pin ownership are new; no renderer-specific track skin.
 * Structured controls use the exact common DualSlider when A/B is active.
 * The scalar value pin owns only the authored curve, never the temporary range. */
function PhysicalSlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  log = false,
  onChange,
  held,
  onHold,
  mobile = false,
  hero,
  onInspect,
  sharedRange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  log?: boolean;
  onChange: (v: number) => void;
  held?: boolean;
  onHold?: () => void;
  mobile?: boolean;
  hero?: string;
  onInspect?: () => void;
  sharedRange?: {
    key: keyof SliderState;
    runtime: SliderRuntimeRendererProps<keyof SliderState>;
    Component: CommonProps['SliderComponent'];
  };
}) {
  const midiLearn = useMidiLearn();
  const digits = step < 0.1 ? 2 : step < 1 ? 1 : 0,
    fmt = (v: number) => v.toFixed(digits),
    [text, setText] = useState(() => fmt(value));
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setText(fmt(value));
  }, [value, digits]);
  const normal = (v: number) =>
    100 * (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min));
  const physical = (v: number) => (log ? min * (max / min) ** (v / 100) : min + ((max - min) * v) / 100);
  const commit = (v: number) => {
    if (Number.isFinite(v)) onChange(clamp(Math.round(v / step) * step, min, max));
  };
  const end = () => {
    editing.current = false;
    const v = Number(text);
    if (text.trim() && Number.isFinite(v)) commit(v);
    setText(fmt(clamp(Number.isFinite(v) && text.trim() ? v : value, min, max)));
  };
  const Common = sharedRange?.Component,
    rangeRuntime = sharedRange?.runtime;
  if (Common && sharedRange && rangeRuntime && rangeRuntime.mode !== 'single') {
    return (
      <div onFocusCapture={onInspect} onPointerDownCapture={onInspect} className="creative-fx-dual">
        <Common
          label={label}
          value={value}
          paramKey={sharedRange.key}
          min={min}
          max={max}
          step={step}
          unit={unit}
          logarithmic={log}
          onChange={(_, v) => commit(v)}
          {...rangeRuntime}
        />
        {onHold && <Pin held={held ?? false} label={label} onToggle={onHold} />}
      </div>
    );
  }
  const element = (
    <SliderPrimitive
      label={label}
      mode="single"
      onValueGestureStart={sharedRange ? () => midiLearn.notifySliderDrag(sharedRange.key, label) : undefined}
      onModeCycle={
        rangeRuntime?.onCycleMode && sharedRange
          ? () => rangeRuntime.onCycleMode?.(sharedRange.key)
          : undefined
      }
      value={normal(value)}
      variant="full"
      density={mobile ? 'comfortable' : 'compact'}
      hero={hero}
      displayValue=""
      formatValue={(v) => `${fmt(physical(v))}${unit}`}
      keyboardStep={log ? 0.5 : (100 * step) / (max - min)}
      onValueChange={(v) => commit(physical(v))}
      headAdornment={
        <span className="creative-fx-value">
          <input
            type="number"
            aria-label={`${label} value`}
            min={min}
            max={max}
            step={step}
            value={text}
            onFocus={() => {
              editing.current = true;
            }}
            onChange={(e) => setText(e.target.value)}
            onBlur={end}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
          <span>{unit}</span>
          {onHold && <Pin held={held ?? false} label={label} onToggle={onHold} />}
        </span>
      }
    />
  );
  return onInspect ? (
    <div onFocusCapture={onInspect} onPointerDownCapture={onInspect}>
      {element}
    </div>
  ) : (
    element
  );
}
function CharacterShape({
  state,
  bpm,
  compact,
  focus,
  returnLevel,
  modulated = false,
}: {
  state: CharacterState;
  bpm: number;
  compact: boolean;
  focus: string;
  returnLevel: number;
  modulated?: boolean;
}) {
  const { macro: m, advanced: a, warp, blend, timeMs } = resolveCharacter(state, bpm);
  const graphic = useMemo(
    () =>
      reverbTargetTrace(
        {
          character: state.character,
          warp,
          blend,
          timeMs,
          size: m[0]!,
          decay: m[1]!,
          distance: m[2]!,
          bloom: m[3]!,
          tone: m[4]!,
          motion: m[5]!,
          pre: m[6]!,
          density: a[0]!,
          bass: a[1]!,
          width: a[2]!,
          rate: a[3]!,
          trail: a[4]!,
          treble: a[5]!,
          ret: returnLevel * 100,
        },
        compact,
        focus,
      ),
    [state, bpm, compact, focus, returnLevel],
  );
  return (
    <div className="creative-fx-shape">
      <div
        className="creative-fx-paper-trace"
        role="img"
        aria-label={
          modulated
            ? 'Runtime-modulated reverb timing targets, not a measured response'
            : 'Authored reverb timing and decay targets, not a measured response'
        }
        dangerouslySetInnerHTML={{ __html: graphic.svg }}
      />
      <small className="creative-fx-target-detail">
        {modulated ? 'Live A/B target · ' : ''}
        {graphic.detail}
      </small>
    </div>
  );
}
export function CreativeReverbPanel({
  studio,
  presetBehavior,
  state,
  isMobile,
  onStateChange,
  onParamChange,
  sliderProps,
  SliderComponent: Slider,
  spectralActive,
  onSpectralToggle,
  spectralDetails,
}: CommonProps & {
  studio?: boolean;
  spectralActive?: boolean;
  onSpectralToggle?: () => void;
  spectralDetails?: React.ReactNode;
}) {
  const c = state.reverbCharacterV1!;
  const ordinaryValue = useValues({state, sliderProps, onParamChange, SliderComponent: Slider}, ['reverbShimmer']);
  const [traceFocus, setTraceFocus] = useState('character');
  const choice = useMemo(() => characterVoiceId(c), [c]);
  const [advanced, setAdvanced] = useState<
      'closed' | 'reflection' | 'tone' | 'motion' | 'creative' | 'spectral'
    >('closed'),
    [slot, setSlot] = useState<0 | 1>(0),
    [notice, setNotice] = useState(''),
    [name, setName] = useState<string>();
  const slots = useRef<[CharacterState, CharacterState]>([c, calibratedCharacter(6)]);
  // Use actual product-published positions, never an illustrative timer.
  const observe = React.useCallback(
    (fn: () => void) => subscribeRuntimeSliderKeys(reverbBehaviorKeys, fn),
    [],
  );
  const rangeSnapshot = React.useSyncExternalStore(
    observe,
    () =>
      JSON.stringify(
        characterRangeSpecs.map((k) => {
          const p = sliderProps(k.key as keyof SliderState),
            v = getRuntimeSliderPosition(k.key, p.mode);
          return p.mode !== 'single' && p.dualRange
            ? p.dualRange.min + (p.dualRange.max - p.dualRange.min) * (v ?? p.walkPosition ?? .5)
            : null;
        }),
      ),
    () => JSON.stringify(characterRangeSpecs.map(() => null)),
  );
  const liveValues = JSON.parse(rangeSnapshot) as (number | null)[];
  let effective = c;
  for (let i = 0; i < liveValues.length; i++) {
    const v = liveValues[i],
      spec = characterRangeSpecs[i]!;
    if (v === null || v === undefined) continue;
    const bounded = clamp(v, spec.min, spec.max);
    if (i === 0) effective = { ...effective, character: bounded };
    else if (i === 14) effective = { ...effective, warp: bounded };
    else if (i === 15) effective = { ...effective, blend: bounded };
    else if (i <= 7) effective = holdCharacter(effective, macroNames[i - 1]!, bounded);
    else effective = holdCharacter(effective, advancedNames[i - 8]!, bounded);
  }
  const shared = (spec: CreativeRangeSpec) => {
    const key = spec.key as keyof SliderState;
    return { key, runtime: sliderProps(key), Component: Slider };
  };

  const replace = (next: CharacterState) => {
    if (validCharacter(next)) onStateChange?.((s) => ({ ...s, reverbCharacterV1: next }));
  };
  const edit = (f: (s: CharacterState) => CharacterState) =>
    onStateChange?.((s) => (s.reverbCharacterV1 ? { ...s, reverbCharacterV1: f(s.reverbCharacterV1) } : s));
  const toggleSlot = (next: 0 | 1) => {
    if (slot === next) return;
    slots.current[slot] = c;
    replace(slots.current[next]);
    setName(undefined);
    setSlot(next);
  };
  const bpm = getTransportMetrics(state).effectiveBpm;
  const t = resolveCharacter(c, bpm);
  const optional = (key: 'warp' | 'blend' | 'crossover' | 'time' | 'feedback', value?: number) =>
    edit((s) => {
      const next = { ...s };
      if (value === undefined) delete next[key];
      else next[key] = value;
      return next;
    });
  const extra = (key: 'warp' | 'blend' | 'crossover', label: string) => {
    const cross = key === 'crossover',
      value = cross ? (c.crossover ?? 250) : t[key];
    return (
      <PhysicalSlider
        label={label}
        min={cross ? 100 : 0}
        max={cross ? 2000 : 100}
        value={value}
        log={cross}
        unit={cross ? 'Hz' : '%'}
        mobile={isMobile}
        sharedRange={cross ? undefined : shared(characterRangeSpecs[key === 'warp' ? 14 : 15]!)}
        onInspect={() => setTraceFocus(key === 'blend' ? 'bloom' : key)}
        onChange={(v) => optional(key, v)}
        held={c[key] !== undefined}
        onHold={() => optional(key, c[key] === undefined ? value : undefined)}
      />
    );
  };
  const timeControl =
    c.time === undefined ? null : c.time > 0 ? (
      <PhysicalSlider
        label="Size"
        min={24}
        max={1000}
        unit="ms"
        log
        value={c.time}
        mobile={isMobile}
        onInspect={() => setTraceFocus('size')}
        onChange={(v) => optional('time', v)}
      />
    ) : (
      <label className="creative-fx-inline">
        Size
        <select
          aria-label="Size division"
          value={-c.time}
          onChange={(e) => optional('time', -Number(e.target.value))}
        >
          {[0.0625, 0.125, 0.25, 0.375, 0.5, 0.75, 1, 1.5, 2, 3, 4].map((beat, i) => (
            <option value={beat} key={beat}>
              {
                [
                  '1/64',
                  '1/32',
                  '1/16',
                  '1/16 dotted',
                  '1/8',
                  '1/8 dotted',
                  '1/4',
                  '1/4 dotted',
                  '1/2',
                  '1/2 dotted',
                  '1 bar',
                ][i]
              }
            </option>
          ))}
        </select>
        <small>
          {Math.round(t.timeMs)} ms{(-c.time * 60000) / bpm > 1000 ? ' (limit)' : ''}
        </small>
      </label>
    );
  const graph = state.fxRoutingGraph;
  const tail = graph.edges.some((e) => e.from === 'reverb' && e.to === 'freeze' && !e.muted && e.amount > 0);
  const routeFreeze = (post: boolean) => {
    const from = post ? 'reverb' : 'freeze',
      to = post ? 'freeze' : 'reverb';
    const edges = graph.edges.filter(
      (e) => !(e.from === to && e.to === from) && !(e.from === from && e.to === to),
    );
    if (!canEnableFxRoute(edges, from, to)) {
      setNotice('This route would create a feedback loop. Check the FX routing graph.');
      return;
    }
    setNotice('');
    onStateChange?.((s) => ({
      ...s,
      spectralFreezeRouting: post ? 'post' : 'pre',
      fxRoutingGraph: { ...graph, edges: [...edges, { from, to, amount: 1 }] },
    }));
  };
  const macro = (j: number) => {
    const key = macroNames[j]!,
      [min, max] = macroBounds[j]!;
    return (
      <PhysicalSlider
        sharedRange={shared(characterRangeSpecs[j + 1]!)}
        key={key}
        label={macroLabels[j]!}
        value={t.macro[j]!}
        min={min}
        max={max}
        unit={macroUnits[j]!}
        step={j === 1 ? 0.01 : j === 6 ? 0.1 : 1}
        log={j === 1}
        onInspect={() => setTraceFocus(key)}
        onChange={(v) => edit((s) => holdCharacter(key === 'bloom' ? { ...s, contour: true } : s, key, v))}
        held={!!(c.macroPins & (1 << j))}
        onHold={() =>
          edit((s) => holdCharacter(s, key, s.macroPins & (1 << j) ? null : resolveCharacter(s).macro[j]!))
        }
        mobile={isMobile}
      />
    );
  };
  const resolved = resolveCharacter(effective,bpm);
  const diagramSize = characterDiagramSize(effective, bpm);
  const diagramEdit = (field: CharacterDiagramField, v: number) => {
    setTraceFocus(field === 'early' ? 'distance' : field);
    const { spec } = characterDiagramTarget(field, v);
    const key = spec.key as keyof SliderState;
    const runtime = sliderProps(key);
    if (runtime.mode !== 'single' && runtime.dualRange) {
      const range = shiftCharacterDiagramRange(field, v, runtime.dualRange);
      if (range) runtime.onDualRangeChange?.(key, range.min, range.max);
      return;
    }
    edit(s => editCharacterDiagram(s, field, v, bpm));
  };
  const inverseOpen = resolved.blend > 0;
  const adv = (j: number) => {
    if (j === 4 && !inverseOpen)
      return <small key="trail">Use negative Bloom or raise Inverse blend to hear inverse feedback.</small>;
    const key: CharacterAdvanced = advancedNames[j]!,
      [min, max] = advancedBounds[j]!;
    return (
      <PhysicalSlider
        sharedRange={shared(characterRangeSpecs[j + 8]!)}
        key={key}
        label={advancedLabels[j]!}
        value={t.advanced[j]!}
        min={min}
        max={max}
        step={j === 1 || j === 3 || j === 5 ? 0.01 : 1}
        unit={advancedUnits[j]!}
        onInspect={() => setTraceFocus(key === 'driftRate' ? 'rate' : key)}
        onChange={(v) => edit((s) => holdCharacter(s, key, v))}
        held={!!(c.advPins & (1 << j))}
        onHold={() =>
          edit((s) => holdCharacter(s, key, s.advPins & (1 << j) ? null : resolveCharacter(s).advanced[j]!))
        }
        mobile={isMobile}
      />
    );
  };
  const bits = (m: number) =>
    Array.from({ length: 8 }, (_, j) => (m & (1 << j) ? 1 : 0)).reduce<number>((a, b) => a + b, 0);
  return (
    <section className="creative-fx-page" aria-label="Character reverb">
      <div className="creative-fx-header">
        <div className="fx-page-header">
          <h2 className="fx-page-title"><CutIcon id="reverb"/> Reverb FX</h2>
          <div className="fx-page-actions">
            <button
              type="button"
              aria-pressed={state.reverbEnabled}
              onClick={() => onStateChange?.((s) => ({ ...s, reverbEnabled: !s.reverbEnabled }))}
            >
              {state.reverbEnabled ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              aria-label="Hold reverb tail and block new input"
              aria-pressed={!!c.freeze}
              onClick={() =>
                edit((s) => {
                  const next = { ...s };
                  if (next.freeze) delete next.freeze;
                  else next.freeze = true;
                  return next;
                })
              }
            >
              Hold tail
            </button>
            {onSpectralToggle && (
              <button type="button" aria-pressed={!!spectralActive} onClick={onSpectralToggle}>
                Spectral Freeze
              </button>
            )}
          </div>
        </div>
        <div className="creative-fx-preset-row">
          {!studio && <select
            aria-label="Character voice"
            value={choice}
            onChange={(e) => {
              const i = Number(e.target.value);
              setName(undefined);
              replace(calibratedCharacter(i));
            }}
          >
            <option value={-1} disabled>
              Custom
            </option>
            {characterVoices.map((v, i) => (
              <option value={i} key={v}>
                {v}
              </option>
            ))}
          </select>}
          <div className="creative-fx-inline">
            <button type="button" aria-pressed={slot === 0} onClick={() => toggleSlot(0)}>
              A
            </button>
            <button type="button" aria-pressed={slot === 1} onClick={() => toggleSlot(1)}>
              B
            </button>
            <button
              type="button"
              onClick={() => {
                slots.current[(1 - slot) as 0 | 1] = c;
              }}
            >
              Copy {slot ? 'B to A' : 'A to B'}
            </button>
          </div>
          <PresetDropdown
            {...presetBehavior}
            behaviorKeys={reverbBehaviorKeys}
            level="source"
            scope="reverb"
            state={state}
            currentName={name ?? (studio ? characterVoices[choice] : undefined)}
            onLoad={(entry, data) => {
              if (!validCharacter(data.reverbCharacterV1)) {
                setNotice(data.reverbCharacterV1 == null ? 'This preset uses Original Reverb. Stop playback, open Compatibility and use Original controls, then recall it.' : 'This preset has invalid Character settings.');
                return false;
              }
              setNotice('');
              setName(entry.name);
              return true;
            }}
            onStateChange={onStateChange}
            compact
          />
        </div>
      </div>
      <div className={studio ? 'cp-fx-composition studio' : 'cp-fx-composition'}>
      <div className="cp-fx-composition-plot">
      {studio ? <div className="cp-fx cp-fx-character">
        <TailDiagram character compact={isMobile} pre={resolved.macro[6]!/100} size={diagramSize.value}
          sizeLabel={diagramSize.label} decayLabel={resolved.macro[1]!.toFixed(2)+' s'}
          decay={Math.log(resolved.macro[1]!/.4)/Math.log(300)} early={1-resolved.macro[2]!/100}
          width={resolved.advanced[2]!/100} diffusion={resolved.advanced[0]!/100} shimmer={ordinaryValue('reverbShimmer')} damping={1-resolved.advanced[5]!}
          onEdit={diagramEdit}/>
      </div> : <CharacterShape
        state={effective}
        bpm={bpm}
        modulated={liveValues.some((v) => v !== null)}
        compact={isMobile}
        focus={traceFocus}
        returnLevel={state.reverbLevel}
      />}
      </div>
      <div className="cp-fx-composition-controls">
      <div className="creative-fx-landmarks">
        {(['Plate', 'Hall', 'Orbit', 'Nebula'] as const).map((label, i) => (
          <button type="button" onClick={() => edit((s) => ({ ...s, character: 50 * i }))} key={label}>
            {label}
          </button>
        ))}
      </div>
      <PhysicalSlider
        sharedRange={shared(characterRangeSpecs[0]!)}
        label="Character"
        onInspect={() => setTraceFocus('character')}
        value={c.character}
        min={0}
        max={150}
        mobile={isMobile}
        onChange={(v) => edit((s) => ({ ...s, character: v }))}
      />
      <div className="creative-fx-grid">
        {timeControl ?? macro(0)}
        {c.feedback === undefined ? (
          macro(1)
        ) : (
          <PhysicalSlider
            label="Feedback"
            min={0}
            max={100}
            unit="%"
            step={0.01}
            value={c.feedback}
            mobile={isMobile}
            onInspect={() => setTraceFocus('decay')}
            onChange={(v) => optional('feedback', v)}
          />
        )}
        {macro(3)}
        {extra('warp', 'Warp')}
        {adv(0)}
        {macro(5)}
        {macro(2)}
        {macro(4)}
        <div onFocusCapture={() => setTraceFocus('ret')} onPointerDownCapture={() => setTraceFocus('ret')}>
          <Slider
            label="Return"
            value={state.reverbLevel}
            paramKey="reverbLevel"
            onChange={onParamChange}
            {...sliderProps('reverbLevel')}
          />
        </div>
      </div>
      </div>
      </div>
      <div className="creative-fx-rule">
        <div className="creative-fx-inline">
          {(
            [
              'closed',
              'reflection',
              'tone',
              'motion',
              'creative',
              ...(spectralDetails ? ['spectral' as const] : []),
            ] as const
          ).map((k, i) => (
            <button key={k} type="button" aria-pressed={advanced === k} onClick={() => setAdvanced(k)}>
              {['Performance', 'Reflections', 'Decay & Tone', 'Motion & Stereo', 'Creative', 'Spectral'][i]}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => edit(followAllCharacter)}>
          {bits(c.macroPins) +
            bits(c.advPins) +
            [c.blend, c.warp, c.crossover, c.time, c.feedback].filter((v) => v !== undefined).length}{' '}
          held · Follow all
        </button>
      </div>
      <div className="creative-fx-grid">
        {advanced === 'reflection' && (
          <>
            {macro(6)}
            <label className="creative-fx-inline">
              Size units
              <select
                aria-label="Size units"
                value={c.time === undefined ? 'percent' : c.time > 0 ? 'ms' : 'sync'}
                onChange={(e) =>
                  optional(
                    'time',
                    e.target.value === 'percent' ? undefined : e.target.value === 'ms' ? t.timeMs : -0.5,
                  )
                }
              >
                <option value="percent">Percent</option>
                <option value="ms">Milliseconds</option>
                <option value="sync">Tempo sync</option>
              </select>
            </label>
            <small>Size sets the longest line. Warp changes the spacing of the other seven.</small>
          </>
        )}
        {advanced === 'tone' && (
          <>
            <label className="creative-fx-inline">
              Tail control
              <select
                aria-label="Tail control"
                value={c.feedback === undefined ? 'decay' : 'feedback'}
                onChange={(e) =>
                  e.target.value === 'decay'
                    ? edit((s) => holdCharacter(s, 'decay', t.macro[1]!))
                    : optional('feedback', 100 * 10 ** ((-0.003 * t.timeMs) / t.macro[1]!))
                }
              >
                <option value="decay">Decay</option>
                <option value="feedback">Feedback</option>
              </select>
            </label>
            {extra('crossover', 'Bass crossover')}
            <small>
              Feedback sets the longest line’s nominal gain. Decay is limited to 120 s. Hold tail stops new
              input.
            </small>
          </>
        )}
        {(advanced === 'tone' ? [1, 5] : advanced === 'motion' ? [2, 3] : []).map(adv)}
      </div>
      {advanced === 'creative' && (
        <>
          <div className="creative-fx-grid">
            {extra('blend', 'Inverse blend')}
            {adv(4)}
            <button
              type="button"
              aria-pressed={!!c.contour}
              onClick={() =>
                edit((s) => {
                  const next = { ...s };
                  if (next.contour) delete next.contour;
                  else next.contour = true;
                  return next;
                })
              }
            >
              Bloom curve · {c.contour ? 'Lingering' : 'Original → Nebula'}
            </button>
            {(
              [
                ['reverbShimmer', 'Shimmer'],
                ['reverbShimmerPitch', 'Pitch'],
                ['reverbShimmerFeedback', 'Shimmer feedback'],
                ['reverbReverse', 'Reverse accent'],
                ['reverbReverseLength', 'Reverse window'],
              ] as const
            ).map(([k, label]) => (
              <Slider
                key={k}
                label={label}
                value={Number(state[k])}
                paramKey={k}
                onChange={onParamChange}
                {...sliderProps(k)}
              />
            ))}
          </div>
          <small>
            Shimmer uses a bounded stereo wet-history reader; Reverse plays completed wet history backwards.
            Bloom independently shapes the arrival of new input.
          </small>
        </>
      )}
      {advanced === 'spectral' && (
        <>
          <div className="creative-fx-inline">
            <span>Freeze routing</span>
            <button
              type="button"
              aria-pressed={graph.edges.some(
                (e) => e.from === 'freeze' && e.to === 'reverb' && !e.muted && e.amount > 0,
              )}
              onClick={() => routeFreeze(false)}
            >
              Input → Reverb
            </button>
            <button type="button" aria-pressed={tail} onClick={() => routeFreeze(true)}>
              Reverb tail → Freeze
            </button>
            <small>
              {tail
                ? 'Captures the wet return plus any direct freeze sends.'
                : 'Use source sends to feed spectral freeze.'}
            </small>
          </div>
          {spectralDetails}
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      <small>
        A/B compares Character settings and pins. Return, shimmer and reverse accent are shared. Global ranges
        temporarily modulate the authored values.
      </small>
    </section>
  );
}
const formControls = [
  ['timeMs', 'Time', 20, 4000, 1, 'ms'],
  ['activity', 'Activity', 0, 1, 0.01, '%'],
  ['repeats', 'Repeats', 0, 1, 0.01, '%'],
  ['shape', 'Shape', 0, 1, 0.01, '%'],
  ['filter', 'Filter', -1, 1, 0.01, ''],
  ['space', 'Space', 0, 1, 0.01, '%'],
] as const;
function VoiceSpeed({
  form,
  voice,
  scan,
  pitch,
  onChange,
  mobile,
}: {
  form: FormState;
  voice: number;
  scan: number;
  pitch: number;
  onChange: (speed: number) => void;
  mobile: boolean;
}) {
  const speed = form.rates[voice]!;
  const auto = automaticSpeeds(form, voice, scan, pitch);
  if (!speed && auto.multiple)
    return (
      <div className="creative-fx-speed">
        <small>Speed · Auto {auto.label}</small>
        <button type="button" onClick={() => onChange(auto.first)}>
          Set fixed {auto.first}×
        </button>
      </div>
    );
  return (
    <PhysicalSlider
      label={speed ? 'Speed' : 'Speed · Auto'}
      value={speed || auto.first}
      min={0.5}
      max={4}
      step={0.01}
      unit="×"
      held={!!speed}
      onHold={() => onChange(speed ? 0 : auto.first)}
      onChange={onChange}
      mobile={mobile}
    />
  );
}
const voicingNames = ['Up', 'Down', 'Shimmer', 'Wide', 'Fifths', 'Custom'];
export function CreativeGranularPanel({
  presetBehavior,
  state,
  isMobile,
  onParamChange,
  onStateChange,
  sliderProps,
  SliderComponent: Slider,
  studioBuffer, monitor,
  bufferView,
  liveCount,
}: CommonProps & { studioBuffer?:BufferData; monitor?:React.ReactNode; bufferView: React.ReactNode; liveCount: number }) {
  const shared = (spec: CreativeRangeSpec) => {
    const key = spec.key as keyof SliderState;
    return { key, runtime: sliderProps(key), Component: Slider };
  };
  const c = state.granularFormV1!,
    [section, setSection] = useState<'voices' | 'echo' | 'room'>('voices'),
    [layer, setLayer] = useState<number | 'all'>(0),
    [notice, setNotice] = useState(''),
    [name, setName] = useState<string>();
  const edit = (f: (s: FormState) => FormState) =>
    onStateChange?.((s) => {
      if (!s.granularFormV1) return s;
      const next = f(s.granularFormV1);
      return validForm(next) ? { ...s, granularFormV1: next } : s;
    });
  const set = (k: keyof FormState, v: number) => edit((s) => ({ ...s, [k]: v }));
  const key = (i: number, suffix: string) => `granularV${i + 1}${suffix}` as keyof SliderState;
  const echo = resolvedFormEcho(c);
  const echoField = (
    i: number,
    k: 'echoTimeMs' | 'echoAmount' | 'echoFeedback',
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    unit: string,
  ) => {
    const mask = 1 << i;
    return (
      <PhysicalSlider
        key={k}
        label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        unit={unit}
        held={!!(c.echoOverrideMask & mask)}
        onHold={() =>
          edit((s) => ({
            ...s,
            echoOverrideMask: s.echoOverrideMask ^ mask,
            [k]:
              s.echoOverrideMask & mask
                ? s[k]
                : k === 'echoTimeMs'
                  ? echo.timeMs
                  : k === 'echoAmount'
                    ? echo.amount
                    : echo.feedback,
          }))
        }
        onChange={(v) => edit((s) => ({ ...s, echoOverrideMask: s.echoOverrideMask | mask, [k]: v }))}
        mobile={isMobile}
      />
    );
  };
  const target = layer === 'all' ? [0, 1, 2, 3] : [layer];
  const activeLayer = (i: number) => c.layers?.[i] ?? emptyFormLayer();
  const autoDirection = (i: number) => (Boolean(state[key(i, 'Reverse')]) ? 2 : 1);
  const direction = (i: number) => (activeLayer(i).mask & 1 ? activeLayer(i).direction : 0);
  const defaultLayer = (i: number, k: FormLayerKey): number => {
    const g = activeLayer(i),
      local = clamp(c.form + (g.mask & 64 ? g.offset : 0), 0, 1);
    switch (k) {
      case 'direction':
        return autoDirection(i);
      case 'position':
        return clamp(1 - Number(state[key(i, 'Slice')]) / 15, 0, 1);
      case 'lengthMs':
        return local < 0.25
          ? Math.max(20, c.timeMs)
          : local < 0.75
            ? clamp(Number(state[key(i, 'GrainSize')]) * (0.6 + c.timeMs / 250), 20, 400)
            : clamp(c.timeMs * 4, 120, 4000);
      case 'renewalMs':
        return clamp((c.timeMs * 4) / (0.15 + c.activity), 250, 8000);
      default:
        return 0;
    }
  };
  const physicalLayer = (i: number, k: FormLayerKey) =>
    activeLayer(i).mask & (1 << formLayerKeys.indexOf(k)) ? activeLayer(i)[k] : defaultLayer(i, k);
  const mean = (fn: (i: number) => number) => target.reduce((s, i) => s + fn(i), 0) / target.length;
  const layerField = (k: FormLayerKey, label: string, scale: number, step: number, unit: string) => {
    const idx = formLayerKeys.indexOf(k),
      [lo, hi] = formLayerBounds[idx]!,
      allHeld = target.every((i) => activeLayer(i).mask & (1 << idx)),
      value = mean((i) => physicalLayer(i, k)) * scale;
    const apply = (v: number) =>
      edit((s) => {
        const live = (i: number) =>
          s.layers?.[i] && s.layers[i]!.mask & (1 << idx) ? s.layers[i]![k] : defaultLayer(i, k);
        const delta = v / scale - target.reduce((sum, i) => sum + live(i), 0) / target.length;
        return target.reduce((next, i) => holdFormLayer(next, i, k, clamp(live(i) + delta, lo, hi)), s);
      });
    const hold = () =>
      edit((s) =>
        target.reduce((next, i) => holdFormLayer(next, i, k, allHeld ? null : physicalLayer(i, k)), s),
      );
    return (
      <PhysicalSlider
        key={k}
        label={label + (allHeld ? '' : ' · Auto')}
        value={value}
        min={lo * scale}
        max={hi * scale}
        step={step}
        unit={unit}
        held={allHeld}
        onHold={hold}
        onChange={apply}
        mobile={isMobile}
      />
    );
  };
  const dirLabel = (i: number) =>
    ['Auto · ' + (autoDirection(i) === 1 ? '→' : '←'), '→', '←', '↔'][direction(i)]!;
  const cycleDirection = (i: number) =>
    edit((s) => {
      const x = s.layers?.[i]?.direction ?? 0,
        next = (x + 1) % 4;
      return holdFormLayer(s, i, 'direction', next || null);
    });
  return (
    <section className="creative-fx-page" aria-label="Granular Form">
      <div className="creative-fx-header">
        <div className="fx-page-header">
          <h2 className="fx-page-title"><CutIcon id="granular"/> Granular FX</h2>
          <div className="fx-page-actions">
            <button
              type="button"
              aria-pressed={state.granularEnabled}
              onClick={() => onStateChange?.((s) => ({ ...s, granularEnabled: !s.granularEnabled }))}
            >
              {state.granularEnabled ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              aria-pressed={state.granularFreeze}
              onClick={() => onStateChange?.((s) => ({ ...s, granularFreeze: !s.granularFreeze }))}
            >
              Freeze
            </button>
          </div>
        </div>
        <div className="creative-fx-preset-row">
          <select
            value={c.variant}
            aria-label="Voicing"
            onChange={(e) => set('variant', Number(e.target.value))}
          >
            {voicingNames.map((x, i) => (
              <option key={x} value={i}>
                {x}
              </option>
            ))}
          </select>
          {c.rates.some((v) => v > 0) && <small>Custom speeds · {voicingNames[c.variant]}</small>}
          <PresetDropdown
            {...presetBehavior}
            behaviorKeys={formBehaviorKeys}
            level="source"
            scope="granular"
            state={state}
            currentName={name}
            onLoad={(entry, data) => {
              if (!validForm(data.granularFormV1)) {
                setNotice(data.granularFormV1 == null
                  ? 'This preset uses Original Granular. Stop playback, open Compatibility and use Original controls, then recall it.'
                  : 'This preset has invalid Form settings.');
                return false;
              }
              setNotice('');
              setName(entry.name);
              return true;
            }}
            onStateChange={onStateChange}
            compact
          />
        </div>
      </div>
      {notice && <p role="status">{notice}</p>}
      <div className={studioBuffer ? 'cp-fx-composition studio' : 'cp-fx-composition'}>
      <div className="cp-fx-composition-plot">
      <div className="creative-fx-buffer">
        {studioBuffer ? <div className="cp-fx cp-fx-form">
          <Readers form data={studioBuffer} selected={layer} select={i=>{setLayer(i);setSection('voices')}}
            anchor={(i,v)=>edit(s=>holdFormLayer(s,i,'position',1-v))}
            windowEdit={(i,v)=>edit(s=>holdFormLayer(s,i,'lengthMs',Math.round(20+3980*v)))}
            voices={[0,1,2,3].map(i=>{
              const length=physicalLayer(i,'lengthMs'), rate=physicalLayer(i,'renewalMs');
              const dir=direction(i)||autoDirection(i);
              return {enabled:!!state[key(i,'Enabled')], anchor:1-physicalLayer(i,'position'), window:(length-20)/3980,
                reverse:dir===2,alternate:dir===3,spray:physicalLayer(i,'scatter'),density:Math.min(64,1000/rate),length,
                summary:Math.round(length)+' ms · '+Math.round(rate)+' ms'};
            })}/>
          {monitor}
        </div> : bufferView}
        <small>{studioBuffer ? (studioBuffer.live ? `${liveCount} active readers` : 'Live reader monitoring off') : liveCount > 0 ? `${liveCount} active readers` : 'Live reader monitoring off'}</small>
      </div>
      </div>
      <div className="cp-fx-composition-controls">
      <div className="creative-fx-landmarks">
        {['Mosaic', 'Cloud', 'Forest'].map((x, i) => (
          <button type="button" key={x} onClick={() => set('form', i * 0.5)}>
            {x}
          </button>
        ))}
      </div>
      <PhysicalSlider
        sharedRange={shared(formRangeSpecs[0]!)}
        label="Form"
        value={100 * c.form}
        min={0}
        max={100}
        unit="%"
        onChange={(v) => set('form', v / 100)}
        mobile={isMobile}
      />
      <div className="creative-fx-grid">
        {formControls.map(([k, label, min, max, step, unit]) => {
          const scale = k === 'timeMs' ? 1 : 100;
          return (
            <PhysicalSlider
              sharedRange={shared(
                formRangeSpecs.find((s) => s.key === 'granularForm' + k[0]!.toUpperCase() + k.slice(1))!,
              )}
              key={k}
              label={label}
              value={c[k] * scale}
              min={min * scale}
              max={max * scale}
              step={step * scale}
              unit={unit}
              log={k === 'timeMs'}
              onChange={(v) => set(k, v / scale)}
              mobile={isMobile}
            />
          );
        })}
        <Slider
          label="Mix"
          value={state.granularLevel}
          paramKey="granularLevel"
          onChange={onParamChange}
          {...sliderProps('granularLevel')}
        />
      </div>
      </div>
      </div>
      <div className="creative-fx-rule">
        <div className="creative-fx-inline">
          {(['voices', 'echo', 'room'] as const).map((k, i) => (
            <button type="button" key={k} aria-pressed={section === k} onClick={() => setSection(k)}>
              {['Voices', 'Echo', 'Room send'][i]}
            </button>
          ))}
        </div>
      </div>
      <div className="creative-fx-voices">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="creative-fx-voice">
            <div className="creative-fx-inline">
              <button
                type="button"
                aria-pressed={layer === i}
                onClick={() => {
                  setLayer(i);
                  setSection('voices');
                }}
              >
                Voice {i + 1}
              </button>
              <button
                type="button"
                aria-pressed={Boolean(state[key(i, 'Enabled')])}
                onClick={() => onStateChange?.((s) => ({ ...s, [key(i, 'Enabled')]: !s[key(i, 'Enabled')] }))}
              >
                {state[key(i, 'Enabled')] ? 'On' : 'Off'}
              </button>
              <button
                type="button"
                aria-label={`Voice ${i + 1} direction: ${dirLabel(i)}`}
                title="Auto, Forward, Reverse, Alternate on each new reader"
                onClick={() => cycleDirection(i)}
              >
                {dirLabel(i)}
              </button>
            </div>
            <VoiceSpeed
              form={c}
              voice={i}
              scan={Number(state[key(i, 'ScanRate')])}
              pitch={Number(state[key(i, 'Pitch')])}
              onChange={(v) =>
                edit((s) => {
                  const rates = [...s.rates];
                  rates[i] = v;
                  return { ...s, rates };
                })
              }
              mobile={isMobile}
            />
            {(['Gain', 'Pan'] as const).map((k) => (
              <Slider
                key={k}
                label={k === 'Gain' ? 'Level' : 'Pan'}
                value={Number(state[key(i, k)])}
                paramKey={key(i, k)}
                onChange={onParamChange}
                {...sliderProps(key(i, k))}
              />
            ))}
          </div>
        ))}
      </div>
      {section === 'voices' && (
        <>
          <div className="creative-fx-rule">
            <div className="creative-fx-inline">
              <span>Voice details</span>
              {[0, 1, 2, 3, 'all' as const].map((i) => (
                <button type="button" key={i} aria-pressed={layer === i} onClick={() => setLayer(i)}>
                  {i === 'all' ? 'All' : i + 1}
                </button>
              ))}
            </div>
            <small>{layer === 'all' ? 'Relative edits' : 'Selected reader'}</small>
          </div>
          <div className="creative-fx-grid">
            {layerField('position', 'Position override', 100, 1, '%')}
            {layerField('lengthMs', 'Reader length', 1, 1, 'ms')}
            {layerField('renewalMs', 'Forest renewal', 1, 1, 'ms')}
            {layerField('motion', 'Window motion', 100, 1, '%')}
            {layerField('scatter', 'Window scatter', 100, 1, '%')}
            {layerField('offset', 'Form offset', 100, 1, '%')}
          </div>
        </>
      )}
      {section === 'echo' && (
        <div className="creative-fx-grid">
          {echoField(0, 'echoTimeMs', 'Time · cap ≈682ms', echo.timeMs, 1, 683, 1, 'ms')}
          {echoField(1, 'echoAmount', 'Amount', echo.amount, 0, 1, 0.01, '')}
          {echoField(2, 'echoFeedback', 'Feedback', echo.feedback, 0, 0.45, 0.01, '')}
        </div>
      )}
      {section === 'room' && (
        <>
          <div className="creative-fx-grid">
            <PhysicalSlider
              sharedRange={shared(formRangeSpecs[7]!)}
              label="Follow"
              value={c.follow * 100}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => set('follow', v / 100)}
              mobile={isMobile}
            />
            <PhysicalSlider
              sharedRange={shared(formRangeSpecs[8]!)}
              label="Pre-echo send"
              value={c.reverbPreEcho * 100}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => set('reverbPreEcho', v / 100)}
              mobile={isMobile}
            />
            <Slider
              label="Room send"
              value={state.granularReverbSend}
              paramKey="granularReverbSend"
              onChange={onParamChange}
              {...sliderProps('granularReverbSend')}
            />
          </div>
          <small>Only the Granular → shared Reverb path is affected.</small>
        </>
      )}
    </section>
  );
}
