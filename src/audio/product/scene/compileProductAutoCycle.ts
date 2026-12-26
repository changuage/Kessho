import type { CoreProductEvent } from '../../coreProductEvents';
import { KESSHO_PRODUCT_EVENT_IDS } from '../../generated/kesshoProductEvents';

export type ProductAutoCycleConfig = {
  enabled: boolean;
  initialPosition: number;
  playPhrases: number;
  transitionPhrases: number;
  revision: number;
  preservePhase?: boolean;
};

function finiteClamped(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

// Scene and Auto-Cycle share a float32 revision. The audio event validator
// accepts only exact unsigned 24-bit values. Zero means no installed program.
export function productSceneRevisionOnWire(revision: number): number {
  if (!Number.isFinite(revision) || revision <= 0) return 0;
  return (Math.round(revision) & 0x00ffffff) || 1;
}

export function createCoreProductAutoCycleEvent(config: ProductAutoCycleConfig): CoreProductEvent {
  const revision = productSceneRevisionOnWire(config.revision);
  return {
    eventKind: KESSHO_PRODUCT_EVENT_IDS.ConfigureGlobalAutoCycle,
    value: finiteClamped(config.initialPosition, 0, 1, 0),
    value2: finiteClamped(config.playPhrases, 0, 1024, 1),
    value3: finiteClamped(config.transitionPhrases, 0, 1024, 1),
    value4: revision,
    flags: (config.enabled ? 1 : 0) | (config.preservePhase ? 2 : 0),
  };
}

export function autoCyclePhaseLabel(phase: number, position: number): string {
  switch (phase) {
    case 1: return 'Hold';
    case 2: return position <= 0.5 ? 'Morph → A' : 'Morph → B';
    case 3: return 'Playing A';
    case 4: return 'Morph A→B';
    case 5: return 'Playing B';
    case 6: return 'Morph B→A';
    default: return 'Off';
  }
}
