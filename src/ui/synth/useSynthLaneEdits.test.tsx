import assert from 'node:assert/strict';
import test from 'node:test';
import { act, useReducer, useState } from 'react';
import { encodeSynthSequenceVariationBank } from '../../audio/product/synthSequenceVariationEncoder';
import { CoreProductSynthSequenceVariationSynchronizer } from '../../audio/product/host/CoreProductSynthSequenceVariationSynchronizer';
import { buildPresetVersionMetadata } from '../../presets/versionMetadataHelpers';
import { normalizePresetVersion } from '../../presets/presetUtils';
import { DEFAULT_STATE, type SliderState } from '../state';
import { mountProbe } from '../sequencer/mountSequencerProbe';
import { createDefaultSynthSequencerFaceState } from '../sequencer/sequencerModeTypes';
import { createEmptyStepOverrides } from '../sequencer/stepOverrideSerialization';
import type { UseEuclideanSequencerResult } from '../sequencer/useEuclideanSequencer';
import { useSynthPartSelection } from './useSynthPartSelection';
import { useSynthLaneEdits } from './useSynthLaneEdits';
import { inactiveNoteSteps, variationHitSteps } from '../sequencer/variationLaneProjection';

test('part six keeps lane edits during a queued switch, chain playback and preset reload', async () => {
  const pattern = [false, true, false, true];
  let state: SliderState = {
    ...DEFAULT_STATE,
    synthSequencerFaces: createDefaultSynthSequencerFaceState(),
    synthSequenceVariationBanks: Array(6).fill(null),
  };
  let version = 1;
  let edits!: ReturnType<typeof useSynthLaneEdits>;
  let selection!: ReturnType<typeof useSynthPartSelection>;
  let render!: () => void;
  function Probe() {
    [, render] = useReducer(n => n + 1, 0);
    const [activeTab, setActiveTab] = useState(5);
    selection = useSynthPartSelection(state, version, setActiveTab);
    edits = useSynthLaneEdits({
      state, presetVersion: version,
      onStateChange(change) {
        state = typeof change === 'function' ? change(state) : change;
        render();
      },
      onSelectChange: () => assert.fail('expected a functional update'),
    }, {
      activeTab, sequencerModels: Array(6).fill({ trigger: { steps: 4, pattern } }),
      clockDivs: Array(6).fill('1/4'), stepOverrides: createEmptyStepOverrides(6),
      subLaneStates: [], swings: [], linked: [], evolveConfigs: [], pitchSettings: [],
    } as unknown as UseEuclideanSequencerResult, selection);
    return null;
  }
  const cleanup = await mountProbe(Probe);
  const bank = () => state.synthSequenceVariationBanks![5]!;
  const sync = new CoreProductSynthSequenceVariationSynchronizer(6);
  const receipts: number[] = [];
  const send = async () => {
    sync.setTargetsFromState(state.synthSequenceVariationBanks!);
    await sync.sync(() => ({
      commitSynthSequenceVariationBank: async (index, target) => {
        assert.equal(index, 5);
        assert.ok(target);
        receipts.push(new DataView(encodeSynthSequenceVariationBank(target)).getUint32(28, true));
        return true;
      },
    }));
  };
  try {
    await act(() => edits.selectVariationForEdit(5, 'A'));
    assert.deepEqual(variationHitSteps(bank().variations.A!), [1, 3]);
    await act(() => {
      edits.variationEdits.laneState('pitch', { enabled: true, steps: 2, followTriggerHits: true });
      edits.variationEdits.step('pitch', 1, 7);
      edits.variationEdits.laneState('expression', { enabled: true, steps: 6, followTriggerHits: false });
      edits.variationEdits.step('expression', 5, 0.6);
      edits.variationEdits.laneState('ratchet', { enabled: true, steps: 6 });
      edits.variationEdits.triggerField('ratchet', 5, 3);
    });
    const first = bank().variations.A!;
    assert.deepEqual(first.lane.overrides.pitch?.[0], [0, 7]);
    assert.deepEqual(first.lane.overrides.expression?.[0], [1, 1, 1, 1, 1, 0.6]);
    assert.deepEqual(first.lane.overrides.ratchet?.[0], [1, 1, 1, 1, 1, 3]);
    await send();
    await act(() => edits.selectVariationForEdit(5, 'B'));
    assert.equal(selection.queuedVariations[5], 'B');
    await act(() => {
      edits.updateVariationTrigger(5, 2);
      edits.resizeActiveVariation(6);
      edits.updateActiveVariationClock('1/8');
      edits.updateActiveVariationSwing(0.25);
      edits.editEvolveConfig(cfg => ({ ...cfg, enabled: true }));
      edits.editEvolveConfig(cfg => ({ ...cfg, everyBars: 8, writeOffset: 3, mutationMode: 'strict' }));
      edits.editNotesLane({ direction: 'reverse' });
    });
    assert.equal(bank().variations.A, first);
    assert.equal(bank().phraseBeats, 3);
    await send();
    await act(() => edits.toggleVariationChain());
    assert.equal(bank().phraseBeats, 7);
    await send();
    assert.deepEqual(receipts, [0, 1, 1]);
    await act(() => edits.selectVariationForEdit(5, 'A'));
    assert.equal(bank().playVariation, 1);
    const metadata = buildPresetVersionMetadata({ synthSequenceVariationBanks: state.synthSequenceVariationBanks });
    const loaded = normalizePresetVersion(JSON.parse(JSON.stringify({
      v: 1, note: 'live edits', timestamp: Date.now(), data: state, ...metadata,
    })))!;
    const before = encodeSynthSequenceVariationBank(bank());
    const staleDrag = edits.variationEdits.step;
    assert.ok(loaded.synthSequenceVariationBanks);
    state = { ...state, synthSequenceVariationBanks: loaded.synthSequenceVariationBanks };
    version++;
    await act(() => render());
    assert.equal(edits.selectedVariationId, 'B');
    await act(() => staleDrag('pitch', 0, 9));
    assert.equal(selection.queuedVariations[5], null);
    assert.deepEqual(encodeSynthSequenceVariationBank(bank()), before);
    assert.equal(edits.selectedVariation?.lane.state.swing, 0.25);
    assert.equal(edits.activeEvolveConfig?.enabled, true);
    assert.equal(edits.activeEvolveConfig?.everyBars, 8);
    assert.equal(edits.activeEvolveConfig?.writeOffset, 3);
    assert.equal(edits.activeEvolveConfig?.mutationMode, 'strict');
    assert.equal(edits.selectedVariation?.notesLane.direction, 'reverse');
    assert.deepEqual(variationHitSteps(edits.selectedVariation!), [2]);
    await act(() => edits.toggleVariationChain());
    assert.equal(bank().phraseBeats, 3);
    await act(() => edits.selectVariationForEdit(5, 'A'));
    assert.equal(bank().phraseBeats, 4);
    assert.equal(edits.activeEvolveConfig?.enabled, false);
    assert.equal(bank().variations.A?.lane.overrides.pitch?.[0]?.[1], 7);
    await act(() => edits.variationEdits.pitchSettings({ mode: 'notes', root: 60, scale: 'Major' }));
    await act(() => edits.writeVariationNote(0, 67, true));
    assert.deepEqual(variationHitSteps(bank().variations.A!), [0, 1, 3]);
    assert.equal(bank().variations.A!.lane.overrides.pitch?.[0]?.[0], 4);
    await act(() => edits.adjustVariationValue('expression', 5, -1, false));
    assert.equal(bank().variations.A!.lane.overrides.expression?.[0]?.[5], 0.55);
    await act(() => edits.adjustVariationValue('trigger', 0, -1, true));
    assert.equal(bank().variations.A!.lane.overrides.probability?.[0]?.[0], 0.8);
    await act(() => edits.variationEdits.step('pitch', 1, 48));
    assert.equal(bank().variations.A!.lane.overrides.pitch?.[0]?.[1], 28);
    await send();
    assert.deepEqual(state.synthSequenceVariationBanks?.slice(0, 5), Array(5).fill(null));
    const active = bank();
    await act(() => edits.updateVariationTrigger(1, 0));
    assert.equal(bank(), active);
    assert.deepEqual(variationHitSteps(state.synthSequenceVariationBanks[1]!.variations.A!), [0, 1, 3]);

    // A two-cell Notes lane shares a note across the first and third odd triggers.
    await act(() => edits.editNotesLane({ length: 2, advance: 'steps' }));
    const shared = bank().variations.A!.cells[1];
    await act(() => edits.updateVariationTrigger(5, 1));
    assert.equal(bank().variations.A!.cells[1], shared);
    await act(() => edits.editNotesLane({ length: 4, advance: 'hits', direction: 'reverse' }));
    const lastNote = bank().variations.A!.cells[3];
    await act(() => edits.updateVariationTrigger(5, 3));
    assert.equal(bank().variations.A!.cells[3], lastNote);
    assert.equal(bank().variations.A!.cells[2]?.kind, 'rest');
    // A one-to-one reverse lane can enable two written notes without
    // moving either chord or touching the other, already active steps.
    await act(() => edits.editNotesCells(cells => cells.map((cell, i) => i < 4
      ? { ...cell, kind: 'harmony', intervals: [{ midi: i, velocity: 1 }] } : cell)));
    const written = bank().variations.A!;
    assert.equal(inactiveNoteSteps(written).size, 0, 'Hits must stay independent');
    await act(() => edits.enableNoteSteps([0, 1, 2, 3]));
    assert.deepEqual(variationHitSteps(bank().variations.A!), [0]);
    await act(() => edits.editNotesLane({ advance: 'steps', length: 2 }));
    assert.equal(inactiveNoteSteps(bank().variations.A!).size, 0, 'shared cells have multiple possible owners');
    await act(() => edits.editNotesLane({ length: 4 }));
    assert.deepEqual([...inactiveNoteSteps(bank().variations.A!)], [[2, 1], [1, 2], [0, 3]]);
    await act(() => edits.enableNoteSteps([0, 2, 3]));
    assert.deepEqual(variationHitSteps(bank().variations.A!), [0, 1, 3]);
    assert.deepEqual(bank().variations.A!.cells, written.cells);
  } finally {
    await cleanup();
  }
});
