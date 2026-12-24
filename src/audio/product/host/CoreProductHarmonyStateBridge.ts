import type { CoreProductTelemetrySnapshot } from '../../coreProductTelemetry';
import { createCoreProductEngineState } from '../../CoreProductHostRuntimeGuards';
import { createCoreProductHostHarmonySnapshot, type CoreProductHostHarmonySnapshot } from '../../CoreProductHostHarmonyState';
import type { TransportDebugSnapshot } from '../../transport';
import type { ProductEngineState } from '../ProductEngineTypes';

type CoreProductEngineStateOptions = {
  isRunning: boolean;
  arrangementState: Record<string, unknown> | null;
  telemetry: CoreProductTelemetrySnapshot | null;
  transportDebug: TransportDebugSnapshot | null;
};

const EMPTY_HARMONY_SNAPSHOT: CoreProductHostHarmonySnapshot = {
  harmonyState: null,
  currentBucket: '',
  currentSeed: 0,
  signature: 'none',
};

// Visual messages replace the telemetry object even when the musical frame is
// unchanged. Compare the inputs consumed by createCoreProductHostHarmonySnapshot
// before constructing a scale, progression, voicing and formatted signature.
function sameNotes(a?: number[], b?: number[]): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function sameHarmonyTelemetry(a: CoreProductTelemetrySnapshot | null, b: CoreProductTelemetrySnapshot | null) {
  return a === b || (!!a && !!b &&
    a.harmonyRootMidi === b.harmonyRootMidi && a.harmonyScaleId === b.harmonyScaleId &&
    a.harmonyChordDegree === b.harmonyChordDegree && a.harmonyTension === b.harmonyTension &&
    a.barIndex === b.barIndex && a.phraseIndex === b.phraseIndex &&
    a.transportBarsPerPhrase === b.transportBarsPerPhrase &&
    a.harmonyNextSource === b.harmonyNextSource && a.harmonyNextStepIndex === b.harmonyNextStepIndex &&
    sameNotes(a.harmonyNotePoolMidi, b.harmonyNotePoolMidi) &&
    sameNotes(a.harmonyNextNotePoolMidi, b.harmonyNextNotePoolMidi));
}

export class CoreProductHarmonyStateBridge {
  private uiHarmonySnapshot: CoreProductHostHarmonySnapshot = EMPTY_HARMONY_SNAPSHOT;
  private lastState?: Record<string, unknown> | null;
  private lastTelemetry: CoreProductTelemetrySnapshot | null = null;
  private seedHour = -1;

  refresh(arrangementState: Record<string, unknown> | null, telemetry: CoreProductTelemetrySnapshot | null): boolean {
    // Both supported UTC seed windows change on an hour boundary.
    const hour = Math.floor(Date.now() / 3600000);
    if (this.lastState === arrangementState && this.seedHour === hour &&
        sameHarmonyTelemetry(this.lastTelemetry, telemetry)) return false;
    const next = createCoreProductHostHarmonySnapshot(arrangementState, telemetry);
    this.lastState = arrangementState;
    this.lastTelemetry = telemetry;
    this.seedHour = hour;
    if (next.signature === this.uiHarmonySnapshot.signature) return false;
    this.uiHarmonySnapshot = next;
    return true;
  }

  createEngineState(options: CoreProductEngineStateOptions): ProductEngineState {
    this.refresh(options.arrangementState, options.telemetry);
    const base = createCoreProductEngineState(options.isRunning);
    return {
      ...base,
      harmonyState: this.uiHarmonySnapshot.harmonyState,
      currentSeed: this.uiHarmonySnapshot.currentSeed,
      currentBucket: this.uiHarmonySnapshot.currentBucket,
      cofCurrentStep: this.uiHarmonySnapshot.harmonyState?.cof.currentStep ?? base.cofCurrentStep,
      harmonyPosition: {
        absoluteBarIndex: typeof options.telemetry?.barIndex === 'number' ? Math.max(0, Math.round(options.telemetry.barIndex)) : null,
        phraseIndex: typeof options.telemetry?.phraseIndex === 'number' ? Math.max(0, Math.round(options.telemetry.phraseIndex)) : null,
      },
      transportDebug: options.transportDebug,
    };
  }
}
