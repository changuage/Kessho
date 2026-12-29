import { normalizeSynthSequenceVariationBank, type SynthSequenceVariationBank } from '../../ui/sequencer/synthSequenceVariations';

/** Renderer receipt and view must compare the same canonical authored bank.
 * Property insertion order is not a musical difference. Metadata failure must
 * never make the audio bank transaction fail. */
export function patternAttackBankSignature(bank: SynthSequenceVariationBank | null): string | null {
  try {
    const canonical = normalizeSynthSequenceVariationBank(bank);
    return canonical ? JSON.stringify(canonical, (_key, value: unknown) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0))
        : value) : null;
  } catch {
    return null;
  }
}
