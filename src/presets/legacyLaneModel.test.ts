import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalizeStoredPresetEntry } from './storedPresetCompatibility';
import { migrateStoredLaneModel } from './legacyLaneModel';
import { createRestNotesCell, normalizeSynthSequenceVariationBank } from '../ui/sequencer/synthSequenceVariations';
import { encodeSynthSequenceVariationBank } from '../audio/product/synthSequenceVariationEncoder';

type Rec = Record<string, any>;

function version(extra: Rec = {}): Rec {
  return {
    data: { synthEuclid1Preset: 'custom', synthEuclid1Steps: 8, synthEuclid1Hits: 3, synthEuclid1Rotation: 0 },
    synthSubLaneStates: [{ pitch: { enabled: true, steps: 5, direction: 'reverse' } }],
    ...extra,
  };
}

function migrated(extra: Rec): Rec {
  const v = version(extra);
  migrateStoredLaneModel(v, v.data);
  return v;
}

test('pitch binding becomes Advance: polyrhythmic and linked follow Hits, sequence follows Steps', () => {
  const polyrhythmic = migrated({ synthPitchBindingModes: ['polyrhythmic'] });
  assert.equal(polyrhythmic.synthSubLaneStates[0].pitch.followTriggerHits, true);
  assert.equal(polyrhythmic.synthSubLaneStates[0].pitch.steps, 5);
  const sequence = migrated({ synthPitchBindingModes: ['sequence'] });
  assert.equal(sequence.synthSubLaneStates[0].pitch.followTriggerHits, false);
  assert.equal(sequence.synthSubLaneStates[0].pitch.direction, 'reverse');
  const linked = migrated({ synthPitchBindingModes: ['linked'] });
  assert.equal(linked.synthSubLaneStates[0].pitch.followTriggerHits, true);
  assert.equal(linked.synthSubLaneStates[0].pitch.steps, 3, 'linked pitch length is the trigger lane hit count');
  for (const result of [polyrhythmic, sequence, linked]) {
    assert.equal('synthPitchBindingModes' in result, false, 'the old field is never carried forward');
  }
});

test('Probability, Ratchet and trig-condition lanes default to trigger-step indexing and are enabled by overrides', () => {
  const result = migrated({
    synthStepOverrides: {
      triggerToggles: [[]],
      probability: [[1, 0.5, 1, 1, 1, 1, 1, 1]],
    },
  });
  const lane = result.synthSubLaneStates[0];
  assert.deepEqual(lane.probability, { enabled: true, steps: 8, direction: 'forward', followTriggerHits: false });
  assert.deepEqual(lane.ratchet, { enabled: false, steps: 8, direction: 'forward', followTriggerHits: false });
  assert.deepEqual(lane.trigCondition, { enabled: false, steps: 8, direction: 'forward', followTriggerHits: false });
  assert.equal(lane.pitch.followTriggerHits, true, 'a pitch state without a binding keeps the old default of Hits');
});

test('migration is idempotent and keeps authored Advance and lane states', () => {
  const once = migrated({ synthPitchBindingModes: ['sequence'] });
  const twice = structuredClone(once);
  migrateStoredLaneModel(twice, twice.data);
  assert.deepEqual(twice, once);
  once.synthSubLaneStates[0].probability = { enabled: true, steps: 3, direction: 'pingpong', followTriggerHits: true };
  const kept = structuredClone(once);
  migrateStoredLaneModel(kept, kept.data);
  assert.deepEqual(kept.synthSubLaneStates[0].probability, once.synthSubLaneStates[0].probability);
});

test('the stored-preset decode boundary runs the migration', () => {
  const entry = canonicalizeStoredPresetEntry({
    type: 'state',
    versions: [version({ synthPitchBindingModes: ['sequence'] })],
  }) as Rec;
  const state = entry.versions[0];
  assert.equal(state.synthSubLaneStates[0].pitch.followTriggerHits, false);
  assert.equal('synthPitchBindingModes' in state, false);
});

function variationBank(laneState: Rec, overrides: Rec = {}): Rec {
  const cells = Array.from({ length: 32 }, () => createRestNotesCell());
  return {
    schemaVersion: 2,
    phraseBeats: 2,
    clockDiv: '1/8',
    chainEnabled: false,
    playVariation: 0,
    chainOrder: ['A'],
    variations: {
      A: {
        id: 'A',
        steps: 4,
        spanBeats: 2,
        lane: {
          overrides: { triggerToggles: [[0, 1, 2].map((step) => ({ step, value: true }))], ...overrides },
          state: { clockDiv: '1/8', swing: 0, ...laneState },
        },
        notesLane: { length: 4, direction: 'forward', advance: 'steps', articulation: 'chord' },
        cells,
      },
    },
  };
}

