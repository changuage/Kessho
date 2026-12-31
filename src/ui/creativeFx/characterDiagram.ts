import { holdCharacter, resolveCharacter, type CharacterState } from '../../audio/coreProductCreativeFx';
import { characterRangeSpecs } from '../../audio/creativeFxRangeTargets';

export type CharacterDiagramField = 'pre' | 'size' | 'early' | 'decay' | 'width';
export const characterTimeDivisions = [0.0625, 0.125, 0.25, 0.375, 0.5, 0.75, 1, 1.5, 2, 3, 4] as const;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const unit = (v: number) => clamp(v, 0, 1);
const timeScale = 1000 / 24;
const decayScale = 300;
const rangeIndex: Record<CharacterDiagramField, number> = { pre: 7, size: 1, early: 3, decay: 2, width: 10 };
export function characterDiagramTarget(field: CharacterDiagramField, v: number) {
  const spec = characterRangeSpecs[rangeIndex[field]]!;
  const raw = field === 'decay' ? .4 * decayScale ** unit(v) : field === 'early' ? (1 - unit(v)) * 100 : unit(v) * 100;
  return { spec, value: clamp(Math.round(raw / spec.step) * spec.step, spec.min, spec.max) };
}
/** An alternate editing surface must not silently erase the shared A/B width. */
export function shiftCharacterDiagramRange(field: CharacterDiagramField, v: number, range: { min: number; max: number }) {
  const { spec, value } = characterDiagramTarget(field, v);
  const width = range.max - range.min;
  if (!Number.isFinite(width) || width < 0 || width > spec.max - spec.min) return null;
  const min = clamp(Math.round((value - width / 2) / spec.step) * spec.step, spec.min, spec.max - width);
  return { min, max: min + width };
}
export function characterDiagramSize(state: CharacterState, bpm: number) {
  const t = resolveCharacter(state, bpm);
  return state.time === undefined ? { value: t.macro[0]! / 100, label: `${Math.round(t.macro[0]!)}%` }
    : { value: unit(Math.log(t.timeMs / 24) / Math.log(timeScale)), label: `${Math.round(t.timeMs)} ms${state.time < 0 ? ' · sync' : ''}` };
}
/** Edit the actual selected physical/time-sync/feedback mode, never convert it. */
export function editCharacterDiagram(state: CharacterState, field: CharacterDiagramField, v: number, bpm: number): CharacterState {
  if (!Number.isFinite(v)) return state;
  const { value } = characterDiagramTarget(field, v);
  if (field === 'size' && state.time !== undefined) {
    const ms = Math.round(24 * timeScale ** unit(v));
    if (state.time > 0) return { ...state, time: ms };
    // Several divisions can share the physical clamp; keep the current division
    // when it is already a closest match rather than silently changing the clock.
    const candidates = characterTimeDivisions.map(beat => ({ beat, distance: Math.abs(Math.log(resolveCharacter({ ...state, time: -beat }, bpm).timeMs / ms)) }));
    const best = Math.min(...candidates.map(x => x.distance));
    const present = candidates.find(x => x.beat === -state.time! && x.distance <= best + 1e-10);
    return { ...state, time: -(present ?? candidates.find(x => x.distance === best)!).beat };
  }
  if (field === 'decay' && state.feedback !== undefined) {
    const timeMs = resolveCharacter(state, bpm).timeMs;
    return { ...state, feedback: clamp(100 * 10 ** (-.003 * timeMs / value), 0, 100) };
  }
  return holdCharacter(state, field === 'early' ? 'distance' : field, value);
}
