import { partTimingKeys, resolvePartTiming } from '../../audio/sequencerPartTiming';
import type { EuclideanSequencerKind } from '../../audio/sequencerLaneCounts';
import type { SliderState } from '../state';
import { SequencerResumeQuantizeButton } from './SequencerResumeQuantizeButton';

interface PartTimingProps {
  children?: React.ReactNode;
  state: SliderState;
  kind: EuclideanSequencerKind;
  laneIndex: number;
  onSelectChange: (key: keyof SliderState, value: SliderState[keyof SliderState]) => void;
}

/** The part can join a clock once and then go silent without losing that phase. */
export function SequencerPartTiming({ state, kind, laneIndex, onSelectChange, children }: PartTimingProps) {
  const keys = partTimingKeys(kind, laneIndex + 1);
  const { source, join } = resolvePartTiming(state, kind, laneIndex + 1);
  const family = kind === 'synth' ? 'Synth' : 'Drum';
  const clockLabel = source === 'globalBeat' ? 'Global' : 'Local';
  const joinLabel = join === 'grid' ? 'Grid' : 'Bar';
  return (
    <details className="seq-part-timing">
      <summary>{kind === 'drum' ? 'Timing' : <>Timing · {clockLabel} · {joinLabel}</>}</summary>
      <div className="seq-part-timing-fields">
        <label>
          Beat
          <select
            value={state[keys.source] ?? 'inherit'}
            aria-label={`${family} ${laneIndex + 1} beat source`}
            onChange={event => onSelectChange(keys.source, event.currentTarget.value)}
          >
            <option value="inherit">Default · {state[`${kind}EuclidClockSource`] === 'globalBeat' ? 'Global' : 'Local'}</option>
            <option value="localBeat">Local beat</option>
            <option value="globalBeat">Global beat</option>
          </select>
        </label>
        <label>
          Join
          <select
            value={state[keys.join] ?? 'inherit'}
            aria-label={`${family} ${laneIndex + 1} join policy`}
            onChange={event => onSelectChange(keys.join, event.currentTarget.value)}
          >
            <option value="inherit">Default · {state[`${kind}EuclidJoinPolicy`] === 'grid' ? 'Grid' : 'Bar'}</option>
            <option value="grid">Step grid</option>
            <option value="bar">Next bar</option>
          </select>
        </label>
        <SequencerResumeQuantizeButton state={state} kind={kind} laneIndex={laneIndex} onSelectChange={onSelectChange} />
        {children}
        <small>Join sets when this part starts. Muting keeps its place. Unmute sets when you hear it again.</small>
      </div>
    </details>
  );
}
