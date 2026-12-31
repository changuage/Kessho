/** Versioned exact authored JSON, separate from the deployed rounded V2 hash. */
import { hashCanonicalContentText } from './contentCanonicalization';

export const PRESET_EXACT_ENCODING = 'kessho-preset-exact-json-v1';

/**
 * Canonical, lossless text for the JSON data model of a preset. Object key
 * ordering is deterministic; array/slot ordering and every finite JS number
 * are preserved. Store the resulting text as authoritative bytes (a JSONB
 * reserialization must never be treated as its byte representation).
 */
export function encodeExactPresetJson(value: unknown): string {
  const active = new Set<object>();
  function visit(item: unknown): string {
    if (item === null) return 'null';
    if (typeof item === 'string' || typeof item === 'boolean') return JSON.stringify(item);
    if (typeof item === 'number') {
      if (!Number.isFinite(item)) throw new TypeError('Preset exact encoding requires finite numbers');
      return Object.is(item, -0) ? '-0' : JSON.stringify(item);
    }
    if (typeof item !== 'object') throw new TypeError('Preset exact encoding requires JSON values');
    if (active.has(item)) throw new TypeError('Preset exact encoding cannot contain cycles');
    active.add(item);
    try {
      if (Array.isArray(item)) {
        const values: string[] = [];
        for (let i = 0; i < item.length; i++) {
          if (!Object.prototype.hasOwnProperty.call(item, i)) throw new TypeError('Preset exact encoding cannot contain sparse arrays');
          values.push(visit(item[i]));
        }
        return `[${values.join(',')}]`;
      }
      const proto = Object.getPrototypeOf(item);
      if (proto !== Object.prototype && proto !== null) throw new TypeError('Preset exact encoding requires plain records');
      const record = item as Record<string, unknown>;
      return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${visit(record[key])}`).join(',')}}`;
    } finally { active.delete(item); }
  }
  return visit(value);
}

export async function hashExactPresetJson(value: unknown): Promise<string> {
  return hashCanonicalContentText(`${PRESET_EXACT_ENCODING}\n${encodeExactPresetJson(value)}`);
}

/** Equality for local compression: absence, order and precise values matter. */
export function exactPresetValuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  try { return encodeExactPresetJson(left) === encodeExactPresetJson(right); }
  catch { return false; }
}
