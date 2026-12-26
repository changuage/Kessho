import type { SliderMode } from './state';
import {
  getRuntimeSliderPosition,
  mergeRuntimeWalkPositions,
  removeRuntimeWalkPositions,
  replaceRuntimeWalkPositions,
} from './runtimeSliderState';

export function replaceRuntimeWalkPositionSnapshot(nextPositions: Record<string, number>): void {
  replaceRuntimeWalkPositions(nextPositions);
}

export function clearRuntimeWalkPositions(keys: Iterable<string>): void {
  removeRuntimeWalkPositions(keys);
}

export function seedRuntimeWalkPosition(key: string, position = 0.5): void {
  mergeRuntimeWalkPositions({ [key]: position });
}

export function resetRuntimeWalkPositionsForKeys(keys: Iterable<string>, positions: Record<string, number>): void {
  removeRuntimeWalkPositions(keys);
  mergeRuntimeWalkPositions(positions);
}

export function syncRuntimeWalkPositionsForModes(modes: Record<string, SliderMode>): void {
  // Morph updates can arrive every frame. Keep the engine's last position
  // until the control actually leaves walk/shape mode.
  const removed: string[] = [];
  const added: Record<string, number> = {};
  for (const [key, mode] of Object.entries(modes)) {
    const present = getRuntimeSliderPosition(key, 'walk') !== undefined;
    if (mode === 'walk' || mode === 'shape') {
      if (!present) added[key] = 0.5;
    } else if (present) {
      removed.push(key);
    }
  }
  if (removed.length) removeRuntimeWalkPositions(removed);
  if (Object.keys(added).length) mergeRuntimeWalkPositions(added);
}
