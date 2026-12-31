import { CutIcon } from '../cutPaper/CutIcon';
import { memo, useState } from 'react';
import {
  Handle,
  clamp,
  path,
  percent,
  rail,
  random,
  setValue,
  Switch,
  useValues,
  type Controls,
} from './EffectControls';
import type { ReverbPageProps } from '../reverb/ReverbPage';

type Field = 'pre' | 'size' | 'early' | 'decay' | 'width';
type Shape = Record<Field, number> & {
  diffusion: number;
  damping: number;
  shimmer: number;
  compact: boolean;
  sizeLabel: string;
  decayLabel: string;
  character?: boolean;
  onEdit: (field: Field, v: number) => void;
};

const layers = ['#b5a2ba', '#a282a0', '#815e82', '#537789', '#356479', '#335469'];
const clay = 'var(--cp-rust)',
  violet = 'var(--k-violet)',
  blue = 'var(--cp-blue)';

const Tail = memo(function Tail({
  start,
  peak,
  top,
  base,
  end,
  damping,
  diffusion,
}: Record<'start' | 'peak' | 'top' | 'base' | 'end' | 'damping' | 'diffusion', number>) {
  return (
    <>
      {layers.map((color, j) => {
        const h = (base - top) * (1 - 0.138 * j),
          px = peak + Math.sin(j * 4) * 0.041 * end;
        const until = px + (end - px) * (1 - (5 - j) * 0.072 * damping);
        const d = path(140, (t, i) => {
          const x = start + t * (until - start);
          const a =
            x < px
              ? Math.pow((x - start) / (px - start), 0.7)
              : Math.pow(clamp((until - x) / (until - px)), 1.7);
          const wave =
            Math.sin(t * 22 + j * 2) * 0.072 +
            Math.sin(t * 54 - j * 1.35) * 0.031 +
            (1 - diffusion) * (0.4 * (random(i + j * 400) - 0.5) + 0.07 * Math.sin(i * 1.9));
          return [x, base - h * a * (1 + wave * Math.min(1, Math.abs(x - px) / 17))];
        });
        return <path key={color} d={d + 'Z'} stroke={color} fill={color} fillOpacity={0.67} />;
      })}
    </>
  );
});

