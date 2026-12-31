import { CutIcon } from '../cutPaper/CutIcon';
import { memo, useState } from 'react';
import {
  Handle,
  clamp,
  random,
  rail,
  setValue,
  Switch,
  useValues,
  type Controls,
  type Key,
} from './EffectControls';
import type { CoreProductGranularVisualEvent } from '../../audio/coreProductTelemetry';
import type { GranularPageProps } from '../granular/GranularPage';

const colors = ['var(--cp-rust)', 'var(--cp-blue)', 'var(--cp-sage)', 'var(--k-violet)'];
export type BufferData = {
  waveform: Float32Array | null;
  events: readonly CoreProductGranularVisualEvent[];
  head: number;
  positions: readonly number[];
  live: boolean;
  compact: boolean;
  bufferSeconds: number;
};
export type Reader = {
  enabled: boolean;
  anchor: number;
  window: number;
  length: number;
  density: number;
  reverse: boolean;
  spray: number;
  summary: string;
  clean?: boolean;
  alternate?: boolean;
};

const Wave = memo(function Wave({
  samples,
  x,
  span,
}: {
  samples: Float32Array | null;
  x: number;
  span: number;
}) {
  if (!samples?.length) return <path d={`M${x} 61h${span}`} stroke="var(--cp-rail)" />;
  const bins = Math.min(samples.length, Math.floor(span / 2.5));
  let d = '';
  for (let i = 0; i < bins; i++) {
    let max = 0;
    for (
      let j = Math.floor((i * samples.length) / bins);
      j < Math.floor(((i + 1) * samples.length) / bins);
      j++
    )
      max = Math.max(max, Math.abs(samples[j]!));
    const a = Math.max(1, clamp(Math.sqrt(max)) * 31);
    d += `M${(x + ((i + 0.5) * span) / bins).toFixed(1)} ${(61 - a).toFixed(1)}v${(2 * a).toFixed(1)}`;
  }
  return <path stroke="currentColor" opacity=".8" d={d} />;
});

// Reader positions update during playback. Reuse the authored marks until a voice setting changes.
const GrainMarks = memo(function GrainMarks({
  count,
  i,
  begin,
  end,
  x,
  left,
  span,
  windowWidth,
  y,
  h,
  len,
  active,
  color,
  spray,
  alternate,
  reverse,
}: Record<
  'count' | 'i' | 'begin' | 'end' | 'x' | 'left' | 'span' | 'windowWidth' | 'y' | 'h' | 'len' | 'spray',
  number
> & { active: boolean; color: string; alternate?: boolean; reverse: boolean }) {
  return (
    <>
      {Array.from({ length: count }, (_, j) => {
        const u = clamp(
          (Math.min(end - (spray * windowWidth) / 2, Math.max(begin + (spray * windowWidth) / 2, x)) -
            left +
            (random(j + i * 78) - 0.5) * spray * windowWidth) /
            span,
        );
        const a = Math.min(left + span - len / 2, Math.max(left + len / 2, left + span * u)),
          b = y + 21 + random(j * 139 + 321) * (h - 43);
        return (
          <path
            key={j}
            d="M-5 0Q-4 -5 1 -3L6 0L1 3Q-4 5 -5 0"
            transform={`translate(${a} ${b}) scale(${(alternate ? j % 2 : reverse) ? -len / 11 : len / 11} 1)`}
            fill={color}
            opacity={active ? 0.8 : 0.52}
          />
        );
      })}
    </>
  );
});

