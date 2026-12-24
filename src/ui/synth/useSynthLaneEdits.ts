import { useCallback, useLayoutEffect, useRef } from 'react';
import { SCALES, semitoneToScaleDegree } from '../../audio/drumSeqTypes';
import type { ClockDivision } from '../../audio/drumSeqTypes';
import { sequencerClockDivisionToNumericValue } from '../../audio/sequencerClockDivisions';
import type { NotesDrag } from './useNotesCellDrag';
import { cloneNotesCell, pushNotesUndo } from '../sequencer/notesCellEdits';
import { clampNudge } from '../sequencer/nudgeTiming';
import { copySequenceLaneForPreset, copySequenceLaneStateForPreset } from '../sequencer/sequencePresetLane';
import { clampEuclideanSubLaneSteps, clampEuclideanTriggerSteps } from '../sequencer/sequencerLimits';
import { serializeStepOverrides } from '../sequencer/stepOverrideSerialization';
import { editSynthPartBank } from '../sequencer/synthPartEditing';
import {
  createDefaultNotesLane, createPlainNotesCell, createRestNotesCell, editVariationTiming, notesLaneCellIndex,
  rotateSynthSequenceVariation, selectSynthSequenceVariationInBank, withVariationPlaybackTiming, writeSynthSequenceVariation,
  SYNTH_NOTES_CELL_COUNT, SYNTH_SEQUENCE_VARIATION_SCHEMA_VERSION, variationLaneValuesAfterTriggerToggle,
  type NotesCell, type NotesLane, type SynthSequenceVariation, type SynthSequenceVariationBank,
  type SynthSequenceVariationId,
} from '../sequencer/synthSequenceVariations';
import {
  createBitmapTriggerClip, deserializeTriggerClip, resolveTriggerClip, serializeTriggerClip, setTriggerClipStep,
} from '../sequencer/triggerClip';
import { createDefaultEvolveConfig, type EvolveConfig, type UseEuclideanSequencerResult } from '../sequencer/useEuclideanSequencer';
import type { SynthVariationLaneEdits } from '../sequencer/PartLaneStack';
import type { SynthPageProps } from './SynthPage';
import type { useSynthPartSelection } from './useSynthPartSelection';
import { inactiveNoteSteps, variationHitLaneValues, variationTriggerPattern, type VariationValueLane } from '../sequencer/variationLaneProjection';

function variationForBankClock(variation: SynthSequenceVariation, clockDiv: ClockDivision): SynthSequenceVariation {
  const stepBeats = 4 / sequencerClockDivisionToNumericValue(clockDiv, 8);
  return {
    ...variation,
    spanBeats: variation.steps * stepBeats,
    lane: { ...variation.lane, state: { ...variation.lane.state, clockDiv } },
  };
}

/** Keep cells attached to their owner when a trigger is switched on or off. */
function variationCellsAfterTriggerToggle(
  variation: SynthSequenceVariation,
  oldPattern: readonly boolean[],
  nextPattern: readonly boolean[],
  step: number,
  desired: boolean,
): NotesCell[] {
  const plain = createPlainNotesCell(variation.lane, variation.spanBeats / Math.max(1, variation.steps));
  const cells = [...variation.cells];
  const lane = variation.notesLane;
  const ownerAt = (position: number) => notesLaneCellIndex(lane, position);
  if (lane.advance === 'hits') {
    const oldHits = oldPattern.flatMap((hit, index) => hit ? [index] : []);
    const nextHits = nextPattern.flatMap((hit, index) => hit ? [index] : []);
    // A wrapping lane shares cells across multiple triggers. Preserve the sequence
    // when the same cell would otherwise be reassigned to competing owners.
    if (Math.max(oldHits.length, nextHits.length) > lane.length) {
      if (!desired) return cells;
      const owner = ownerAt(nextHits.indexOf(step));
      if (cells[owner]?.kind === 'rest') cells[owner] = plain;
      return cells;
    }
    nextHits.forEach((hitStep, ordinal) => {
      const oldOrdinal = oldHits.indexOf(hitStep);
      cells[ownerAt(ordinal)] = oldOrdinal >= 0 ? variation.cells[ownerAt(oldOrdinal)] ?? plain : plain;
    });
    if (oldHits.length > nextHits.length) cells[ownerAt(nextHits.length)] = createRestNotesCell();
    return cells;
  }
  const owner = ownerAt(step);
  if (!desired && nextPattern.some((hit, index) => hit && ownerAt(index) === owner)) return cells;
  const existing = cells[owner];
  cells[owner] = !desired ? createRestNotesCell() : existing && existing.kind !== 'rest' ? existing : plain;
  return cells;
}

