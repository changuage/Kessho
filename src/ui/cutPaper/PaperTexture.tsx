import { useEffect, useRef, useState } from 'react';
import {
  FX_ROUTING_NODE_LABELS,
  isFxRoutingNodeActive,
  type FxRoutingNodeId,
} from '../../audio/fxRoutingGraph';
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
import {
  compressionReductionDb,
  eqBandResponseDb,
  getEqBandStates,
  getEqTrimDb,
  saturateSample,
} from '../dynamics/DynamicsVisualizers';
import { useVisibleInterval } from '../hooks/useVisibleInterval';
import { getParamInfo } from '../state';
import {
  path,
  percent,
  clamp,
  Switch,
  rail,
  setValue,
  useValues,
  type Controls,
  type Key,
} from './EffectControls';

type Processor = {
  name: string;
  bus: string;
  enabled: ToggleableDynamicsModule;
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
    color: '--cp-blue',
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
    color: '--cp-sage',
    caption: 'Delay motion',
    main: ['driftDepth', 'driftRate', 'driftStereo', 'driftMix'],
    controls: [...drift, ...driftAdvanced],
  },
  {
    name: 'Erosion',
    bus: 'Degrade',
    node: 'degrade',
    enabled: 'erosionEnabled',
    color: '--k-violet',
    caption: 'Quantization',
    main: ['erosionAge', 'erosionWow', 'erosionTone', 'erosionMix'],
    controls: [...erosion, ...erosionAdvanced],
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
  eq(1),
  {
    name: 'Compressor',
    bus: 'Master',
    enabled: 'endCompEnabled',
    color: '--k-gold',
    caption: 'Gain curve',
    main: ['endCompThreshold', 'endCompRatio', 'endCompReleaseMs', 'endCompMix'],
    controls: [...DYNAMICS_END_CHAIN_CONTROLS, ...DYNAMICS_END_CHAIN_QUALITY_CONTROLS],
  },
  eq(2),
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
    name: 'Master sat',
    bus: 'Master',
    enabled: 'masterSaturationEnabled',
    color: '--cp-rust',
    caption: 'Transfer curve',
    main: MASTER_SATURATION_CONTROLS.map((c) => c.key),
    controls: MASTER_SATURATION_CONTROLS,
  },
];
const columnsKey = 'kessho.texture.columns';
function loadColumns() {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(columnsKey) ?? 'null');
    if (Array.isArray(saved)) {
      const ids = [...new Set(saved.filter((i): i is number => Number.isInteger(i) && !!processors[i]))];
      if (ids.length) return ids;
    }
  } catch {
    /* Storage is optional. */
  }
  return [0, 1, 2, 3, 4];
}

