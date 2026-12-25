type SequencerTriggerPatternModel = {
  trigger: {
    pattern: readonly boolean[];
  };
};

/**
 * Stable audio-sync key for the only SequencerState data consumed by Product
 * play-pattern resolution. Timing and visual model fields are intentionally
 * excluded so those edits cannot cause a destructive step-payload rebuild.
 */
export function sequencerTriggerPatternSyncKey(
  models: readonly SequencerTriggerPatternModel[],
): string {
  return JSON.stringify(models.map((model) => model.trigger.pattern));
}


// Consume only an exact native echo of the same lane. Other authored lanes
// still need to reach Product even when React batches them with a Dice receipt.
export function selectChangedSequencerLanes(
  current: readonly string[], previous: (string | null)[], nativeEcho: (string | null)[],
): number[] {
  const changed: number[] = [];
  for (let lane = 0; lane < current.length; lane += 1) {
    const signature = current[lane]!;
    if (nativeEcho[lane] === signature) {
      previous[lane] = signature;
      nativeEcho[lane] = null;
    } else if (previous[lane] !== signature) {
      previous[lane] = signature;
      nativeEcho[lane] = null;
      changed.push(lane);
    }
  }
  return changed;
}
