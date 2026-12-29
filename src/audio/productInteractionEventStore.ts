import { PRODUCT_INTERACTION_EVENT, type ProductInteractionEvent } from './productInteractionVocabulary';

type ProductInteractionEventListener = (events: readonly ProductInteractionEvent[]) => void;
const listeners = new Set<ProductInteractionEventListener>();
const patternListeners = new Set<ProductInteractionEventListener>();
const patternDemandListeners = new Set<() => void>();

export function publishProductInteractionEvents(events: readonly ProductInteractionEvent[] | undefined): void {
  if (!events || events.length === 0) return;
  if (!events.some(event => event.type === PRODUCT_INTERACTION_EVENT.patternAttack)) {
    for (const listener of listeners) listener(events);
    return;
  }
  if (patternListeners.size) {
    const pattern = events.filter(event => event.type === PRODUCT_INTERACTION_EVENT.patternAttack);
    if (pattern.length) for (const listener of patternListeners) listener(pattern);
  }
  if (listeners.size) {
    // Preserve the original interaction event contract for other consumers.
    const ordinary = events.filter(event => event.type !== PRODUCT_INTERACTION_EVENT.patternAttack);
    if (ordinary.length) for (const listener of listeners) listener(ordinary);
  }
}

export function subscribeProductInteractionEvents(listener: ProductInteractionEventListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function hasPatternAttackDemand(): boolean { return patternListeners.size > 0; }

export function subscribePatternAttackEvents(listener: ProductInteractionEventListener): () => void {
  const before = hasPatternAttackDemand();
  patternListeners.add(listener);
  if (!before) for (const demand of patternDemandListeners) demand();
  return () => {
    if (patternListeners.delete(listener) && !hasPatternAttackDemand()) {
      for (const demand of patternDemandListeners) demand();
    }
  };
}

export function subscribePatternAttackDemand(listener: () => void): () => void {
  patternDemandListeners.add(listener);
  return () => patternDemandListeners.delete(listener);
}

// Exact audio-boundary acknowledgments, scoped by stable part identity.
// A newly edited bank is not a match until the actual renderer accepts it.
const patternBankReceipts = new Map<number, { revision: number; signature: string }>();
export function recordPatternAttackBankReceipt(partId: number | undefined, revision: number, signature: string | null): void {
  if (!partId || !Number.isSafeInteger(revision) || revision <= 0) return;
  patternBankReceipts.delete(partId);
  if (signature == null) return;
  // Bounded even when a session repeatedly replaces all six parts.
  if (patternBankReceipts.size >= 24) patternBankReceipts.delete(patternBankReceipts.keys().next().value!);
  patternBankReceipts.set(partId, { revision, signature });
}
export function matchesPatternAttackBank(partId: number, revision: number, signature: string): boolean {
  const receipt = patternBankReceipts.get(partId);
  return !!receipt && receipt.revision === revision && receipt.signature === signature;
}
export function clearPatternAttackBankReceipts(): void { patternBankReceipts.clear(); }
