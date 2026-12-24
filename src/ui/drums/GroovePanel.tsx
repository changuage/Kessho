import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { DRUM_VOICES, DRUM_VOICE_ORDER } from '../../audio/drumVoiceConfig';
import { productEngine } from '../../audio/product/ProductEngineProxy';
import { encodeGroove, grooveCell, grooveRandom, moveStyle, ROLE_NAMES, stepsInBar, STYLE_NAMES,
  type DrumPrint, type Groove, type GrooveRole, type Rate } from '../../audio/groove';
import { useMidiLearn } from '../midiLearn/useMidiLearn';
import { SequencerSlider } from '../sequencer/SequencerSlider';
import './groove.css';

type Props = {
  index: number; groove: Groove; playhead: number; loop?: DrumPrint; rateLocked: boolean; performance: ReactNode; print: ReactNode;
  onChange: (g: Groove) => void;
};
const selectors = ['Voices', 'Timing', 'Color'] as const;
const macros = [['density', 'Density'], ['variation', 'Variation'], ['accent', 'Accent'],
  ['humanize', 'Humanize'], ['fill', 'Fill share']] as const;
const percent = (v: number) => Math.round(v * 100) + '%';
const nearest = (r: GrooveRole) => STYLE_NAMES[Math.round(r.y * 2) * 3 + Math.round(r.x * 2)];
const voices = (mask: number) => DRUM_VOICE_ORDER.filter((_, n) => mask & (1 << n))
  .map(voice => DRUM_VOICES[voice].label).join(' + ') || 'Off';

function StylePad({ groove, selected, select, onChange }: Pick<Props, 'groove' | 'onChange'> & {
  selected: number; select: (role: number) => void;
}) {
  const [together, setTogether] = useState(false);
  const drag = useRef<{
    pointer: number; index: number; initial: Groove; together: boolean;
    x: number; y: number; offsetX: number; offsetY: number;
    lastX: number; lastY: number; frame?: number;
  } | null>(null);
  const stop = (pointer?: number) => {
    const d = drag.current;
    if (!d || (pointer !== undefined && d.pointer !== pointer)) return;
    if (d.frame !== undefined) cancelAnimationFrame(d.frame);
    drag.current = null;
  };
  useEffect(() => () => stop(), []);
  const commit = () => {
    const d = drag.current;
    if (!d) return;
    d.frame = undefined;
    if (Math.abs(d.x - d.lastX) < 1e-6 && Math.abs(d.y - d.lastY) < 1e-6) return;
    d.lastX = d.x;
    d.lastY = d.y;
    onChange(moveStyle(d.initial, d.index, d.x, d.y, d.together));
  };
  const update = (event: React.PointerEvent<HTMLDivElement>, final: boolean) => {
    const d = drag.current;
    if (!d || event.pointerId !== d.pointer) return;
    const rect = event.currentTarget.getBoundingClientRect();
    d.x = (event.clientX - rect.left) / rect.width + d.offsetX;
    d.y = (event.clientY - rect.top) / rect.height + d.offsetY;
    if (final) {
      if (d.frame !== undefined) cancelAnimationFrame(d.frame);
      commit();
      stop();
    } else if (d.frame === undefined) d.frame = requestAnimationFrame(commit);
  };
  return <div className="groove-style">
    <div className="groove-pad" role="group" aria-label="Style map"
      onPointerDown={event => {
        if (!event.isPrimary || event.button || drag.current) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width;
        const y = (event.clientY - rect.top) / rect.height;
        // The four 44px targets overlap on a phone. Prefer the nearest mark,
        // keeping the selected role on top when two positions coincide.
        let nearest = -1;
        let distance = 22;
        groove.roles.forEach((role, i) => {
          const dx = (x - role.x) * rect.width;
          const dy = (y - role.y) * rect.height;
          const radius = Math.hypot(dx, dy);
          if (radius < distance || (radius === distance && i === selected)) {
            distance = radius;
            nearest = i;
          }
        });
        const index = nearest < 0 ? selected : nearest;
        const row = groove.roles[index]!;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          pointer: event.pointerId, index, initial: groove, together,
          x, y, lastX: row.x, lastY: row.y,
          offsetX: nearest < 0 ? 0 : row.x - x, offsetY: nearest < 0 ? 0 : row.y - y,
        };
        if (nearest >= 0) select(index);
        else commit();
      }}
      onPointerMove={event => update(event, false)}
      onPointerUp={event => update(event, true)}
      onPointerCancel={event => stop(event.pointerId)}
      onLostPointerCapture={event => stop(event.pointerId)}>
      {STYLE_NAMES.map(name => <span key={name}>{name}</span>)}
      {groove.roles.map((row, i) => <button key={i} aria-label={ROLE_NAMES[i] + ' Style'}
        type="button" className={'groove-dot role-' + i} aria-pressed={i === selected}
        style={{ left: percent(row.x), top: percent(row.y) }}
        onClick={event => { if (!event.detail) select(i); }}
        onKeyDown={e => {
          const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
          const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
          if (!dx && !dy) return;
          e.preventDefault();
          onChange(moveStyle(groove, i, row.x + dx / 40, row.y + dy / 40, together));
        }} />)}
    </div>
    <button type="button" aria-pressed={together} onClick={() => setTogether(!together)}>Move all</button>
  </div>;
}

