import React from 'react';
import type { TrigCondition } from '../../../audio/drumSeqTypes';

/** Vertical pixel range for a full 0-100% probability drag. */
const PROB_DRAG_RANGE_PX = 80;

/** Probability after dragging from `startProb`; `deltaY` is start minus current pointer Y. Snaps to 5%. */
export function probabilityFromDrag(startProb: number, deltaY: number): number {
  const pct = Math.max(0, Math.min(1, startProb + deltaY / PROB_DRAG_RANGE_PX));
  return Math.round(pct * 20) / 20;
}

/** Trig condition `n:N` cycle button. Shared by the Trigger lane overlay (Drums) and the trig-condition lane. */
export const TrigConditionButton: React.FC<{
  value: TrigCondition;
  inRange?: boolean;
  onCycle?: () => void;
}> = ({ value, inRange = true, onCycle }) => (
  <button
    type="button"
    className={`seq-trig-cond${value[1] > 1 ? ' active' : ''}`}
    style={!inRange ? { opacity: 0.25 } : undefined}
    onClick={() => (inRange ? onCycle?.() : undefined)}
    title={`Trig condition: ${value[0]}:${value[1]}`}
  >
    {value[0]}:{value[1]}
  </button>
);

/** Ratchet 1-4x cycle button. Shared by the Expression lane indicator (Drums) and the Ratchet lane. */
export const RatchetButton: React.FC<{
  value: number;
  inRange?: boolean;
  onCycle?: () => void;
}> = ({ value, inRange = true, onCycle }) => (
  <button
    type="button"
    className={`seq-step-ratchet${value > 1 ? ` multi r${value}` : ''}`}
    style={!inRange ? { opacity: 0.25 } : undefined}
    onClick={() => (inRange ? onCycle?.() : undefined)}
    title={`Ratchet: ${value}x`}
    aria-label={`Ratchet ${value}x`}
  >
    {new Array(value).fill(0).map((_, i) => (
      <span key={i} className="ratch-line" />
    ))}
  </button>
);

/**
 * One probability step: a fill that is dragged up or down in 5% steps, double-tap to reset to 100%.
 * A tap without a drag selects the step.
 */
export const ProbabilityStepCell: React.FC<{
  step: number;
  value: number;
  color: string;
  inRange?: boolean;
  playing?: boolean;
  selected?: boolean;
  onSet?: (step: number, value: number) => void;
  onReset?: (step: number) => void;
  onSelect?: (step: number) => void;
}> = ({ step, value, color, inRange = true, playing = false, selected = false, onSet, onReset, onSelect }) => {
  const pct = Math.round(value * 100);
  return (
    <button
      type="button"
      className={['seq-step-cell', 'seq-prob-cell', playing ? 'playing' : '', selected ? 'target' : '', !inRange ? 'inactive' : ''].filter(Boolean).join(' ')}
      style={{ '--sc': color, touchAction: 'none' } as React.CSSProperties}
      aria-label={`Probability step ${step + 1}, ${pct}%`}
      disabled={!inRange}
      onPointerDown={(e) => {
        e.preventDefault();
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        const startY = e.clientY;
        let dragged = false;
        const onMove = (ev: PointerEvent) => {
          if (Math.abs(ev.clientY - startY) <= 5 && !dragged) return;
          dragged = true;
          onSet?.(step, probabilityFromDrag(value, startY - ev.clientY));
        };
        const onUp = () => {
          el.removeEventListener('pointermove', onMove);
          el.removeEventListener('pointerup', onUp);
          if (!dragged) onSelect?.(step);
        };
        el.addEventListener('pointermove', onMove);
        el.addEventListener('pointerup', onUp);
      }}
      onClick={(event) => {
        // Keyboard activation: step the value down 25%, wrapping back to 100%.
        if (event.detail !== 0) return;
        onSelect?.(step);
        onSet?.(step, value <= 0.05 ? 1 : Math.max(0, value - 0.25));
      }}
      onDoubleClick={() => onReset?.(step)}
    >
      <div className="prob-fill" style={{ height: `${pct}%` }} />
      <span className="prob-label">{pct}%</span>
    </button>
  );
};
