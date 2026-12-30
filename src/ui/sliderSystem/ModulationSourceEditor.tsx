import React from 'react';
import { getParamInfo, type SliderState } from '../state';
import { getTransportMetrics } from '../../audio/transport';
import { ModulationModeIcon, SliderPrimitive } from './index';
import { getModulationPreviewDurationSec, type ModulationPreviewClock } from '../global/modulationPreviewTiming';
import './modulationSource.css';
import { normToValue, quantizeToStep, valueToNorm } from './scale';
import {
  DEFAULT_MODULATION_SOURCE_A,
  DEFAULT_MODULATION_SOURCE_B,
  normalizeModulationSourceConfig,
  type DualSliderShape,
  type DualSliderShapeDivision,
  type DualSliderShapeTiming,
  type ModulationSlot,
  type ModulationSourceConfig,
} from './dualConfigReducer';

export const ModulationControls = React.createContext<{
  state: SliderState;
  onChange: (key: 'modulationSourceA' | 'modulationSourceB', config: ModulationSourceConfig) => void;
} | null>(null);

// Only an open inspector subscribes to the shared settings. The parameter
// keeps its own range and the engine remains the sole source of motion.
export function ModulationInspector({ slot }: { slot: ModulationSlot }) {
  const controls = React.useContext(ModulationControls);
  if (!controls) return null;
  const key = slot === 'a' ? 'modulationSourceA' : 'modulationSourceB';
  const timing = getTransportMetrics(controls.state);
  return <>
    <p className="modulation-source-note">Changes affect every control assigned to Mod {slot.toUpperCase()}.</p>
    <ModulationSourceEditor slot={slot} config={controls.state[key]} onChange={config => controls.onChange(key, config)}
      clock={{ barDurationSec: timing.barDurationSec, phraseDurationSec: timing.effectivePhraseDurationSec }} />
  </>;
}

const MODULATION_DIVISIONS: DualSliderShapeDivision[] = ['4x', '2x', '1', '1/2', '1/4', '1/8', '1/16'];

// A fixed horizontal time axis keeps the seed speed independent of slope.
// Repeat a point at each discontinuity to draw a vertical step without a ramp.
function motionProfile(source: ModulationSourceConfig, layer = 0) {
  const stepped = source.type === 'sampleHold' || (source.type === 'shape' && source.shape.shape === 'square');
  const count = source.type === 'sampleHold' ? 8 : stepped ? 4 : 160;
  const values = Array.from({length: count + 1}, (_, i) => {
    const x = i / count, phase = x * Math.PI * 4;
    let wave: number;
    if (source.type === 'walk') {
      wave = .38*Math.sin(x*14+layer) + .25*Math.sin(x*33+layer) + .22*Math.cos(x*16+layer) + .15*Math.sin(x*51+layer);
    } else if (source.type === 'sampleHold') wave = Math.sin(i*3.61);
    else if (source.shape.shape === 'square') wave = i % 2 ? -1 : 1;
    else if (source.shape.shape === 'triangle') wave = 2/Math.PI * Math.asin(Math.sin(phase));
    else wave = Math.sin(phase);
    return +(36 - 28*wave).toFixed(2);
  });
  const path = values.map((y,i) => !i ? 'M0 '+y : stepped ? 'H'+320*i/count+'V'+y : 'L'+320*i/count+' '+y).join('');
  return {path:path+' V72 H0 Z', values:values.join(';'), stepped};
}

function formatModulationCycleDuration(seconds: number): string {
  return seconds < 1 ? `${Math.round(seconds * 1000)}ms` : `${seconds.toFixed(seconds < 10 ? 2 : 1)}s`;
}