export function TailDiagram({
  pre,
  size,
  early,
  decay,
  width,
  diffusion,
  shimmer,
  damping,
  compact,
  sizeLabel,
  decayLabel,
  character,
  onEdit,
}: Shape) {
  const w = compact ? 370 : 840,
    y = compact ? 193 : 260,
    dry = compact ? 14 : 24,
    preSpan = w * 0.17;
  const start = dry + 16 + pre * preSpan,
    peak = start + w * 0.16,
    top = y - 68 - size * (y - 116),
    end = w * 0.55 + (w * 0.45 - 24) * decay;
  const ex = start + w * (compact ? 0.04 : 0.054),
    ey = y - 28 - early * (y - 98);
  const cy = y + (compact ? 99 : 120),
    cx = w / 2,
    hw = w * (0.045 + width * 0.39);
  const point = (
    k: Field,
    x: number,
    y: number,
    value: number,
    span: number,
    color: string,
    label: string,
    display?: string,
  ) => (
    <Handle
      key={k === 'width' && x < cx ? 'left' : k}
      x={x}
      y={y}
      value={value}
      span={span}
      axis={k === 'early' || k === 'size' ? 'y' : 'x'}
      color={color}
      label={label}
      display={display}
      change={(v) => onEdit(k, v)}
    />
  );
  return (
    <div className="cp-fx-diagram">
      <div className="cp-fx-row">
        <h2><CutIcon id="reverb" size={21}/> Reflections &amp; tail</h2>
        <small>Authored relative envelope, not measured response</small>
      </div>
      <svg
        className="cp-fx-art"
        viewBox={`0 0 ${w} ${cy + 40}`}
        aria-label="Authored reverb envelope and stereo width"
        data-authored-shimmer={shimmer}
      >
        <Tail
          start={start}
          peak={peak}
          top={top}
          base={y}
          end={end}
          damping={damping}
          diffusion={diffusion}
        />
        {Array.from({ length: Math.round(shimmer * 68) }, (_, i) => {
          const t = 0.1 + 0.85 * random(i + 120),
            x = peak + (end - peak) * t,
            yy = y - 14 - (y - top - 3) * (1 - t) ** 1.55 - random(90 + i) * Math.min(32, top - 12);
          return (
            <path
              key={i}
              transform={`translate(${x} ${yy}) scale(${0.35 + random(i + 61) * 0.75})`}
              d="M0 -7L1 -1L5 0L1 1L0 7L-1 1L-5 0L-1 -1Z"
              fill="var(--k-gold)"
            />
          );
        })}
        <path d={`M${dry} 34V${y} M2 ${y}H${w - 2}`} stroke="currentColor" strokeWidth="1.5" />
        <ellipse cx={dry} cy={34} rx={4} ry={7} fill="currentColor" />
        <text x={dry} y="14">
          Dry
        </text>
        {Array.from({ length: 10 }, (_, i) => {
          const x = ex + i * w * 0.023,
            yy = y - (y - ey) * (1 - 0.083 * i) * (i ? 0.64 + 0.36 * random(i + 52) : 1);
          return (
            <g key={i} opacity={i ? Math.min(1, early * 4) : 1}>
              <path d={`M${x} ${yy}V${y}`} stroke={clay} opacity=".82" strokeWidth="1.5" />
              <ellipse cx={x} cy={yy} rx={3} ry={5} fill={clay} transform={`rotate(24 ${x} ${yy})`} />
            </g>
          );
        })}
        <path d={`M${dry} ${y + 17}v10m0 -5H${start}V${y}`} stroke="var(--cp-rail)" fill="none" />
        <text x={start + 16} y={y + 27}>
          {Math.round(pre * 100)} ms
        </text>
        {!compact && (
          <text x={ex - 8} y={ey - 18} textAnchor="end">
            {character ? 'Distance' : 'Early'}
          </text>
        )}
        <text x={peak} y={top - 20} textAnchor="middle">
          Size {sizeLabel}
        </text>
        <text x={end + 5} y={y + 27} textAnchor="end">
          Decay {decayLabel}
        </text>
        <text x={2} y={y + 66}>
          Stereo width
        </text>
        <text x={w - 2} y={y + 66} textAnchor="end">
          {percent(width)}
        </text>
        <path d={`M2 ${cy}H${w - 2} M${cx} ${cy - 29}v58`} stroke="var(--cp-rail)" strokeDasharray="3 3" />
        {layers.slice(1, 5).map((color, j) => (
          <path
            key={color}
            d={path(90, (t) => [
              cx + hw * (2 * t - 1),
              cy + Math.sin(Math.PI * t) * Math.sin(6 * Math.PI * t + j * 0.83) * (12 + 4 * j) * width,
            ])}
            fill="none"
            stroke={color}
            strokeWidth="1.6"
          />
        ))}
        {point('pre', start, y + 22, pre, preSpan, clay, 'Pre-delay', Math.round(pre * 100) + ' ms')}
        {point('early', ex, ey, early, 98 - y, clay, character ? 'Early presence' : 'Early reflections')}
        {point('size', peak, top, size, 116 - y, violet, 'Size', sizeLabel)}
        {point('decay', end, y, decay, w * 0.45 - 24, violet, 'Decay', decayLabel)}
        {[-1, 1].map((side) =>
          point('width', cx + side * hw, cy, width, side * w * 0.39, blue, 'Stereo width'),
        )}
      </svg>
      <div className="cp-fx-legend">
        <span style={{ color: clay }}>Early reflections</span>
        <span style={{ color: violet }}>Late field</span>
        <span style={{ color: 'var(--k-gold)' }}>Shimmer target</span>
      </div>
    </div>
  );
}

