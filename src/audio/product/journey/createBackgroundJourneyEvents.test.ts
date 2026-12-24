import assert from 'node:assert/strict';
import test from 'node:test';

import { KESSHO_PRODUCT_EVENT_IDS } from '../../generated/kesshoProductEvents';
import { createCoreProductSnapshot } from '../../coreProductSnapshot';
import { compileProductSceneProgram } from '../scene/compileProductSceneProgram';
import type { BackgroundJourneyPlan } from './compileBackgroundJourneyPlan';
import { createCoreProductJourneyScheduleEnabledEvent, createCoreProductJourneyScheduleEvents } from './createBackgroundJourneyEvents';

test('encodes uint64 Journey frame deadlines losslessly into four chunks', () => {
  const holdFrames = 0xfedcba9876543210n;
  const morphFrames = 0x0123456789abcdefn;
  const plan: BackgroundJourneyPlan = {
    entries: [{ fromNodeIndex: 1, toNodeIndex: 2, transitionProgramIndex: 0xffff, holdFrames, morphFrames, flags: 3 }],
    transitionPrograms: [], loopStartIndex: 0, totalFrames: holdFrames + morphFrames,
    rngStateAfterPlan: 0xf1234567, referencedNodeMask: 3, revision: 0xe1234567,
  };
  const events = createCoreProductJourneyScheduleEvents(plan);
  assert.deepEqual(events[1], {
    eventKind: KESSHO_PRODUCT_EVENT_IDS.SetJourneyScheduleEntryHold,
    targetId: 0x0201, index: 0, paramId: 0xffff,
    value: 0x3210, value2: 0x7654, value3: 0xba98, value4: 0xfedc, flags: 3,
  });
  assert.deepEqual(events[2], {
    eventKind: KESSHO_PRODUCT_EVENT_IDS.SetJourneyScheduleEntryMorph,
    index: 0, value: 0xcdef, value2: 0x89ab, value3: 0x4567, value4: 0x0123,
  });
  assert.equal(events[events.length - 1]?.eventKind, KESSHO_PRODUCT_EVENT_IDS.CommitJourneySchedule);
  assert.deepEqual(createCoreProductJourneyScheduleEnabledEvent(true), {
    eventKind: KESSHO_PRODUCT_EVENT_IDS.SetJourneyScheduleEnabled, value: 1,
  });
});

test('Journey encodes the destination key and drift policy independently of timing', () => {
  const events = createCoreProductJourneyScheduleEvents({
    entries: [{
      fromNodeIndex: 0, toNodeIndex: 1, transitionProgramIndex: 0xffff, flags: 0,
      holdFrames: 100n, morphFrames: 500n,
      arrival: { cofHomeRoot: 9, cofEnabled: true, cofDriftDirection: 1, cofDriftRate: 4, cofDriftRange: 3 },
    }],
    transitionPrograms: [], loopStartIndex: null, totalFrames: 600n,
    rngStateAfterPlan: 42, referencedNodeMask: 3, revision: 1,
  });
  const morph = events.find(event => event.eventKind === KESSHO_PRODUCT_EVENT_IDS.SetJourneyScheduleEntryMorph);
  assert.equal(morph?.value, 500);
  assert.equal(morph?.targetId, 10);
  assert.equal(morph?.paramId, 1 | (1 << 1) | (4 << 3) | (3 << 7));
});

test('return journeys upload each node progression only once and reverse the references', () => {
  const a = createCoreProductSnapshot({});
  const b = structuredClone(a);
  b.harmony.canonicalProgressionEnabled = true;
  b.harmony.canonicalProgressionEventCount = 1;
  b.harmony.canonicalProgressionCurrentEvent = 0;
  const events = createCoreProductJourneyScheduleEvents({
    entries: [0, 1].map(i => ({ fromNodeIndex: i, toNodeIndex: 1 - i, transitionProgramIndex: i,
      holdFrames: 100n, morphFrames: 500n, flags: 0 })),
    transitionPrograms: [compileProductSceneProgram(a, b), compileProductSceneProgram(b, a)],
    loopStartIndex: 0, totalFrames: 1200n, rngStateAfterPlan: 42, referencedNodeMask: 3, revision: 1,
  });
  assert.deepEqual(events.filter(e => e.eventKind === KESSHO_PRODUCT_EVENT_IDS.SetSceneProgression && e.index === 0)
    .map(e => e.targetId), [3, 4]);
  assert.deepEqual(events.filter(e => e.eventKind === KESSHO_PRODUCT_EVENT_IDS.BeginJourneyTransitionProgram)
    .map(e => e.paramId), [0x0201, 0x0102]);
});
