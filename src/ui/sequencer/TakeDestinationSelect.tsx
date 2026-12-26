import type { SequencerVariationId } from './SequencerVariationRail';
import { TAKE_DESTINATIONS } from './takeDestination';

export function TakeDestinationSelect({ variations, target, disabled, onChange }: {
  variations?: Partial<Record<SequencerVariationId, unknown>>;
  target: SequencerVariationId; disabled?: boolean; onChange: (id: SequencerVariationId) => void;
}) {
  return <select aria-label="Destination variation" disabled={disabled} value={target}
    onChange={event => onChange(event.target.value as SequencerVariationId)}>
    {TAKE_DESTINATIONS.map(id => <option key={id} value={id}>{id} · {variations?.[id] ? 'used' : 'empty'}</option>)}
  </select>;
}
