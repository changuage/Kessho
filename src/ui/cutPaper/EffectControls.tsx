import { useRef, type ReactNode } from 'react';
import { useRuntimeProjectionVersion } from '../runtimeProjectionState';
import { getRuntimeValue } from '../runtimeValueState';
import { getRuntimeSliderPosition } from '../runtimeSliderState';
import { getParamInfo, quantize, type SliderState } from '../state';
import type { DynamicsPageProps } from '../dynamics/DynamicsPage';

export type Controls = Pick<DynamicsPageProps, 'state' | 'SliderComponent' | 'sliderProps' | 'onParamChange'>;
export type Key = keyof SliderState;

export function rail(props: Controls, key: Key, label: string, unit?: string) {
  const Slider = props.SliderComponent;
  return (
    <Slider
      key={key}
      paramKey={key}
      value={Number(props.state[key])}
      onChange={props.onParamChange}
      label={label}
      unit={unit}
      {...props.sliderProps(key)}
    />
  );
}

export function Switch({
  name,
  on,
  toggle,
  children,
}: {
  name: string;
  on: boolean;
  toggle: () => void;
  children?: ReactNode;
}) {
  return (
    <button type="button" className="cp-fx-switch" aria-label={name} aria-pressed={on} onClick={toggle}>
      <i />
      {children}
    </button>
  );
}

export const percent = (x: number) => Math.round(x * 100) + '%';
export const clamp = (n: number) => Math.min(1, Math.max(0, n));
export const random = (i: number) => {
  const n = Math.sin(i * 12.9898 + 34.8) * 43758.5453;
  return n - Math.floor(n);
};
export function path(count: number, point: (t: number, i: number) => [number, number]) {
  let d = '';
  for (let i = 0; i <= count; i++) {
    const [x, y] = point(i / count, i);
    d += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
  }
  return d;
}

// Capture the original offset so grabbing the edge of a handle never jumps the value.
export function Handle({
  x,
  y,
  label,
  color,
  value,
  axis = 'x',
  span,
  change,
  select,
  step = 0.01,
  display,
  children,
}: {
  x: number;
  y: number;
  label: string;
  color: string;
  value: number;
  axis?: 'x' | 'y';
  span: number;
  change: (v: number) => void;
  select?: () => void;
  step?: number;
  display?: string;
  children?: ReactNode;
}) {
  const start = useRef<{ id: number; coord: number; value: number; scale: number }>();
  const coord = (e: React.PointerEvent) => (axis === 'x' ? e.clientX : e.clientY);
  return (
    <g
      role="slider"
      aria-label={label}
      tabIndex={0}
      aria-valuenow={Math.round(value * 100)}
      aria-valuetext={display ?? percent(value)}
      aria-orientation={axis === 'x' ? 'horizontal' : 'vertical'}
      className="cp-fx-handle"
      style={{ cursor: axis === 'x' ? 'ew-resize' : 'ns-resize', color }}
      transform={`translate(${x} ${y})`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        select?.();
        const m = e.currentTarget.getScreenCTM();
        if (!m) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { id: e.pointerId, coord: coord(e), value, scale: span * (axis === 'x' ? m.a : m.d) };
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (s?.id === e.pointerId) change(clamp(s.value + (coord(e) - s.coord) / s.scale));
      }}
      onLostPointerCapture={() => {
        start.current = undefined;
      }}
      onKeyDown={(e) => {
        const delta = ['ArrowUp', 'ArrowRight'].includes(e.key)
          ? 1
          : ['ArrowDown', 'ArrowLeft'].includes(e.key)
            ? -1
            : 0;
        if (delta || e.key === 'Home' || e.key === 'End') {
          e.preventDefault();
          select?.();
          change(delta ? clamp(value + delta * step * (e.shiftKey ? 10 : 1)) : e.key === 'Home' ? 0 : 1);
        }
      }}
    >
      <circle r={19} fill="transparent" />
      <circle className="cp-fx-ring" r={10} stroke="var(--cp-ink)" fill="var(--cp-paper)" />
      {children ?? <circle r={5} fill="none" stroke="currentColor" strokeWidth={4} />}
    </g>
  );
}

// Subscribe only to keys in the visible diagram. The shared store batches
// runtime position and direct value changes at the app's visual refresh rate.
export function useValues(props: Controls, keys: readonly Key[]) {
  useRuntimeProjectionVersion(keys);
  return (key: Key) => {
    const authored = Number(props.state[key]);
    const { mode, dualRange, walkPosition } = props.sliderProps(key);
    if (mode === 'single' || !dualRange) return authored;
    const live = getRuntimeValue(key);
    if (live !== undefined && Number.isFinite(live)) return live;
    const t = getRuntimeSliderPosition(key, mode) ?? walkPosition ?? 0.5;
    return dualRange.min + clamp(t) * (dualRange.max - dualRange.min);
  };
}

export function setValue(props: Controls, key: Key, value: number) {
  const { mode, dualRange, onDualRangeChange } = props.sliderProps(key);
  const bounds = getParamInfo(key);
  if (mode !== 'single' && dualRange && onDualRangeChange && bounds) {
    const width = dualRange.max - dualRange.min;
    const min = quantize(key, Math.max(bounds.min, Math.min(bounds.max - width, value - width / 2)));
    if (Math.abs(min - dualRange.min) > 1e-7) onDualRangeChange(key, min, quantize(key, min + width));
    return;
  }
  const next = quantize(key, value);
  if (Math.abs(Number(props.state[key]) - next) > 1e-7) props.onParamChange(key, next);
}
