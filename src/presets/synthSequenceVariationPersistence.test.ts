import { decodeCurrentPresetEntry as decodePrintedEnginePreset } from './currentPresetSchema';
import { EUCLIDEAN_PATTERN_SYNTH_VARIATION_KEY as PRINTED_KEY } from './euclideanPatternBank';
import { copySequenceLaneStateForPreset as makePrintedLaneState } from '../ui/sequencer/sequencePresetLane';
import {
  createDefaultNotesLane as makePrintedNotesLane,
  createRestNotesCell as makePrintedRest,
  writeSynthSequenceVariation as writePrintedPresetVariation,
} from '../ui/sequencer/synthSequenceVariations';
import printedPresetAssert from 'node:assert/strict';
import printedPresetTest from 'node:test';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_STATE,
  decodeStateFromUrl,
  encodeStateToUrl,
  type SliderState,
} from '../ui/state';
import { autoPrintSynthSequenceVariation, normalizeSynthSequenceVariationBank } from '../ui/sequencer/synthSequenceVariations';
import {
  applySequencerContentComponents,
  buildSequencerContentGroup,
} from './sequencerContent';
import { buildPresetVersionMetadata } from './versionMetadataHelpers';
import { normalizePresetVersion } from './presetUtils';

function bank() {
  const result = autoPrintSynthSequenceVariation({
    phraseBeats: 4,
    baseLane: { overrides: {}, state: {} },
    notes: [{ onsetBeats: 0.25, durationBeats: 0.5, pitch: 60, velocity: 1 }],
    targetVariation: 'A',
    bank: null,
  });
  assert.ok(result.bank);
  // The app prints from a complete lane state; loading adds the lane states a bare fixture lacks.
  return normalizeSynthSequenceVariationBank(result.bank)!;
}

test('variation banks round-trip through URL and preset metadata', () => {
  const source: SliderState = {
    ...DEFAULT_STATE,
    synthSequenceVariationBanks: [bank(), null, null, null, null, null],
  };
  const loaded = decodeStateFromUrl(`?${encodeStateToUrl(source)}`);
  assert.ok(loaded);
  assert.deepEqual(loaded.synthSequenceVariationBanks, source.synthSequenceVariationBanks);

  const metadata = buildPresetVersionMetadata({ synthSequenceVariationBanks: source.synthSequenceVariationBanks });
  assert.deepEqual(metadata?.synthSequenceVariationBanks, source.synthSequenceVariationBanks);
  const version = normalizePresetVersion({
    v: 1,
    note: 'variation bank',
    timestamp: Date.now(),
    data: JSON.parse(JSON.stringify(source)),
    ...metadata,
  });
  assert.ok(version);
  assert.deepEqual(version.synthSequenceVariationBanks, source.synthSequenceVariationBanks);
});

test('variation bank is a portable sequencer content component', () => {
  const source: SliderState = {
    ...DEFAULT_STATE,
    synthSequenceVariationBanks: [bank(), null, null, null, null, null],
  };
  const metadata = buildPresetVersionMetadata({ synthSequenceVariationBanks: source.synthSequenceVariationBanks });
  const group = buildSequencerContentGroup({ state: source, metadata, kind: 'synth', laneIndex: 0 });
  const component = group.components.find((candidate) => candidate.componentSlot === 'variation');
  assert.ok(component);
  assert.equal(component.contentType, 'sequencerVariation');
  const applied = applySequencerContentComponents({
    state: { ...DEFAULT_STATE, synthSequenceVariationBanks: [null, null, null, null] },
    metadata: {},
    kind: 'synth',
    laneIndex: 0,
    components: [component],
  });
  const appliedStateBanks = applied.statePatch.synthSequenceVariationBanks as typeof source.synthSequenceVariationBanks;
  assert.deepEqual(appliedStateBanks?.[0], source.synthSequenceVariationBanks[0]);
  assert.deepEqual(applied.metadata.synthSequenceVariationBanks?.[0], source.synthSequenceVariationBanks[0]);
});

printedPresetTest('the engine sequence contract keeps a single printed variation without allowing it on other scopes', () => {
  const pattern = writePrintedPresetVariation(null, {
    id: 'B', steps: 16, spanBeats: 8 / 3,
    lane: { overrides: {}, state: makePrintedLaneState({
      laneIdx: 0, subLaneStates: [], clockDivs: ['1/16T'], swings: [], linked: [], evolveConfigs: [], pitchSettings: [],
    }) },
    notesLane: makePrintedNotesLane(16),
    cells: Array.from({ length: 32 }, () => makePrintedRest()),
  }, '1/16T');
  const data = { euclideanPatternSteps: 16, [PRINTED_KEY]: pattern };
  const entry = {
    type: 'engine', scope: 'euclideanPattern', name: 'Printed control', author: 'user',
    createdAt: 0, updatedAt: 0, currentVersion: 1,
    versions: [{ v: 1, timestamp: 0, note: '', data }],
  };
  printedPresetAssert.deepEqual(decodePrintedEnginePreset(entry).versions[0]?.data[PRINTED_KEY], pattern);
  printedPresetAssert.throws(() => decodePrintedEnginePreset({ ...entry, scope: 'lead1' }), /not part of the current preset contract/);
  printedPresetAssert.throws(() => decodePrintedEnginePreset({
    ...entry, versions: [{ ...entry.versions[0], data: { ...data, [PRINTED_KEY]: { ...pattern, playVariation: 0 } } }],
  }), /one playable Synth variation/);
  printedPresetAssert.throws(() => decodePrintedEnginePreset({
    ...entry, versions: [{ ...entry.versions[0], data: { ...data, [PRINTED_KEY]: {
      ...pattern, variations: { ...pattern.variations, C: { ...pattern.variations.B, id: 'C' } },
    } } }],
  }), /one playable Synth variation/);
  printedPresetAssert.doesNotThrow(() => decodePrintedEnginePreset({
    ...entry, versions: [{ ...entry.versions[0], data: { euclideanPatternSteps: 16 } }],
  }));
});