export function Readers({
  data,
  voices,
  selected,
  select,
  anchor,
  windowEdit,
  form = false,
}: {
  data: BufferData;
  voices: Reader[];
  selected: number | 'all';
  select: (n: number) => void;
  anchor: (n: number, v: number) => void;
  windowEdit: (n: number, v: number) => void;
  form?: boolean;
}) {
  const { compact, waveform, events, live, head, positions } = data;
  const w = compact ? 370 : 842,
    left = compact ? 33 : 56,
    span = w - left - 14,
    top = 105,
    h = compact ? 66 : 78;
  const pos = (n: number) => left + clamp(n) * span;
  return (
    <div className="cp-fx-diagram">
      <div className="cp-fx-row">
        <h2><CutIcon id="granular" size={21}/> {form ? 'Layer windows' : 'Granular'}</h2>
        <small>{form ? (live ? 'Authored windows · recent native reader launches' : 'Authored windows · monitoring off') : live && waveform ? 'Live buffer' : 'Voice settings'} · 16 slices</small>
      </div>
      <svg
        className="cp-fx-art"
        viewBox={`0 0 ${w} ${top + h * 4 + 4}`}
        aria-label="Four voices on the shared buffer"
      >
        {Array.from({ length: 17 }, (_, i) => (
          <g key={i}>
            {i < 16 && (
              <text x={pos((i + 0.5) / 16)} y={15} textAnchor="middle">
                {i}
              </text>
            )}
            <path
              d={`M${pos(i / 16)} 23V${top + 4 * h}`}
              stroke={i % 4 ? 'var(--cp-line)' : 'var(--cp-rail)'}
              strokeDasharray={i % 4 ? '2 5' : undefined}
            />
          </g>
        ))}
        <Wave samples={waveform} x={left} span={span} />
        {live && <path d={`M${pos(head)} 23V101`} stroke="currentColor" strokeWidth="2" />}
        {voices.map((v, i) => {
          const color = colors[i]!,
            x = pos(v.anchor),
            y = top + h * i,
            active = i === selected || selected === 'all';
          const windowWidth = span * (0.055 + 0.945 * v.window),
            begin = Math.max(left, Math.min(x - windowWidth / 2, left + span - windowWidth)),
            end = begin + windowWidth;
          const rightHandle = v.anchor <= 0.5;
          const count = v.clean ? 1 : Math.max(1, Math.round(v.density * 0.7)),
            len = clamp(v.length / 400) * (compact ? 23 : 43) + 7;
          const bottom = y + h - 12;
          return (
            <g key={i} style={{ color, cursor: 'pointer' }} onClick={() => select(i)}>
              <title>{'Voice ' + (i + 1) + ' · ' + v.summary}</title>
              <rect x={0} y={y} width={w} height={h} fill="transparent" />
              <text
                x="1"
                y={y + h * 0.55}
                style={{ fontWeight: active ? 750 : 500, fill: active ? 'currentColor' : 'var(--cp-soft)' }}
              >
                V{i + 1}
              </text>
              <path d={`M0 ${y + h}H${w}`} stroke="var(--cp-rail)" />
              {active && <rect x={begin} width={windowWidth} y="23" height="76" fill={color} opacity=".1" />}
              <g opacity={v.enabled ? 1 : 0.46}>
                <rect
                  x={begin}
                  width={windowWidth}
                  y={y + 5}
                  height={h - 10}
                  fill={color}
                  opacity={active ? 0.13 : 0.07}
                />
                <path
                  d={`M${begin} ${bottom - 5}v5H${end}v-5M${x} ${bottom}V${y + 15}`}
                  stroke={color}
                  fill="none"
                  strokeWidth="1.5"
                />
                {!form && <GrainMarks
                  {...{ count, i, begin, end, x, left, span, windowWidth, y, h, len, active, color }}
                  spray={v.spray}
                  alternate={v.alternate}
                  reverse={v.reverse}
                />}
              </g>
              {live && v.enabled && (
                <>
                  <path
                    stroke="currentColor"
                    strokeWidth="2"
                    d={`M${pos(positions[i] ?? 0)} ${y + 5}v${h - 10}`}
                  />
                  {events
                    .filter((e) => e.voice === i)
                    .slice(-32)
                    .map((e, j) => {
                      if (!form) return <circle key={j} cx={pos(e.position)} cy={y+h/2+e.pan*12} fill="var(--cp-ink)" stroke="var(--cp-paper)" r={3.5}/>;
                      const launchX=pos(e.position), launchY=y+h/2+Math.max(-1,Math.min(1,e.pan))*14;
                      const reverse=(e.flags&2)!==0, duration=Math.max(2,Math.min(span,span*e.lengthMs/(Math.max(1,data.bufferSeconds)*1000)));
                      // A native launch position and duration, not a fictional live reader trajectory.
                      const finish=Math.max(left,Math.min(left+span,launchX+(reverse?-duration:duration)));
                      return <g key={j} data-native-reader-launch="true" data-position={e.position} data-length-ms={e.lengthMs}
                        data-pan={e.pan} data-pitch={e.pitch} data-gain={e.gain} data-reverse={reverse}>
                        <title>{`Voice ${i+1}: ${e.lengthMs.toFixed(1)} ms · ${e.pitch.toFixed(1)} st · pan ${e.pan.toFixed(2)} · gain ${e.gain.toFixed(3)}`}</title>
                        <path d={`M${launchX} ${launchY}H${finish}`} stroke={e.pitch>0.5?'var(--cp-blue)':e.pitch<-.5?'var(--cp-rust)':color}
                          strokeWidth={2+Math.min(2,Math.abs(e.gain))} strokeLinecap="round" opacity={.4+.6*Math.min(1,Math.abs(e.gain))}/>
                        <circle cx={launchX} cy={launchY} r="2" fill="var(--cp-ink)"/>
                      </g>;
                    })}
                </>
              )}
              {active && !v.clean && (
                <Handle
                  label={`Voice ${i + 1} ${form ? 'length' : 'lookback'}`}
                  x={rightHandle ? end : begin}
                  y={bottom}
                  value={v.window}
                  span={
                    span *
                    0.945 *
                    (rightHandle ? 1 : -1) *
                    ((rightHandle ? begin <= left : end >= left + span - 1) ? 1 : 0.5)
                  }
                  color={color}
                  select={() => select(i)}
                  change={(n) => windowEdit(i, n)}
                />
              )}
              <Handle
                label={`Voice ${i + 1} anchor`}
                x={x}
                y={y + 18}
                color={color}
                value={v.anchor}
                step={form ? 0.01 : 1 / 15}
                span={span}
                select={() => select(i)}
                change={(n) => anchor(i, n)}
                display={form ? undefined : String(Math.round(v.anchor * 15))}
              >
                <ellipse rx={4} ry={7} transform="rotate(22)" fill="currentColor" />
              </Handle>
            </g>
          );
        })}
      </svg>
      <div className="cp-fx-readers">
        {voices.map((v, i) => (
          <button
            type="button"
            key={i}
            aria-pressed={i === selected}
            style={{ color: colors[i] }}
            onClick={() => select(i)}
          >
            <strong>
              V{i + 1} {v.alternate ? '↔' : v.reverse ? '←' : '→'}
            </strong>{' '}
            {!v.enabled && <small>Off</small>}
            <small>{v.summary}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

const displayKeys = colors.flatMap((_, i) =>
  ['Slice', 'GrainSize', 'Density', 'Lookback', 'PositionSpray', 'ScanRate'].map(
    (field) => ('granularV' + (i + 1) + field) as Key,
  ),
);
export function PaperGranular(
  props: Controls &
    Pick<GranularPageProps, 'onSelectChange'> & {
      data: BufferData;
      monitor?: React.ReactNode;
      preset: React.ReactNode;
    },
) {
  const { state: s, onSelectChange: change } = props;
  const [voice, select] = useState(0),
    [details, show] = useState(false);
  const key = (i: number, suffix: string) => `granularV${i + 1}${suffix}` as Key;
  const read = useValues(props, displayKeys);
  const voices = colors.map((_, i) => {
    const num = (suffix: string) => read(key(i, suffix));
    const clean = s[key(i, 'Mode')] === 'clean',
      length = num('GrainSize'),
      density = num('Density'),
      sync = s[key(i, 'TempoSync')];
    return {
      enabled: !!s[key(i, 'Enabled')],
      anchor: num('Slice') / 15,
      window: num('Lookback'),
      clean,
      reverse: !!s[key(i, 'Reverse')],
      spray: num('PositionSpray'),
      density,
      length,
      summary: clean
        ? 'Clean · ' + num('ScanRate').toFixed(2) + '×'
        : (sync ? s[key(i, 'TempoDiv')] : Math.round(density) + '/s') + ' · ' + Math.round(length) + ' ms',
    };
  });
  const current = voices[voice]!;
  const k = (suffix: string) => key(voice, suffix);
  const slider = (suffix: string, name: string, unit?: string) => rail(props, k(suffix), name, unit);
  const toggle = (suffix: string) => change(k(suffix), !s[k(suffix)]);
  return (
    <section className="cp-fx">
      <div className="cp-fx-split">
        <aside style={{ '--voice': colors[voice] } as React.CSSProperties}>
          <div className="cp-fx-row">
            <Switch name={'Voice ' + (voice + 1)} on={current.enabled} toggle={() => toggle('Enabled')}>
              Voice {voice + 1}
            </Switch>
            <button
              type="button"
              className="cp-fx-choice"
              aria-pressed={current.reverse}
              onClick={() => toggle('Reverse')}
            >
              Reverse
            </button>
          </div>
          <div className="cp-fx-row">
            <select
              aria-label="Voice mode"
              value={current.clean ? 'clean' : 'granular'}
              onChange={(e) => change(k('Mode'), e.target.value)}
            >
              <option value="granular">Grains</option>
              <option value="clean">Clean</option>
            </select>
            <button
              type="button"
              className="cp-fx-choice"
              aria-pressed={details}
              onClick={() => show(!details)}
            >
              {details ? 'Main' : 'Details'}
            </button>
          </div>
          <div className="cp-fx-rails">
            {details ? (
              <>
                {slider('PosLFORate', 'Position LFO')}
                {slider('PosLFODepth', 'LFO depth')}
                {slider('PanLFORate', 'Pan LFO')}
                {slider('StereoSpread', 'Stereo spread')}
                {!current.clean && (
                  <>
                    {slider('PitchJitter', 'Pitch jitter', 'ct')}
                    {slider('PitchQuantize', 'Quantize')}
                    {slider('TimingSpray', 'Timing spray')}
                    {
                      <button
                        type="button"
                        className="cp-fx-choice"
                        aria-pressed={!!s[k('TempoSync')]}
                        onClick={() => toggle('TempoSync')}
                      >
                        Sync · {String(s[k('TempoDiv')])}
                      </button>
                    }
                  </>
                )}
              </>
            ) : (
              <>
                {slider('Slice', 'Anchor')}
                {!current.clean && slider('Lookback', 'Lookback')}
                {slider('Pitch', 'Pitch', 'st')}
                {current.clean ? (
                  <>
                    {slider('ScanRate', 'Scan rate')}
                    {slider('LoopCrossfade', 'Crossfade', 'ms')}
                  </>
                ) : (
                  <>
                    <div>
                      {s[k('TempoSync')] ? (
                        <button type="button" className="cp-fx-choice" onClick={() => toggle('TempoSync')}>
                          Clock · {String(s[k('TempoDiv')])} → Free
                        </button>
                      ) : (
                        slider('Density', 'Density', '/s')
                      )}
                    </div>
                    {slider('GrainSize', 'Grain size', 'ms')}
                    {slider('PositionSpray', 'Pos. spray')}
                  </>
                )}
                {slider('Pan', 'Pan')}
                {slider('Gain', 'Gain')}
              </>
            )}
          </div>
          <div className="cp-fx-preset">Preset{props.preset}</div>
        </aside>
        <Readers
          data={props.data}
          voices={voices}
          selected={voice}
          select={select}
          anchor={(i, n) => setValue(props, key(i, 'Slice'), 15 * n)}
          windowEdit={(i, n) => setValue(props, key(i, 'Lookback'), n)}
        />
      </div>
      <div className="cp-fx-global">
        <Switch
          name="Granular"
          on={s.granularEnabled}
          toggle={() => change('granularEnabled', !s.granularEnabled)}
        >
          Granular
        </Switch>
        <button
          type="button"
          className="cp-fx-choice"
          aria-pressed={s.granularFreeze}
          onClick={() => change('granularFreeze', !s.granularFreeze)}
        >
          Freeze
        </button>
        {rail(props, 'granularLevel', 'Return')}
        {rail(props, 'granularFeedback', 'Feedback')}
        {props.monitor}
      </div>
    </section>
  );
}