function ModulationSpeedSlider({
  slot,
  value,
  paramKey,
  onChange,
}: {
  slot: ModulationSlot;
  value: number;
  paramKey: 'randomWalkSpeed' | 'shapeLfoSpeed';
  onChange: (value: number) => void;
}) {
  const info = getParamInfo(paramKey) ?? { min: 0.1, max: 5, step: 0.1 };
  const scale = { ...info, scale: 'log' as const };
  const toSpeed = (percent: number) => quantizeToStep(normToValue(percent / 100, scale), info);

  return (
    <SliderPrimitive
      className="modulation-speed-slider"
      style={{ marginBottom: 0 }}
      label="Speed"
      mode="single"
      value={valueToNorm(value, scale) * 100}
      hero={slot === 'a' ? '#4d9aba' : '#e58a2b'}
      variant="full"
      density="compact"
      displayValue={`${value.toFixed(1)}×`}
      formatValue={(percent) => `${toSpeed(percent).toFixed(1)}×`}
      onValueChange={(percent) => onChange(toSpeed(percent))}
    />
  );
}

function ModulationSourceVisualizer({
  slot,
  source,
  clock,
}: {
  slot: ModulationSlot;
  source: ModulationSourceConfig;
  clock: ModulationPreviewClock;
}) {
  const isFreeWalk = source.type === 'walk' && source.walk.relationship === 'free';
  const profile = React.useMemo(() => motionProfile(source), [source]);
  const cycleDurationSec = getModulationPreviewDurationSec(source, clock);
  const duration = `${cycleDurationSec * (source.type === 'shape' ? 2 : 1)}s`;
  const descriptor = source.type === 'walk'
    ? (isFreeWalk ? 'Independent paths' : `Shared Mod ${slot.toUpperCase()} path`)
    : source.type === 'sampleHold'
      ? 'Trigger-driven steps'
      : source.shape.timing.mode === 'sync'
        ? `${source.shape.timing.reference} · ${source.shape.timing.division} · ${formatModulationCycleDuration(cycleDurationSec)}`
        : `${source.shape.timing.mode} · ${source.shape.timing.speed.toFixed(1)}× · ${formatModulationCycleDuration(cycleDurationSec)}`;
  return (
    <div className="modulation-scope">
      <div className="modulation-scope-meta">
        <span>{source.type === 'walk' ? 'Random Walk' : source.type === 'sampleHold' ? 'Sample & Hold' : source.shape.shape}</span>
        <span>{descriptor}</span>
      </div>
      <svg viewBox="0 0 320 72" role="img" aria-label={`Mod ${slot.toUpperCase()} ${descriptor} visualizer`}>
        {isFreeWalk && <path d={motionProfile(source,3).path} fill="currentColor" opacity=".28" />}
        <path d={profile.path} fill="currentColor" opacity=".76"/>
        {source.type !== 'sampleHold' && <circle key={duration+source.type} className="modulation-scope-dot" r="4">
          <animate attributeName="cx" from="0" to="320" dur={duration} repeatCount="indefinite" />
          <animate attributeName="cy" values={profile.stepped ? profile.values.split(';').slice(0,-1).join(';') : profile.values}
            calcMode={profile.stepped ? 'discrete' : 'linear'} dur={duration} repeatCount="indefinite" />
        </circle>}
      </svg>
    </div>
  );
}

