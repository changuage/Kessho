import { CutIcon } from '../cutPaper/CutIcon';
import { studioOnly } from '../creativeFx/studioSession';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FxRoutingNodeId } from '../../audio/fxRoutingGraph';
import { TexturePrint } from './TexturePrint';
import type { DynamicsPageProps, ToggleableDynamicsModule } from '../dynamics/DynamicsPage';
import {
  DYNAMICS_DRIFT_CONTROLS as drift,
  DYNAMICS_EROSION_CONTROLS as erosion,
  DYNAMICS_DRIFT_QUALITY_CONTROLS as driftAdvanced,
  DYNAMICS_EROSION_QUALITY_CONTROLS as erosionAdvanced,
  DYNAMICS_EQ_CONTROL_SETS,
  DYNAMICS_SIDECHAIN_SHAPE_CONTROLS,
  DYNAMICS_SIDECHAIN_MIX_CONTROLS,
  DYNAMICS_SATURATION_CONTROLS,
  MASTER_SATURATION_CONTROLS,
  DYNAMICS_END_CHAIN_CONTROLS,
  DYNAMICS_END_CHAIN_QUALITY_CONTROLS,
  type DynamicsSliderControlDefinition as Control,
} from '../dynamics/dynamicsControlSchema';
import { EROSION_MOD_SOURCES, EROSION_MOD_TARGETS } from '../dynamics/dynamicsPresets';
import { getEqBandStates, getEqTrimDb } from '../dynamics/DynamicsVisualizers';
import { compressor, duck, frequencyResponse, media, motion, rate, transfer, stereoMotion, stereoMedia } from './textureResponse';
import { useVisibleInterval } from '../hooks/useVisibleInterval';
import { path, clamp, rail, setValue, useValues, type Controls, type Key } from './EffectControls';

type Processor = {
  name: string;
  bus: string;
  enabled: Exclude<ToggleableDynamicsModule, 'dynamicsBusEnabled'>;
  node?: FxRoutingNodeId;
  color: string;
  main: Key[];
  controls: readonly Control[];
  caption: string;
};
function eq(n: 1 | 2): Processor {
  const def = DYNAMICS_EQ_CONTROL_SETS[n - 1]!;
  const { trimControls, lowControls, midControls, highControls } = def;
  return {
    name: def.label,
    bus: 'Dynamics',
    node: def.id,
    enabled: def.enabledKey,
    color: n === 1 ? '--print-gold' : '--cp-blue',
    caption: 'Frequency response',
    main: [lowControls[1]!.key, midControls[1]!.key, highControls[1]!.key, trimControls[2]!.key],
    controls: [...trimControls, ...lowControls, ...midControls, ...highControls],
  };
}
const processors: Processor[] = [
  {
    name: 'Drift',
    bus: 'Degrade',
    node: 'degrade',
    enabled: 'driftEnabled',
    color: '--cp-blue',
    caption: 'Delay motion',
    main: ['driftDepth', 'driftRate', 'driftStereo', 'driftMix'],
    controls: [...drift, ...driftAdvanced],
  },
  {
    name: 'Erosion',
    bus: 'Degrade',
    node: 'degrade',
    enabled: 'erosionEnabled',
    color: '--cp-blue',
    caption: 'Quantization',
    main: ['erosionAge', 'erosionWow', 'erosionTone', 'erosionMix'],
    controls: [...erosion, ...erosionAdvanced],
  },
  eq(1),
  eq(2),
  {
    name: 'Compressor',
    bus: 'Master',
    enabled: 'endCompEnabled',
    color: '--print-plum',
    caption: 'Gain curve',
    main: ['endCompThreshold', 'endCompRatio', 'endCompReleaseMs', 'endCompMix'],
    controls: [...DYNAMICS_END_CHAIN_CONTROLS, ...DYNAMICS_END_CHAIN_QUALITY_CONTROLS],
  },
  {
    name: 'Sidechain',
    bus: 'Dynamics',
    node: 'sidechain',
    enabled: 'sidechainEnabled',
    color: '--cp-sage',
    caption: 'Key response',
    main: ['sidechainThreshold', 'sidechainRatio', 'sidechainReleaseMs', 'sidechainMix'],
    controls: [...DYNAMICS_SIDECHAIN_SHAPE_CONTROLS, ...DYNAMICS_SIDECHAIN_MIX_CONTROLS],
  },
  {
    name: 'Saturator',
    bus: 'Patch',
    node: 'creativeSaturation',
    enabled: 'dynamicsSaturationEnabled',
    color: '--cp-rust',
    caption: 'Transfer curve',
    main: DYNAMICS_SATURATION_CONTROLS.map((c) => c.key),
    controls: DYNAMICS_SATURATION_CONTROLS,
  },
  {
    name: 'Master sat',
    bus: 'Master',
    enabled: 'masterSaturationEnabled',
    color: '--cp-rust',
    caption: 'Transfer curve',
    main: MASTER_SATURATION_CONTROLS.map((c) => c.key),
    controls: MASTER_SATURATION_CONTROLS,
  },
];
const eqX = (hz: number) => Math.log(hz / 20) / Math.log(1000);
const X = (t: number) => 34 + 366 * clamp(t);
const Y = (t: number) => 94 - 84 * clamp(t);
const hz = (v: number) => (v >= 1000 ? (v / 1000).toFixed(1) + 'k' : Math.round(v) + '');
const trace = (fn: (u: number) => number, n = 192) => path(n, (t) => [X(t), Y(fn(t))]);
const ink = 'var(--cp-ink)';
const accent = 'currentColor';
const guide = 'var(--cp-rail)';
const fromDb = (v: number) => (v + 60) / 72;
const gainY = (v: number) => 0.5 + v / 48;

