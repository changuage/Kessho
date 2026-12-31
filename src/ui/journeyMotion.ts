import type { JourneyState } from '../audio/journeyTypes';

type Clock = Pick<
  JourneyState,
  'phase' | 'phraseProgress' | 'morphProgress' | 'currentNodeId' | 'nextNodeId'
>;
const unit = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

// The clock already resolves the actual length of this visit, including range picks.
// A raised cosine has zero velocity both at the endpoints and at the peak.
export function journeyBreath(clock: Pick<Clock, 'phase' | 'phraseProgress'>): number {
  if (clock.phase !== 'playing' && clock.phase !== 'self-loop') return 0;
  return (1 - Math.cos(2 * Math.PI * unit(clock.phraseProgress))) / 2;
}

export function journeyPaperOpacity(clock: Clock, id: string): number {
  const current = clock.currentNodeId === id;
  switch (clock.phase) {
    case 'playing':
    case 'self-loop':
      return current ? 1 : 0;
    case 'morphing':
      if (clock.nextNodeId === id) return unit(clock.morphProgress);
      return current ? 1 - unit(clock.morphProgress) : 0;
    case 'ending':
      return current ? 1 - unit(clock.morphProgress) : 0;
    default:
      return 0;
  }
}
