import React from 'react';
import { seqLaneIndex } from '../../../audio/drumSequencer';
import type { LaneDirection, TrigCondition } from '../../../audio/drumSeqTypes';
import { ProbabilityStepCell, RatchetButton, TrigConditionButton } from './stepOverlayCells';

export type OverrideLaneKind = 'probability' | 'ratchet' | 'trigCondition';

export interface OverrideLaneEditorProps {
  kind: OverrideLaneKind;
  color: string;
  length: number;
  probability: readonly number[];
  ratchet: readonly number[];
  trigCondition: readonly TrigCondition[];
  direction: LaneDirection;
  /** Trigger step the transport is on, or -1 while stopped. */
  playhead: number;
  hitCount: number;
  advance: 'steps' | 'hits';
  selectedStep: number | null;
  /** Omitted where the host has no step inspector; the step numbers are then plain labels. */
  onSelectStep?: (step: number) => void;
  onSetProbability: (step: number, value: number) => void;
  onResetProbability: (step: number) => void;
  onCycleRatchet?: (step: number) => void;
  onCycleTrigCondition?: (step: number) => void;
}

/**
 * Step cells for the Probability, Ratchet and trig-condition lanes. The cells
 * are the ones the Trigger lane used to carry as overlays, now one lane each.
 */
export const OverrideLaneEditor: React.FC<OverrideLaneEditorProps> = ({
  kind, color, length, probability, ratchet, trigCondition, direction, playhead, hitCount, advance, selectedStep,
  onSelectStep, onSetProbability, onResetProbability, onCycleRatchet, onCycleTrigCondition,
}) => {
  const basis = advance === 'steps' ? Math.max(0, playhead) : Math.max(0, hitCount - 1);
  const playing = playhead >= 0 && (advance === 'steps' || hitCount > 0)
    ? seqLaneIndex({ enabled: true, steps: length, direction, _ppForward: true }, basis)
    : -1;
  return (
    <div className="seq-lane-body">
      <div
        className="seq-step-grid seq-override-grid"
        aria-label={kind === 'probability' ? 'Probability steps' : kind === 'ratchet' ? 'Ratchet steps' : 'Trig condition steps'}
      >
        {Array.from({ length }, (_, step) => {
          return (
            <div key={step} className={`seq-step${playing === step ? ' playing' : ''}`} style={{ '--sc': color } as React.CSSProperties}>
              {onSelectStep ? (
                <button
                  type="button"
                  className={`seq-step-num seq-step-select-btn${selectedStep === step ? ' target' : ''}`}
                  style={{ '--sc': color } as React.CSSProperties}
                  aria-label={`Inspect step ${step + 1}`}
                  onClick={() => onSelectStep(step)}
                >
                  {step + 1}
                </button>
              ) : (
                <span className="seq-step-num">{step + 1}</span>
              )}
              {kind === 'probability' ? (
                <ProbabilityStepCell
                  step={step}
                  value={probability[step] ?? 1}
                  color={color}
                  playing={playing === step}
                  selected={selectedStep === step}
                  onSet={onSetProbability}
                  onReset={onResetProbability}
                  onSelect={onSelectStep}
                />
              ) : kind === 'ratchet' ? (
                <RatchetButton value={ratchet[step] ?? 1} onCycle={() => onCycleRatchet?.(step)} />
              ) : (
                <TrigConditionButton value={trigCondition[step] ?? [1, 1]} onCycle={() => onCycleTrigCondition?.(step)} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default OverrideLaneEditor;
