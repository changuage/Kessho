const CONTENT_FLOAT_PRECISION = 1_000_000;
const CONTENT_TEXT_ENCODER = new TextEncoder();
const HEX_BYTE_LOOKUP = Array.from(
  { length: 256 },
  (_, byte) => byte.toString(16).padStart(2, '0'),
);

function roundContentNumber(value: number): number {
  if (!Number.isFinite(value)) return value;
  const rounded = Math.round(value * CONTENT_FLOAT_PRECISION) / CONTENT_FLOAT_PRECISION;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function compareCanonicalKeys(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function canonicalizeContentJson(value: unknown): unknown {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'number') return roundContentNumber(value);
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map((item) => canonicalizeContentJson(item));
  if (isPlainObject(value)) {
    const normalized: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort(compareCanonicalKeys)) {
      const entryValue = value[key];
      if (entryValue === undefined) continue;
      normalized[key] = canonicalizeContentJson(entryValue);
    }
    return normalized;
  }
  return value;
}

export function canonicalizeContentRecord(
  record: Record<string, unknown>,
): Record<string, unknown> {
  return canonicalizeContentJson(record) as Record<string, unknown>;
}

export function stableStringifyContent(value: unknown): string {
  return JSON.stringify(canonicalizeContentJson(value));
}

export function contentUtf8ByteLength(value: string): number {
  return CONTENT_TEXT_ENCODER.encode(value).byteLength;
}

export async function hashCanonicalContentText(canonicalJson: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Web Crypto is unavailable; cannot hash preset payloads.');
  const digest = await subtle.digest('SHA-256', CONTENT_TEXT_ENCODER.encode(canonicalJson));
  const digestBytes = new Uint8Array(digest);
  let hex = '';
  for (let index = 0; index < digestBytes.length; index += 1) {
    const byte = digestBytes[index];
    if (byte !== undefined) hex += HEX_BYTE_LOOKUP[byte] ?? '';
  }
  return hex;
}

export async function hashCanonicalContent(value: unknown): Promise<string> {
  return hashCanonicalContentText(stableStringifyContent(value));
}

function stableStringify(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    return `[${value.map(item => stableStringify(item)).join(',')}]`;
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function presetValuesEqual(left: unknown, right: unknown, epsilon = 1e-6): boolean {
  if (left === right) return true;

  if (typeof left === 'number' && typeof right === 'number') {
    return Math.abs(left - right) <= epsilon;
  }

  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) return false;
    for (let i = 0; i < left.length; i++) {
      if (!presetValuesEqual(left[i], right[i], epsilon)) return false;
    }
    return true;
  }

  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    const keys = new Set([...leftKeys, ...rightKeys]);
    for (const key of keys) {
      if (!presetValuesEqual(left[key], right[key], epsilon)) return false;
    }
    return true;
  }

  return stableStringify(left) === stableStringify(right);
}

