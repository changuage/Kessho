import { KESSHO_PRODUCT_EVENT_IDS as IDs } from '../../generated/kesshoProductEvents';
import type { CoreProductEvent } from '../../coreProductEvents';
import type { CoreProductTelemetrySnapshot } from '../../coreProductTelemetry';

// Only a native acknowledged deadline can complete playback. Wall time is
// presentation only; a cleared, old, or superseded timer cannot stop a new run.
export class CoreProductAutoStopDeadline {
  private requested = false;
  private minimumFrame = 0;
  private durationSeconds = 0;
  private previousTarget: number | undefined;
  private armedTarget: number | undefined;

  command(event: CoreProductEvent, last: CoreProductTelemetrySnapshot | null): void {
    if (event.eventKind === IDs.Start || event.eventKind === IDs.Stop) {
      this.requested = false;
      this.armedTarget = undefined;
    } else if (event.eventKind === IDs.SetAutoStop) {
      this.requested = (event.value ?? 0) > 0;
      this.durationSeconds = event.value ?? 0;
      this.previousTarget = last?.autoStopTargetSampleFrame;
      this.minimumFrame = (last?.absoluteSampleTime ?? 0) + Math.round(Math.max(0, this.durationSeconds) * (last?.sampleRate ?? 0));
      this.armedTarget = undefined;
    }
  }

  observe(t: CoreProductTelemetrySnapshot, running: boolean): boolean {
    if (!running || !this.requested) return false;
    const target = t.autoStopTargetSampleFrame;
    if (t.transportRunning && t.autoStopEnabled === true && typeof target === 'number' &&
      target > 0 && target >= this.minimumFrame - 1 && target !== this.previousTarget &&
      target - (t.absoluteSampleTime ?? 0) <= Math.round(this.durationSeconds * (t.sampleRate ?? 0)) + 1) {
      this.armedTarget = target;
    }
    // If a tab was hidden before its first polling acknowledgement, native
    // expiry retains the exact target at the stopped sample position. That
    // persisted native witness is sufficient without a prior visible poll.
    const expiryTarget = this.armedTarget ?? (
      typeof target === 'number' && target > 0 && target !== this.previousTarget &&
      target >= this.minimumFrame - 1 && target === t.absoluteSampleTime ? target : undefined
    );
    if (expiryTarget !== undefined && t.transportRunning === false && t.autoStopEnabled === false &&
      typeof t.absoluteSampleTime === 'number' && t.absoluteSampleTime >= expiryTarget) {
      this.requested = false;
      this.armedTarget = undefined;
      return true;
    }
    return false;
  }
}