// The parent moves a single playhead overlay. Rebuild cell marks only at
// a bar boundary, on selection, or when the musical data actually changes.
const Tracks = memo(function Tracks({ groove: g, index, selected, select, bar, loop, onChange }: {
  groove: Groove; index: number; selected: number; select: (n: number) => void;
  bar: number; loop?: DrumPrint; onChange: (g: Groove) => void;
}) {
  const press = useRef(0);
  const bytes = useMemo(() => encodeGroove(index, g)!, [index, g]);
  const seed = new DataView(bytes.buffer).getUint32(4, true);
  const length = stepsInBar(g.rate);
  const variation = Math.floor(bar / g.memory);
  const fill = !loop && (bar + 1) % g.fillEvery === 0;
  const lock = (i: number, bit: number, off: boolean) => {
    select(i);
    const roles = g.roles.map((row, n) => n === i
      ? { ...row, on: off ? row.on & ~bit : row.on ^ bit, off: off ? row.off ^ bit : row.off & ~bit } : row);
    onChange({ ...g, roles });
  };
  return <>{g.roles.map((role, i) => <div key={i} className={'groove-track role-' + i}>
    <button className="groove-label" type="button" aria-pressed={i === selected} onClick={() => select(i)}>
      <strong>{ROLE_NAMES[i]}</strong> <span>{nearest(role)} · {voices(role.voices)}</span>
    </button>
    <div className="groove-cells" role="group" aria-label={ROLE_NAMES[i] + ' steps'}>
      {Array.from({ length }, (_, step) => {
        const c = grooveCell(g, i, step);
        const at = 8 + step * 32 + i * 8;
        const hot = fill && step >= length * .75;
        const stored = loop?.cells[(bar * length + step) % loop.cells.length]?.find(hit => hit.role === i);
        const on = loop ? !!stored : role.voices !== 0 &&
          grooveRandom(seed, i, step, variation) * 255 < bytes[at + (hot ? 6 : 5)]!;
        const split = loop ? stored?.ratchet === 2 : hot && grooveRandom(seed, i, step, variation, 9) * 255 < .6 * bytes[at + 3]!;
        return <button type="button" key={step} className={'groove-cell' + (hot ? ' fill' : '')}
          aria-label={ROLE_NAMES[i] + ' step ' + (step + 1)} aria-pressed={c.lock === 0 ? 'mixed' : c.lock > 0}
          title="Tap to force on, hold to force off. Repeat to clear."
          onPointerDown={e => { press.current = e.timeStamp; }}
          onContextMenu={e => e.preventDefault()}
          onClick={e => lock(i, 1 << step, e.shiftKey || (e.detail > 0 && e.timeStamp - press.current >= 420))}>
          <i style={{ height: percent(c.w) }} />
          {on && <b className={split ? 'split' : ''} style={{ opacity: stored?.velocity ?? c.velocity }} />}
        </button>;
      })}
    </div>
  </div>)}</>;
});

const StyleLearn = memo(function StyleLearn({ index, selected }: { index: number; selected: number }) {
  const { learnState, assignCapturedToSlider } = useMidiLearn();
  if (learnState.mode !== 'captured') return null;
  return <div className="groove-row">
    {(['x', 'y'] as const).map(axis => {
      const label = ROLE_NAMES[selected] + ' Style ' + axis.toUpperCase();
      return <button type="button" key={axis} onClick={() =>
        assignCapturedToSlider(`groove.${index}.${selected}.${axis}`, label)}>Map {label}</button>;
    })}
  </div>;
});