function Curve({ p, fx }: { p: Processor; fx: Controls }) {
  const s = fx.state;
  const read = useValues(fx, p.main);
  let ref = (t: number) => t,
    fn = ref;
  let vertical = p.main[0]!,
    horizontal = p.main[1]!;
  switch (p.enabled) {
    case 'driftEnabled': {
      const rate = read('driftRate'),
        depth = read('driftDepth'),
        stereo = read('driftStereo');
      const wave = (t: number) => Math.sin(t * Math.PI * (1.2 + 6 * rate));
      ref = (t) => 0.5 + 0.09 * wave(t);
      fn = (t) => 0.5 + (0.09 + 0.33 * depth) * wave(t) + 0.05 * stereo * Math.sin(t * 12);
      break;
    }
    case 'erosionEnabled': {
      ref = (t) => 0.5 + 0.38 * Math.sin(t * 3 * Math.PI);
      const steps = 2 ** (7 - 4.8 * read('erosionAge')),
        wow = read('erosionWow');
      fn = (t) => Math.round(ref(t + 0.04 * wow * Math.sin(t * 22)) * steps) / steps;
      break;
    }
    case 'dynamicsSaturationEnabled':
    case 'masterSaturationEnabled': {
      const prefix = p.enabled === 'masterSaturationEnabled' ? 'masterSaturation' : 'dynamicsSaturation';
      horizontal = p.main[2]!;
      const drive = read(`${prefix}Drive`),
        tone = read(`${prefix}Tone`),
        bias = read(`${prefix}Bias`);
      fn = (t) => 0.5 + 0.45 * saturateSample(2 * t - 1, s[`${prefix}Mode`], drive, tone, bias);
      break;
    }
    case 'dynamicsEq1Enabled':
    case 'dynamicsEq2Enabled': {
      const id = p.enabled === 'dynamicsEq1Enabled' ? 'eq1' : 'eq2';
      const bands = getEqBandStates(s, id, fx.sliderProps),
        trim = getEqTrimDb(s, id, fx.sliderProps);
      vertical = bands[1]!.gainKey;
      horizontal = bands[1]!.freqKey;
      ref = () => 0.5;
      fn = (t) => 0.5 + bands.reduce((gain, b) => gain + eqBandResponseDb(20 * 1000 ** t, b), trim) / 48;
      break;
    }
    default: {
      const prefix = p.enabled === 'endCompEnabled' ? 'endComp' : 'sidechain';
      const threshold = read(`${prefix}Threshold`),
        ratio = read(`${prefix}Ratio`);
      fn = (t) => t - compressionReductionDb(60 * t - 60, threshold, s[`${prefix}Knee`], ratio) / 60;
    }
  }
  const trace = (f: typeof ref, back = false) =>
    path(100, (t) => {
      const u = back ? 1 - t : t;
      return [4 + 252 * u, 111 - 102 * clamp(f(u))];
    });
  const result = trace(fn),
    reference = trace(ref);
  const drag = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const update = (k: Key, f: number) => {
      const a = getParamInfo(k);
      if (a)
        setValue(
          fx,
          k,
          k === horizontal && String(k).endsWith('Freq')
            ? 20 * 1000 ** clamp(f)
            : a.min + clamp(f) * (a.max - a.min),
        );
    };
    update(horizontal, (e.clientX - r.left) / r.width);
    update(vertical, (r.bottom - e.clientY) / r.height);
  };
  const label = (k: Key) => p.controls.find((c) => c.key === k)?.label;
  return (
    <figure className="cp-fx-curve">
      <svg
        viewBox="0 0 260 120"
        preserveAspectRatio="none"
        aria-label={p.name + ' ' + p.caption}
        role="img"
        onPointerDown={(e) => {
          if (e.button === 0) {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag(e);
          }
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e);
        }}
      >
        <path
          d="M4 60H256M130 4V116M35 56v8M67 56v8M99 56v8M161 56v8M193 56v8M225 56v8"
          stroke="var(--cp-line)"
        />
        <path d={result + trace(ref, true).replace('M', 'L') + 'Z'} fill="currentColor" opacity=".14" />
        <path d={reference} fill="none" stroke="var(--cp-soft)" strokeDasharray="3 4" opacity=".58" />
        <path
          d={result}
          stroke="currentColor"
          fill="none"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <figcaption>
        <span>{p.caption}</span>
        <span>
          ↔ {label(horizontal)} · ↕ {label(vertical)}
        </span>
      </figcaption>
    </figure>
  );
}

type RackProps = Controls &
  Pick<
    DynamicsPageProps,
    'isRunning' | 'openPatch' | 'getDynamicsTelemetry' | 'onSelectChange' | 'onVisualTelemetryActiveChange'
  > & {
    preset: React.ReactNode;
    enable: (k: ToggleableDynamicsModule, v: boolean) => void;
    render: (c: Control) => React.ReactNode;
  };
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
            ['In', live.inputPeak],
            ['Out', live.outputPeak],
            ['Master in', live.endInputPeak],
            ['Master out', live.endOutputPeak],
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
          <div>Compression {Number(snapshot?.endCompReductionDb ?? 0).toFixed(1)} dB</div>
        </>
      ) : active ? (
        'Waiting for audio telemetry'
      ) : (
        'Play to monitor levels'
      )}
    </div>
  );
}

