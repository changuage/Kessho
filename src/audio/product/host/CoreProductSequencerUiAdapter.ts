import {
  type CoreProductTelemetrySnapshot,
  type CoreProductSequencerLaneUiState,
} from '../../coreProductTelemetry';
import {
  type SequencerKind,
} from '../../CoreProductHostSequencerAdapter';
import {
  coreProductDrumEvolvePayloadFromLane,
  coreProductStepValueOverridesFromLane,
  coreProductSynthEvolvePayloadFromLane,
} from '../../CoreProductHostSequencerUiState';
import { reconcileCoreProductSequencerSynthNoteRange } from './CoreProductSequencerNoteRangeEvolveBridge';
import { ensureCoreProductSequencerLaneCache, selectCoreProductSequencerCache, type CoreProductSequencerCacheState } from './CoreProductSequencerCacheBridge';
import { coreProductStepValueConfigsFromLaneOrPrevious } from './CoreProductSequencerSparseTelemetryBridge';

const CORE_PRODUCT_SEQUENCER_UI_CHANGE_DICE = 3;
const CORE_PRODUCT_SEQUENCER_UI_CHANGE_RESET_HOME = 4;

type CoreProductSequencerUiAdapterOptions = {
  telemetry: CoreProductTelemetrySnapshot;
  lastRevision: number;
  visibleSynthLaneCount: number;
  acceptLaneChange: (sequencer: SequencerKind, laneIndex: number, homeCaptureToken: number) => boolean;
  synthPitchSettings: unknown;
  synthBaseMidi: (laneIndex: number) => number;
  drumBaseMidi: (laneIndex: number) => number;
  hasManualSynthDice: (laneIndex: number) => boolean;
  manualSynthDiceChanged: (laneIndex: number, lane: CoreProductSequencerLaneUiState) => boolean;
  completeManualSynthDice: (laneIndex: number) => void;
  consumeManualDrumDice: (laneIndex: number) => boolean;
  cache: CoreProductSequencerCacheState;
  captureLaneHome: (sequencer: SequencerKind, laneIndex: number) => void;
  setLaneSwing: (sequencer: SequencerKind, laneIndex: number, swing: number) => void;
  setSynthNoteRangeOverride: (laneIndex: number, range: { min: number; max: number } | null) => void;
  publishNoteRange: (laneIndex: number, noteMin: number, noteMax: number) => void;
  publish: (name: string, laneIndex: number, payload?: Record<string, unknown>) => void;
};

export function reconcileCoreProductSequencerUiState(options: CoreProductSequencerUiAdapterOptions): number {
  const state = options.telemetry.sequencerUiState;
  if (!state || state.revision === 0 || state.revision === options.lastRevision) return options.lastRevision;
  const revision = state.revision;
  if (options.telemetry.sequencerUiStateRevision !== undefined &&
      options.telemetry.sequencerUiStateRevision !== revision) return options.lastRevision;
  const advance = (revision - options.lastRevision) >>> 0;
  if (options.lastRevision !== 0 && advance >= 0x80000000) return options.lastRevision;

  // A poll can cover a whole bar of independent lane updates. Use the latest
  // native change for each lane, in revision order, not the last global lane.
  const changed: Array<{ sequencer: SequencerKind; laneIndex: number; lane: CoreProductSequencerLaneUiState; changeKind: number; age: number }> = [];
  for (const [sequencer, lanes, changes, count] of [
    ['synth', state.synthLanes, state.synthLaneChanges, Math.min(state.synthLaneCount, options.visibleSynthLaneCount)],
    ['drum', state.drumLanes, state.drumLaneChanges, state.drumLaneCount],
  ] as const) {
    for (let laneIndex = 0; laneIndex < Math.min(16, count, lanes.length, changes.length); laneIndex += 1) {
      const lane = lanes[laneIndex];
      const change = changes[laneIndex];
      if (!lane || !change) continue;
      if (!options.acceptLaneChange(sequencer, laneIndex, change.homeCaptureToken)) continue;
      if (change.revision === 0) continue;
      const age = (revision - change.revision) >>> 0;
      if (age >= 0x80000000 || (options.lastRevision !== 0 && age >= advance)) continue;
      changed.push({ sequencer, laneIndex, lane, changeKind: change.changeKind, age });
    }
  }
  changed.sort((a, b) => b.age - a.age);
  for (const { sequencer, laneIndex, lane, changeKind } of changed) {
    const diceChange = changeKind === CORE_PRODUCT_SEQUENCER_UI_CHANGE_DICE;
    const shouldNotify = diceChange || changeKind === CORE_PRODUCT_SEQUENCER_UI_CHANGE_RESET_HOME;
    if (sequencer === 'synth') {
      const manualDice = options.hasManualSynthDice(laneIndex) && (diceChange || options.manualSynthDiceChanged(laneIndex, lane));
      reconcileSynthSequencerLane(options, laneIndex, lane, shouldNotify || manualDice, manualDice, changeKind);
      if (manualDice || diceChange) options.captureLaneHome('synth', laneIndex);
      if (manualDice) options.completeManualSynthDice(laneIndex);
    } else {
      const manualDice = diceChange && options.consumeManualDrumDice(laneIndex);
      reconcileDrumSequencerLane(options, laneIndex, lane, shouldNotify, diceChange, manualDice);
      if (manualDice) options.captureLaneHome('drum', laneIndex);
    }
  }
  return revision;
}