const types = {
  plate: 'Plate',
  hall: 'Hall',
  cathedral: 'Cathedral',
  darkHall: 'Dark Hall',
  dattorroPlate: 'Dattorro Plate',
  dattorroShimmer: 'Dattorro Shimmer',
};
const keys = {
  pre: 'predelay',
  early: 'reverbEarlyReflections',
  size: 'reverbSize',
  decay: 'reverbDecay',
  width: 'width',
} as const;

const displayKeys = [...Object.values(keys), 'reverbDiffusion', 'damping', 'reverbShimmer'] as const;
export function PaperReverb(
  props: Controls &
    Pick<ReverbPageProps, 'isMobile' | 'onSelectChange'> & { freeze: () => void; preset: React.ReactNode },
) {
  const { state: s, onSelectChange: select } = props;
  const [detail, setDetail] = useState(false);
  const value = useValues(props, displayKeys);
  const frozen = s.spectralFreezeEnabled && s.spectralFreezeActive;
  return (
    <section className="cp-fx cp-fx-split">
      <aside>
        <div className="cp-fx-row">
          <Switch name="Reverb" on={s.reverbEnabled} toggle={() => select('reverbEnabled', !s.reverbEnabled)}>
            Reverb
          </Switch>
          <button type="button" className="cp-fx-choice" aria-pressed={frozen} onClick={props.freeze}>
            {frozen ? 'Frozen' : 'Freeze'}
          </button>
        </div>
        <div className="cp-fx-row">
          <select
            aria-label="Reverb type"
            value={s.reverbType}
            onChange={(e) => select('reverbType', e.target.value as keyof typeof types)}
          >
            {Object.entries(types).map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="cp-fx-choice"
            aria-pressed={detail}
            onClick={() => setDetail(!detail)}
          >
            {detail ? 'Main' : 'Details'}
          </button>
        </div>
        <div className="cp-fx-rails">
          {detail ? (
            <>
              {rail(props, 'reverbModulation', 'Modulation')}
              {rail(props, 'reverbChorusRate', 'Chorus rate', 'Hz')}
              {rail(props, 'reverbChorusDepth', 'Chorus depth')}
              {rail(props, 'reverbDampLow', 'Damp low')}
              {rail(props, 'reverbDampHigh', 'Damp high')}
              {rail(props, 'reverbCrossoverFreq', 'Crossover', 'Hz')}
              {rail(props, 'reverbShimmerPitch', 'Shimmer pitch', 'st')}
              {rail(props, 'reverbShimmerFeedback', 'Feedback')}
            </>
          ) : (
            <>
              {rail(props, 'predelay', 'Pre-delay', 'ms')}
              {rail(props, 'reverbDecay', 'Decay')}
              {rail(props, 'reverbSize', 'Size')}
              {rail(props, 'reverbEarlyReflections', 'Reflections')}
              {rail(props, 'reverbDiffusion', 'Diffusion')}
              {rail(props, 'width', 'Width')}
              {rail(props, 'reverbShimmer', 'Shimmer')}
              {rail(props, 'damping', 'Damping')}
            </>
          )}
          {rail(props, 'reverbLevel', 'Return')}
        </div>
        <div className="cp-fx-preset">Preset{props.preset}</div>
      </aside>
      <TailDiagram
        pre={value('predelay') / 100}
        size={clamp((value('reverbSize') - 0.5) / 9.5)}
        sizeLabel={value('reverbSize').toFixed(1) + '×'}
        early={value('reverbEarlyReflections')}
        decay={value('reverbDecay')}
        decayLabel={percent(value('reverbDecay'))}
        width={value('width')}
        diffusion={value('reverbDiffusion')}
        damping={value('damping')}
        shimmer={value('reverbShimmer')}
        compact={props.isMobile}
        onEdit={(field, v) =>
          setValue(props, keys[field], field === 'pre' ? 100 * v : field === 'size' ? 0.5 + 9.5 * v : v)
        }
      />
    </section>
  );
}
