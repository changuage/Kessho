import type { SliderState } from '../state';
import { isGlobalClockSource } from '../../audio/transport';
import { resolvePartTiming } from '../../audio/sequencerPartTiming';
import { DRUM_EUCLIDEAN_LANE_NUMBERS, SYNTH_EUCLIDEAN_LANE_NUMBERS } from '../../audio/sequencerLaneCounts';
import { synthRandomKey } from '../sequencer/synthRandomSlot';

const localLabel = (source: string) => source === 'localBeat' ? 'Local beat' : 'Own phrase';

export function partTimingExceptions(state: SliderState) {
  const groups = new Map<string, string[]>();
  const add = (clock: string, part: string) => {
    const group = groups.get(clock);
    if (group) group.push(part);
    else groups.set(clock, [part]);
  };
  if (!isGlobalClockSource(state.harmonyClockSource)) {
    const policy = { free: 'Immediate', nextPhrase: 'Next phrase', restartNow: 'Restart now' }[state.harmonySyncPolicy];
    add(localLabel(state.harmonyClockSource) + ' · ' + policy, 'Harmony');
  }
  const beat = (kind: 'synth' | 'drum', lane: number, part: string) => {
    const { source, join } = resolvePartTiming(state, kind, lane);
    if (!isGlobalClockSource(source)) add('Local beat · ' + (join === 'bar' ? 'Bar' : 'Grid'), part);
  };
  for (const lane of SYNTH_EUCLIDEAN_LANE_NUMBERS) {
    const slot = state.synthSequencerFaces.slots[lane - 1];
    const part = 'Synth ' + lane;
    if (slot?.mode === 'random') {
      const chords = state[synthRandomKey(lane, 'Mode')] === 'chords';
      const source = chords ? state.harmonyClockSource : state[synthRandomKey(lane, 'PhraseSource')];
      if (!isGlobalClockSource(source)) add(chords ? 'Harmony' : localLabel(source), part);
    } else if (slot?.mode === 'orbit') {
      if (slot.orbit.clockMode !== 'transport') add('Orbit · Free', part);
    } else if (slot?.mode === 'anchorWalker' && slot.anchorWalker.triggerMode === 'gestureHold') {
      add('Gesture', part);
    } else beat('synth', lane, part);
  }
  for (const lane of DRUM_EUCLIDEAN_LANE_NUMBERS) beat('drum', lane, 'Kit ' + lane);
  return groups;
}

export function PartTimingSummary({ state }: { state: SliderState }) {
  const groups = partTimingExceptions(state);
  return <section className="part-timing-summary" aria-label="Part timing">
    <strong>{groups.size ? 'Independent timing' : 'All parts follow the master'}</strong>
    {groups.size > 0 && <dl>{Array.from(groups, ([clock, parts]) => <div key={clock}>
      <dt>{clock}</dt><dd>{parts.join(', ')}</dd>
    </div>)}</dl>}
  </section>;
}
