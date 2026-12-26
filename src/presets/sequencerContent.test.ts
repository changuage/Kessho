import assert from 'node:assert/strict';

import { DEFAULT_STATE } from '../ui/state';
import type { PresetVersionMetadata } from './types';
import {
  buildSequencerContentGroup,
  applySequencerContentComponents,
  sequencerContentCandidates,
  stripPortableSequencerContentFromL4Override,
  stripSequencerStateFromSoundContent,
} from './sequencerContent';
import {
  hashPresetContentRefGroup,
  preparePresetContentBatch,
  type PresetContentComponentRef,
} from './contentNodes';

function metadataFixture(): PresetVersionMetadata {
  return {
    synthStepOverrides: {
      triggerToggles: [[{ step: 3, value: true }], [], [], []],
      pitch: [[0, 2, 4, 7], null, null, null],
      expression: [[0.5, 0.8], null, null, null],
      pitchDirection: ['reverse', null, null, null],
      expressionDirection: ['forward', null, null, null],
    },
    synthSubLaneStates: [{
      pitch: { enabled: true, steps: 4, direction: 'reverse', valueMode: 'sequence', followTriggerHits: false },
      expression: { enabled: true, steps: 2, direction: 'forward', valueMode: 'sequence' },
      morph: { enabled: false, steps: 4, direction: 'forward', valueMode: 'sequence' },
    }],
    synthClockDivs: ['1/16', '1/8', '1/8', '1/8'],
    synthSwings: [0.2, 0, 0, 0],
    synthLinked: [true, false, false, false],
    synthPitchSettings: [
      { mode: 'notes', root: 57, scale: 'Minor' },
      { mode: 'semitones', root: 60, scale: 'Major' },
      { mode: 'semitones', root: 60, scale: 'Major' },
      { mode: 'semitones', root: 60, scale: 'Major' },
    ],
  };
}

async function preparedRefs(
  group: ReturnType<typeof buildSequencerContentGroup>,
): Promise<PresetContentComponentRef[]> {
  const batch = await preparePresetContentBatch(sequencerContentCandidates(group));
  return group.components.map((component) => {
    const prepared = batch.byId.get(`${group.kind}.${group.laneIndex}.${component.componentSlot}`);
    assert.ok(prepared);
    return {
      componentSlot: component.componentSlot,
      contentType: component.contentType,
      contentHash: prepared.hash,
    };
  });
}

const state = {
  ...DEFAULT_STATE,
  synthEuclid1Enabled: true,
  synthEuclid1Solo: true,
  synthEuclid1Level: 0.42,
  synthEuclid1Source: 'pad2' as const,
  synthEuclid1VoiceMask: 17,
  synthEuclid1Preset: 'custom',
  synthEuclid1Steps: 8,
  synthEuclid1Hits: 3,
  synthEuclid1Rotation: 2,
  synthEuclid1Probability: 0.75,
  synthEuclid1NoteMin: 48,
  synthEuclid1NoteMax: 72,
};
const metadata = metadataFixture();
const group = buildSequencerContentGroup({ state, metadata, kind: 'synth', laneIndex: 0 });
assert.deepStrictEqual(group.components.map((component) => component.componentSlot), [
  'trigger',
  'pitch',
  'expression',
  'control',
]);
assert.deepStrictEqual(group.binding, {
  kind: 'synth',
  enabled: true,
  solo: true,
  level: 0.42,
  source: 'pad2',
  voiceMask: 17,
});

const sourceChanged = buildSequencerContentGroup({
  state: { ...state, synthEuclid1Source: 'lead2', synthEuclid1VoiceMask: 255, synthEuclid1Level: 0.9 },
  metadata,
  kind: 'synth',
  laneIndex: 0,
});
const baseRefs = await preparedRefs(group);
const sourceChangedRefs = await preparedRefs(sourceChanged);
assert.deepStrictEqual(sourceChangedRefs, baseRefs);

const pitchChangedMetadata = metadataFixture();
pitchChangedMetadata.synthStepOverrides!.pitch![0] = [0, 3, 4, 7];
const pitchChanged = buildSequencerContentGroup({
  state,
  metadata: pitchChangedMetadata,
  kind: 'synth',
  laneIndex: 0,
});
const pitchChangedRefs = await preparedRefs(pitchChanged);
for (const ref of baseRefs) {
  const changed = pitchChangedRefs.find((candidate) => candidate.componentSlot === ref.componentSlot);
  assert.ok(changed);
  if (ref.componentSlot === 'pitch') assert.notEqual(changed.contentHash, ref.contentHash);
  else assert.equal(changed.contentHash, ref.contentHash);
}
assert.notEqual(
  await hashPresetContentRefGroup({ groupType: 'sequencer', components: baseRefs }),
  await hashPresetContentRefGroup({ groupType: 'sequencer', components: pitchChangedRefs }),
);

const targetState = {
  ...DEFAULT_STATE,
  synthEuclid2Enabled: false,
  synthEuclid2Solo: false,
  synthEuclid2Level: 0.91,
  synthEuclid2Source: 'sample2' as const,
  synthEuclid2VoiceMask: 201,
};
const applied = applySequencerContentComponents({
  state: targetState,
  metadata: {},
  kind: 'synth',
  laneIndex: 1,
  components: group.components,
});
const merged = { ...targetState, ...applied.statePatch };
assert.equal(merged.synthEuclid2Source, 'sample2');
assert.equal(merged.synthEuclid2VoiceMask, 201);
assert.equal(merged.synthEuclid2Level, 0.91);
assert.equal(merged.synthEuclid2Enabled, false);
assert.equal(merged.synthEuclid2Steps, 8);
assert.equal(merged.synthEuclid2Hits, 3);
assert.equal(merged.synthEuclid2NoteMin, 48);
assert.equal(merged.synthEuclid2NoteMax, 72);
assert.deepStrictEqual(applied.metadata.synthStepOverrides?.pitch?.[1], [0, 2, 4, 7]);
assert.deepStrictEqual(applied.metadata.synthPitchSettings?.[1], { mode: 'notes', root: 57, scale: 'Minor' });

