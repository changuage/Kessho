import {
  PRODUCT_INTERACTION_EVENT as eventType,
  PRODUCT_INTERACTION_ORIGIN as origin,
  type ProductInteractionEvent,
} from '../../audio/productInteractionVocabulary';

export const RECENT_NOTE_LIMIT = 8;
export type RecentNotes = Readonly<Record<number, readonly number[]>>;

/** Only successful voice starts arrive here. The low byte is the one-based synth part. */
export function appendRecentNotes(
  previous: RecentNotes, events: readonly ProductInteractionEvent[], visibleMask: number,
): RecentNotes {
  let next: Record<number, readonly number[]> | undefined;
  for (const event of events) {
    if (event.origin !== origin.sequencer && event.origin !== origin.arrangement) continue;
    if (event.type !== eventType.voiceTriggered && event.type !== eventType.sampleTriggered) continue;
    const lane = (event.flags & 0xff) - 1;
    if (lane < 0 || lane >= 32 || !(visibleMask & (1 << lane)) || !Number.isFinite(event.value)) continue;
    next ??= { ...previous };
    next[lane] = [...(next[lane] ?? []).slice(1 - RECENT_NOTE_LIMIT), Math.round(event.value)];
  }
  return next ?? previous;
}
