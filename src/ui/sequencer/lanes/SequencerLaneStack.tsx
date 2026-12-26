import React, { useState } from 'react';
import type { LaneDirection } from '../../../audio/drumSeqTypes';
import SeqSparkline, { type SeqSparklineProps } from './SeqSparkline';
import LaneSettingsRow, { type LaneAdvance } from './LaneSettingsRow';
import './lanes.css';

/** Every lane the stack can show besides the always-present Trigger and Notes. */
export const SEQUENCER_STACK_LANES = [
  { kind: 'pitch', label: 'Pitch' },
  { kind: 'expression', label: 'Expression' },
  { kind: 'morph', label: 'Morph' },
  { kind: 'distance', label: 'Distance' },
  { kind: 'nudge', label: 'Nudge' },
  { kind: 'probability', label: 'Probability' },
  { kind: 'ratchet', label: 'Ratchet' },
  { kind: 'trigCondition', label: 'Trig conditions' },
] as const;

export type SequencerStackLaneKind = typeof SEQUENCER_STACK_LANES[number]['kind'];

export function isSequencerStackLaneKind(value: string): value is SequencerStackLaneKind {
  return SEQUENCER_STACK_LANES.some((lane) => lane.kind === value);
}

export interface SequencerStackLane {
  kind: SequencerStackLaneKind;
  enabled: boolean;
  color: string;
  length: number;
  maxLength: number;
  direction: LaneDirection;
  advance: LaneAdvance;
  /** Shape and playhead for the one-line summary. */
  sparkline: Omit<SeqSparklineProps, 'label' | 'color' | 'steps' | 'direction' | 'enabled' | 'expanded' | 'onClick' | 'onToggleEnabled'>;
}

export interface SequencerLaneStackProps {
  lanes: readonly SequencerStackLane[];
  /** The lane whose detail panel is open, or null. Only an enabled lane shows its panel. */
  openLane: SequencerStackLaneKind | null;
  onOpenLane: (kind: SequencerStackLaneKind | null) => void;
  onSetEnabled: (kind: SequencerStackLaneKind, enabled: boolean) => void;
  onLength: (kind: SequencerStackLaneKind, length: number) => void;
  onDirection: (kind: SequencerStackLaneKind, direction: LaneDirection) => void;
  onAdvance: (kind: SequencerStackLaneKind, advance: LaneAdvance) => void;
  /** The lane's value editor, shown in the detail panel under its settings row. */
  renderEditor: (kind: SequencerStackLaneKind) => React.ReactNode;
  disabled?: boolean;
  /** The Trigger and Notes lanes, always shown above the summaries. */
  children?: React.ReactNode;
}

const labelOf = (kind: SequencerStackLaneKind) => SEQUENCER_STACK_LANES.find((lane) => lane.kind === kind)!.label;

/**
 * The Part lane stack: Trigger and Notes always, every other enabled lane as a
 * one-line summary, one detail panel beneath for the lane that is open, and
 * one control to add or turn on an inactive lane.
 */
export const SequencerLaneStack: React.FC<SequencerLaneStackProps> = ({
  lanes, openLane, onOpenLane, onSetEnabled, onLength, onDirection, onAdvance, renderEditor, disabled, children,
}) => {
  const [addOpen, setAddOpen] = useState(false);
  const active = lanes.filter((lane) => lane.enabled);
  const inactive = lanes.filter((lane) => !lane.enabled);
  const open = active.find((lane) => lane.kind === openLane) ?? null;

  return (
    <div className="seq-lane-stack">
      {children}
      {active.length > 0 ? (
        <div className="seq-spark-container seq-lane-summaries" role="group" aria-label="Active lanes">
          {active.map((lane) => (
            <SeqSparkline
              key={lane.kind}
              {...lane.sparkline}
              label={labelOf(lane.kind)}
              color={lane.color}
              steps={lane.length}
              direction={lane.direction}
              enabled
              expanded={open?.kind === lane.kind}
              onClick={() => onOpenLane(open?.kind === lane.kind ? null : lane.kind)}
            />
          ))}
        </div>
      ) : null}
      {open ? (
        <section className="seq-lane-panel" aria-label={`${labelOf(open.kind)} lane`} data-lane={open.kind}>
          <header className="seq-lane-panel-head">
            <strong>{labelOf(open.kind)}</strong>
            <button type="button" className="seq-lane-panel-btn" onClick={() => onOpenLane(null)}>Close</button>
          </header>
          <LaneSettingsRow
            lane={labelOf(open.kind)}
            length={open.length}
            maxLength={open.maxLength}
            direction={open.direction}
            advance={open.advance}
            disabled={disabled}
            onLength={(length) => onLength(open.kind, length)}
            onDirection={(direction) => onDirection(open.kind, direction)}
            onAdvance={(advance) => onAdvance(open.kind, advance)}
          />
          {renderEditor(open.kind)}
          <div className="seq-lane-panel-foot">
            <button
              type="button"
              className="seq-lane-panel-btn"
              disabled={disabled}
              onClick={() => { onSetEnabled(open.kind, false); onOpenLane(null); }}
            >
              Turn lane off
            </button>
          </div>
        </section>
      ) : null}
      {inactive.length > 0 ? (
        <div className="seq-lane-add">
          <button
            type="button"
            className="seq-lane-panel-btn"
            aria-expanded={addOpen}
            aria-controls="seq-lane-add-list"
            onClick={() => setAddOpen((value) => !value)}
          >
            Add lane
          </button>
          {addOpen ? (
            <div className="seq-lane-add-list" id="seq-lane-add-list" role="group" aria-label="Add or turn on a lane">
              {inactive.map((lane) => (
                <button
                  key={lane.kind}
                  type="button"
                  className="seq-lane-panel-btn"
                  disabled={disabled}
                  onClick={() => {
                    onSetEnabled(lane.kind, true);
                    onOpenLane(lane.kind);
                    setAddOpen(false);
                  }}
                >
                  {labelOf(lane.kind)}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export default SequencerLaneStack;
