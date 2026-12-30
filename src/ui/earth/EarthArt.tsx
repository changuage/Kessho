import { useId, useRef, type PointerEvent, type ReactNode } from 'react';
import { QUANTIZATION, type SliderState } from '../state';
import { NatureTimeline } from './NatureTimeline';
import { source, visibleNature, groups, type Field, type Group } from './earthStudioModel';
import type { EarthPageProps } from './EarthPage';
import { getTouchGestureIntent } from '../sliderSystem/matrixMath';

const seq = (n: number, fn: (i: number) => ReactNode) => Array.from({ length: n }, (_, i) => fn(i));
const rand = (n: number) => {
  const x = Math.sin(119.31 * n + 23.4) * 15673;
  return x - Math.floor(x);
};
function tide(x: number, y: number, w: number, h: number) {
  return (
    'M' +
    x +
    ' ' +
    y +
    ' c' +
    [w * 0.16, 0, w * 0.23, -h * 0.23, w * 0.37, -h * 0.7].join(' ') +
    ' s' +
    [w * 0.2, -h * 0.31, w * 0.29, -h * 0.06].join(' ') +
    ' s' +
    [w * 0.19, h * 0.74, w * 0.34, h * 0.76].join(' ') +
    'L' +
    (x + w * 0.61) +
    ' ' +
    (y - 0.7) +
    'Z'
  );
}
function chirp(x: number, y: number, w: number, h: number) {
  return (
    'M' +
    x +
    ' ' +
    y +
    'q' +
    [w * 0.02, -h * 0.87, w, -h].join(' ') +
    'q' +
    [-w * 0.06, h * 0.77, -w, h].join(' ') +
    'Z'
  );
}
function diagram(v: SliderState, g: Exclude<Group, 1>, i: number, mini: boolean) {
  const level = (j: number) => {
    const row = source(v, j);
    return v[row.enabled] ? v[row.level] : 0;
  };
  const speedFor = (j: number) => Number(v[source(v, j).fields[0]!.key]);
  if (g === 0) {
    if (mini || i === -1 || i === 3 || i === 4) {
      if (mini && !groups[0].some((j) => level(j) > 0))
        return <path d="M0 43H300" stroke="currentColor" opacity=".25" />;
      const energy = groups[0].reduce<number>((a, j) => a + level(j), 0) / 6;
      const speed = v.waterChannelsSpeed,
        wind = v.waterChannelsMorph,
        glass = v.waterGlassThickness;
      return (
        <>
          {seq(3, (j) => {
            const freq =
              (0.03 + 0.032 * speed + 0.008 * j + 0.015 * wind) *
              (mini ? 1.28 - (0.53 * level(5) * v.waterSurfInterval) / 25 : 1);
            const amp =
              (mini ? 3 + energy * 14 + level(5) * 0.23 * v.waterSurfDuration : 10 + v.waterIntensity * 13) *
              (1 - 0.14 * j);
            const path = seq(101, (k) => {
              const x = k * 3.1,
                y =
                  (mini ? 24 : 83) +
                  j * (mini ? 5 : 12) +
                  amp *
                    (0.67 * Math.sin(freq * x + j * 0.94) +
                      0.36 * Math.cos(0.043 * x - j * 0.65) +
                      0.19 * Math.sin(0.11 * x + j * 1.7) +
                      0.15 * glass * Math.sin(x * 0.31)) +
                  (mini ? 0 : 8 * v.waterDistance);
              return (k ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
            }).join('');
            return (
              <path
                key={j}
                className={'waterline p' + j}
                d={path + 'L310 ' + (mini ? 45 : 139) + 'L0 ' + (mini ? 45 : 139) + 'Z'}
                fill={['var(--mist)', 'currentColor', 'var(--deep)'][j]}
                fillOpacity={[0.62, 0.65, 0.82][j]}
              />
            );
          })}
          {mini &&
            [0, 1, 2].map((j) =>
              seq(Math.round(level(j) * speedFor(j) * 20), (k) => (
                <ellipse
                  key={j + '-' + k}
                  cx={rand(45 + j * 3 + k) * 300}
                  cy={5 + rand(k + j * 2) * 16}
                  rx={j === 2 ? 2 : 1.5}
                  ry={j === 0 ? 3 : 1.6}
                  fill="currentColor"
                  opacity={0.48 + 0.38 * level(j)}
                />
              )),
            )}
        </>
      );
    }
    if (i === 5) {
      const width = v.waterSurfDuration * 10,
        spacing = v.waterSurfInterval * 10,
        h = 34 + v.waterSurfDepth * 43,
        foam = v.waterSurfFoam;
      return (
        <g>
          {seq(Math.ceil(280 / Math.max(30, spacing)), (j) => (
            <g key={j} opacity={j ? 0.38 : 1}>
              {seq(3, (k) => (
                <path
                  key={k}
                  d={tide(
                    23 + j * spacing + width * k * 0.05,
                    126,
                    width * (1 - 0.055 * k),
                    h * (1 - 0.22 * k) + (k === 0 ? foam * 15 : 0),
                  )}
                  fill={['var(--mist)', 'currentColor', 'var(--deep)'][k]}
                  fillOpacity={0.63 + k * 0.15}
                />
              ))}
              {seq(Math.round(foam * 24), (k) => (
                <ellipse
                  key={k}
                  cx={23 + j * spacing + width * (0.43 + 0.29 * rand(k))}
                  cy={126 - h - foam * 15 - rand(k * 5) * 11 + 3}
                  rx="1.7"
                  ry="1"
                  fill="currentColor"
                  opacity={0.3 + 0.6 * v.waterSurfFoamBright}
                />
              ))}
            </g>
          ))}
        </g>
      );
    }
    const cnt = Math.round(13 * speedFor(i)),
      size = i === 1 ? v.waterDropSize : i === 0 ? v.waterHardDropTone : 0.4;
    return (
      <g>
        {seq(cnt, (k) => {
          const x = 27 + (245 * (k + 0.3)) / cnt,
            y = 50 + rand(k + 5) * 68,
            r = 2 + size * 4;
          return (
            <g key={k} opacity={0.45 + rand(k) * 0.55}>
              {i === 2 ? (
                <circle
                  cx={x}
                  cy={y}
                  r={rand(k + 12) * 7 + 3}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                />
              ) : (
                <path
                  transform={'translate(' + x + ' ' + y + ') scale(' + r + ')'}
                  fill="currentColor"
                  d={i === 0 ? 'M0 -3L.58 -.1Q.6 1 -.4 .6Z' : 'M0 -2Q1.8 .5 0 1Q-1.6 .8 0 -2'}
                />
              )}
            </g>
          );
        })}
      </g>
    );
  }
  return (mini ? groups[2] : [i]).map((j) => {
    const pfx = j === 8 ? 'insects' : 'insects2',
      n = Math.round(v[pfx === 'insects' ? 'insectsDensity' : 'insects2Density'] * 17),
      heat = v[`${pfx}Temperature`],
      distance = v[`${pfx}Distance`],
      a = v[`${pfx}Antiphony`],
      rate = v[`${pfx}ClickRate`],
      p = v[`${pfx}Proximity`],
      m = v[`${pfx}Motion`];
    const span = mini ? 300 : 246;
    return (
      <g key={j} opacity={(mini ? (level(j) > 0 ? 0.45 + 0.55 * level(j) : 0) : 1) * (1 - distance * 0.5)}>
        {seq(n, (k) => {
          const x = (mini ? 0 : 24) + span * ((k + 0.22) / n + Math.sin(k * 2) * 0.034 * (1 - heat)),
            y =
              (mini ? 17 + (j - 8) * 21 : 83) +
              (k % 2 ? 1 : -1) * a * (mini ? 6 : 34) +
              m * (rand(k + 7) - 0.5) * (mini ? 14 : 46);
          const h = (mini ? 7 : 13) * (1.3 - distance * 0.6) * (0.58 + p);
          return (
            <g key={k} className={'pulse p' + (k % 3)}>
              {seq(1 + Math.round(rate * 3), (q) => (
                <path
                  key={q}
                  d={chirp(x + q * 3.6, y - q * 1.5, 4 + heat * 3, h * (1 - 0.16 * q))}
                  fill={!mini && k % 2 ? 'var(--rust)' : 'currentColor'}
                />
              ))}
            </g>
          );
        })}
      </g>
    );
  });
}

type Props = Pick<EarthPageProps, 'sliderProps' | 'onParamChange' | 'state'> & { i: number; mini?: boolean };
export function EarthArt({ i, state, mini = false, sliderProps, onParamChange }: Props) {
  const row = source(state, i),
    g = row.g,
    id = 'earth' + useId().replace(/:/g, ''),
    drag = useRef<Field | null>(null),
    touch = useRef<{ id: number; x: number; y: number; field: Field; committed: boolean } | null>(null);
  const clearGesture = () => { drag.current = null; touch.current = null; };
  const marks = mini ? [] : row.fields.slice(0, i === 5 ? 2 : 1);
  const scale = (m: Field) => {
    const q = QUANTIZATION[m.key]!;
    return { low: i === 5 || g === 1 ? 0 : q.min, high: i === 5 ? 25 : (m.max ?? q.max) };
  };
  const pos = (m: Field, x: number) => {
    const { low, high } = scale(m);
    return Math.max(0, Math.min(250, (250 * (x - low)) / (high - low)));
  };
  function edit(e: PointerEvent<SVGSVGElement>) {
    const m = drag.current;
    if (!m) return;
    const svg = e.currentTarget,
      ctm = svg.getScreenCTM();
    if (!ctm) return;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const x = pt.matrixTransform(ctm.inverse()).x - 23;
    const q = QUANTIZATION[m.key]!,
      { low, high } = scale(m),
      max = m.max ?? q.max;
    const v = Math.max(
      q.min,
      Math.min(max, q.min + Math.round((low + (x * (high - low)) / 250 - q.min) / q.step) * q.step),
    );
    const sp = sliderProps(m.key),
      r = sp.dualRange;
    if (sp.mode !== 'single' && r && sp.onDualRangeChange) {
      const width = Math.min(max - q.min, r.max - r.min),
        left = Math.max(q.min, Math.min(max - width, v - width / 2));
      sp.onDualRangeChange(m.key, left, left + width);
    } else onParamChange(m.key, v);
  }
  return (
    <svg
      className={mini ? 'summaryArt' : 'detailArt'}
      viewBox={mini ? '0 0 300 48' : '0 0 300 173'}
      preserveAspectRatio={mini ? 'none' : 'xMidYMid meet'}
      aria-hidden="true"
      onPointerDown={(e) => {
        if (mini || !e.isPrimary || e.button !== 0) return;
        const svg = e.currentTarget,
          pt = svg.createSVGPoint();
        pt.x = e.clientX;
        pt.y = e.clientY;
        const ctm = svg.getScreenCTM();
        if (!ctm) return;
        const p = pt.matrixTransform(ctm.inverse());
        const field = marks[i === 5 && p.y > 87 ? 1 : 0];
        if (!field) return;
        if (e.pointerType === 'touch') {
          // A finger can be about to scroll the mobile editor. Do not write
          // authored controls until horizontal intent or a clean release tap.
          touch.current = { id: e.pointerId, x: e.clientX, y: e.clientY, field, committed: false };
          return;
        }
        drag.current = field;
        svg.setPointerCapture(e.pointerId);
        edit(e);
      }}
      onPointerUp={(e) => {
        const pending = touch.current;
        if (pending && e.pointerId === pending.id && !pending.committed &&
            getTouchGestureIntent(pending.x, pending.y, e.clientX, e.clientY) === 'pending') {
          drag.current = pending.field;
          edit(e);
        }
        if (e.isPrimary) clearGesture();
      }}
      onPointerCancel={(e) => { if (e.isPrimary) clearGesture(); }}
      onPointerMove={(e) => {
        if (!e.isPrimary) return;
        const pending = touch.current;
        if (e.pointerType === 'touch') {
          if (!pending || pending.id !== e.pointerId) return;
          if (!pending.committed) {
            const intent = getTouchGestureIntent(pending.x, pending.y, e.clientX, e.clientY);
            if (intent === 'pending') return;
            if (intent === 'scroll') { clearGesture(); return; }
            pending.committed = true;
            drag.current = pending.field;
            e.currentTarget.setPointerCapture(e.pointerId);
          }
          if (e.cancelable) e.preventDefault();
        }
        edit(e);
      }}
      onLostPointerCapture={(e) => { if (e.isPrimary) clearGesture(); }}
    >
      <defs>
        <clipPath id={id}>
          <rect x={mini ? 0 : 23} y={mini ? 0 : 33} width={mini ? 300 : 250} height={mini ? 48 : 100} />
        </clipPath>
      </defs>
      {!mini &&
        g !== 1 &&
        seq(6, (x) => (
          <path key={x} d={'M' + (23 + x * 50) + ' 31v101'} stroke="var(--line)" strokeDasharray="2 4" />
        ))}
      {g === 1 ? (
        <NatureTimeline state={state} slots={mini ? visibleNature : [row.slot!]} mini={mini} clipId={id} />
      ) : (
        <g clipPath={'url(#' + id + ')'}>{diagram(state, g, i, mini)}</g>
      )}
      {marks.map((m, j) => {
        const y = j ? 137 : 26,
          x = 23 + pos(m, Number(state[m.key])),
          r = sliderProps(m.key).dualRange;
        return (
          <g key={m.key} fill={j ? 'var(--rust)' : 'currentColor'}>
            <path d={'M23 ' + y + 'H273'} stroke="var(--line)" fill="none" />
            <path
              d={'M23 ' + y + 'H' + x}
              stroke={j ? 'var(--rust)' : 'currentColor'}
              fill="none"
              strokeWidth="2"
            />
            {g !== 1 && (
              <path
                d={'M' + x + ' ' + y + 'v' + (j ? -99 : 103)}
                stroke={j ? 'var(--rust)' : 'currentColor'}
                strokeDasharray="3 3"
                opacity=".56"
              />
            )}
            {r && (
              <rect
                x={23 + pos(m, r.min)}
                width={pos(m, r.max) - pos(m, r.min)}
                y={y - 5}
                height="10"
                opacity=".3"
              />
            )}
            <circle cx={x} cy={y} r="7" stroke={j ? 'var(--rust)' : 'currentColor'} fill="var(--paper)" />
            <circle cx={x} cy={y} r="4" />
            <text x="23" y={j ? 160 : 13}>
              {m.label}
            </text>
            <text x="273" textAnchor="end" y={j ? 160 : 13}>
              {row.sample
                ? Number(state[m.key]).toFixed(1) + ' / ' + row.sample.durationSeconds.toFixed(1) + ' s'
                : m.format?.(Number(state[m.key]))}
            </text>
          </g>
        );
      })}
      {!mini && i !== 5 && g !== 1 && (
        <text x="23" y="156" fill="var(--soft)">
          {i === -1
            ? 'Water body'
            : g === 2
              ? 'Call pattern'
              : i === 3
                ? 'Stream → Wind'
                : i === 4
                  ? 'Turbulence'
                  : 'Event spacing'}
        </text>
      )}
    </svg>
  );
}
