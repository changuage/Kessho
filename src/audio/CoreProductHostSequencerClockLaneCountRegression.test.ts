import assert from 'node:assert/strict';
import { moveSynthAdapterState, synthPartOrder } from './product/host/synthPartMove';
import { applyCoreProductSequencerLaneParamSet } from './product/host/CoreProductSequencerLaneParamBridge';
import {
  coreProductSequencerClockRejoinMask,
  shouldRejoinCoreProductSequencerClocks,
} from './CoreProductHostSequencerClock';
import {
  DRUM_EUCLIDEAN_LANE_COUNT,
  SYNTH_EUCLIDEAN_LANE_COUNT,
  euclideanLaneCount,
} from './sequencerLaneCounts';

function baseState(): Record<string, unknown> {
  return {
    transportPrimaryClock: 'global',
    phraseLength: 16,
    sequencerMasterBPM: 120,
    transportBarsPerPhrase: 4,
    transportBeatsPerBar: 4,
    synthEuclideanMasterEnabled: true,
    drumEnabled: true,
    drumEuclidMasterEnabled: true,
    synthEuclidClockSource: 'localBeat',
    synthEuclidJoinPolicy: 'grid',
    drumEuclidClockSource: 'localBeat',
    drumEuclidJoinPolicy: 'grid',
  };
}

function withLane(state: Record<string, unknown>, kind: 'synth' | 'drum', lane: number, enabled: boolean): Record<string, unknown> {
  const prefix = kind === 'synth' ? 'synthEuclid' : 'drumEuclid';
  return { ...state, [`${prefix}${lane}Enabled`]: enabled };
}

assert.equal(SYNTH_EUCLIDEAN_LANE_COUNT, 6);
assert.equal(DRUM_EUCLIDEAN_LANE_COUNT, 6);
assert.equal(euclideanLaneCount('synth'), 6);
assert.equal(euclideanLaneCount('drum'), 6);

{
  const faces = (...ids: number[]) => ({ slots: ids.map(partId => ({ partId })) });
  const previous = { ...baseState(), synthSequencerFaces: faces(1, 2, 3, 4, 5, 6),
    synthEuclid5ClockSource: 'globalBeat', synthEuclid6JoinPolicy: 'bar' };
  const next = { ...baseState(), synthSequencerFaces: faces(1, 2, 3, 5, 6, 4),
    synthEuclid4ClockSource: 'globalBeat', synthEuclid5JoinPolicy: 'bar' };
  assert.equal(coreProductSequencerClockRejoinMask(previous, next).synth, 0);
  assert.equal(coreProductSequencerClockRejoinMask(previous, { ...next, synthEuclid5JoinPolicy: 'grid' }).synth, 1 << 4);
  const order = synthPartOrder(previous, next);
  assert.deepEqual(order, [0, 1, 2, 4, 5, 3]);
  assert.equal(synthPartOrder(previous, { ...next, synthSequencerFaces: faces(1, 2, 3, 4, 6, 6) }), undefined);
  assert.equal(synthPartOrder(previous, { ...next, synthSequencerFaces: faces(1, 2, 3, 4, 6, 7) }), undefined);
  const cached = applyCoreProductSequencerLaneParamSet({
    adapterState: { synthEuclid6ClockDivision: 12, drumEuclid5Swing: 0.1, synthPitchSettings: [1, 2, 3, 4, 5, 6] },
    sequencer: 'synth', suffix: 'Swing', values: [0, 0, 0, 0.25, 0.3, 0.35],
    runtimeReady: false, paramId: 1, mapValue: Number, post: () => assert.fail('inactive runtime received a parameter'),
  });
  const moved = moveSynthAdapterState(cached, order!);
  assert.equal(moved.synthEuclid4Swing, 0.3);
  assert.equal(moved.synthEuclid5Swing, 0.35);
  assert.equal(moved.synthEuclid6Swing, 0.25);
  assert.equal(moved.synthEuclid5ClockDivision, 12);
  assert.equal(moved.synthEuclid6ClockDivision, undefined);
  assert.equal(moved.drumEuclid5Swing, 0.1);
  assert.deepEqual(moved.synthPitchSettings, [1, 2, 3, 5, 6, 4]);
  assert.equal(cached.synthEuclid6Swing, 0.35);
}

for (const lane of [1, 2, 3, 4, 5, 6]) {
  const previous = withLane(baseState(), 'drum', lane, false);
  const next = withLane(baseState(), 'drum', lane, true);
  assert.equal(
    shouldRejoinCoreProductSequencerClocks(previous, next),
    false,
    `unmuting drum lane ${lane} must preserve Product Core sequencer phase`,
  );
}

for (const lane of [1, 2, 3, 4, 5, 6]) {
  const previous = withLane(baseState(), 'synth', lane, false);
  const next = withLane(baseState(), 'synth', lane, true);
  assert.equal(
    shouldRejoinCoreProductSequencerClocks(previous, next),
    false,
    `unmuting synth lane ${lane} must preserve Product Core sequencer phase`,
  );
}

{
  const previous = { ...baseState(), drumEnabled: false, drumEuclidClockSource: 'globalBeat' };
  const enabled = { ...previous, drumEnabled: true };
  assert.deepEqual(coreProductSequencerClockRejoinMask(previous, enabled), { synth: 0, drum: 63 });
  assert.deepEqual(coreProductSequencerClockRejoinMask(enabled, previous), { synth: 0, drum: 0 });
}

{
  const previous = { ...baseState(), drumEuclidMasterEnabled: false };
  const next = { ...previous, drumEuclidMasterEnabled: true };
  assert.deepEqual(
    coreProductSequencerClockRejoinMask(previous, next),
    { synth: 0, drum: 0b11_1111 },
    'starting Drum must arm only Drum lanes and leave every Synth clock untouched',
  );
}

{
  const previous = { ...baseState(), synthEuclideanMasterEnabled: false };
  const next = { ...previous, synthEuclideanMasterEnabled: true };
  assert.deepEqual(
    coreProductSequencerClockRejoinMask(previous, next),
    { synth: 0b11_1111, drum: 0 },
    'starting Synth must arm only Synth lanes and leave every Drum clock untouched',
  );
}

for (const kind of ['synth', 'drum'] as const) {
  for (const lane of [1, 2, 3, 4, 5, 6]) {
    const prefix = `${kind}Euclid`;
    const before = baseState();
    const pinned = { ...before, [`${prefix}${lane}JoinPolicy`]: 'grid' };
    const after = { ...pinned, [`${prefix}${lane}ClockSource`]: 'globalBeat' };
    const mask = 1 << (lane - 1);
    assert.deepEqual(coreProductSequencerClockRejoinMask(before, pinned), { synth: 0, drum: 0 });
    assert.deepEqual(coreProductSequencerClockRejoinMask(pinned, after), { synth: 0, drum: 0, [kind]: mask });
    const familyChange = { ...after, [`${prefix}JoinPolicy`]: 'bar' };
    assert.deepEqual(coreProductSequencerClockRejoinMask(after, familyChange), { synth: 0, drum: 0, [kind]: 63 ^ mask });
  }
}

{
  const previous = baseState();
  const next = {
    ...previous,
    phraseLength: 32,
    sequencerMasterBPM: 30,
  };
  assert.equal(
    shouldRejoinCoreProductSequencerClocks(previous, next),
    false,
    'global transport timing changes must use the pending phrase transition instead of resetting lanes',
  );
}

console.log('Core Product sequencer lane-count regression passed');