function Curve({ p, fx, inspecting }: { p: Processor; fx: Controls; inspecting?: Key }) {
  const eqId = p.node === 'eq1' || p.node === 'eq2' ? p.node : null;
  const id = p.enabled;
  const comp = id === 'endCompEnabled';
  const keys = useMemo(
    () =>
      (p.bus === 'Degrade' ? [...drift, ...erosion, ...driftAdvanced, ...erosionAdvanced] : p.controls).map(
        (c) => c.key,
      ),
    [p],
  );
  const read = useValues(fx, keys);
  const s = { ...fx.state, ...Object.fromEntries(keys.map((k) => [k, read(k)])) };
  const bands = eqId ? getEqBandStates(s, eqId, fx.sliderProps) : [];
  const grab = useRef<{ x: number; y: number; at: number; value: number; band: number }>();
  const [touchEditing, setTouchEditing] = useState(false);
  useEffect(() => { grab.current = undefined; setTouchEditing(false); }, [p.node]);
  let horizontal = p.main[1]!,
    vertical = p.main[0]!;
  let legend = 'Dashed · dry input';
  let title = p.caption,
    info = '',
    baseline = 0.5;
  let ticks = ['0', '¼', '½', '¾', '1'],
    labels = ['1', '0', '−1'];
  let curve: string, ref: string | undefined, extra: React.ReactNode, markers: React.ReactNode;
  const dot = (u: number, v: number, name: string) => (
    <ellipse
      key={name}
      cx={X(u)}
      cy={Y(v)}
      rx="4.3"
      ry="4.3"
      fill="var(--cp-paper)"
      stroke="currentColor"
      strokeWidth="2"
    >
      <title>{name}</title>
    </ellipse>
  );
  const rule = (u: number) => (
    <path d={`M${X(u)} 10V94`} stroke="currentColor" strokeDasharray="3 3" opacity=".65" />
  );
  if (eqId) {
    const mix = read(p.main[3]!);
    legend = 'Shading · separate bands　Line · mixed output';
    const response = frequencyResponse(bands, mix, getEqTrimDb(s, eqId, fx.sliderProps));
    curve = trace((t) => gainY(response(20 * 1000 ** t)), 366);
    labels = ['+24', '0 dB', '−24'];
    ticks = ['20', '100', '1k', '5k', '20k Hz'];
    info = bands.map((b) => hz(b.freq)).join('  /  ') + ' Hz';
    extra = bands.map((b, i) => {
      const solo = frequencyResponse([b], 1, 0);
      return (
        <path
          key={i}
          d={trace((t) => gainY(solo(20 * 1000 ** t))) + 'L400 52H34Z'}
          fill={['var(--cp-sage)', 'var(--cp-blue)', 'var(--cp-rust)'][i]}
          opacity=".19"
        />
      );
    });
    markers = bands.map((b) =>
      dot(eqX(b.freq), gainY(b.gain), b.label + ' · ' + hz(b.freq) + ' Hz · ' + b.gain.toFixed(1) + ' dB'),
    );
  } else if (comp) {
    horizontal = 'endCompThreshold';
    vertical = 'endCompRatio';
    const { output, recovery } = compressor(s);
    legend = 'Dashed · unity　Inset · 120 ms pulse at −6 dB';
    const u = 1 + s.endCompThreshold / 60;
    if (inspecting === 'endCompDetectorHp' || inspecting === 'endCompDetectorTilt')
      legend =
        'Detector · ' +
        Math.round(20 * 18 ** s.endCompDetectorHp) +
        ' Hz high-pass · ' +
        Math.round(100 * s.endCompDetectorTilt) +
        '% filtered';
    if (inspecting === 'endCompPeakBlend')
      legend =
        'Detector · ' +
        Math.round(100 * s.endCompPeakBlend) +
        '% peak / ' +
        Math.round(100 * (1 - s.endCompPeakBlend)) +
        '% RMS';
    if (inspecting === 'endCompClarity')
      legend = 'Clarity · up to ' + (5 * s.endCompClarity).toFixed(1) + ' dB above 2.8 kHz';
    if (inspecting === 'endCompBandSplit' || inspecting === 'endCompTwoBandAmount')
      legend =
        'Crossover · ' +
        Math.round(90 * (320 / 90) ** s.endCompBandSplit) +
        ' Hz · ' +
        Math.round(100 * s.endCompTwoBandAmount) +
        '% blend';
    title = 'Input → output · static';
    legend = 'Solid highs · low-frequency limit dashed · 1.2 kHz pivot';
    labels = ['+12', '−24', '−60'];
    ticks = ['−60', '−45', '−30', '−15', '0 dB'];
    baseline = 0;
    ref = trace((t) => fromDb(60 * t - 60));
    curve = trace((t) => fromDb(output(60 * t - 60)));
    const change = output(-6) + 6;
    info = '−6 dB in · ' + (change > 0 ? '+' : '') + change.toFixed(1) + ' dB gain';
    extra = (
      <>
        {rule(u)}
        <path d="M37 18H160" stroke={guide} />
        <path
          d={path(120, (t, i) => [37 + t * 123, 18 + Math.min(22, Math.max(-7, -recovery[i * 5]!))])}
          stroke={ink}
          strokeWidth="1.25"
          fill="none"
        />
        <text x="37" y="52">
          600 ms · recovery
        </text>
      </>
    );
    markers = dot(u, fromDb(output(s.endCompThreshold)), 'Threshold · ' + s.endCompThreshold + ' dB');
  } else if (id === 'sidechainEnabled') {
    horizontal = 'sidechainReleaseMs';
    vertical = 'sidechainAmount';
    const first = duck(s, 'A'),
      second = duck(s, 'B');
    const end = s.sidechainAttackMs + s.sidechainHoldMs,
      duration = Math.max(300, Math.ceil((end + s.sidechainReleaseMs * 1.25) / 100) * 100);
    const level = (d: number) => 1 + d / 36;
    const a = s.sidechainKeyA !== 'off';
    baseline = 1;
    labels = ['0 dB', '−18', '−36'];
    ticks = [0, 1, 2, 3, 4].map((i) => String((duration * i) / 4) + (i === 4 ? ' ms' : ''));
    title = 'Event-keyed ducking · 80% hit';
    legend =
      (a && s.sidechainKeyB !== 'off' ? 'Solid A · dashed B　' : '') +
      'Attack ' +
      s.sidechainAttackMs +
      ' · Hold ' +
      s.sidechainHoldMs +
      ' · Release ' +
      s.sidechainReleaseMs +
      ' ms';
    const keyLoss = (['A', 'B'] as const).map((key, i) => {
      const type = s[key === 'A' ? 'sidechainKeyA' : 'sidechainKeyB'];
      return type === 'off' ? null : type + ' ' + (i ? second : first)(end).toFixed(1) + ' dB';
    });
    info = keyLoss.filter(Boolean).join(' · ') || 'Keys off';
    curve = trace((t) => level((a ? first : second)(t * duration)), 366);
    if (a && s.sidechainKeyB !== 'off') ref = trace((t) => level(second(t * duration)), 366);
    extra = (
      <>
        {rule(s.sidechainAttackMs / duration)}
        {rule(end / duration)}
      </>
    );
    markers = dot(end / duration, level((a ? first : second)(end)), 'End of hold');
  } else if (id === 'driftEnabled' && s.textureModel !== 'legacy') {
    const m = stereoMotion(s);
    const top = Math.max(2, Math.ceil(m.center + m.span + 1));
    curve = trace((u) => m.delay(u * 4) / top);
    ref = trace((u) => m.delay(u * 4, true) / top);
    const lo = (m.center - m.span) / top, hi = (m.center + m.span) / top;
    extra = <rect x={34} y={Y(hi)} width={366} height={Y(lo)-Y(hi)} fill="currentColor" opacity=".14" />;
    title = 'Stereo delay · ms';
    labels = [String(top), String(top/2), '0'];
    ticks = ['0', '1', '2', '3', '4 s'];
    info = m.hz.toFixed(2) + ' Hz mean · ±' + m.span.toFixed(2) + ' ms';
    legend = 'Solid · left   Dashed · right · modeled 4 s';
    if (inspecting === 'driftDamp') legend = 'Target smoothing · ' + Math.round(m.lag*1000) + ' ms';
    if (inspecting === 'driftLpgAmount') legend = 'Linked envelope shapes the two independent histories';
  } else if (id === 'driftEnabled') {
    const { delay, t } = motion(s);
    const peak = Math.max(
      2,
      Math.ceil(
        1000 * (t.wowDepth + t.flutterDepth + t.randomDelayDepth + t.randomDriftDepth + t.jitterDepth) + 1,
      ),
    );
    const center = Math.max(3, 1000 * t.baseDelay);
    const floor = Math.max(0, Math.floor(Math.min(center, t.spreadBaseDelay * 1000) - peak));
    const top = Math.max(
      floor + 2,
      Math.min(75, Math.ceil(Math.max(center, t.spreadBaseDelay * 1000, delay(0)) + peak)),
    );
    const toUnit = (ms: number) => (ms - floor) / (top - floor);
    legend =
      (t.spreadDelayGain > 0.001 ? 'Dashed · spread　' : '') +
      'Filter ' +
      hz(t.highpassHz) +
      '–' +
      hz(t.lowpassHz) +
      ' Hz · Q ' +
      t.lowpassQ.toFixed(2);
    if (inspecting === 'driftAge')
      legend = 'Drift drive · ' + (t.saturation * 100).toFixed(2) + '% combined saturation';
    if (inspecting === 'driftDamp')
      legend = 'Random hold lag · ' + Math.round(t.randomHoldLag * 1000) + ' ms';
    if (inspecting === 'driftLpgAmount' || inspecting === 'driftEnvFollow')
      legend = 'Envelope · up to +' + t.envToLowpassGain.toFixed(1) + ' Hz at the low-pass';
    if (inspecting === 'driftStereo')
      legend =
        'Spread · ' +
        (100 * t.spreadDelayGain).toFixed(1) +
        '% gain · ' +
        (1000 * t.spreadBaseDelay).toFixed(2) +
        ' ms base';
    if (inspecting === 'driftDiffusion')
      legend = t.modeActive
        ? 'Diffusion · ' + Math.round(t.driftDiffusion * 100) + '%'
        : 'Diffusion needs a water mode';
    const span = (spread: boolean, limit: number) => trace((u) => toUnit(delay(u * 4, spread, limit)), 366);
    curve = span(false, 0);
    if (t.spreadDelayGain > 0.001) ref = span(true, 0);
    const band =
      span(false, 1) +
      path(366, (u) => [X(1 - u), Y(toUnit(delay((1 - u) * 4, false, -1)))]).replace('M', 'L') +
      'Z';
    extra = <path d={band} fill="currentColor" opacity=".14" />;
    labels = [String(top), String((top + floor) / 2), String(floor)];
    ticks = ['0', '1', '2', '3', '4 s'];
    title = 'Delay range · ms';
    info = t.wowFrequency.toFixed(2) + ' Hz wow · ' + (t.wowDepth * 1000).toFixed(2) + ' ms depth';
  } else if (id === 'erosionEnabled' && s.textureModel !== 'legacy') {
    const m = stereoMedia(s);
    horizontal = 'erosionAge'; vertical = 'erosionWow';
    title = '3 kHz media probe';
    ticks = ['0','¼','½','¾','1 ms']; labels = ['+1','0','−1'];
    curve = trace((u)=>.5+.5*m.samples[Math.round(u*48)]!);
    ref = trace((u)=>.5+.5*m.source(u*48));
    info = hz(m.hp)+'–'+hz(m.cutoff)+' Hz · '+(m.quantize? (rate*m.ratio/1000).toFixed(1)+' kHz · '+m.bits.toFixed(1)+' bit':s.textureModel==='digital'?'Digital · no crush':'analog path · no crush');
    legend = 'Modeled colour · dry dashed · stochastic effects excluded';
    if (inspecting==='erosionWow'||inspecting==='erosionFlutter'||inspecting==='erosionDrift'||inspecting==='erosionWobbleSpeed') {
      title='Motion · ms'; ticks=['0','1','2','3','4 s'];
      const span=m.wowMs+m.flutterMs+m.slowMs;
      const top=Math.max(2,Math.ceil(span*2+1));
      const tri=(p:number)=>{const a=1-Math.abs(2*(p%1)-1);return 2*a*a*(3-2*a)-1;};
      curve=trace(u=>(span+m.wowMs*tri(u*4*m.wowHz)+m.flutterMs*tri(u*4*m.flutterHz))/top);
      ref=trace(()=>span/top);labels=[String(top),String(top/2),'0'];
      legend='Wow '+m.wowHz.toFixed(2)+' Hz · Flutter '+m.flutterHz.toFixed(1)+' Hz';
    }
    if(inspecting==='erosionCorrosion'||inspecting==='erosionEventAmount')
      legend='Random failure · '+(m.failure*.85).toFixed(2)+' events/s · ≤'+Math.round(m.failure*88)+'% attenuation';
    if(inspecting==='erosionNoise')legend='Keyed noise · '+(m.noise*100).toFixed(2)+'% full-scale maximum';
  } else if (id === 'erosionEnabled') {
    const { samples, source, cutoff, ratio, bits, clean, t } = media(s);
    horizontal = 'erosionAlias';
    vertical = 'erosionAge';
    title = '3 kHz test tone';
    legend =
      'Dashed · dry　Wow ' +
      (t.wowDepth * 1000).toFixed(2) +
      ' ms · Flutter ' +
      t.flutterFrequency.toFixed(1) +
      ' Hz';
    ticks = ['0', '¼', '½', '¾', '1 ms'];
    labels = ['+1', '0', '−1'];
    if (inspecting === 'erosionProfileAmount')
      legend =
        'Media notch · ' +
        Math.round(2600 + t.rawErosionGeneration * 1400 + t.rawCorrosion * 900) +
        ' Hz · ' +
        (t.erosionColorInfluence * t.erosionProfileAmount * 100).toFixed(1) +
        '% profile';
    if (inspecting === 'erosionEventAmount') {
      const amount =
        t.erosionFailureInfluence *
        t.erosionEventAmount *
        (0.35 + 0.35 * t.rawCorrosion + 0.2 * t.rawErosionGeneration + 0.1 * t.rawMediaWear);
      legend =
        amount > 0.0001
          ? 'Event rate · ' + (0.015 + Math.min(1, amount) * 1.15).toFixed(3) + ' Hz'
          : 'Events need mix above 25% and a nonzero amount';
    }
    if (inspecting === 'erosionSaturation')
      legend = 'Combined saturation · ' + (100 * t.saturation).toFixed(2) + '%';
    if (inspecting === 'erosionTone') legend = 'Low-pass · ' + Math.round(t.lowpassHz) + ' Hz';
    if (inspecting === 'erosionNoise') legend = 'Noise gain · ' + (100 * t.noiseGain).toFixed(3) + '%';
    if (inspecting === 'erosionDitherAmount')
      legend = clean
        ? 'Dither needs quantization'
        : 'Dither scale · ' + (100 * t.erosionDitherAmount).toFixed(1) + '%';
    if (
      t.erosionQuality === 0 &&
      ['erosionProfileAmount', 'erosionEventAmount', 'erosionDitherAmount'].includes(inspecting ?? '')
    )
      legend = 'Inactive in Classic quality';
    const sample = (n: number) => samples[n]!;
    curve = path(96, (_, i) => [X(Math.ceil(i / 2) / 48), Y(0.5 + 0.5 * sample(Math.floor(i / 2)))]);
    ref = trace((u) => 0.5 + 0.5 * source(u * 48));
    info =
      hz(cutoff) +
      ' Hz LP · ' +
      (clean ? 'No crush' : ((rate * ratio) / 1000).toFixed(1) + ' kHz · ' + bits.toFixed(1) + ' bit');
    extra = <path d={curve + 'L400 52H34Z'} fill={accent} opacity={0.08 + 0.18 * t.erosionMix} />;
  } else {
    const prefix = id === 'masterSaturationEnabled' ? 'masterSaturation' : 'dynamicsSaturation';
    const mode = s[`${prefix}Mode`],
      drive = s[`${prefix}Drive`];
    const fn = transfer(mode, drive, s[`${prefix}Tone`], s[`${prefix}Bias`], 'high');
    const low = transfer(mode, drive, s[`${prefix}Tone`], s[`${prefix}Bias`], 'low');
    horizontal = p.main[2]!;
    const factor = drive > 0.66 ? 4 : drive > (s[`${prefix}Quality`] === 'hq' ? 0.12 : 0.18) ? 2 : 1;
    title = 'Input → output · static';
    legend = 'Solid highs · low-frequency limit dashed · 1.2 kHz pivot';
    ticks = ['−1', '−0.5', '0', '+0.5', '+1'];
    labels = ['+1', '0', '−1'];
    info = 'Out at −1 / +1 · ' + fn(-1).toFixed(2) + ' / ' + fn(1).toFixed(2) + ' · ' + factor + '×';
    ref = trace((t) => .5 + low(2*t-1)/2);
    extra=<path d={trace(t=>t)} stroke="currentColor" opacity=".22" fill="none" />;
    curve = trace((t) => 0.5 + fn(2 * t - 1) / 2);
    markers = dot(0.5, 0.5 + fn(0) / 2, 'Zero input · ' + fn(0).toFixed(3));
  }
  const begin = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || !e.isPrimary || (e.pointerType === 'touch' && !touchEditing)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const u = ((e.clientX - rect.left) * 420) / rect.width;
    const v = ((e.clientY - rect.top) * 118) / rect.height;
    const dist = (b: (typeof bands)[number]) => Math.hypot(u - X(eqX(b.freq)), v - Y(gainY(b.gain)));
    const band = bands.reduce((best, b, i) => (dist(b) < dist(bands[best]!) ? i : best), 0);
    const b = bands[band];
    grab.current = {
      x: e.clientX,
      y: e.clientY,
      band,
      at: b ? eqX(b.freq) : read(horizontal),
      value: b ? b.gain : read(vertical),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const drag = (e: React.PointerEvent<SVGSVGElement>) => {
    const start = grab.current;
    if (!start || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const r = e.currentTarget.getBoundingClientRect();
    const dx = ((e.clientX - start.x) * 420) / (r.width * 366),
      dy = ((start.y - e.clientY) * 118) / (r.height * 84);
    const b = bands[start.band];
    if (b) {
      setValue(fx, b.freqKey, 20 * 1000 ** clamp(start.at + dx));
      if (b.type !== 'lowpass' && b.type !== 'highpass')
        setValue(fx, b.gainKey, Math.max(-18, Math.min(18, start.value + dy * 48)));
    } else if (comp) {
      setValue(fx, horizontal, Math.max(-60, Math.min(0, start.at + dx * 60)));
      setValue(fx, vertical, Math.max(1, Math.min(20, start.value * 20 ** dy)));
    } else if (id === 'sidechainEnabled') {
      setValue(fx, horizontal, Math.max(20, Math.min(1500, start.at * 10 ** dx)));
      setValue(fx, vertical, clamp(start.value - dy));
    } else {
      setValue(fx, horizontal, clamp(start.at + dx));
      setValue(fx, vertical, clamp(start.value + dy));
    }
  };
  const label = (k: Key) => p.controls.find((c) => c.key === k)?.label;
  const hint = eqId
    ? 'Drag a band to change frequency and gain'
    : '↔ ' + label(horizontal) + ' · ↕ ' + label(vertical);
  return (
    <figure className="cp-fx-curve">
      <figcaption>
        <strong>{title}</strong>
        <span>{info}</span>
      </figcaption>
      <button type="button" className="cp-texture-touch-edit" aria-pressed={touchEditing}
        onClick={() => { grab.current = undefined; setTouchEditing(value => !value); }}>
        {touchEditing ? 'Done editing graph' : 'Drag graph on touch'}
      </button>
      <svg
        className={touchEditing ? 'cp-touch-graph-edit' : undefined}
        viewBox="0 0 420 118"
        role="img"
        aria-label={p.name + ' preview · ' + title + ' · ' + info + '. ' + hint}
        onPointerDown={begin}
        onPointerMove={drag}
        onPointerCancel={() => { grab.current = undefined; }}
        onLostPointerCapture={() => {
          grab.current = undefined;
        }}
      >
        {labels.map((v, i) => (
          <g key={i}>
            <text x="28" y={Y(1 - i * 0.5) + 3.6} textAnchor="end">
              {v}
            </text>
            <path
              d={`M34 ${Y(1 - i * 0.5)}H400`}
              stroke={1 - i * 0.5 === baseline ? guide : 'var(--cp-line)'}
              strokeWidth=".8"
            />
          </g>
        ))}
        {ticks.map((v, i) => {
          const x = X(eqId ? eqX([20, 100, 1000, 5000, 20000][i]!) : i / 4);
          return (
            <g key={i}>
              <path d={`M${x} 10V97`} stroke="var(--cp-line)" strokeWidth=".7" strokeDasharray="2 3" />
              <text x={x} y="110" textAnchor={i === 4 ? 'end' : 'middle'}>
                {v}
              </text>
            </g>
          );
        })}
        {extra}
        {ref && (
          <path d={ref} fill="none" stroke={ink} strokeWidth="1.25" strokeDasharray="4 3" opacity=".6" />
        )}
        {(comp || id === 'sidechainEnabled' || id.includes('Saturation')) && (
          <path
            d={
              curve + (id === 'sidechainEnabled' ? 'L400 10H34Z' : `L400 ${Y(comp ? fromDb(0) : 1)} L34 94Z`)
            }
            fill={accent}
            opacity=".13"
          />
        )}
        <path d={curve} stroke={accent} strokeWidth="1.8" strokeLinejoin="round" fill="none" />
        {markers}
      </svg>
      <div className="cp-response-note">
        <span>{legend}</span>
        <span>{eqId ? '↔ Hz　↕ dB' : hint}</span>
      </div>
    </figure>
  );
}

type RackProps = Controls &
  Pick<
    DynamicsPageProps,
    'isRunning' | 'openPatch' | 'getDynamicsTelemetry' | 'onSelectChange' | 'onVisualTelemetryActiveChange'
  > & {
    presets: Record<Processor['enabled'], React.ReactNode>;
    groupPresets: Record<'Degrade' | 'Dynamics' | 'Master', React.ReactNode>;
    enable: (k: ToggleableDynamicsModule, v: boolean) => void;
    render: (c: Control) => React.ReactNode;
  };
// Keep Original deliberately secondary in fresh Studio, without removing an
// established stopped workflow or rewriting a loaded legacy preset.
export function TextureCompatibility({ studioMode = studioOnly, legacy, running, chooseOriginal }: {
  studioMode?: boolean; legacy: boolean; running: boolean; chooseOriginal: () => void;
}) {
  if (!studioMode || legacy) return null;
  return <details className="cp-texture-detail">
    <summary>Compatibility</summary>
    <p>Original uses the previous shared Drift and Erosion renderer, including its modulation matrix. It remains playable, but new Texture effect presets must use Studio. Save your current Studio preset before changing the sound.</p>
    <button type="button" disabled={running} onClick={() => { if (!running) chooseOriginal(); }}>Use Original Texture controls</button>
    {running && <small> Stop playback to change renderer.</small>}
  </details>;
}
// This setup must be available even when both legacy engines are off or
// another Texture processor is selected. Do not convert a loaded sound on recall.
export function OriginalTextureAuthoringNotice({ studioMode = studioOnly, legacy, running, chooseStudio }: {
  studioMode?: boolean; legacy: boolean; running: boolean; chooseStudio: () => void;
}) {
  if (!studioMode || !legacy) return null;
  return <div className="cp-texture-bank" role="group" aria-label="Original Texture compatibility">
    <small>Original Drift and Erosion · playback preserved. Set up Studio to save these effects.</small>
    <button type="button" disabled={running} onClick={() => { if (!running) chooseStudio(); }}>Set up Studio Texture</button>
    {running && <small>Stop playback to change renderer.</small>}
  </div>;
}
function Meters({ fx }: { fx: RackProps }) {
  const [snapshot, setSnapshot] = useState<ReturnType<NonNullable<RackProps['getDynamicsTelemetry']>>>();
  const active = !!fx.isRunning && !!fx.getDynamicsTelemetry;
  const setActive = fx.onVisualTelemetryActiveChange;
  useEffect(() => {
    setActive?.(active);
    return () => setActive?.(false);
  }, [active, setActive]);
  useVisibleInterval(() => setSnapshot(fx.getDynamicsTelemetry?.()), 100, { enabled: active });
  const live = active ? snapshot?.worklet : null;
  return (
    <div className="cp-fx-meters">
      {live ? (
        <>
          {[
            ['Master input', live.endInputPeak],
            ['Master output', live.endOutputPeak],
          ].map(([label, v]) => {
            const db = 20 * Math.log10(Math.max(0.0001, Number(v)));
            return (
              <div key={label}>
                {label}
                <meter value={db} min="-80" max="0" />
                {db <= -80 ? '−∞' : db.toFixed(1)} dB
              </div>
            );
          })}
          <div>Limiter reduction {Number(snapshot?.endCompReductionDb ?? 0).toFixed(1)} dB</div>
        </>
      ) : active ? (
        'Waiting for audio telemetry'
      ) : (
        'Play to monitor levels'
      )}
    </div>
  );
}

function EqSection({ p, fx }: { p: Processor; fx: RackProps }) {
  const eq = DYNAMICS_EQ_CONTROL_SETS[p.node === 'eq1' ? 0 : 1]!;
  const edge = (low: boolean) => {
    const key = low ? eq.lowTypeKey : eq.highTypeKey;
    const name = low ? 'Low' : 'High';
    const type = fx.state[key];
    const band = low ? eq.lowControls : eq.highControls;
    return (
      <div>
        <label>
          {name}
          <select
            aria-label={p.name + ' ' + name.toLowerCase() + ' band'}
            value={type}
            onChange={(e) => fx.onSelectChange(key, e.target.value)}
          >
            <option value="shelf">Shelf</option>
            <option value="bell">Bell</option>
            {low ? <option value="highpass">High-pass</option> : <option value="lowpass">Low-pass</option>}
          </select>
        </label>
        {band
          .filter((c) => {
            const k = String(c.key);
            if (type === 'highpass' || type === 'lowpass') return !k.endsWith('Gain') && !k.endsWith('Slope');
            return !k.endsWith(type === 'shelf' ? 'Q' : 'Slope');
          })
          .map(fx.render)}
      </div>
    );
  };
  return (
    <>
      <div>
        {edge(true)}
        <div>
          <strong>Mid</strong>
          {eq.midControls.map(fx.render)}
        </div>
      </div>
      <div>
        {edge(false)}
        <div>
          <strong>Trim</strong>
          {eq.trimControls.map(fx.render)}
        </div>
      </div>
    </>
  );
}

// Keep the primary gestures first, then group the finer adjustments by ear.
const groups = {
  driftEnabled: ['Movement', 'Colour', ['driftDiffusion', 'driftAntiComb']],
  erosionEnabled: ['Movement', 'Surface', ['erosionFlutter', 'erosionDrift', 'erosionWobbleSpeed']],
  endCompEnabled: [
    'Compression',
    'Detector & colour',
    ['endCompAttackMs', 'endCompKnee', 'endCompMakeup', 'endCompAutoMakeup'],
  ],
  sidechainEnabled: ['Envelope', 'Key & shape', ['sidechainAttackMs', 'sidechainHoldMs']],
} as const;

function EngineControls({ p, fx }: { p: Processor; fx: RackProps }) {
  const id = p.enabled;
  if (id === 'dynamicsEq1Enabled' || id === 'dynamicsEq2Enabled') return <EqSection p={p} fx={fx} />;
  if (id === 'masterSaturationEnabled' || id === 'dynamicsSaturationEnabled') {
    const prefix = id === 'masterSaturationEnabled' ? 'masterSaturation' : 'dynamicsSaturation';
    const mode = `${prefix}Mode` as const,
      quality = `${prefix}Quality` as const;
    return (
      <>
        <div>
          <strong>Character</strong>
          {p.controls.map(fx.render)}
        </div>
        <div>
          <strong>Model</strong>
          <label>
            Mode{' '}
            <select
              aria-label={p.name + ' mode'}
              value={fx.state[mode]}
              onChange={(e) => fx.onSelectChange(mode, e.target.value)}
            >
              {['clean', 'tape', 'tube', 'diode', 'fold'].map((m) => (
                <option key={m} value={m}>
                  {m[0]!.toUpperCase() + m.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Quality{' '}
            <select
              aria-label={p.name + ' quality'}
              value={fx.state[quality]}
              onChange={(e) => fx.onSelectChange(quality, e.target.value)}
            >
              <option value="eco">Eco</option>
              <option value="smooth">Smooth</option>
              <option value="hq">HQ</option>
            </select>
          </label>
        </div>
      </>
    );
  }
  const [mainLabel, detailLabel, additional] = groups[id];
  const v2 = fx.state.textureModel !== 'legacy';
  const driftEngine = id === 'driftEnabled', erosionEngine = id === 'erosionEnabled';
  const primary: Key[] = v2 && driftEngine ? ['driftDepth','driftRate','driftDamp','driftLpgAmount','driftStereo','driftMix']
    : v2 && erosionEngine ? ['erosionAge','erosionWow','erosionFlutter','erosionCorrosion','erosionSaturation','erosionMix']
    : [...p.main, ...additional];
  const unsupported: Key[] = v2 && driftEngine ? ['driftDiffusion'] :
    v2 && erosionEngine && fx.state.textureModel!=='digital' ? ['erosionAlias','erosionDitherAmount'] : [];
  const other = p.controls.filter(
    (c) =>
      !primary.includes(c.key) && !unsupported.includes(c.key) &&
      c.key !== 'degradeHp' &&
      c.key !== 'degradeLp' &&
      (fx.state.endCompMode === 'twoBand' ||
        (c.key !== 'endCompTwoBandAmount' && c.key !== 'endCompBandSplit')),
  );
  return (
    <>
      <div>
        <strong>{mainLabel}</strong>
        {primary.map((key) => {
          const control=p.controls.find((c)=>c.key===key)!;
          const label=v2?({erosionCorrosion:'Failure',erosionSaturation:'Saturate',driftStereo:'Width',driftLpgAmount:'LPG'} as Partial<Record<Key,string>>)[key]:undefined;
          return fx.render(label?{...control,label}:control);
        })}
      </div>
      <div>
        {driftEngine && <label>Profile <select aria-label="Drift profile" value={fx.state.driftMode}
          onChange={e=>fx.onSelectChange('driftMode',e.target.value)}>
          <option value="clean">Clean</option><option value="shallowWater">Shallow Water</option><option value="abyssWater">Abyss Water</option>
        </select></label>}
        {erosionEngine && <><label>Medium <select aria-label="Texture renderer and medium" value={fx.state.textureModel}
          onChange={e=>fx.onSelectChange('textureModel',e.target.value)}>
            {!studioOnly ? <option value="legacy" disabled={!!fx.isRunning && v2}>Original · legacy</option>
            : !v2 && <option value="legacy" disabled>Original · legacy</option>}
          {['uncolored','reel','cassette','vhs','copies','digital'].map(m=><option key={m} value={m}
            disabled={!!fx.isRunning && !v2}>{m[0]!.toUpperCase()+m.slice(1)}</option>)}
        </select></label><small className="cp-texture-mode-note">{fx.isRunning && !v2 ? 'Stop playback to choose a medium.' : 'Shared with Drift'}</small>
          <TextureCompatibility legacy={!v2} running={!!fx.isRunning} chooseOriginal={()=>fx.onSelectChange('textureModel','legacy')} />
        </>}
        <details className="cp-texture-detail"><summary>{detailLabel} · Details</summary>
        {id === 'sidechainEnabled' &&
          (['A', 'B'] as const).map((letter) => {
            const key = letter === 'A' ? 'sidechainKeyA' : 'sidechainKeyB';
            return (
              <label key={key}>
                Key {letter}
                <select
                  value={fx.state[key]}
                  aria-label={'Sidechain key ' + letter}
                  onChange={(e) => fx.onSelectChange(key, e.target.value)}
                >
                  {['off', 'sub', 'kick', 'click', 'beepHi', 'beepLo', 'noise', 'membrane'].map((v) => (
                    <option key={v} value={v}>
                      {v[0]!.toUpperCase() + v.slice(1)}
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
        {other.map(fx.render)}
        {!v2 && (driftEngine||erosionEngine) && <label>Quality <select aria-label={p.name+' quality'}
          value={driftEngine?fx.state.driftQuality:fx.state.erosionQuality}
          onChange={e=>fx.onSelectChange(driftEngine?'driftQuality':'erosionQuality',e.target.value)}>
          {(driftEngine?['eco','balanced','hq']:['classic','media','hq']).map(q=><option key={q} value={q}>{q}</option>)}
        </select></label>}
        </details>
        {erosionEngine && !v2 && <details className="cp-texture-detail"><summary>Modulation matrix · Original</summary>
          <div className="cp-erosion-matrix-scroll" role="region" aria-label="Original Erosion modulation matrix" tabIndex={0} style={{overflowX:'auto',maxWidth:'100%',minWidth:0}}>
            <div className="dynamics-mod-matrix">
              <div className="dynamics-mod-corner">Source</div>
              {EROSION_MOD_TARGETS.map(target=><div key={target.id} className="dynamics-mod-header">{target.label}</div>)}
              {EROSION_MOD_SOURCES.flatMap(source=>[<div key={source.id} className="dynamics-mod-source">{source.label}</div>,...EROSION_MOD_TARGETS.map(target=><div key={source.keys[target.id]} className="dynamics-mod-cell">{<fx.SliderComponent label={`${source.label} ${target.label}`} value={Number(fx.state[source.keys[target.id]] ?? 0)} paramKey={source.keys[target.id]} onChange={fx.onParamChange} helpPage="texture" {...fx.sliderProps(source.keys[target.id])} />}</div>)])}
            </div>
          </div>
        </details>}
      </div>
    </>
  );
}

// Surface the effect of secondary controls that don't change the plotted
// quantity (for example detector filtering on a static transfer curve).
function Editor({ p, fx, focused }: { p: Processor; fx: RackProps; focused: boolean }) {
  const [inspecting, inspect] = useState<Key>();
  const render = (control: Control) => (
    <div
      key={control.key}
      onPointerEnter={() => inspect(control.key)}
      onPointerLeave={() => inspect(undefined)}
      onFocusCapture={() => inspect(control.key)}
      onBlurCapture={() => inspect(undefined)}
    >
      {fx.render(control)}
    </div>
  );
  return (
    <article
      className="cp-texture-editor"
      data-focused={focused}
      aria-label={p.name + ' editor'}
      style={{ '--voice': 'var(' + p.color + ')' } as React.CSSProperties}
    >
      <div className="cp-texture-voice">
        <div>
          <h3>{p.name}</h3>
          <small>{fx.state[p.enabled] ? 'On' : 'Bypassed'}</small>
        </div>
        <div className="cp-fx-preset">{fx.presets[p.enabled]}</div>
      </div>
      <Curve p={p} fx={fx} inspecting={inspecting} />
      <div className="cp-texture-controls">
        <EngineControls p={p} fx={{ ...fx, render }} />
      </div>
    </article>
  );
}

export function PaperTexture(fx: RackProps) {
  const { state } = fx;
  const [focus, setFocus] = useState(() => processors.find((p) => state[p.enabled]) ?? processors[0]!);
  const [meters, showMeters] = useState(false);
  const [group, setGroup] = useState<keyof RackProps['groupPresets']>('Degrade');
  const start = 2 * Math.floor(processors.indexOf(focus) / 2);
  const pair = processors.slice(start, start + 2);
  const count = processors.filter((p) => state[p.enabled]).length;
  const busActive = Boolean(state.dynamicsBusEnabled || state.dynamicsEq1Enabled || state.dynamicsEq2Enabled || state.sidechainEnabled);
  const colour = (p: Processor) => ({ '--voice': 'var(' + p.color + ')' }) as React.CSSProperties;
  return (
    <section className="cp-fx cp-fx-texture">
      <div className="cp-texture-head">
        <h2><CutIcon id="texture" size={21}/> Texture</h2>
        <small role="status">{count} on</small>
        {fx.getDynamicsTelemetry && (
          <button
            type="button"
            className="cp-fx-choice"
            aria-pressed={meters}
            onClick={() => showMeters(!meters)}
          >
            Meters
          </button>
        )}
        {fx.openPatch && (
          <button type="button" onClick={fx.openPatch}>
            Patch <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 10L10 2M4 2h6v6" stroke="currentColor" fill="none"/></svg>
          </button>
        )}
      </div>
      <OriginalTextureAuthoringNotice legacy={state.textureModel === 'legacy'} running={!!fx.isRunning}
        chooseStudio={() => fx.onSelectChange('textureModel', 'uncolored')} />
      {meters && <Meters fx={fx} />}
      <div className="cp-texture-bank" role="group" aria-label="Dynamics Bus">
        <strong>Dynamics Bus</strong>
        <button type="button" aria-label="Dynamics Bus power" aria-pressed={busActive} onClick={()=>fx.enable('dynamicsBusEnabled',!busActive)}>{busActive?'FX On':'FX Off'}</button>
        <small>EQ 1 · EQ 2 · Sidechain</small>
      </div>
      <div className="cp-prints" role="group" aria-label="Texture engines">
        {processors.map((p) => {
          const on = !!state[p.enabled],
            selected = p === focus;
          return (
            <div
              key={p.enabled}
              style={colour(p)}
              data-on={on}
              data-companion={pair.includes(p) && !selected}
            >
              <button
                type="button"
                className="cp-print-pick"
                aria-label={'Edit ' + p.name}
                aria-pressed={selected}
                aria-controls="texture-editor"
                onClick={() => setFocus(p)}
              >
                <TexturePrint engine={p.enabled} />
                <span>{p.name}</span>
              </button>
              <button
                type="button"
                className="cp-print-power"
                role="switch"
                aria-label={p.name}
                aria-checked={on}
                onClick={() => fx.enable(p.enabled, !on)}
              >
                <svg width="35" height="20" viewBox="0 0 35 20" aria-hidden="true">
                  <path
                    d="M10 1.5L25 1Q33.5 2 34 10Q33.8 18 25 18.5L10 19Q1.5 18.5 1 10Q1 2.5 10 1.5Z"
                    fill={on ? 'currentColor' : 'none'}
                    stroke="currentColor"
                    strokeWidth="1.4"
                  />
                  <path
                    className="cp-pip"
                    d="M4.6 10Q5 4 11 4Q17.4 4.7 16 11Q15 16 9 16Q4.2 15 4.6 10Z"
                    fill={on ? 'var(--cp-paper)' : 'currentColor'}
                  />
                </svg>
                <span>{on ? 'On' : 'Off'}</span>
              </button>
            </div>
          );
        })}
      </div>
      <div className="cp-texture-pair" id="texture-editor">
        {pair.map((p) => (
          <Editor key={p.enabled} p={p} fx={fx} focused={focus === p} />
        ))}
      </div>
      {focus.bus === 'Degrade' && (
        <div className="cp-texture-return" role="group" aria-label="Shared Drift and Erosion return">
          <strong>Drift + Erosion</strong>
          {rail(fx, 'degradeLevel', 'Return')}
          {rail(fx, 'degradeHp', 'High-pass')}
          {rail(fx, 'degradeLp', 'Low-pass')}
        </div>
      )}
      <div className="cp-texture-bank">
        <strong>Group presets</strong>
        <select
          aria-label="Preset group"
          value={group}
          onChange={(e) => setGroup(e.target.value as typeof group)}
        >
          {Object.keys(fx.groupPresets).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <div className="cp-fx-preset">{fx.groupPresets[group]}</div>
      </div>
    </section>
  );
}
