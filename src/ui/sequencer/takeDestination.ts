import type { SequencerVariationId } from './SequencerVariationRail';

export const TAKE_DESTINATIONS = ['A', 'B', 'C', 'D'] as const;

export function nextTakeDestination(
  variations: Partial<Record<SequencerVariationId, unknown>> | undefined, selected: SequencerVariationId,
) {
  return TAKE_DESTINATIONS.find(id => !variations?.[id]) ?? selected;
}