function reconcileSynthSequencerLane(
  options: CoreProductSequencerUiAdapterOptions,
  laneIndex: number,
  lane: CoreProductSequencerLaneUiState,
  notify: boolean,
  denseStepValues = false,
  changeKind = 0,
): void {
  reconcileLaneCache(options.cache, 'synth', laneIndex, lane, denseStepValues);
  const includeEmpty = lane.mutationFlags === 0;
  if (!notify) return;
  options.setLaneSwing('synth', laneIndex, lane.swing);
  const baseMidi = laneBaseMidi(lane, options.synthBaseMidi(laneIndex));
  const payload = coreProductSynthEvolvePayloadFromLane(
    lane,
    baseMidi,
    includeEmpty,
    options.synthPitchSettings,
    laneIndex,
  );
  if (denseStepValues) payload.manualDiceHome = true;
  options.publish('synthEvolveOverrides', laneIndex, payload);
  reconcileCoreProductSequencerSynthNoteRange({ laneIndex, lane, synthPitchSettings: options.synthPitchSettings, clearOverride: changeKind === CORE_PRODUCT_SEQUENCER_UI_CHANGE_RESET_HOME, setSynthNoteRangeOverride: options.setSynthNoteRangeOverride, publishNoteRange: options.publishNoteRange });
}

function reconcileDrumSequencerLane(
  options: CoreProductSequencerUiAdapterOptions,
  laneIndex: number,
  lane: CoreProductSequencerLaneUiState,
  notify: boolean,
  denseStepValues = false,
  manualDiceHome = false,
): void {
  reconcileLaneCache(options.cache, 'drum', laneIndex, lane, denseStepValues);
  const includeEmpty = lane.mutationFlags === 0;
  if (!notify) return;
  options.setLaneSwing('drum', laneIndex, lane.swing);
  const baseMidi = laneBaseMidi(lane, options.drumBaseMidi(laneIndex));
  const payload = coreProductDrumEvolvePayloadFromLane(
    lane,
    laneIndex,
    baseMidi,
    includeEmpty,
  );
  if (manualDiceHome) payload.manualDiceHome = true;
  options.publish('drumEvolveOverrides', laneIndex, payload);
}

function reconcileLaneCache(cache: CoreProductSequencerCacheState, sequencer: SequencerKind, laneIndex: number,
  lane: CoreProductSequencerLaneUiState, denseStepValues: boolean): void {
  ensureCoreProductSequencerLaneCache(cache, sequencer, laneIndex);
  const lanes = selectCoreProductSequencerCache(cache, sequencer);
  lanes.toggles[laneIndex] = lane.triggerToggles.map(([step, value]) => ({ step, value }));
  lanes.values[laneIndex] = coreProductStepValueOverridesFromLane(lane, true, denseStepValues);
  lanes.configs[laneIndex] = coreProductStepValueConfigsFromLaneOrPrevious(lane, true, lanes.configs[laneIndex] ?? [], denseStepValues);
}

function laneBaseMidi(lane: CoreProductSequencerLaneUiState, fallback: number): number {
  return typeof lane.baseMidiNote === 'number' && Number.isFinite(lane.baseMidiNote)
    ? lane.baseMidiNote
    : fallback;
}
