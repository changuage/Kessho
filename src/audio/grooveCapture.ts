import type { GeneratedSequencerCaptureEvent } from './coreProductGeneratedSequencerCaptureTypes';
import { type DrumPrint, type KitHit, stepsInBar } from './groove';

// The drain is shared with generated notes. Publish a take only on
// receipt of its end marker, even if a worklet drain splits the batch.
type Receipt = { lane: number; request: number; action: number; take?: DrumPrint };
const listeners = new Set<(receipt: Receipt) => void>();
const partial = new Map<number, { request: number; cells: KitHit[][] }>();

export function grooveCapturePending() { return listeners.size !== 0; }

export function subscribeGrooveCapture(callback: (receipt: Receipt) => void) {
  listeners.add(callback);
  return () => { listeners.delete(callback); };
}

export function receiveGrooveCapture(events: readonly GeneratedSequencerCaptureEvent[]) {
  for (const event of events) {
    if (event.sourceMode !== 'groove') continue;
    const lane = event.sourceLaneIndex;
    const code = event.attackId ?? 0;
    const request = Math.floor(code / 0x1000000);
    const action = code >>> 20 & 15;
    const rate = code >>> 15 & 31;
    const bars = code >>> 12 & 7;
    // A rejected request may have no live program and therefore no rate.
    if (action === 4) {
      partial.delete(lane);
      for (const receive of listeners) receive({ lane, request, action });
      continue;
    }
    if (rate !== 8 && rate !== 12 && rate !== 16) continue;
    let batch = partial.get(lane);
    if (!batch || batch.request !== request) {
      batch = { request, cells: Array.from({ length: bars * stepsInBar(rate) }, () => []) };
      partial.set(lane, batch);
    }
    if (event.sourceLayerIndex == null || event.sourceLayerIndex < 0) {
      partial.delete(lane);
      for (const receive of listeners) receive({ lane, request, action, take: { rate, cells: batch.cells } });
      continue;
    }
    const cell = batch.cells[event.targetStepIndex ?? -1];
    if (!cell || !event.sourceNoteIndex) continue;
    cell.push({ role: event.sourceLayerIndex, voices: event.sourceNoteIndex, velocity: event.velocity, nudge: event.nudge,
      ratchet: code >>> 8 & 15, color: ((code & 255) - 127) / 127, probability: 1, fillProbability: 1, every: 0 });
  }
}
