import assert from 'node:assert/strict';
import test from 'node:test';
import { KESSHO_PRODUCT_EVENT_IDS } from './generated/kesshoProductEvents';
import {
  CORE_PRODUCT_HARMONY_LIVE_GESTURE_FLAGS,
  createCoreProductHarmonyLiveChordGestureEvents,
} from './coreProductEvents';

import { createFixedChord, createFollowChord } from './harmony/chord';

const flags = CORE_PRODUCT_HARMONY_LIVE_GESTURE_FLAGS;
const layer = { kind: 'harmony-live' as const, rootOffset: -2, latched: true, destination: null };

test('bounded Fixed gesture tags every record with the same revision and part mask', () => {
  const destination = createFixedChord(Array.from({ length: 10 }, (_, i) => ({ midi: 60 + i })));
  const events = createCoreProductHarmonyLiveChordGestureEvents({ ...layer, destination }, 9, 33);
  assert.equal(events.length, 9);
  assert.ok(events.every(e => e.paramId === 9 && e.targetId === 33 && e.eventKind === KESSHO_PRODUCT_EVENT_IDS.HarmonyLiveChordGesture));
  assert.equal(events[0]!.flags, flags.header | flags.latch | flags.fixed);
  assert.equal(events[0]!.value3, 8);
  assert.equal(events[8]!.value, 67);
  assert.throws(() => createCoreProductHarmonyLiveChordGestureEvents(layer, 9, 64));
});

test('Follow sends a compact intent, independent of the current sounding frame', () => {
  const destination = createFollowChord(4, 'minor');
  destination.extensions = ['7'];
  const events = createCoreProductHarmonyLiveChordGestureEvents({ ...layer, destination }, 12);
  assert.equal(events.length, 2);
  assert.equal(events[0]!.value, -2);
  assert.equal(events[1]!.flags, flags.intent);
  assert.equal(events[1]!.value, 4);
  assert.equal(events[1]!.value3, 2);
  assert.equal(createCoreProductHarmonyLiveChordGestureEvents(layer, 13).length, 1);
});

test('Return quantizes and Keep clears immediately', () => {
  assert.equal(createCoreProductHarmonyLiveChordGestureEvents(null, 2)[0]!.flags, flags.header | flags.clear);
  assert.equal(createCoreProductHarmonyLiveChordGestureEvents(null, 3, 63, true)[0]!.flags, flags.header | flags.clear | flags.immediate);
});
