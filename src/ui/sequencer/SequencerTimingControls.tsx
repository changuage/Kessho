import type { ClockDivision } from '../../audio/drumSeqTypes';
import { defaultEuclideanClockDivision, SEQUENCER_CLOCK_DIVISIONS } from '../../audio/sequencerClockDivisions';
import { MAX_SEQUENCER_SWING, normalizeSequencerSwing } from '../../audio/sequencerSwing';
import { SequencerSlider } from './SequencerSlider';

interface SequencerTimingControlsProps {
  laneIndex: number;
  clock: ClockDivision | undefined;
  swing: number | undefined;
  onClock: (clock: ClockDivision) => void;
  onSwing: (swing: number) => void;
  kind?: 'synth' | 'drum';
  showClock?: boolean;
  showSwing?: boolean;
  clockHelp?: { onMouseEnter: () => void; onPointerDown: () => void; onFocus: () => void };
}

/** The caller decides whether the active part or a printed variation owns timing. */
export function SequencerTimingControls({
  laneIndex, clock, swing, onClock, onSwing, clockHelp, kind, showClock = true, showSwing = true,
}: SequencerTimingControlsProps) {
  return (
    <>
      {showClock && <label className="seq-clock-label">
        Clock
        <select
          className="seq-clock-select"
          value={clock ?? defaultEuclideanClockDivision(laneIndex, kind)}
          onChange={event => onClock(event.currentTarget.value as ClockDivision)}
          {...clockHelp}
        >
          {SEQUENCER_CLOCK_DIVISIONS.map(div => <option key={div} value={div}>{div}</option>)}
        </select>
      </label>}
      {showSwing && <SequencerSlider
        label="Swing" className="seq-swing-slider" min={0} max={MAX_SEQUENCER_SWING} step={0.05}
        value={normalizeSequencerSwing(swing)}
        format={value => Math.round(value * 100) + '%'}
        onChange={onSwing}
      />}
    </>
  );
}