const drumState = {
  ...DEFAULT_STATE,
  drumEuclid1Preset: 'custom',
  drumEuclid1Steps: 8,
  drumEuclid1Hits: 3,
  drumEuclid1Rotation: 2,
  drumEuclid1Probability: 0.75,
  drumEuclid1VelocityMin: 0.5,
  drumEuclid1VelocityMax: 1,
};
const drumMetadata: PresetVersionMetadata = {
  drumStepOverrides: {
    triggerToggles: [[{ step: 3, value: true }], [], [], [], [], []],
  },
};
const drumGroup = buildSequencerContentGroup({
  state: drumState,
  metadata: drumMetadata,
  kind: 'drum',
  laneIndex: 0,
});
const synthTriggerHash = baseRefs.find((ref) => ref.componentSlot === 'trigger')?.contentHash;
const drumRefs = await preparedRefs(drumGroup);
assert.equal(drumRefs.find((ref) => ref.componentSlot === 'trigger')?.contentHash, synthTriggerHash);

assert.deepStrictEqual(
  stripSequencerStateFromSoundContent({
    padEnabled: true,
    synthEuclid1Steps: 8,
    synthEuclid1Source: 'pad2',
    drumEuclid1Hits: 4,
  }),
  { padEnabled: true },
);

assert.deepStrictEqual(
  stripPortableSequencerContentFromL4Override({
    synthEuclid1Steps: 8,
    synthEuclid1Source: 'pad2',
    synthEuclid1ResumeQuantization: 'immediate',
    synthEuclid1ClockSource: 'localBeat',
    drumEuclid6JoinPolicy: 'grid',
    synthEuclid1NoteMin: 48,
    synthEuclid1NoteMax: 72,
    drumEuclid1Hits: 4,
    drumEuclid1ResumeQuantization: 'nextBar',
    drumEuclid1TargetKick: true,
  }),
  {
    synthEuclid1Source: 'pad2',
    synthEuclid1ResumeQuantization: 'immediate',
    synthEuclid1ClockSource: 'localBeat',
    drumEuclid6JoinPolicy: 'grid',
    synthEuclid1NoteMin: 48,
    synthEuclid1NoteMax: 72,
    drumEuclid1ResumeQuantization: 'nextBar',
    drumEuclid1TargetKick: true,
  },
);

console.log('preset sequencer component regression passed');

// A Probability lane keeps its own steps, direction, Hits and values through save and load.
(() => {
  const probability = [1, 0.5, 0.25, 0.75, 1, 0.1, 0.2, 0.3];
  const metadata: PresetVersionMetadata = {
    synthStepOverrides: { triggerToggles: [[]], probability: [probability, null, null, null] } as never,
    synthSubLaneStates: [{
      probability: { enabled: true, steps: 5, direction: 'reverse', followTriggerHits: true },
    }],
  };
  const state = { synthEuclid1Steps: 8, synthEuclid1Hits: 3, synthEuclid1Preset: 'custom' };
  const group = buildSequencerContentGroup({ state, metadata, kind: 'synth', laneIndex: 0 });
  const trigger = group.components.find((component) => component.componentSlot === 'trigger')!;
  assert.equal('probability' in trigger.content, false, 'the trigger component no longer carries lane values');
  const component = group.components.find((candidate) => candidate.componentSlot === 'probability');
  assert.ok(component);
  assert.deepEqual(component.content.values, probability.slice(0, 5), 'values are trimmed to the lane length, not the trigger length');
  const applied = applySequencerContentComponents({ state: {}, metadata: {}, kind: 'synth', laneIndex: 0, components: group.components });
  const lane = applied.metadata.synthSubLaneStates![0]!.probability!;
  assert.deepEqual(
    { enabled: lane.enabled, steps: lane.steps, direction: lane.direction, followTriggerHits: lane.followTriggerHits },
    { enabled: true, steps: 5, direction: 'reverse', followTriggerHits: true },
  );
  assert.deepEqual(applied.metadata.synthStepOverrides!.probability![0], probability.slice(0, 5));
})();

// A legacy preset with Probability, Ratchet and trig conditions on the trigger component still loads.
(() => {
  const legacyTrigger = {
    componentSlot: 'trigger' as const,
    contentType: 'sequencerTrigger' as const,
    content: { generatorPreset: 'custom', steps: 8, hits: 3, rotation: 0, baseProbability: 1, probability: [1, 0.5], ratchet: [2, 1], trigCondition: [[1, 2], [1, 1]] },
  };
  const applied = applySequencerContentComponents({ state: {}, metadata: {}, kind: 'synth', laneIndex: 0, components: [legacyTrigger] });
  const lane = applied.metadata.synthSubLaneStates![0]!;
  assert.deepEqual(applied.metadata.synthStepOverrides!.probability![0], [1, 0.5]);
  assert.deepEqual(lane.probability, { enabled: true, steps: 8, direction: 'forward', followTriggerHits: false });
  assert.deepEqual(lane.trigCondition, { enabled: true, steps: 8, direction: 'forward', followTriggerHits: false });
  assert.equal(lane.ratchet!.enabled, false, 'Ratchet was gated by the Expression lane, which this preset does not enable');
})();
