import {
  CORE_PRODUCT_STEP_TOGGLE_FLAGS,
  CORE_PRODUCT_STEP_VALUE_FIELDS,
  type CoreProductEvent,
} from '../../coreProductEvents';
import type { SequencerKind } from '../../CoreProductHostSequencerAdapter';
import { KESSHO_PRODUCT_EVENT_IDS } from '../../generated/kesshoProductEvents';
import type { CoreProductSequencerCacheState } from './CoreProductSequencerCacheBridge';
import { applyCoreProductSequencerStepEventToCache } from './CoreProductSequencerStepEventBridge';

type ApplyDrumStepOverrideEventResult = {
  handled: boolean;
  committed: boolean;
  laneMask?: number;
};

const DRUM_STEP_OVERRIDE_FIELD_MASK = 0xff00;

export function applyCoreProductDrumSequencerStepOverrideEvent(options: {
  event: CoreProductEvent;
  sequencer: SequencerKind;
  laneIndex: number;
  cache: CoreProductSequencerCacheState;
  drumBaseMidi: (laneIndex: number) => number;
}): ApplyDrumStepOverrideEventResult {
  const { event, sequencer, laneIndex } = options;
  const flags = event.flags ?? 0;
  if (event.eventKind !== KESSHO_PRODUCT_EVENT_IDS.SetSequencerStep) return { handled: false, committed: false };
  if ((flags & CORE_PRODUCT_STEP_TOGGLE_FLAGS.stepOverrideState) === 0) return { handled: false, committed: false };
  if (sequencer !== 'drum') return { handled: true, committed: false };
  if ((flags & CORE_PRODUCT_STEP_TOGGLE_FLAGS.stepOverrideCommit) !== 0) {
    const laneMask = event.paramId ?? 0;
    if (!Number.isInteger(laneMask) || laneMask < 0 || laneMask > 0xffff) throw new RangeError('Invalid drum step commit lane mask');
    return { handled: true, committed: true, ...(laneMask ? { laneMask } : {}) };
  }

  const isOffset = isDrumPitchOffsetValueEvent(event);
  const cacheEvent = isOffset
    ? drumPitchOffsetEventToMidiEvent(event, options.drumBaseMidi(laneIndex))
    : stripOverrideStateFlags(event);
  applyCoreProductSequencerStepEventToCache({ event: cacheEvent, sequencer, laneIndex, cache: options.cache });
  if (isOffset) {
    const entry = options.cache.drum.values[laneIndex]?.find(value => value.step === event.paramId && value.field === CORE_PRODUCT_STEP_VALUE_FIELDS.midiNote);
    if (entry) entry.authoredDrumPitchOffset = boundedDrumPitchOffset(event.value);
  }
  return { handled: true, committed: false };
}

function isDrumPitchOffsetValueEvent(event: CoreProductEvent): boolean {
  const flags = event.flags ?? 0;
  return (flags & CORE_PRODUCT_STEP_TOGGLE_FLAGS.drumPitchOffsetValue) !== 0 &&
    (flags & DRUM_STEP_OVERRIDE_FIELD_MASK) === CORE_PRODUCT_STEP_VALUE_FIELDS.midiNote;
}

function boundedDrumPitchOffset(value: number | undefined): number {
  return Math.max(-24, Math.min(24, typeof value === 'number' && Number.isFinite(value) ? value : 0));
}

/** Retain authored offsets through cold/cache-only edits and materialize them
 * against the real selected lane base before snapshot replay or live emit. */
export function rebaseAuthoredDrumPitchOffsets(cache: CoreProductSequencerCacheState, baseMidi: (lane: number) => number): number {
  let changedMask = 0;
  cache.drum.values.forEach((lane, index) => {
    for (const entry of lane) {
      if (entry.field !== CORE_PRODUCT_STEP_VALUE_FIELDS.midiNote || entry.authoredDrumPitchOffset == null) continue;
      const value = baseMidi(index) + entry.authoredDrumPitchOffset;
      if (entry.value !== value) { entry.value = value; changedMask |= 1 << index; }
    }
  });
  return changedMask;
}

function drumPitchOffsetEventToMidiEvent(event: CoreProductEvent, baseMidi: number): CoreProductEvent {
  const offset = boundedDrumPitchOffset(event.value);
  return {
    ...stripOverrideStateFlags(event),
    value: baseMidi + offset,
  };
}

function stripOverrideStateFlags(event: CoreProductEvent): CoreProductEvent {
  return {
    ...event,
    flags: (event.flags ?? 0) &
      ~CORE_PRODUCT_STEP_TOGGLE_FLAGS.stepOverrideState &
      ~CORE_PRODUCT_STEP_TOGGLE_FLAGS.drumPitchOffsetValue,
  };
}
