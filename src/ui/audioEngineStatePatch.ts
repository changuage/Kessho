import type { SliderState } from './state';

export function collectChangedStatePatch(
  prev: SliderState,
  next: SliderState,
  includeHarmonyContext = false,
): Partial<SliderState> {
  const patch: Partial<SliderState> = {};
  for (const key of Object.keys(next) as Array<keyof SliderState>) {
    if (!Object.is(prev[key], next[key])) {
      (patch as Record<string, unknown>)[key as string] = next[key];
    }
  }
  // A Journey boundary is authored as one context. A matching UI value may
  // still be absent from the control reducer's last acknowledged state.
  if (includeHarmonyContext) {
    patch.rootNote = next.rootNote;
    patch.scaleMode = next.scaleMode;
    patch.manualScale = next.manualScale;
    patch.harmonyProgression = next.harmonyProgression;
  }
  return patch;
}