export function ModulationSourceEditor({
  slot,
  config,
  onChange,
  clock,
}: {
  slot: ModulationSlot;
  config: ModulationSourceConfig;
  onChange: (config: ModulationSourceConfig) => void;
  clock: ModulationPreviewClock;
}) {
  const headingId = React.useId();
  const fallback = slot === 'a' ? DEFAULT_MODULATION_SOURCE_A : DEFAULT_MODULATION_SOURCE_B;
  const source = normalizeModulationSourceConfig(config, fallback);
  const shapeConfig = source.type === 'shape'
    ? source.shape
    : { shape: 'sine' as const, timing: { mode: 'free' as const, speed: 1 } };
  const update = (patch: Partial<ModulationSourceConfig>) => onChange(
    normalizeModulationSourceConfig({ ...source, ...patch }, fallback),
  );
  const updateShapeTiming = (timing: DualSliderShapeTiming) => update({
    type: 'shape',
    shape: { ...shapeConfig, timing },
  });

  return (
    <section className={`modulation-source modulation-source--${slot}`} aria-labelledby={headingId}>
      <div className="modulation-source-heading">
        <span className="modulation-source-icon" aria-hidden="true">
          <ModulationModeIcon mode={source.type} />
        </span>
        <div>
          <strong id={headingId}>Mod {slot.toUpperCase()}</strong>
        </div>
      </div>

      <ModulationSourceVisualizer slot={slot} source={source} clock={clock} />

      <label className="modulation-field">
        <span>Type</span>
        <select
          value={source.type}
          aria-label={`Mod ${slot.toUpperCase()} type`}
          onChange={(event) => update({ type: event.target.value as ModulationSourceConfig['type'] })}
        >
          <option value="walk">Random Walk</option>
          <option value="sampleHold">Sample &amp; Hold</option>
          <option value="shape">Shape LFO</option>
        </select>
      </label>

      {source.type === 'walk' && source.walk && (
        <>
          <label className="modulation-field">
            <span>Relationship</span>
            <select
              value={source.walk.relationship}
              aria-label={`Mod ${slot.toUpperCase()} Random Walk relationship`}
              onChange={(event) => update({
                walk: { ...source.walk!, relationship: event.target.value === 'link' ? 'link' : 'free' },
              })}
            >
              <option value="free">Free</option>
              <option value="link">Link</option>
            </select>
          </label>
          <div className="modulation-field modulation-field--slider">
            <ModulationSpeedSlider
              slot={slot}
              value={source.walk.speed}
              paramKey="randomWalkSpeed"
              onChange={(speed) => update({ walk: { ...source.walk!, speed } })}
            />
          </div>
        </>
      )}

      {source.type === 'sampleHold' && (
        <p className="modulation-source-note">Holds each value until the next trigger.</p>
      )}

      {source.type === 'shape' && source.shape && (
        <>
          <label className="modulation-field">
            <span>Shape</span>
            <select
              value={source.shape.shape}
              aria-label={`Mod ${slot.toUpperCase()} waveform`}
              onChange={(event) => update({
                shape: { ...source.shape!, shape: event.target.value as DualSliderShape },
              })}
            >
              <option value="sine">Sine</option>
              <option value="triangle">Triangle</option>
              <option value="square">Square</option>
            </select>
          </label>
          <label className="modulation-field">
            <span>Mode</span>
            <select
              value={source.shape.timing.mode}
              aria-label={`Mod ${slot.toUpperCase()} Shape timing`}
              onChange={(event) => {
                const mode = event.target.value as DualSliderShapeTiming['mode'];
                updateShapeTiming(mode === 'sync'
                  ? { mode: 'sync', reference: 'bar', division: '1' }
                  : { mode, speed: source.shape!.timing.mode === 'sync' ? 1 : source.shape!.timing.speed });
              }}
            >
              <option value="free">Free</option>
              <option value="link">Link</option>
              <option value="sync">Sync</option>
            </select>
          </label>
          {source.shape.timing.mode === 'sync' ? (
            <div className="modulation-field-row">
              <label className="modulation-field">
                <span>Reference</span>
                <select
                  value={source.shape.timing.reference}
                  aria-label={`Mod ${slot.toUpperCase()} sync reference`}
                  onChange={(event) => updateShapeTiming({
                    ...source.shape!.timing as Extract<DualSliderShapeTiming, { mode: 'sync' }>,
                    reference: event.target.value === 'phrase' ? 'phrase' : 'bar',
                  })}
                >
                  <option value="bar">Bar</option>
                  <option value="phrase">Phrase</option>
                </select>
              </label>
              <label className="modulation-field">
                <span>Division / Multiple</span>
                <select
                  value={source.shape.timing.division}
                  aria-label={`Mod ${slot.toUpperCase()} sync division`}
                  onChange={(event) => updateShapeTiming({
                    ...source.shape!.timing as Extract<DualSliderShapeTiming, { mode: 'sync' }>,
                    division: event.target.value as DualSliderShapeDivision,
                  })}
                >
                  {MODULATION_DIVISIONS.map((division) => <option key={division} value={division}>{division}</option>)}
                </select>
              </label>
            </div>
          ) : (
            <div className="modulation-field modulation-field--slider">
              <ModulationSpeedSlider
                slot={slot}
                value={source.shape.timing.speed}
                paramKey="shapeLfoSpeed"
                onChange={(speed) => updateShapeTiming({
                  ...source.shape!.timing as Exclude<DualSliderShapeTiming, { mode: 'sync' }>,
                  speed,
                })}
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}