type EditorProps = Pick<SynthPageProps, 'state' | 'onSelectChange' | 'onStateChange' | 'presetVersion'>;

/** Capture the part and edit destination at dispatch, then apply edits against the latest bank. */
export function useSynthLaneEdits(
  { state, onSelectChange, onStateChange, presetVersion }: EditorProps,
  seq: UseEuclideanSequencerResult,
  { selectedVariations, setSelectedVariations, setQueuedVariations, notesUndoRef, setNotesSelections }: ReturnType<typeof useSynthPartSelection>,
) {
  const { activeTab } = seq;
  const livePreset = useRef(presetVersion);
  useLayoutEffect(() => { livePreset.current = presetVersion; }, [presetVersion]);
  const slot = state.synthSequencerFaces.slots[activeTab];
  const savedVariationBank = state.synthSequenceVariationBanks?.[activeTab] ?? null;
  const activeVariationBank = slot?.mode === 'euclid' ? savedVariationBank : null;
  const selectedVariationId = selectedVariations[activeTab] ?? 'A';
  const selectedVariation = activeVariationBank?.variations[selectedVariationId] ?? null;
  const activeVariationClockDiv = selectedVariation?.lane.state.clockDiv ?? activeVariationBank?.clockDiv ?? seq.clockDivs[activeTab];
  const notesUndoKey = `${slot?.partId}:${selectedVariationId}`;
  const canUndoNotes = (notesUndoRef.current.get(notesUndoKey)?.length ?? 0) > 0;

  const createVariationBankFromCurrentLane = useCallback((laneIdx: number): SynthSequenceVariationBank => {
    const model = seq.sequencerModels[laneIdx];
    const steps = clampEuclideanTriggerSteps(model?.trigger.steps ?? 16);
    const clockDiv = seq.clockDivs[laneIdx] ?? '1/16';
    const stepBeats = 4 / sequencerClockDivisionToNumericValue(clockDiv, 8);
    const phraseBeats = steps * stepBeats;
    const overrides = serializeStepOverrides(copySequenceLaneForPreset(seq.stepOverrides, laneIdx)) ?? {};
    const pattern = (model?.trigger.pattern ?? []).slice(0, steps);
    // Freeze the currently audible pattern into the new bank. A generated
    // Euclidean lane may have no serialized bitmap yet; carrying only its
    // legacy parameters would make the first printed variation appear empty.
    overrides.triggerClips = [serializeTriggerClip(createBitmapTriggerClip({
      steps,
      bits: Array.from({ length: steps }, (_, index) => Boolean(pattern[index])),
      origin: 'manual',
      label: 'Variation source',
    }))];
    const variation: SynthSequenceVariation = {
      id: 'A',
      steps,
      spanBeats: phraseBeats,
      lane: {
        overrides,
        state: copySequenceLaneStateForPreset({
          laneIdx,
          subLaneStates: seq.subLaneStates,
          clockDivs: seq.clockDivs,
          swings: seq.swings,
          linked: seq.linked,
          evolveConfigs: seq.evolveConfigs,
          pitchSettings: seq.pitchSettings,
        }),
      },
      notesLane: createDefaultNotesLane(steps),
      cells: Array.from({ length: SYNTH_NOTES_CELL_COUNT }, () => createRestNotesCell()),
    };
    variation.cells = variation.cells.map((cell, step) => (
      step < steps && pattern[step] ? createPlainNotesCell(variation.lane, stepBeats) : cell
    ));
    return {
      schemaVersion: SYNTH_SEQUENCE_VARIATION_SCHEMA_VERSION,
      phraseBeats,
      clockDiv,
      chainEnabled: false,
      playVariation: 0,
      chainOrder: ['A'],
      variations: { A: variation },
    };
  }, [seq]);

  const createEmptyVariationForLane = useCallback((laneIdx: number, id: SynthSequenceVariationId): SynthSequenceVariation => {
    const bank = createVariationBankFromCurrentLane(laneIdx);
    const base = bank.variations.A!;
    const emptyOverrides = { ...base.lane.overrides };
    emptyOverrides.triggerClips = [serializeTriggerClip(createBitmapTriggerClip({
      steps: base.steps,
      bits: Array.from({ length: base.steps }, () => false),
      origin: 'manual',
      label: `Variation ${id}`,
    }))];
    emptyOverrides.triggerToggles = [[]];
    emptyOverrides.pitch = [[]];
    emptyOverrides.expression = [[]];
    emptyOverrides.nudge = [[]];
    return {
      ...base,
      id,
      lane: { ...base.lane, overrides: emptyOverrides },
      notesLane: createDefaultNotesLane(base.steps),
      cells: Array.from({ length: SYNTH_NOTES_CELL_COUNT }, () => createRestNotesCell()),
    };
  }, [createVariationBankFromCurrentLane]);

  const updateSynthVariationBank = useCallback((
    laneIdx: number,
    updater: (bank: SynthSequenceVariationBank | null) => SynthSequenceVariationBank | null,
  ) => {
    const partId = state.synthSequencerFaces.slots[laneIdx]?.partId;
    if (!partId || livePreset.current !== presetVersion || state.synthSequencerFaces.slots[laneIdx]?.mode !== 'euclid') return;
    if (onStateChange) {
      onStateChange(previous => previous.synthSequencerFaces.slots[laneIdx]?.mode === 'euclid'
        ? editSynthPartBank(previous, laneIdx, partId, updater) : previous);
      return;
    }
    const next = editSynthPartBank(state, laneIdx, partId, updater);
    if (next !== state) onSelectChange('synthSequenceVariationBanks', next.synthSequenceVariationBanks);
  }, [onSelectChange, onStateChange, state, presetVersion]);

  const recallVariation = useCallback((laneIdx: number, variation: SynthSequenceVariation, clockDiv: ClockDivision): boolean => {
    const slot = state.synthSequencerFaces.slots[laneIdx];
    if (!slot?.partId || slot.mode !== 'euclid' || livePreset.current !== presetVersion) return false;
    const id = selectedVariations[laneIdx] ?? 'A';
    updateSynthVariationBank(laneIdx, bank => writeSynthSequenceVariation(bank, { ...variation, id }, clockDiv));
    return true;
  }, [presetVersion, selectedVariations, state.synthSequencerFaces.slots, updateSynthVariationBank]);

  const selectVariationForEdit = useCallback((laneIdx: number, variation: SynthSequenceVariationId) => {
    setSelectedVariations(current => current.map((value, index) => index === laneIdx ? variation : value));
    const existing = state.synthSequenceVariationBanks?.[laneIdx];
    if (existing?.chainEnabled && existing.variations[variation]) return;
    updateSynthVariationBank(laneIdx, current => {
      const bank = current ?? createVariationBankFromCurrentLane(laneIdx);
      if (bank.variations[variation]) {
        return bank.chainEnabled ? current : selectSynthSequenceVariationInBank(bank, variation);
      }
      const empty = variationForBankClock(createEmptyVariationForLane(laneIdx, variation), bank.clockDiv);
      const variations = { ...bank.variations, [variation]: empty };
      return selectSynthSequenceVariationInBank(withVariationPlaybackTiming({
        ...bank,
        variations,
        chainOrder: bank.chainOrder.includes(variation) ? bank.chainOrder : [...bank.chainOrder, variation],
      }), variation);
    });
    // The bank owns selection. Audio feedback confirms what is sounding.
    setQueuedVariations(current => current.map((value, index) => index === laneIdx ? variation : value));
  }, [createEmptyVariationForLane, createVariationBankFromCurrentLane, state.synthSequenceVariationBanks, updateSynthVariationBank, setQueuedVariations, setSelectedVariations]);

  const toggleVariationChain = () => updateSynthVariationBank(activeTab, bank => {
    if (!bank || !bank.chainOrder.length) return bank;
    return withVariationPlaybackTiming({ ...bank, chainEnabled: !bank.chainEnabled });
  });

  function editSelected(edit: (variation: SynthSequenceVariation) => SynthSequenceVariation) {
    updateSynthVariationBank(activeTab, current => {
      const bank = current ?? createVariationBankFromCurrentLane(activeTab);
      const variation = bank.variations[selectedVariationId]
        ?? variationForBankClock(createEmptyVariationForLane(activeTab, selectedVariationId), bank.clockDiv);
      const next = edit(variation);
      if (next === variation) return current;
      if (next.spanBeats !== variation.spanBeats || !bank.variations[selectedVariationId]) {
        return editVariationTiming(bank, next);
      }
      return { ...bank, variations: { ...bank.variations, [selectedVariationId]: next } };
    });
  }

  function updateVariationTrigger(index: number, step: number) {
    const id = selectedVariations[index] ?? 'A';
    updateSynthVariationBank(index, current => {
      const bank = current ?? createVariationBankFromCurrentLane(index);
      const variation = bank.variations[id];
      if (!variation) return current;
      const next = editTrigger(variation, step);
      if (next === variation) return current;
      return { ...bank, variations: { ...bank.variations, [id]: next } };
    });
  }

  function editTrigger(variation: SynthSequenceVariation, safeStep: number, nextValue?: boolean) {
    if (!Number.isInteger(safeStep) || safeStep < 0 || safeStep >= variation.steps) return variation;
    const pattern = variationTriggerPattern(variation);
    const desired = nextValue ?? !Boolean(pattern[safeStep]);
    if (desired === pattern[safeStep]) return variation;
    const currentClip = deserializeTriggerClip(variation.lane.overrides.triggerClips?.[0])
      ?? createBitmapTriggerClip({ steps: variation.steps, bits: pattern, origin: 'manual', label: `Variation ${variation.id}` });
    const nextClip = setTriggerClipStep(currentClip, safeStep, desired);
    const nextPattern = resolveTriggerClip(nextClip);
    const overrides = { ...variation.lane.overrides, triggerClips: [serializeTriggerClip(nextClip)], triggerToggles: [[]] };
    for (const field of ['pitch', 'expression', 'morph', 'distance', 'nudge'] as const) {
      const previousValues = variation.lane.overrides[field]?.[0] ?? [];
      const compactToHits = variation.lane.state.subLaneStates?.[field]?.followTriggerHits === true;
      overrides[field] = [variationLaneValuesAfterTriggerToggle(
        previousValues,
        pattern,
        nextPattern,
        compactToHits,
        field === 'expression' ? 1 : 0,
      )];
    }
    const cells = variationCellsAfterTriggerToggle(variation, pattern, nextPattern, safeStep, desired);

    return { ...variation, lane: { ...variation.lane, overrides }, cells };
  }

  // The editor supplies the index in this lane, even when it advances on hits
  // or is longer than the trigger grid. Playback maps hits to these cells.
  function editValue(variation: SynthSequenceVariation, field: VariationValueLane, index: number, value: number) {
    const { lane } = variation;
    const length = lane.state.subLaneStates?.[field]?.steps ?? variation.steps;
    if (!Number.isInteger(index) || index < 0 || index >= length || !Number.isFinite(value)) return variation;
    const values = variationHitLaneValues(variation, field, Math.max(length, lane.overrides[field]?.[0]?.length ?? 0));
    if (field === 'pitch') {
      // The wire format caps both the stored degree and its resolved offset at four octaves.
      const settings = lane.state.pitchSettings;
      const limit = settings?.mode === 'notes' ? 4 * (SCALES[settings.scale] ?? SCALES.Major).length : 48;
      values[index] = Math.max(-limit, Math.min(limit, Math.round(value)));
    } else {
      values[index] = field === 'nudge' ? clampNudge(value) : Math.max(0, Math.min(1, value));
    }
    return { ...variation, lane: { ...lane, overrides: { ...lane.overrides, [field]: [values] } } };
  }

  /** Typing into a trigger creates its note and writes pitch in one bank update. */
  function writeVariationNote(index: number, midi: number, atTrigger: boolean) {
    editSelected(current => {
      const pitch = current.lane.state.subLaneStates?.pitch;
      const settings = current.lane.state.pitchSettings;
      if (!pitch?.enabled || settings?.mode === 'noteRange') return current;
      const variation = atTrigger ? editTrigger(current, index, true) : current;
      const ordinal = atTrigger && pitch.followTriggerHits
        ? variationTriggerPattern(variation).slice(0, index).filter(Boolean).length : index;
      const offset = midi - (settings?.root ?? 60);
      const value = settings?.mode === 'notes'
        ? semitoneToScaleDegree(offset, SCALES[settings.scale] ?? SCALES.Major) : offset;
      return editValue(variation, 'pitch', ordinal % pitch.steps, value);
    });
  }

  function adjustVariationValue(field: VariationValueLane | 'trigger', index: number, direction: 1 | -1, coarse: boolean) {
    if (!selectedVariation) return;
    const { lane } = selectedVariation;
    if (field === 'pitch' && lane.state.pitchSettings?.mode === 'noteRange') return;
    const key = field === 'trigger' ? 'probability' : field;
    const length = lane.state.subLaneStates?.[key]?.steps ?? selectedVariation.steps;
    const cell = index % length;
    const value = field === 'trigger' ? lane.overrides.probability?.[0]?.[cell] ?? 1
      : variationHitLaneValues(selectedVariation, field, length)[cell] ?? 0;
    const delta = field === 'pitch' ? (coarse ? 4 : 1)
      : field === 'morph' ? (coarse ? 0.1 : 0.025)
      : field === 'distance' ? (coarse ? 0.1 : 0.05)
      : coarse ? 0.2 : 0.05;
    const next = Math.round((value + direction * delta) * 40) / 40;
    if (field === 'trigger') variationEdits.triggerField('probability', cell, Math.max(0, Math.min(1, next)));
    else variationEdits.step(field, cell, next);
  }

  const variationEdits: SynthVariationLaneEdits = {
    step(field, index, value) {
      editSelected(variation => editValue(variation, field, index, value));
    },
    triggerField(field, step, value) {
      editSelected(variation => {
        const { lane } = variation;
        const states = lane.state.subLaneStates;
        const steps = states?.[field]?.steps ?? variation.steps;
        if (!Number.isInteger(step) || step < 0 || step >= steps) return variation;
        const overrides = { ...lane.overrides };
        if (field === 'trigCondition') {
          if (!Array.isArray(value)) return variation;
          const values = [...(overrides.trigCondition?.[0] ?? [])];
          while (values.length < steps) values.push([1, 1]);
          values[step] = value;
          overrides.trigCondition = [values];
        } else {
          if (Array.isArray(value)) return variation;
          const values = [...(overrides[field]?.[0] ?? [])];
          while (values.length < steps) values.push(1);
          values[step] = value;
          overrides[field] = [values];
        }
        const sub = { steps, direction: 'forward' as const, followTriggerHits: false, ...states?.[field], enabled: true };
        const state = { ...lane.state, subLaneStates: { ...states, [field]: sub } };
        return { ...variation, lane: { ...lane, overrides, state } };
      });
    },
    laneState(field, patch) {
      editSelected(variation => {
        const { lane } = variation;
        const states = lane.state.subLaneStates;
        const current = states?.[field] ?? { enabled: false, steps: 1, direction: 'forward' as const };
        const state = { ...lane.state, subLaneStates: { ...states, [field]: { ...current, ...patch } } };
        return { ...variation, lane: { ...lane, state } };
      });
    },
    pitchSettings(patch) {
      editSelected(variation => {
        const { lane } = variation;
        const current = lane.state.pitchSettings ?? { mode: 'notes', root: 60, scale: 'Chromatic' };
        const state = { ...lane.state, pitchSettings: { ...current, ...patch } };
        return { ...variation, lane: { ...lane, state } };
      });
    },
  };

  function updateActiveVariationClock(clockDiv: ClockDivision) {
    if (!activeVariationBank) return seq.setClockDiv(activeTab, clockDiv);
    editSelected(variation => variationForBankClock(variation, clockDiv));
  }

  function resizeActiveVariation(steps: number) {
    const nextSteps = clampEuclideanTriggerSteps(steps);
    if (!activeVariationBank) return seq.setParam(activeTab, 'Steps', nextSteps);
    editSelected(current => {
      const currentPattern = variationTriggerPattern(current);
      const nextPattern = Array.from({ length: nextSteps }, (_, index) => Boolean(currentPattern[index]));
      const stepBeats = 4 / sequencerClockDivisionToNumericValue(current.lane.state.clockDiv ?? activeVariationBank.clockDiv, 8);
      return {
        ...current,
        steps: nextSteps,
        spanBeats: nextSteps * stepBeats,
        lane: {
          ...current.lane,
          overrides: {
            ...current.lane.overrides,
            triggerClips: [serializeTriggerClip(createBitmapTriggerClip({
              steps: nextSteps,
              bits: nextPattern,
              origin: 'manual',
              label: `Variation ${current.id}`,
            }))],
          },
        },
        // A Notes lane that tracked the step count keeps tracking it.
        notesLane: current.notesLane.advance === 'steps' && current.notesLane.length === current.steps
          ? { ...current.notesLane, length: nextSteps }
          : current.notesLane,
      };
    });
  }

  function rotateActiveVariation(delta: number) {
    if (!activeVariationBank) return seq.rotateSequence(activeTab, delta < 0 ? -1 : 1);
    editSelected(variation => rotateSynthSequenceVariation(variation, delta));
  }

  function updateActiveVariationSwing(swing: number) {
    if (!activeVariationBank) return seq.setSwing(activeTab, swing);
    editSelected(({ lane, ...rest }) => ({ ...rest, lane: { ...lane, state: { ...lane.state, swing } } }));
  }

  // Print deliberately clears Evolve. A printed take must not inherit the
  // generator's enabled flag or write changes into its underlying Steps lane.
  const activeEvolveConfig = activeVariationBank
    ? selectedVariation?.lane.state.evolveConfig ?? createDefaultEvolveConfig('synth')
    : seq.evolveConfigs[activeTab];
  function editEvolveConfig(edit: (config: EvolveConfig) => EvolveConfig) {
    if (!activeVariationBank) {
      seq.setEvolveConfigs(configs => configs.map((config, index) => index === activeTab ? edit(config) : config));
      return;
    }
    editSelected(variation => {
      const { lane } = variation;
      const evolveConfig = edit(lane.state.evolveConfig ?? createDefaultEvolveConfig('synth'));
      return { ...variation, lane: { ...lane, state: { ...lane.state, evolveConfig } } };
    });
  }

  function editNotesCells(
    edit: (cells: NotesCell[], variation: SynthSequenceVariation) => NotesCell[] | null,
    options: { undoable?: boolean } = {},
  ) {
    editSelected(variation => {
      const cells = edit(variation.cells, variation);
      if (!cells || cells === variation.cells) return variation;
      if (options.undoable !== false) {
        notesUndoRef.current.set(notesUndoKey, pushNotesUndo(notesUndoRef.current.get(notesUndoKey) ?? [], variation.cells));
      }
      return { ...variation, cells };
    });
  }

  function dragNotesCells({ from, to, range }: NotesDrag) {
    if (!range) editNotesCells(cells => {
      const source = cells[from];
      if (!source || source.kind === 'rest') return null;
      const next = cells.slice();
      next[to] = cloneNotesCell(source);
      return next;
    });
    setNotesSelections(current => current.map((selection, lane) => {
      if (lane !== activeTab) return selection;
      if (!range) return [to];
      const indices = selection.filter(i => i < Math.min(from, to) || i > Math.max(from, to));
      for (let i = from; i !== to; i += Math.sign(to - from)) indices.push(i);
      return [...indices, to];
    }));
  }

  function enableNoteSteps(indices: readonly number[]) {
    editSelected(variation => {
      const inactive = inactiveNoteSteps(variation);
      let next = variation;
      for (const index of indices) {
        const step = inactive.get(index);
        if (step != null) next = editTrigger(next, step, true);
      }
      return next;
    });
  }

  function editNotesLane(patch: Partial<NotesLane>) {
    editSelected(variation => {
      const length = patch.length == null ? variation.notesLane.length : clampEuclideanSubLaneSteps(patch.length);
      return { ...variation, notesLane: { ...variation.notesLane, ...patch, length } };
    });
  }

  function undoNotesCells() {
    const stack = notesUndoRef.current.get(notesUndoKey) ?? [];
    const previous = stack[stack.length - 1];
    if (!previous || !selectedVariation) return;
    notesUndoRef.current.set(notesUndoKey, stack.slice(0, -1));
    editNotesCells(() => previous, { undoable: false });
  }

  return {
    activeVariationBank, savedVariationBank, selectedVariationId, selectedVariation, activeVariationClockDiv,
    createVariationBankFromCurrentLane, selectVariationForEdit, toggleVariationChain, recallVariation, variationEdits,
    writeVariationNote, adjustVariationValue, updateVariationTrigger, updateActiveVariationClock, resizeActiveVariation, rotateActiveVariation,
    updateActiveVariationSwing, activeEvolveConfig, editEvolveConfig, editNotesCells, dragNotesCells, editNotesLane, enableNoteSteps, canUndoNotes, undoNotesCells,
  };
}
