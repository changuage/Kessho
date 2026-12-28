import { usePerformanceSession } from '../performanceSession';
import { useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { SYNTH_EUCLIDEAN_LANE_COUNT, SYNTH_EUCLIDEAN_LANE_NUMBERS } from '../../audio/sequencerLaneCounts';
import type { SliderState } from '../state';
import { initialVariations } from '../sequencer/synthPartEditing';
import { previousPartIndices } from '../sequencer/synthPartOrder';
import type { NotesCell, SynthSequenceVariationId } from '../sequencer/synthSequenceVariations';
import type { SynthKeyboardUiState } from './SynthPage';
import { SYNTH_LANE_ENABLED_KEYS } from '../sequencer/sequencerTransportPolicy';
import { resolveSequencerLaneAudibility } from '../../audio/sequencerAudibility';

/** Open an actually enabled authored part; a deliberate prior focus is never rewritten. */
export function initialSynthPartIndex(state: SliderState, rememberedIndex?: number): number {
  if (typeof rememberedIndex === 'number' && Number.isInteger(rememberedIndex) && rememberedIndex >= 0 && rememberedIndex < SYNTH_LANE_ENABLED_KEYS.length) {
    return rememberedIndex;
  }
  const soundingPlayer = SYNTH_LANE_ENABLED_KEYS.findIndex((key, index) => state[key] === true
    && !resolveSequencerLaneAudibility(state, 'synth', index + 1).muted
    && (state.synthEuclideanMasterEnabled || state.synthSequencerFaces?.slots[index]?.mode === 'random'));
  if (soundingPlayer >= 0) return soundingPlayer;
  const enabled = SYNTH_LANE_ENABLED_KEYS.findIndex(key => state[key] === true);
  return enabled >= 0 ? enabled : 0;
}

/** Reset focus only at an explicit preset boundary, not on mute/morph/live updates. */
export function useSynthPartFocus(
  state: SliderState, presetVersion: number | undefined, activeTab: number,
  setActiveTab: Dispatch<SetStateAction<number>>, cursor?: { index: number; visited?: boolean },
) {
  const preferred = initialSynthPartIndex(state);
  const previous = useRef(presetVersion);
  useLayoutEffect(() => {
    const reset = presetVersion !== undefined && previous.current !== presetVersion;
    previous.current = presetVersion;
    const target = reset ? preferred : activeTab;
    if (cursor) { cursor.index = target; cursor.visited = true; }
    if (target !== activeTab) setActiveTab(target);
  }, [presetVersion, preferred, activeTab, setActiveTab, cursor]);
}

function normalizeKeyboardStepArray(steps?: number[]): number[] {
  return Array.from({ length: SYNTH_EUCLIDEAN_LANE_COUNT }, (_, index) => {
    const value = steps?.[index];
    return Number.isFinite(value) ? Math.max(0, Math.floor(value as number)) : 0;
  });
}

/**
 * Edit cursors follow a part. Queued audio indicators belong to the old lane
 * and must wait for fresh playback feedback after it moves.
 */
export function useSynthPartSelection(
  state: SliderState,
  presetVersion: number | undefined,
  setActiveTab: Dispatch<SetStateAction<number>>,
  initialKeyboardUiState?: SynthKeyboardUiState,
) {
  const [triggerKeyboardSteps, setTriggerKeyboardSteps] = useState<number[]>(() =>
    normalizeKeyboardStepArray(initialKeyboardUiState?.triggerSteps ?? initialKeyboardUiState?.sequenceSteps)
  );
  const [pitchKeyboardSteps, setPitchKeyboardSteps] = useState<number[]>(() =>
    normalizeKeyboardStepArray(initialKeyboardUiState?.pitchSteps)
  );
  const [expressionKeyboardSteps, setExpressionKeyboardSteps] = useState<number[]>(() =>
    normalizeKeyboardStepArray()
  );
  const [morphKeyboardSteps, setMorphKeyboardSteps] = useState<number[]>(() =>
    normalizeKeyboardStepArray()
  );
  const [distanceKeyboardSteps, setDistanceKeyboardSteps] = useState<number[]>(() =>
    normalizeKeyboardStepArray()
  );
  const [nudgeKeyboardSteps, setNudgeKeyboardSteps] = useState<number[]>(() =>
    normalizeKeyboardStepArray()
  );
  const [keyboardSequenceCursorTarget, setKeyboardSequenceCursorTarget] = useState<'trigger' | 'pitch'>(
    initialKeyboardUiState?.sequenceCursorTarget ?? 'pitch'
  );
  const [selectedArpSteps, setSelectedArpSteps] = useState(() => normalizeKeyboardStepArray());
  const [selectedDetailSteps, setSelectedDetailSteps] = useState(() => normalizeKeyboardStepArray());
  const cursor = usePerformanceSession()?.synth;
  const [notesSelections, setNotesSelections] = useState<number[][]>(() => cursor?.selections ?? SYNTH_EUCLIDEAN_LANE_NUMBERS.map(() => []));
  const notesUndoRef = useRef(cursor?.undo ?? new Map<string, NotesCell[][]>());
  const { synthSequencerFaces: faces, synthSequenceVariationBanks: banks } = state;
  const [selectedVariations, setSelectedVariations] = useState(() => cursor?.variations ?? initialVariations(banks));
  useLayoutEffect(() => {
    if (!cursor) return;
    cursor.selections = notesSelections;
    cursor.variations = selectedVariations;
    cursor.undo = notesUndoRef.current;
  }, [cursor, notesSelections, selectedVariations]);
  const [queuedVariations, setQueuedVariations] = useState<Array<SynthSequenceVariationId | null>>(
    () => SYNTH_EUCLIDEAN_LANE_NUMBERS.map(() => null));
  const previous = useRef({ faces, presetVersion });
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { faces, presetVersion };
    const reset = presetVersion !== undefined && before.presetVersion !== presetVersion;
    if (!reset && faces === before.faces) return;
    const order = reset ? faces.slots.map(() => -1) : previousPartIndices(before.faces, faces);
    if (order.every((from, i) => from === i)) return;
    const initial = initialVariations(banks);
    setSelectedVariations(values => order.map((from, i) => values[from] ?? initial[i]!));
    setQueuedVariations(values => order.map((from, i) => from === i ? values[i] ?? null : null));
    setNotesSelections(values => order.map(from => values[from] ?? []));
    for (const setSteps of [setSelectedDetailSteps, setSelectedArpSteps, setTriggerKeyboardSteps,
      setPitchKeyboardSteps, setExpressionKeyboardSteps, setMorphKeyboardSteps, setDistanceKeyboardSteps, setNudgeKeyboardSteps]) {
      setSteps(values => order.map(from => values[from] ?? 0));
    }
    if (reset) {
      notesUndoRef.current.clear();
      setKeyboardSequenceCursorTarget('pitch');
    } else {
      setActiveTab(index => order.includes(index) ? order.indexOf(index) : index);
      for (const key of notesUndoRef.current.keys()) {
        if (!faces.slots.some(slot => key.startsWith(slot.partId + ':'))) notesUndoRef.current.delete(key);
      }
    }
  }, [faces, banks, presetVersion, setActiveTab]);

  return {
    triggerKeyboardSteps, setTriggerKeyboardSteps, pitchKeyboardSteps, setPitchKeyboardSteps,
    expressionKeyboardSteps, setExpressionKeyboardSteps, morphKeyboardSteps, setMorphKeyboardSteps,
    distanceKeyboardSteps, setDistanceKeyboardSteps, nudgeKeyboardSteps, setNudgeKeyboardSteps,
    keyboardSequenceCursorTarget, setKeyboardSequenceCursorTarget, selectedArpSteps, setSelectedArpSteps,
    selectedDetailSteps, setSelectedDetailSteps, notesSelections, setNotesSelections, notesUndoRef,
    selectedVariations, setSelectedVariations, queuedVariations, setQueuedVariations,
  };
}
