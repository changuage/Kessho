import {
  CORE_PRODUCT_HOME_CAPTURE_FLAGS,
  CORE_PRODUCT_STEP_TOGGLE_FLAGS,
  CORE_PRODUCT_SUBLANE_DIRECTIONS,
  type CoreProductEvent,
} from '../../coreProductEvents';
import type { SequencerKind } from '../../CoreProductHostSequencerAdapter';
import { KESSHO_PRODUCT_EVENT_IDS } from '../../generated/kesshoProductEvents';
import type { LaneDirection } from '../../sequencerLaneDirection';

export function applyCoreProductSequencerHomeCaptureEvent(options: {
  event: CoreProductEvent;
  sequencer: SequencerKind;
  laneIndex: number;
  capture: (
    sequencer: SequencerKind,
    laneIndex: number,
    force: boolean,
    requireContent: boolean,
    pitchState?: { steps?: number; direction?: LaneDirection; scaleQuantize?: boolean } | null,
  ) => void;
}): boolean {
  const { event, sequencer, laneIndex } = options;
  const flags = event.flags ?? 0;
  if (event.eventKind !== KESSHO_PRODUCT_EVENT_IDS.SetSequencerStep) return false;
  if ((flags & CORE_PRODUCT_STEP_TOGGLE_FLAGS.homeCaptureState) === 0) return false;
  const valueFlags = typeof event.value === 'number' && Number.isFinite(event.value) ? Math.trunc(event.value) : 0;
  options.capture(
    sequencer,
    laneIndex,
    (valueFlags & CORE_PRODUCT_HOME_CAPTURE_FLAGS.force) !== 0,
    (valueFlags & CORE_PRODUCT_HOME_CAPTURE_FLAGS.requireContent) !== 0,
    decodePitchState(event, valueFlags),
  );
  return true;
}

function decodePitchState(
  event: CoreProductEvent,
  valueFlags: number,
): { steps?: number; direction?: LaneDirection; scaleQuantize?: boolean } | null {
  if ((valueFlags & CORE_PRODUCT_HOME_CAPTURE_FLAGS.hasPitchState) === 0) return null;
  const state: { steps?: number; direction?: LaneDirection; scaleQuantize?: boolean } = {};
  if (typeof event.value2 === 'number' && Number.isFinite(event.value2) && event.value2 > 0) {
    state.steps = Math.max(1, Math.min(64, Math.round(event.value2)));
  }
  const direction = decodeDirection(event.value3);
  if (direction) state.direction = direction;
  if ((valueFlags & CORE_PRODUCT_HOME_CAPTURE_FLAGS.pitchScaleQuantizeSet) !== 0) {
    state.scaleQuantize = false;
  }
  return state;
}

function decodeDirection(value: unknown): LaneDirection | null {
  if (value === CORE_PRODUCT_SUBLANE_DIRECTIONS.forward) return 'forward';
  if (value === CORE_PRODUCT_SUBLANE_DIRECTIONS.reverse) return 'reverse';
  if (value === CORE_PRODUCT_SUBLANE_DIRECTIONS.pingpong) return 'pingpong';
  return null;
}

/** Own the outstanding capture token for each lane until the native receipt or a failure. */
export class CoreProductSequencerHomeCaptureReceipts {
  private readonly pending: Record<SequencerKind, Uint32Array> = { synth: new Uint32Array(16), drum: new Uint32Array(16) };

  constructor(private readonly publish: (name: string, laneIndex: number, payload: Record<string, unknown>) => void) {}

  begin(event: CoreProductEvent, sequencer: SequencerKind, laneIndex: number, awaitReceipt: boolean,
    completeManualDice: () => void, post: (event: CoreProductEvent) => void): void {
    const token = event.paramId ?? 0;
    if (token === 0 || !Number.isInteger(laneIndex) || laneIndex < 0 || laneIndex >= this.pending[sequencer].length) return;
    completeManualDice();
    if (!awaitReceipt) { this.notify(sequencer, laneIndex, token); return; }
    this.pending[sequencer][laneIndex] = token;
    try {
      // The marker follows the authored writes but never mutates the render-thread steps.
      post({ ...event, paramId: token, value: 0, value2: 0, value3: 0, value4: 0 });
    } catch (error) {
      this.fail(sequencer, laneIndex);
      throw error;
    }
  }

  accept(sequencer: SequencerKind, laneIndex: number, received: number): boolean {
    const token = this.pending[sequencer][laneIndex] ?? 0;
    if (token === 0) return true;
    if (received !== token) return false;
    this.pending[sequencer][laneIndex] = 0;
    this.notify(sequencer, laneIndex, token);
    return true;
  }

  fail(onlySequencer?: SequencerKind, onlyLane?: number): void {
    for (const sequencer of onlySequencer ? [onlySequencer] : ['synth', 'drum'] as const) {
      const pending = this.pending[sequencer];
      for (let laneIndex = 0; laneIndex < pending.length; laneIndex += 1) {
        if (onlyLane !== undefined && laneIndex !== onlyLane) continue;
        const token = pending[laneIndex]!;
        if (!token) continue;
        pending[laneIndex] = 0;
        this.notify(sequencer, laneIndex, token, true);
      }
    }
  }

  private notify(sequencer: SequencerKind, laneIndex: number, token: number, failed = false): void {
    this.publish(sequencer === 'synth' ? 'synthEvolveOverrides' : 'drumEvolveOverrides', laneIndex,
      { homeCaptureToken: token, ...(failed ? { homeCaptureFailed: true } : {}) });
  }
}