export function PaperTexture(fx: RackProps) {
  const { state: s } = fx;
  const [order, setOrder] = useState(loadColumns),
    [folded, setFolded] = useState<number[]>(() => {
      try {
        const ids: unknown = JSON.parse(localStorage.getItem('kessho.texture.folded') ?? '[]');
        if (Array.isArray(ids)) return order.filter((i) => ids.includes(i)).slice(0, order.length - 1);
      } catch {
        /* Storage is optional. */
      }
      return [];
    });
  useEffect(() => {
    try {
      localStorage.setItem('kessho.texture.folded', JSON.stringify(folded));
    } catch {
      /* In-memory layout still works. */
    }
  }, [folded]);
  const [edit, setEdit] = useState(false),
    [meters, showMeters] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState([0, order.length - 1]);
  const [narrow, setNarrow] = useState(false);
  const open = order.length - folded.length;
  useEffect(() => {
    if (!edit) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEdit(false);
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [edit]);
  const updateOrder = (next: number[]) => {
    setOrder(next);
    try {
      localStorage.setItem(columnsKey, JSON.stringify(next));
    } catch {
      /* In-memory layout still works. */
    }
  };
  useEffect(() => {
    const root = ref.current!;
    const position = () => {
      const parent = root.getBoundingClientRect();
      const visible = Array.from(root.children)
        .map((el, i) => {
          const r = el.getBoundingClientRect();
          return r.left + r.width / 2 >= parent.left && r.right - r.width / 2 <= parent.right ? i : -1;
        })
        .filter((i) => i >= 0);
      const start = visible[0] ?? 0,
        end = visible[visible.length - 1] ?? start;
      setRange((last) => (last[0] === start && last[1] === end ? last : [start, end]));
    };
    const fit = () => {
      const small = root.clientWidth < 460;
      setNarrow(small);
      const available = root.clientWidth - (small ? 0 : folded.length * 52);
      const slots = small ? 1 : Math.max(1, Math.min(open, Math.floor(available / 226)));
      root.style.setProperty('--column', small ? '100%' : Math.max(226, available / slots) + 'px');
      position();
    };
    const observer = new ResizeObserver(fit);
    observer.observe(root);
    root.addEventListener('scroll', position, { passive: true });
    fit();
    return () => {
      observer.disconnect();
      root.removeEventListener('scroll', position);
    };
  }, [folded, order, open]);
  const pan = (i: number) =>
    ref.current?.children[i]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const routes = s.fxRoutingGraph.edges.filter(
    (e) => !e.muted && e.amount > 0 && processors.some((p) => p.node === e.from || p.node === e.to),
  );
  const nodes = order.map((i) => processors[i]!);
  const hiddenActive = processors.filter((p, i) => !order.includes(i) && s[p.enabled]);
  return (
    <section className="cp-fx cp-fx-texture">
      <div className="cp-fx-row cp-rack-tools">
        <h2>Texture</h2>
        <button
          type="button"
          className="cp-fx-choice"
          aria-pressed={meters}
          onClick={() => showMeters(!meters)}
        >
          Meters
        </button>
        <div className="cp-rack-nav">
          {(range[0] !== 0 || range[1] !== order.length - 1) && (
            <>
              <button
                type="button"
                disabled={!range[0]}
                aria-label="Previous column"
                onClick={() => pan(range[0]! - 1)}
              >
                ‹
              </button>
              <small>
                {range[0]! + 1}
                {range[1] !== range[0] ? '–' + (range[1]! + 1) : ''} / {order.length}
              </small>
              <button
                type="button"
                disabled={range[1] === order.length - 1}
                aria-label="Next column"
                onClick={() => pan(range[1]! + 1)}
              >
                ›
              </button>
            </>
          )}
        </div>
        <button type="button" className="cp-fx-choice" aria-expanded={edit} onClick={() => setEdit(!edit)}>
          {edit ? 'Done' : 'Edit rack'}
        </button>
      </div>
      {edit && (
        <div className="cp-rack-edit">
          <small>Column order · signal routing stays in Patch</small>
          {[...order, ...processors.map((_, i) => i).filter((i) => !order.includes(i))].map((i) => {
            const p = processors[i]!,
              index = order.indexOf(i);
            const move = (d: number) => {
              const next = [...order];
              next.splice(index, 1);
              next.splice(index + d, 0, i);
              updateOrder(next);
            };
            return (
              <div key={i}>
                <strong>{p.name}</strong>
                {index >= 0 ? (
                  <>
                    <button
                      type="button"
                      aria-label={'Move ' + p.name + ' left'}
                      disabled={index === 0}
                      onClick={() => move(-1)}
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      aria-label={'Move ' + p.name + ' right'}
                      disabled={index === order.length - 1}
                      onClick={() => move(1)}
                    >
                      →
                    </button>
                    <button
                      type="button"
                      aria-label={'Hide ' + p.name}
                      disabled={order.length === 1}
                      onClick={() => {
                        const next = order.filter((j) => j !== i);
                        updateOrder(next);
                        setFolded(
                          folded.filter(
                            (j) => j !== i && !(open === 1 && !folded.includes(i) && j === next[0]),
                          ),
                        );
                      }}
                    >
                      Hide
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    aria-label={'Add ' + p.name}
                    onClick={() => {
                      updateOrder([...order, i]);
                      requestAnimationFrame(() => pan(order.length));
                    }}
                  >
                    + Add
                  </button>
                )}
              </div>
            );
          })}
          <button type="button" onClick={() => setFolded([])}>
            Expand all
          </button>
        </div>
      )}
      <div className="cp-rack-routes">
        <button type="button" onClick={fx.openPatch}>
          Patch ↗
        </button>
        {routes.map((e) => (
          <span
            key={e.from + e.to}
            className={
              isFxRoutingNodeActive(s, e.from) && isFxRoutingNodeActive(s, e.to) ? '' : 'cp-route-muted'
            }
          >
            {FX_ROUTING_NODE_LABELS[e.from]} → {FX_ROUTING_NODE_LABELS[e.to]} · {percent(e.amount)}
          </span>
        ))}
        {!routes.length && <small>No cross-sends</small>}
        {hiddenActive.length > 0 && (
          <button type="button" onClick={() => setEdit(true)}>
            Active off rack · {hiddenActive.map((p) => p.name).join(', ')}
          </button>
        )}
      </div>
      {meters && <Meters fx={fx} />}
      <div className="cp-fx-columns" ref={ref}>
        {nodes.map((p, j) => {
          const i = order[j]!,
            fold = !narrow && folded.includes(i);
          const main = p.main.map((k) => p.controls.find((c) => c.key === k)!);
          const extra = p.controls.filter((c) => !p.main.includes(c.key));
          const sat =
            p.enabled === 'masterSaturationEnabled'
              ? 'masterSaturationMode'
              : p.enabled === 'dynamicsSaturationEnabled'
                ? 'dynamicsSaturationMode'
                : null;
          const on = !!s[p.enabled];
          return (
            <article
              className={fold ? 'is-folded' : ''}
              key={i}
              style={{ '--voice': 'var(' + p.color + ')' } as React.CSSProperties}
            >
              <header>
                <Switch name={p.name} on={on} toggle={() => fx.enable(p.enabled, !on)}>
                  {p.name}
                </Switch>
                <button
                  type="button"
                  className="cp-fx-fold"
                  disabled={!fold && open === 1}
                  aria-label={(fold ? 'Expand ' : 'Fold ') + p.name}
                  onClick={() => setFolded(fold ? folded.filter((k) => k !== i) : [...folded, i])}
                >
                  {fold ? '+' : '−'}
                </button>
              </header>
              {!fold && (
                <div className="cp-rack-body">
                  <small>
                    {p.bus}
                    {p.node && s.fxRoutingGraph.dynamicsBuses?.[p.node]
                      ? ' · Bus ' + s.fxRoutingGraph.dynamicsBuses[p.node]
                      : ''}
                    {!on && ' · Bypassed'}
                  </small>
                  <Curve p={p} fx={fx} />
                  <div className="cp-fx-rails">
                    {main.map((c) =>
                      fx.render({ ...c, label: c.label.replace(' Gain', '').replace('Dry / Wet', 'Mix') }),
                    )}
                    {sat && (
                      <label className="cp-sat-mode">
                        Mode
                        <select
                          value={s[sat]}
                          aria-label={p.name + ' mode'}
                          onChange={(e) => fx.onSelectChange(sat, e.target.value)}
                        >
                          {['clean', 'tape', 'tube', 'diode', 'fold'].map((m) => (
                            <option key={m} value={m}>
                              {m[0]!.toUpperCase() + m.slice(1)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                  {sat ? (
                    <details>
                      <summary>Details</summary>
                      <label className="cp-sat-mode">
                        Quality
                        <select
                          aria-label={p.name + ' quality'}
                          value={
                            sat === 'masterSaturationMode'
                              ? s.masterSaturationQuality
                              : s.dynamicsSaturationQuality
                          }
                          onChange={(event) =>
                            fx.onSelectChange(
                              sat === 'masterSaturationMode'
                                ? 'masterSaturationQuality'
                                : 'dynamicsSaturationQuality',
                              event.target.value,
                            )
                          }
                        >
                          <option value="eco">Eco</option>
                          <option value="smooth">Smooth</option>
                          <option value="hq">HQ</option>
                        </select>
                      </label>
                    </details>
                  ) : (
                    <details>
                      <summary>Details</summary>
                      <div className="cp-fx-rails">{extra.map(fx.render)}</div>
                    </details>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
      <div className="cp-fx-global">
        <div className="cp-fx-preset">Degrade{fx.preset}</div>
        {rail(fx, 'degradeLevel', 'Return')}
        {rail(fx, 'degradeHp', 'High-pass')}
        {rail(fx, 'degradeLp', 'Low-pass')}
      </div>
    </section>
  );
}
