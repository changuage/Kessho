import assert from 'node:assert/strict';
import { publishCoreProductSequencerVisuals } from './CoreProductHostSequencerVisuals';
import {
  DRUM_EUCLIDEAN_LANE_COUNT,
  SYNTH_EUCLIDEAN_LANE_COUNT,
} from './sequencerLaneCounts';

const diagnostics = { derivedVisualFallbackCount: 0 };
const published: Record<string, { steps: number[]; hitCounts: number[]; candidateCounts?: number[]; attackSteps?: number[] }> = {};

publishCoreProductSequencerVisuals({
  telemetry: {
    transportRunning: true,
    sampleRate: 48000,
    absoluteSampleTime: 128,
    synthSequencerCurrentSteps: [23, 1, 2, 3, 4, 5],
    synthSequencerHitCounts: [1, 2, 3, 4, 5, 6],
    synthSequencerCandidateCounts: [2, 3, 4, 5, 7, 9],
    synthVariationAttackSteps: 23 | (4 << 5) | (31 << 25),
    drumSequencerCurrentSteps: [0, 1, 2, 3, 4, 5],
    drumSequencerHitCounts: [1, 2, 3, 4, 5, 6],
  } as never,
  snapshot: {
    transport: { bpm: 120 },
  } as never,
  state: {
    synthEuclideanMasterEnabled: true,
    synthEuclid1Enabled: true,
    synthEuclid1Steps: 16,
    synthEuclid1ClockDiv: '1/16',
    synthEuclid2Enabled: true,
    synthEuclid3Enabled: true,
    synthEuclid4Enabled: true,
    synthEuclid5Enabled: true,
    synthEuclid6Enabled: false,
    drumEnabled: true,
    drumEuclidMasterEnabled: true,
    drumEuclid1Enabled: true,
    drumEuclid2Enabled: true,
    drumEuclid3Enabled: true,
    drumEuclid4Enabled: true,
    drumEuclid5Enabled: true,
    drumEuclid6Enabled: true,
  },
  overrides: { synthEuclid6Enabled: true },
  synthVisibleLaneCount: SYNTH_EUCLIDEAN_LANE_COUNT,
  drumVisibleLaneCount: DRUM_EUCLIDEAN_LANE_COUNT,
  sampleRate: 48000,
  diagnostics,
  publish: (name, steps, hitCounts, _arpSteps, candidateCounts, attackSteps) => {
    published[name] = { steps, hitCounts, candidateCounts, attackSteps };
  },
});

assert.equal(published.drumStepPosition?.steps.length, 6);
assert.equal(published.drumStepPosition?.hitCounts.length, 6);
assert.equal(published.synthStepPosition?.steps.length, 6);
assert.equal(published.synthStepPosition?.steps[0], 23, 'printed 24-step runtime position must not fold into the legacy 16-step grid');
assert.deepEqual(published.synthStepPosition?.hitCounts, [1, 2, 3, 4, 5, 6]);
assert.deepEqual(published.synthStepPosition?.candidateCounts, [2, 3, 4, 5, 7, 9]);
assert.deepEqual(published.synthStepPosition?.attackSteps, [23, 4, 0, 0, 0, 31]);
assert.equal(diagnostics.derivedVisualFallbackCount, 0, 'authoritative Product telemetry must avoid derived visual fallback');

console.log('Core Product sequencer visual lane-count regression passed');
