import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STATE } from '../../../ui/state';
import { alignSynthParts } from '../../../ui/sequencer/synthPartOrder';
import { padEuclidOwnedVoiceMask } from '../../coreProductArrangementVoiceMapping';
import { ReferenceRandomParts, referenceSynthUses } from './ReferenceRandomParts';

test('Random clocks, scheduled notes and split pad routes follow their own part IDs', () => {
  const timers = new Map<number, () => void>();
  let id = 0;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {
    setTimeout(callback: () => void) { timers.set(++id, callback); return id; },
    clearTimeout(key: number) { timers.delete(key); },
  } });
  try {
    const state = { ...DEFAULT_STATE, synthSequencerFaces: structuredClone(DEFAULT_STATE.synthSequencerFaces),
      synthEuclideanMasterEnabled: true, synthEuclid1Enabled: false, synthEuclid5Enabled: true, synthEuclid6Enabled: true,
      synthEuclid5Source: 'pad1' as const, synthEuclid5VoiceMask: 3, synthEuclid5RandomVoiceMask: 3,
      synthEuclid5RandomPadSplit: true, synthEuclid5RandomPad2VoiceAssign: 2, synthEuclid5RandomVoiceCount: 2,
      synthEuclid6Source: 'lead2' as const, synthEuclid6RandomMode: 'notes' as const,
      padEnabled: true, pad2Enabled: true, lead2Enabled: true,
    };
    const slots = state.synthSequencerFaces.slots;
    for (const [i, slot] of slots.entries()) slot.partId = 100 + i;
    slots[4]!.mode = slots[5]!.mode = 'random';
    assert.equal(padEuclidOwnedVoiceMask(state), 0);
    assert.ok(referenceSynthUses(state, 'lead2'));
    const played: string[] = [];
    const engine = new ReferenceRandomParts({
      anchors: () => ({ localPhraseWallStartSec: 0, localBeatWallStartSec: 0, localBeatCtxStartSec: 0 }),
      chord: () => [60, 64, 67], notes: () => [72, 76],
      pick: (random, notes) => notes[Math.floor(random() * notes.length)]!,
      play: (source, midi) => played.push(source + '/' + midi),
    });
    engine.sync(state, 'fixed', true);
    engine.chord(4);
    const pending = [...timers.keys()];
    assert.ok(pending.length >= 4, 'note, phrase clock and two split voices scheduled');
    const reference = { ...state, synthSequencerFaces: { ...state.synthSequencerFaces,
      slots: [...slots.slice(0, 4), slots[5]!, slots[4]!] } };
    const moved = alignSynthParts(reference, { state }).state;
    engine.sync(moved, 'fixed');
    assert.deepEqual([...timers.keys()], pending);
    engine.sync({ ...moved, synthEuclid5Enabled: false }, 'fixed');
    assert.equal(timers.size, 2, 'muting the moved Notes part cancels only its own events');
    for (const callback of [...timers.values()]) callback();
    assert.deepEqual(played, ['pad1/60', 'pad2/64']);
    timers.clear();
    engine.chord(4);
    engine.stop();
    assert.equal(timers.size, 0);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
