import React from 'react';
import NumberStepper from '../../sliderSystem/NumberStepper';
import { ChordSegment } from '../../harmony/chord/ChordEditor';
import type { LaneDirection } from '../../../audio/drumSeqTypes';
import './lanes.css';

export type LaneAdvance = 'steps' | 'hits';

const DIRECTION_OPTIONS = [
  { id: 'forward', label: '→', ariaLabel: 'Forward' },
  { id: 'reverse', label: '←', ariaLabel: 'Reverse' },
  { id: 'pingpong', label: '↔', ariaLabel: 'Ping-pong' },
] as const;

const ADVANCE_OPTIONS = [
  { id: 'steps', label: 'Steps' },
  { id: 'hits', label: 'Hits' },
] as const;

export interface LaneSettingsRowProps {
  /** Lane name, used for the group's accessible name. */
  lane: string;
  length: number;
  maxLength: number;
  direction: LaneDirection;
  advance: LaneAdvance;
  disabled?: boolean;
  onLength: (length: number) => void;
  onDirection: (direction: LaneDirection) => void;
  onAdvance: (advance: LaneAdvance) => void;
  /** A lane's own extra setting, such as the Notes lane's default articulation. */
  children?: React.ReactNode;
}

/**
 * The three settings every lane has: length, direction and Advance
 * Steps follows the grid. Hits follows candidates for gates and emitted triggers for other lanes.
 */
export const LaneSettingsRow: React.FC<LaneSettingsRowProps> = ({
  lane, length, maxLength, direction, advance, disabled, onLength, onDirection, onAdvance, children,
}) => (
  <div className="lane-settings-row" role="group" aria-label={`${lane} lane settings`}>
    <NumberStepper value={length} min={1} max={maxLength} label="Length" disabled={disabled} onChange={onLength} />
    <ChordSegment
      label={`${lane} direction`}
      value={direction}
      disabled={disabled}
      onChange={(id) => onDirection(id as LaneDirection)}
      options={DIRECTION_OPTIONS}
    />
    <div className="lane-settings-group">
      <span className="lane-settings-label">Advance</span>
      <ChordSegment
        label={`${lane} advance`}
        value={advance}
        disabled={disabled}
        onChange={(id) => onAdvance(id as LaneAdvance)}
        options={ADVANCE_OPTIONS}
      />
    </div>
    {children}
  </div>
);

export default LaneSettingsRow;
