import { useRef, type ReactNode } from 'react';
import { useRafCoalescedEmitter } from './useRafCoalescedEmitter';

interface NumberStepperProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  shapeByDrag?: boolean;
  disabled?: boolean;
  displayValue?: ReactNode;
  onChange: (value: number) => void;
}

/** Compact integer or fractional field. Quantize before emitting so a long
 * drag within one step does not keep rebuilding the sequencer state. */
export default function NumberStepper({
  label, value, min, max, step = 1, shapeByDrag, disabled, displayValue, onChange,
}: NumberStepperProps) {
  const drag = useRef<{ id: number; y: number; start: number; last: number } | null>(null);
  const changes = useRafCoalescedEmitter(onChange);
  const snap = (next: number) => Number(Math.max(min, Math.min(max,
    min + Math.round((next - min) / step) * step)).toFixed(6));
  const formatted = displayValue ?? String(Number(value.toFixed(6)));
  return <label>
    <span className="seq-drag-num-label">{label}</span>
    <button type="button" className="seq-drag-num" role="spinbutton" disabled={disabled}
      aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
      aria-valuetext={typeof formatted === 'string' ? formatted : undefined}
      title={label + ' · Drag vertically or use the arrow keys'} data-drag-value={value}
      onKeyDown={event => {
        const next = event.key === 'Home' ? min : event.key === 'End' ? max
          : event.key === 'ArrowUp' || event.key === 'ArrowRight' ? value + step
          : event.key === 'ArrowDown' || event.key === 'ArrowLeft' ? value - step : null;
        if (next == null) return;
        event.preventDefault();
        event.stopPropagation();
        if (next !== value) changes.flush(snap(next));
      }}
      onPointerDown={event => {
        if (!event.isPrimary || event.button) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, y: event.clientY, start: value, last: value };
      }}
      onPointerMove={event => {
        const start = drag.current;
        if (!start || start.id !== event.pointerId) return;
        const dy = start.y - event.clientY;
        const pixels = 1.8 * Math.max(2, Math.min(40, 500 / Math.max(1, (max - min) / step)));
        const delta = shapeByDrag ? Math.sign(dy) * Math.abs(dy) ** 1.12 : dy;
        const next = snap(start.start + delta / pixels * step);
        if (next === start.last) return;
        start.last = next;
        changes.schedule(next);
      }}
      onLostPointerCapture={() => { drag.current = null; changes.flush(); }}
      onPointerCancel={() => { drag.current = null; changes.cancel(); }}
    >{formatted}</button>
  </label>;
}