test('variations migrate pitch binding, Probability/Ratchet/trig lanes and absent Advance on load', () => {
  const bank = normalizeSynthSequenceVariationBank(variationBank({
    pitchBindingMode: 'linked',
    subLaneStates: {
      pitch: { enabled: true, steps: 5, direction: 'forward' },
      expression: { enabled: true, steps: 2, direction: 'forward' },
    },
  }, { ratchet: [[1, 2, 1, 1]] }))!;
  const state = bank.variations.A!.lane.state;
  assert.equal('pitchBindingMode' in state, false);
  assert.deepEqual(state.subLaneStates?.pitch, { enabled: true, steps: 3, direction: 'forward', followTriggerHits: true });
  assert.equal(state.subLaneStates?.expression?.followTriggerHits, false, 'a variation lane state that predates Advance followed trigger steps');
  assert.deepEqual(state.subLaneStates?.ratchet, { enabled: true, steps: 4, direction: 'forward', followTriggerHits: false });
  assert.deepEqual(state.subLaneStates?.probability, { enabled: false, steps: 4, direction: 'forward', followTriggerHits: false });

  const sequence = normalizeSynthSequenceVariationBank(variationBank({ pitchBindingMode: 'sequence', subLaneStates: { pitch: { enabled: true, steps: 4, direction: 'forward' } } }))!;
  assert.equal(sequence.variations.A!.lane.state.subLaneStates?.pitch?.followTriggerHits, false);
  const polyrhythmic = normalizeSynthSequenceVariationBank(variationBank({ pitchBindingMode: 'polyrhythmic', subLaneStates: { pitch: { enabled: true, steps: 4, direction: 'forward' } } }))!;
  assert.equal(polyrhythmic.variations.A!.lane.state.subLaneStates?.pitch?.followTriggerHits, true);
});

test('a migrated variation encodes Probability as length = trigger steps, forward, Advance Steps', () => {
  const bank = normalizeSynthSequenceVariationBank(variationBank({}, { probability: [[1, 0, 1, 1]] }))!;
  const view = new DataView(encodeSynthSequenceVariationBank(bank));
  const base = 40;
  assert.equal((view.getUint32(base + 16, true) & (1 << 1)) !== 0, true, 'probability lane is enabled by its overrides');
  assert.equal(view.getUint32(base + 20 + 1 * 4, true), 4, 'length equals the trigger steps');
  assert.equal(view.getUint32(base + 60 + 1 * 4, true), 0, 'forward');
  assert.equal((view.getUint32(base + 100, true) & (1 << 1)) !== 0, false, 'Advance is Steps');
});

test('Ratchet migrates enabled only with its overrides AND the slot Expression lane (today\'s gating)', () => {
  const overrides = { triggerToggles: [[]], ratchet: [[2, 1, 1, 1, 1, 1, 1, 1]] };
  const withExpression = migrated({
    synthSubLaneStates: [{ expression: { enabled: true, steps: 3, direction: 'forward' } }],
    synthStepOverrides: overrides,
  });
  assert.equal(withExpression.synthSubLaneStates[0].ratchet.enabled, true);
  const withoutExpression = migrated({
    synthSubLaneStates: [{ expression: { enabled: false, steps: 3, direction: 'forward' } }],
    synthStepOverrides: overrides,
  });
  assert.equal(withoutExpression.synthSubLaneStates[0].ratchet.enabled, false);
});

test('variation encoding: a disabled Probability, Ratchet or trig-condition lane sends no values and stays off', () => {
  const lane = (enabled: boolean) => ({
    probability: { enabled, steps: 4, direction: 'forward', followTriggerHits: false },
    ratchet: { enabled, steps: 4, direction: 'forward', followTriggerHits: false },
    trigCondition: { enabled, steps: 4, direction: 'forward', followTriggerHits: false },
  });
  const overrides = { probability: [[1, 0, 1, 1]], ratchet: [[1, 3, 1, 1]], trigCondition: [[[1, 2], [1, 1], [1, 1], [1, 1]]] };
  const encode = (enabled: boolean) => new DataView(encodeSynthSequenceVariationBank(
    normalizeSynthSequenceVariationBank(variationBank({ subLaneStates: lane(enabled) }, overrides))!,
  ));
  const base = 40;
  // Offsets: enabled mask 16; probability/ratchet/trig masks follow the follow-mask word at 100.
  const off = encode(false);
  const on = encode(true);
  assert.equal((off.getUint32(base + 16, true) & 0b1110) !== 0, false, 'lanes are off in sublane_enabled_mask');
  assert.equal((on.getUint32(base + 16, true) & 0b1110), 0b1110);
  const masks = (view: DataView) => [view.getUint32(base + 104, true), view.getUint32(base + 108, true), view.getUint32(base + 112, true)];
  assert.deepEqual(masks(off), [0, 0, 0], 'a disabled lane writes no value masks');
  assert.deepEqual(masks(on), [0xf, 0xf, 0xf], 'an enabled lane writes its values');
});

test('lane-level host gating: each override lane is sent only while its own lane is enabled', async () => {
  const { coreProductStepValueFieldEnabled } = await import('../audio/product/host/CoreProductSequencerStepPostingBridge');
  const { CORE_PRODUCT_STEP_VALUE_FIELDS: F } = await import('../audio/coreProductEvents');
  const flags = [{ expression: true, probability: false, ratchet: false, trigCondition: false }];
  for (const field of [F.probability, F.ratchet, F.trigCondition]) {
    assert.equal(coreProductStepValueFieldEnabled(flags, [], 'synth', 0, field), false);
  }
  const on = [{ expression: false, probability: true, ratchet: true, trigCondition: true }];
  for (const field of [F.probability, F.ratchet, F.trigCondition]) {
    assert.equal(coreProductStepValueFieldEnabled(on, [], 'synth', 0, field), true);
  }
});
