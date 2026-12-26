import type { HTMLAttributes, KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';

/** Listen only for this finger and detach before the implicit release of
 * capture. Cancellation never toggles a trigger or selects a step. */
export function trackStepPointer(
  event: ReactPointerEvent<HTMLElement>,
  move: (event: PointerEvent) => void,
  finish: (released: boolean) => void,
) {
  const { currentTarget: target, pointerId } = event;
  const controller = new AbortController();
  const options = { signal: controller.signal };
  let x = event.clientX, y = event.clientY;
  const update = (next: PointerEvent) => {
    if (pointerId !== next.pointerId || (x === next.clientX && y === next.clientY)) return;
    x = next.clientX;
    y = next.clientY;
    move(next);
  };
  const end = (next: PointerEvent) => {
    if (pointerId !== next.pointerId) return;
    controller.abort();
    const released = next.type === 'pointerup';
    if (released) update(next);
    finish(released);
  };
  target.setPointerCapture(pointerId);
  target.addEventListener('pointermove', update, options);
  target.addEventListener('pointerup', end, options);
  target.addEventListener('pointercancel', end, options);
  target.addEventListener('lostpointercapture', end, options);
}

export function probabilityKey(event: KeyboardEvent, probability: number, set: (value: number) => void) {
  const delta = Number(event.key === 'ArrowUp') - Number(event.key === 'ArrowDown');
  if (!delta) return;
  event.preventDefault();
  event.stopPropagation();
  set(Math.min(100, Math.max(0, Math.round(probability * 100) + delta * (event.shiftKey ? 1 : 5))) / 100);
}

type StepBar = {
  label: string;
  step: number;
  value: number;
  min: number;
  max: number;
  increment: number;
  reset?: number;
  dragScale?: number;
  inRange: boolean;
  format: (value: number) => string;
  change?: (step: number, value: number) => void;
  select?: (step: number) => void;
  popup: (point: { x: number; y: number; text: string } | null) => void;
};

export function stepBarProps({
  label, step, value, min, max, increment, reset = 0, dragScale = 3.6,
  inRange, format, change, select, popup,
}: StepBar): HTMLAttributes<HTMLDivElement> {
  const clamp = (x: number) => Math.min(max, Math.max(min, x));
  const snap = (x: number) => clamp(Number((Math.round(x / increment) * increment).toFixed(6)));
  return {
    role: 'slider', tabIndex: inRange ? 0 : -1,
    'aria-label': label + ' step ' + (step + 1), 'aria-disabled': !inRange,
    'aria-valuemin': min, 'aria-valuemax': max, 'aria-valuenow': value,
    'aria-valuetext': format(value), 'aria-orientation': 'vertical',
    onKeyDown(event) {
      if (!inRange) return;
      const key = event.key;
      const delta = Number(key === 'ArrowUp' || key === 'ArrowRight') - Number(key === 'ArrowDown' || key === 'ArrowLeft');
      if (!delta && !['Home', 'End', 'Enter', ' ', 'Backspace'].includes(key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (key === 'Enter' || key === ' ') select?.(step);
      else change?.(step, delta ? snap(value + delta * increment) : key === 'Home' ? min : key === 'End' ? max : reset);
    },
    onDoubleClick() { if (inRange) change?.(step, reset); },
    onPointerDown(event) {
      if (!inRange || !event.isPrimary || event.button !== 0) return;
      event.preventDefault();
      const start = event.clientY;
      const scale = (max - min) / Math.max(1, event.currentTarget.getBoundingClientRect().height * dragScale);
      let dragged = false, previous = value;
      trackStepPointer(event, next => {
        const dy = start - next.clientY;
        if (!dragged && Math.abs(dy) <= 5) return;
        dragged = true;
        const val = snap(clamp(value) + dy * scale);
        if (val === previous) return;
        previous = val;
        change?.(step, val);
        popup({ x: next.clientX, y: next.clientY, text: format(val) });
      }, released => {
        popup(null);
        if (released && !dragged) select?.(step);
      });
    },
  };
}
