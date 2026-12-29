import { useEffect, useMemo, useState } from 'react';
import { PRODUCT_INTERACTION_EVENT, PRODUCT_INTERACTION_ORIGIN, PRODUCT_INTERACTION_PARENT, PRODUCT_INTERACTION_TAP, type ProductInteractionEvent } from '../../audio/productInteractionVocabulary';
import { matchesPatternAttackBank, subscribePatternAttackEvents } from '../../audio/productInteractionEventStore';
import type { SynthSequenceVariationBank } from './synthSequenceVariations';
import { patternAttackBankSignature } from '../../audio/product/patternAttackBankSignature';

export type PatternAttackScope = { lane: number; partId: number; variation: number; bank: SynthSequenceVariationBank };
export type PatternAttack = { lane: number; partId: number; variation: number; step: number; cell: number; revision: number; sampleFrame: number };
export const PATTERN_PULSE_MS = 220;

export function decodePatternAttack(event: ProductInteractionEvent): PatternAttack | null {
  if (event.type !== PRODUCT_INTERACTION_EVENT.patternAttack ||
      event.origin !== PRODUCT_INTERACTION_ORIGIN.sequencer ||
      event.parent !== PRODUCT_INTERACTION_PARENT.synths ||
      event.tap !== PRODUCT_INTERACTION_TAP.postSource ||
      !Number.isInteger(event.child) || event.child <= 0 || event.child > 0xffffffff ||
      !Number.isSafeInteger(event.sampleFrame) || event.sampleFrame < 0 ||
      !Number.isInteger(event.flags) || event.flags < 0 || event.flags > 0x1ffffff ||
      !Number.isInteger(event.value) || event.value < 0 || event.value > 0xffffff ||
      !Number.isInteger(event.strength) || event.strength < 0 || event.strength > 0xffffff) return null;
  const lane = (event.flags & 255) - 1;
  const revision = event.value + event.strength * 0x1000000 + (event.flags >>> 20) * 0x1000000000000;
  if (lane < 0 || lane >= 6 || !Number.isSafeInteger(revision) || revision <= 0) return null;
  return { lane, partId: event.child, variation: (event.flags >>> 18) & 3,
    step: (event.flags >>> 8) & 31, cell: (event.flags >>> 13) & 31, revision, sampleFrame: event.sampleFrame };
}

export function acceptsPatternAttack(attack: PatternAttack, scope: PatternAttackScope, signature: string): boolean {
  return attack.lane === scope.lane && attack.partId === scope.partId && attack.variation === scope.variation &&
    matchesPatternAttackBank(attack.partId, attack.revision, signature);
}

type LivePulse = PatternAttack & { expiresAt: number };
const EMPTY: readonly LivePulse[] = [];

/** Actual allocated attacks only. Local timer determines how long to show a
 * received event, never when a note is played. Chord voices share a pulse;
 * a later ratchet is a new allocation and can renew it. */
export function usePatternAttackPulses(scope?: PatternAttackScope): readonly LivePulse[] {
  const lane = scope?.lane;
  const partId = scope?.partId;
  const variation = scope?.variation;
  const bank = scope?.bank;
  const signature = useMemo(() => patternAttackBankSignature(bank ?? null) ?? '', [bank]);
  const [shown, setShown] = useState<{ lane: number; partId: number; variation: number; signature: string; pulses: readonly LivePulse[] } | null>(null);
  useEffect(() => {
    setShown(null);
    if (lane == null || partId == null || variation == null || !bank || !signature) return;
    let pulses: LivePulse[] = [];
    let timer: ReturnType<typeof setTimeout> | null = null;
    const publish = () => {
      setShown({ lane, partId, variation, signature, pulses });
      if (timer !== null) clearTimeout(timer);
      timer = pulses.length ? setTimeout(() => {
        pulses = pulses.filter(pulse => pulse.expiresAt > performance.now());
        publish();
      }, Math.max(1, Math.min(...pulses.map(pulse => pulse.expiresAt)) - performance.now())) : null;
    };
    const clear = () => { if (timer !== null) clearTimeout(timer); timer = null; pulses = []; setShown(null); };
    const unsubscribe = subscribePatternAttackEvents(events => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const now = performance.now();
      let next = pulses.filter(pulse => pulse.expiresAt > now);
      let changed = next.length !== pulses.length;
      for (const event of events) {
        const attack = decodePatternAttack(event);
        if (!attack || !acceptsPatternAttack(attack, { lane, partId, variation, bank }, signature)) continue;
        // A chord can allocate multiple voices at exactly the same sample.
        if (next.some(pulse => pulse.sampleFrame === attack.sampleFrame && pulse.revision === attack.revision &&
            pulse.step === attack.step && pulse.cell === attack.cell)) continue;
        next = next.filter(pulse => pulse.step !== attack.step || pulse.cell !== attack.cell);
        next.push({ ...attack, expiresAt: now + PATTERN_PULSE_MS });
        changed = true;
      }
      if (changed) { pulses = next; publish(); }
    });
    const onVisibility = () => { if (document.visibilityState !== 'visible') clear(); };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
    return () => {
      unsubscribe();
      if (timer !== null) clearTimeout(timer);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [lane, partId, variation, signature]);
  // New scopes must not briefly display the prior part before effect cleanup.
  return shown && shown.lane === lane && shown.partId === partId && shown.variation === variation &&
    shown.signature === signature ? shown.pulses : EMPTY;
}