export function GroovePanel({ index, groove: g, playhead, loop, rateLocked, performance, print, onChange }: Props) {
  const [selected, select] = useState(2);
  const [drawer, show] = useState<typeof selectors[number] | null>(null);
  const row = g.roles[selected]!;
  const update = (patch: Partial<Groove>) => onChange({ ...g, ...patch });
  const patchRole = (i: number, patch: Partial<GrooveRole>) =>
    update({ roles: g.roles.map((r, n) => i === n ? { ...r, ...patch } : r) });
  const length = stepsInBar(g.rate);
  const telemetry = productEngine.getTelemetry();
  const bar = telemetry?.grooveBars?.[index] ?? 0;
  const loopBar = ((telemetry?.grooveLoopPositions ?? 0) >>> (index * 4)) & 15;
  const loopBars = loop ? loop.cells.length / length : 0;
  const slider = (key: 'swing' | 'density' | 'variation' | 'fill' | 'color', label: string, max = 1) =>
    <SequencerSlider label={label} value={g[key]} min={0} max={max} step={.01} format={percent}
      onChange={value => update({ [key]: value })} />;
  return <section className="groove" aria-label={'Groove Kit ' + (index + 1)}>
    <div className="groove-row groove-heading">
      <strong>Groove · Kit {String(index + 1).padStart(2, '0')}</strong>
      <span>{loopBars ? 'Looping bar ' + (loopBar || 1) + ' of ' + loopBars
        : 'Bar ' + (bar + 1) + ' · Fill in ' + (g.fillEvery - bar % g.fillEvery) + ' · Memory ' + g.memory}</span>
    </div>
    <div className="groove-controls">
      {slider('density', 'Master density', 2)}{slider('swing', 'Swing')}{slider('fill', 'Fill')}{slider('variation', 'Variation · all', 2)}
      <div className="groove-row">{performance}
        <button type="button" onClick={() => update({ seed: (g.seed + 1) >>> 0 })}>Reroll</button>
      </div>
    </div>
    <div className="groove-body">
      <StylePad groove={g} selected={selected} select={select} onChange={onChange} />
      <div className="groove-scroll">
        <div className={'groove-tracks' + (loop ? ' loop' : '')}
          style={{ '--columns': length, '--beat': length / 4, '--head': playhead } as CSSProperties}>
          <Tracks groove={g} index={index} selected={selected} select={select} bar={loopBar ? loopBar - 1 : bar} loop={loop} onChange={onChange} />
          {playhead >= 0 && <span className="groove-head" />}
        </div>
      </div>
    </div>
    <div className={'groove-inspector role-' + selected}>
      <strong>{ROLE_NAMES[selected]} · {nearest(row)}</strong>
      <StyleLearn index={index} selected={selected} />
      <div className="groove-macros">{macros.map(([key, label]) => <SequencerSlider key={key} label={label}
        hero="var(--role)" value={row[key]} min={0} max={1} step={.01} format={percent}
        onChange={value => patchRole(selected, { [key]: value })} />)}</div>
    </div>
    <div className="groove-row groove-bottom">
      <div className="groove-row">{selectors.map(name => <button key={name} type="button" aria-expanded={drawer === name}
        onClick={() => show(drawer === name ? null : name)}>{name}</button>)}</div>
      {print}
    </div>
    {drawer === 'Color' && slider('color', 'Color depth')}
    {drawer === 'Timing' && <div className="groove-row">
      <label>Rate <select aria-label="Rate" value={g.rate} disabled={rateLocked} onChange={e => update({ rate: Number(e.target.value) as Rate })}>
        <option value={16}>1/16</option><option value={8}>1/8</option><option value={12}>1/8T</option>
      </select></label>
      <label>Memory <select value={g.memory} onChange={e => update({ memory: Number(e.target.value) as Groove['memory'] })}>
        {[1, 2, 4, 8].map(n => <option key={n}>{n}</option>)}</select></label>
      <label>Fill every <select value={g.fillEvery} onChange={e => update({ fillEvery: Number(e.target.value) as Groove['fillEvery'] })}>
        {[2, 4, 8].map(n => <option key={n}>{n}</option>)}</select></label>
    </div>}
    {drawer === 'Voices' && <div className="groove-scroll"><table className="groove-matrix"><thead><tr>
      <th>Role</th>{DRUM_VOICE_ORDER.map(v => <th key={v}>{DRUM_VOICES[v].label}</th>)}
    </tr></thead><tbody>{g.roles.map((r, i) => <tr key={i} className={'role-' + i}>
      <th>{ROLE_NAMES[i]}</th>{DRUM_VOICE_ORDER.map((v, n) => <td key={v}>
        <button type="button" aria-label={ROLE_NAMES[i] + ' ' + DRUM_VOICES[v].label} aria-pressed={!!(r.voices & (1 << n))}
          onClick={() => patchRole(i, { voices: r.voices ^ (1 << n) })}>{r.voices & (1 << n) ? '●' : '·'}</button>
      </td>)}
    </tr>)}</tbody></table></div>}
  </section>;
}
