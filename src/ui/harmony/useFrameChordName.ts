import { useMemo } from 'react';
import type { ResolvedHarmonyFrame } from '../../audio/CoreProductHarmonyControl';
import { createFixedChord, createFollowChord, previewChordNotes, soundingChordName } from '../../audio/harmony/chord';

// The empty startup pool must stay empty for playback. Preview its displayed
// degree locally until the first native voicing arrives.
export function useFrameNotes({ currentNotePool, rootMidi, scaleId, degree }: ResolvedHarmonyFrame) {
  const notes = currentNotePool.join(',');
  return useMemo(() => notes ? notes.split(',').map(Number)
    : previewChordNotes(createFollowChord(degree), rootMidi, scaleId), [notes, rootMidi, scaleId, degree]);
}

export function useFrameChordName(frame: ResolvedHarmonyFrame) {
  const notes = useFrameNotes(frame);
  return useMemo(() => soundingChordName(
    createFixedChord(notes.map(midi => ({ midi }))), frame.rootMidi, frame.scaleId,
  ), [notes, frame.rootMidi, frame.scaleId]);
}
