import assert from 'node:assert/strict';
import test from 'node:test';
import { DrumSynth } from '../../drumSynth';
import type { ClockDivision } from '../../drumSeqTypes';
import { DEFAULT_STATE } from '../../../ui/state';
import { resolvePartTiming } from '../../sequencerPartTiming';
import { createSequencerResumeRuntimeState } from '../../sequencerResumeRuntime';

test('live division and Beat/Join edits rejoin only affected reference parts', async (context) => {
  context.mock.method(Date, 'now', () => 100030);
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const cleared: number[] = [];
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {
    location: new URL('http://localhost/'),
    clearTimeout(id: number) { cleared.push(id); },
  } });
  try {
    const { AudioEngine } = await import('./engine');
    const before = [4.125, 4.25, 4.375, 4.5, 4.625, 4.75];
    const uniform: ClockDivision[] = Array.from(before, () => '1/16');
    const change = uniform.slice();
    change[5] = '1/8';

    // Seed independent lookahead cursors without opening an AudioContext.
    // These are the production entry points used by the live controls.
    const synth = Object.assign(Object.create(AudioEngine.prototype) as Pick<InstanceType<typeof AudioEngine>, 'setSynthEuclidClockDivs'>, {
      synthEuclidClockDivs: uniform.slice(),
      synthEuclidScheduleTimer: 1,
      synthEuclidNextStepTime: before.slice(),
    });
    synth.setSynthEuclidClockDivs(change);
    assert.deepEqual(synth.synthEuclidNextStepTime, [...before.slice(0, 5), 0]);

    const params = { ...DEFAULT_STATE, transportPrimaryClock: 'bpm', sequencerMasterBPM: 120,
      drumEnabled: true, drumEuclidMasterEnabled: true, drumEuclidTempo: 1,
      drumEuclidClockSource: 'localBeat', drumEuclidJoinPolicy: 'bar' } as const;
    const gain = { gain: { setTargetAtTime() {} } };
    const drum = Object.assign(Object.create(DrumSynth.prototype) as Pick<DrumSynth, 'setEuclidClockDivs' | 'updateParams'>, {
      euclidClockDivs: uniform.slice(),
      euclidScheduleTimer: 1,
      euclidSequencers: before.map(nextTime => ({ nextTime, clockDiv: '1/16' })),
      ctx: { currentTime: 3.73, sampleRate: 48_000 },
      prevLaneEnabled: before.map(() => false),
      resumeRuntime: createSequencerResumeRuntimeState(6),
      params,
      euclidPartTiming: before.map((_, i) => resolvePartTiming(params, 'drum', i + 1)),
      masterGain: gain, reverbSend: gain, updateDelayParams() {},
      transportAnchorsProvider: () => ({ localBeatCtxStartSec: 0, localBeatWallStartSec: 0, localPhraseWallStartSec: 0 }),
      euclidVisualTimers: new Map([[11, 0], [15, 4], [16, 5]]),
    });
    drum.setEuclidClockDivs(change);
    assert.deepEqual(drum.euclidSequencers.map(sequence => sequence.nextTime), [...before.slice(0, 5), 3.75]);
    assert.deepEqual([...drum.euclidVisualTimers.keys()], [11, 15]);
    drum.setEuclidClockDivs(change);
    assert.deepEqual(cleared, [16]);

    // Updating one kit’s saved overrides must not rewrite five inherited clocks.
    // The following live division edit uses that edited kit’s actual global anchor.
    const beforeTiming = drum.euclidPartTiming.slice();
    drum.updateParams({ ...params, drumEuclid6ClockSource: 'globalBeat', drumEuclid6JoinPolicy: 'grid' });
    assert.deepEqual(drum.euclidPartTiming.slice(0, 5), beforeTiming.slice(0, 5));
    assert.deepEqual(drum.euclidPartTiming[5], { source: 'globalBeat', join: 'grid' });
    change[5] = '1/8T';
    drum.setEuclidClockDivs(change);
    assert.deepEqual(drum.euclidSequencers.slice(0, 5).map(sequence => sequence.nextTime), before.slice(0, 5));
    const expectedGlobalTriplet = 3.73 + (Math.ceil(100.03 * 6) / 6 - 100.03);
    assert.ok(Math.abs(drum.euclidSequencers[5]!.nextTime - expectedGlobalTriplet) < 1e-8);
    assert.deepEqual(cleared, [16]);
    // With playback running, keep already-queued attacks and rejoin only kit six.
    const queued = createSequencerResumeRuntimeState(6);
    queued.pendingUnmuteTime[4] = 4;
    queued.pendingUnmuteTime[5] = 5;
    const stepStates = before.map((nextTime) => ({
      nextTime, clockDiv: '1/16', stepIndex: 7, hitCount: 6, totalStepCount: 31,
      evolve: { lastEvolveBar: 2 },
    }));
    const orig = { ...params, drumEuclid5ClockSource: 'localBeat' } as const;
    const runningDrum = Object.assign(drum, {
      params: orig, euclidSequencers: stepStates, euclidClockDivs: uniform.slice(),
      euclidPartTiming: before.map((_, i) => resolvePartTiming(orig, 'drum', i + 1)),
      prevLaneEnabled: before.map(() => true), resumeRuntime: queued,
      euclidLastScheduledAttack: before.map((_, i) => i === 5 ? 3.85 : -Infinity),
      trigConditionCounters: before.map(() => [1]),
      euclidVisualTimers: new Map([[11, 0], [15, 4], [16, 5]]),
    });
    const stillRunning = { ...orig, drumEuclid6ClockSource: 'globalBeat', drumEuclid6JoinPolicy: 'grid' } as const;
    runningDrum.updateParams(stillRunning);
    const safeGlobalGrid = 3.73 + 100.25 - 100.03;
    assert.ok(Math.abs(stepStates[5]!.nextTime - safeGlobalGrid) < 1e-8);
    assert.deepEqual(stepStates.slice(0, 5).map(x => x.nextTime), before.slice(0, 5));
    assert.deepEqual(stepStates.map(x => x.stepIndex), [7, 7, 7, 7, 7, 0]);
    assert.deepEqual(queued.pendingUnmuteTime.slice(4), [4, null]);
    assert.equal(queued.lastRequestedMuted[5], true);
    assert.deepEqual([...runningDrum.euclidVisualTimers.keys()], [11, 15, 16]);
    runningDrum.updateParams({ ...stillRunning, drumEuclid6JoinPolicy: 'bar' });
    assert.ok(Math.abs(stepStates[5]!.nextTime - 5.70) < 1e-8);
    // A newer Grid choice supersedes that pending Bar, not the already-queued attack.
    runningDrum.updateParams(stillRunning);
    assert.ok(Math.abs(stepStates[5]!.nextTime - safeGlobalGrid) < 1e-8);
    runningDrum.updateParams({ ...stillRunning, drumEuclidClockSource: 'globalBeat' });
    assert.ok(stepStates.slice(0, 4).every(x => Math.abs(x.nextTime - 5.70) < 1e-8));
    assert.equal(stepStates[4]!.nextTime, before[4]);
    assert.ok(Math.abs(stepStates[5]!.nextTime - safeGlobalGrid) < 1e-8);

    // Check Synth's production rejoin seam with independent phase and unmute state.
    const synthQueued = createSequencerResumeRuntimeState(6);
    synthQueued.pendingUnmuteTime[4] = 4;
    synthQueued.pendingUnmuteTime[5] = 5;
    const runningSynth = Object.assign(synth, {
      ctx: { currentTime: 3.73, sampleRate: 48_000 },
      transportAnchors: { localBeatCtxStartSec: 0, localBeatWallStartSec: 0, localPhraseWallStartSec: 0 },
      prevSynthEuclidLaneEnabled: before.map(() => true), synthEuclidClockDivs: uniform.slice(),
      synthEuclidNextStepTime: before.slice(),
      synthEuclidLastScheduledAttack: before.map((_, i) => i === 5 ? 3.85 : -Infinity),
      synthEuclidHitCounts: before.map(() => 6), synthEuclidStepIndex: before.map(() => 7),
      synthEuclidTotalStepCounts: before.map(() => 31), synthEvolveStates: before.map(() => ({ lastEvolveBar: 2 })),
      synthTrigConditionCounters: before.map(() => [1]), synthResumeRuntime: synthQueued,
    });
    const synthParams = { ...params, synthEuclidClockSource: 'localBeat', synthEuclidJoinPolicy: 'bar',
      synthEuclideanTempo: 1 } as const;
    const tunedSynth = { ...synthParams, synthEuclid5ClockSource: 'localBeat',
      synthEuclid6ClockSource: 'globalBeat', synthEuclid6JoinPolicy: 'grid' } as const;
    const rejoin = Reflect.get(runningSynth, 'rejoinSynthEuclidParts');
    Reflect.apply(rejoin, runningSynth, [synthParams, tunedSynth]);
    assert.ok(Math.abs(runningSynth.synthEuclidNextStepTime[5]! - safeGlobalGrid) < 1e-8);
    assert.deepEqual(runningSynth.synthEuclidNextStepTime.slice(0, 5), before.slice(0, 5));
    assert.deepEqual(runningSynth.synthEuclidStepIndex, [7, 7, 7, 7, 7, 0]);
    assert.deepEqual(synthQueued.pendingUnmuteTime.slice(4), [4, null]);
    Reflect.apply(rejoin, runningSynth, [tunedSynth, { ...tunedSynth, synthEuclidClockSource: 'globalBeat' }]);
    assert.ok(runningSynth.synthEuclidNextStepTime.slice(0, 4).every(x => Math.abs(x - 5.70) < 1e-8));
    assert.equal(runningSynth.synthEuclidNextStepTime[4], before[4]);
    assert.ok(Math.abs(runningSynth.synthEuclidNextStepTime[5]! - safeGlobalGrid) < 1e-8);
    assert.deepEqual(cleared, [16]);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'window', descriptor);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
