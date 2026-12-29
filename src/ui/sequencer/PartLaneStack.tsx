import React from 'react';
import type { PitchMode, SequencerState } from '../../audio/drumSeqTypes';
import { SCALES, clampMidiNote, normalizeNoteDegreeOffset } from '../../audio/drumSeqTypes';
import { cycleSequencerRatchet } from '../../audio/seqEvolveCore';
import { SEQUENCER_SUB_LANE_COLORS } from '../../designSystem/colors';
import type { SynthSequenceVariation } from './synthSequenceVariations';
import type {
  PitchSettings,
  SubLaneKind,
  SubLaneState,
  UseEuclideanSequencerResult,
} from './useEuclideanSequencer';
import { EUCLIDEAN_SUB_LANE_STEP_MAX } from './sequencerLimits';
import OverrideLaneEditor from './lanes/OverrideLaneEditor';
import SeqLane from './lanes/SeqLane';
import SequencerLaneStack, {
  SEQUENCER_STACK_LANES,
  isSequencerStackLaneKind,
  type SequencerStackLane,
  type SequencerStackLaneKind,
} from './lanes/SequencerLaneStack';
import {
  nextSynthTrigCondition,
  variationHitLaneValues,
  type VariationValueLane,
} from './variationLaneProjection';

type ValueLaneKind = VariationValueLane;
const VALUE_LANES: readonly ValueLaneKind[] = ['pitch', 'expression', 'morph', 'distance', 'nudge'];
const RANGE_LANES = new Set<SequencerStackLaneKind>(['expression', 'morph', 'distance']);

export interface SynthVariationLaneEdits {
  laneState: (lane: SubLaneKind, patch: Partial<SubLaneState>) => void;
  step: (lane: ValueLaneKind, step: number, value: number) => void;
  triggerField: (field: 'probability' | 'ratchet' | 'trigCondition', step: number, value: number | [number, number]) => void;
  pitchSettings: (patch: Partial<PitchSettings>) => void;
}

export interface PartLaneStackProps {
  seq: UseEuclideanSequencerResult;
  selectedVariation?: SynthSequenceVariation | null;
  /** True when the slot's lanes are owned by a variation bank, so edits go to the selected variation. */
  variationEdits?: SynthVariationLaneEdits;
  /** Trigger step the transport is on, or -1. */
  playhead: number;
  selectedStep: number;
  /** The keyboard note-entry cursor for a value lane, or null while the keyboard target is hidden. */
  keyboardStep: (lane: ValueLaneKind) => number | null;
  keyboardTargetLabel: string;
  onSelectStep: (lane: SequencerStackLaneKind, step: number, length: number) => void;
  pitch: {
    displayRoot: number;
    displayScaleIntervals: readonly number[];
    noteMin?: number;
    noteMax?: number;
    onNoteMin?: (value: number) => void;
    onNoteMax?: (value: number) => void;
    onMode: (mode: PitchMode) => void;
  };
  /** The Trigger and Notes lanes. */
  children?: React.ReactNode;
  paperPage?: {start:number;count:number};
  nativePaperGrid?: boolean;
  Stack?: typeof SequencerLaneStack;
  pitchEditor?: React.ReactNode;
  onEnablePitch?: () => void;
}

function sparkValues(
  kind: SequencerStackLaneKind,
  activeSeq: SequencerState,
  sub: Partial<SubLaneState> | undefined,
  printed: number[] | null,
  override: { probability?: readonly number[] | null; ratchet?: readonly number[] | null; trigCondition?: readonly (readonly [number, number])[] | null },
): number[] {
  const range = (fallbackMin: number, fallbackMax: number) =>
    new Array(sub?.steps ?? 1).fill(((sub?.rangeMin ?? fallbackMin) + (sub?.rangeMax ?? fallbackMax)) * 0.5);
  switch (kind) {
    case 'pitch':
      return printed ?? activeSeq.pitch.offsets.map((off) => (
        activeSeq.pitch.mode === 'semitones'
          ? normalizeNoteDegreeOffset(off)
          : activeSeq.pitch.mode === 'noteRange' ? 0.5 : clampMidiNote(off) / 127
      ));
    case 'expression':
      return sub?.valueMode === 'range' ? range(0.75, 1) : printed ?? activeSeq.expression.velocities;
    case 'morph':
      return sub?.valueMode === 'range' ? range(0.25, 0.75) : printed ?? activeSeq.morph.values;
    case 'distance':
      return sub?.valueMode === 'range' ? range(0, 1) : printed ?? activeSeq.distance.values;
    case 'nudge':
      return printed ?? activeSeq.nudge.values;
    case 'probability':
      return Array.from({ length: sub?.steps ?? 1 }, (_, i) => (override.probability ?? activeSeq.trigger.probability)[i] ?? 1);
    case 'ratchet':
      return Array.from({ length: sub?.steps ?? 1 }, (_, i) => ((override.ratchet ?? activeSeq.trigger.ratchet)[i] ?? 1) / 4);
    default:
      return Array.from({ length: sub?.steps ?? 1 }, (_, i) => 1 / ((override.trigCondition ?? activeSeq.trigger.trigCondition ?? [])[i]?.[1] ?? 1));
  }
}

/** Synth's Part lane stack: reads the slot (or its selected variation) and wires the shared stack to it. */
export const PartLaneStack: React.FC<PartLaneStackProps> = ({
  seq, selectedVariation, variationEdits, playhead, selectedStep, keyboardStep,
  keyboardTargetLabel, onSelectStep, pitch, children, paperPage, nativePaperGrid = false, Stack = SequencerLaneStack, pitchEditor, onEnablePitch,
}) => {
  const variationBankActive = !!variationEdits;
  const tab = seq.activeTab;
  const activeSeq = seq.activeSeq;
  const hitCount = seq.hitCounts[tab] ?? 0;
  const gateCount = seq.candidateCounts[tab] ?? 0;
  const variationOverrides = selectedVariation?.lane.overrides;
  const override = {
    probability: variationOverrides?.probability?.[0] ?? null,
    ratchet: variationOverrides?.ratchet?.[0] ?? null,
    trigCondition: variationOverrides?.trigCondition?.[0] ?? null,
  };

  const stateOf = (kind: SubLaneKind): Partial<SubLaneState> | undefined =>
    selectedVariation?.lane.state.subLaneStates?.[kind] ?? seq.subLaneStates[tab]?.[kind];
  const followsHits = (kind: SubLaneKind) => (selectedVariation
    ? stateOf(kind)?.followTriggerHits === true
    : stateOf(kind)?.followTriggerHits !== false);

  const lanes: SequencerStackLane[] = SEQUENCER_STACK_LANES.map(({ kind }) => {
    const sub = stateOf(kind);
    const printed = selectedVariation && (VALUE_LANES as readonly string[]).includes(kind)
      ? variationHitLaneValues(selectedVariation, kind as ValueLaneKind, sub?.steps)
      : null;
    const cursor = (VALUE_LANES as readonly string[]).includes(kind) ? keyboardStep(kind as ValueLaneKind) : null;
    return {
      kind,
      enabled: sub?.enabled ?? false,
      color: SEQUENCER_SUB_LANE_COLORS[kind],
      length: sub?.steps ?? 5,
      maxLength: EUCLIDEAN_SUB_LANE_STEP_MAX,
      direction: sub?.direction ?? 'forward',
      advance: followsHits(kind) ? 'hits' : 'steps',
      paperRange: sub?.valueMode==='range' ? [Math.max(0,Math.min(1,sub.rangeMin??0)),Math.max(0,Math.min(1,sub.rangeMax??1))] : undefined,
      sparkline: {
        values: sparkValues(kind, activeSeq, sub, printed, override),
        playhead,
        hitCount: kind === 'probability' || kind === 'trigCondition' ? gateCount : hitCount,
        playheadMode: followsHits(kind) ? 'hit' : 'step',
        bipolar: kind === 'morph',
        mode: kind === 'nudge' ? 'signed' : undefined,
        invertFill: kind === 'expression',
        selectedStep: cursor ?? selectedStep,
      },
    };
  });

  const renderEditor = (kind: SequencerStackLaneKind): React.ReactNode => {
    if (kind === 'pitch' && pitchEditor) return pitchEditor;
    const lane = lanes.find((item) => item.kind === kind)!;
    const sub = stateOf(kind);
    const selectStep = (step: number) => onSelectStep(kind, step, lane.length);
    if (kind === 'probability' || kind === 'ratchet' || kind === 'trigCondition') {
      return (
        <div className="seq-lane-editor-wrap">
        <OverrideLaneEditor
          kind={kind}
          color={lane.color}
          length={lane.length}
          probability={override.probability ?? activeSeq.trigger.probability}
          ratchet={override.ratchet ?? activeSeq.trigger.ratchet}
          trigCondition={override.trigCondition as never ?? activeSeq.trigger.trigCondition ?? []}
          direction={lane.direction}
          playhead={playhead}
          hitCount={lane.sparkline.hitCount ?? 0}
          advance={lane.advance}
          selectedStep={selectedStep}
          onSelectStep={selectStep}
          onSetProbability={(step, value) => variationBankActive
            ? variationEdits.triggerField('probability', step, value)
            : seq.setStepProbability(tab, step, value)}
          onResetProbability={(step) => variationBankActive
            ? variationEdits.triggerField('probability', step, 1)
            : seq.resetStepProbability(tab, step)}
          onCycleRatchet={(step) => variationBankActive
            ? variationEdits.triggerField('ratchet', step, cycleSequencerRatchet(override.ratchet?.[step]))
            : seq.cycleStepRatchet(tab, step)}
          onCycleTrigCondition={(step) => variationBankActive
            ? variationEdits.triggerField('trigCondition', step, nextSynthTrigCondition(override.trigCondition?.[step]))
            : seq.cycleTrigCondition(tab, step)}
        />
        </div>
      );
    }
    const laneKind = kind as ValueLaneKind;
    const printed = selectedVariation ? variationHitLaneValues(selectedVariation, laneKind, sub?.steps) : null;
    const pitchSettings = selectedVariation?.lane.state.pitchSettings;
    const displayScale = pitchSettings?.scale === 'Harmony'
      ? pitch.displayScaleIntervals
      : pitchSettings?.scale ? (SCALES[pitchSettings.scale] ?? pitch.displayScaleIntervals) : pitch.displayScaleIntervals;
    const ranged = RANGE_LANES.has(kind);
    const cursor = keyboardStep(laneKind);
    return (
      <div className="seq-lane-editor-wrap">
        <SeqLane
          sequencer={activeSeq}
          lane={laneKind}
          color={lane.color}
          showLaneChrome={false}
          playhead={playhead}
          hitCount={hitCount}
          playheadMode={lane.advance === 'hits' ? 'hit' : 'step'}
          selectedStep={cursor ?? selectedStep}
          selectedStepLabel={keyboardTargetLabel}
          onSelectStep={selectStep}
          enabled
          paperPage={Stack !== SequencerLaneStack ? {start:0, count:lane.length} : undefined}
          stepCountOverride={printed ? sub?.steps : undefined}
          valueOverride={printed ?? undefined}
          direction={lane.direction}
          onChangeValue={(step, value) => {
            if (variationBankActive) {
              variationEdits.step(laneKind, step, value);
              return;
            }
            seq.changeStepValue(tab, laneKind, step, value);
          }}
          valueMode={ranged ? sub?.valueMode ?? 'sequence' : undefined}
          rangeMin={ranged ? sub?.rangeMin : undefined}
          rangeMax={ranged ? sub?.rangeMax : undefined}
          onChangeValueMode={ranged
            ? (mode) => variationBankActive
              ? variationEdits.laneState(laneKind, { valueMode: mode })
              : seq.setSubLaneValueMode(tab, laneKind as 'expression' | 'morph' | 'distance', mode)
            : undefined}
          onChangeRange={ranged
            ? (min, max) => variationBankActive
              ? variationEdits.laneState(laneKind, { rangeMin: min, rangeMax: max })
              : seq.setSubLaneRange(tab, laneKind as 'expression' | 'morph' | 'distance', min, max)
            : undefined}
          {...(laneKind === 'pitch' ? {
            onChangePitchMode: (mode: PitchMode) => (variationBankActive ? variationEdits.pitchSettings({ mode }) : pitch.onMode(mode)),
            onChangePitchRoot: (root: number) => (variationBankActive ? variationEdits.pitchSettings({ root }) : seq.setPitchRoot(tab, root)),
            onChangePitchScale: (scale: PitchSettings['scale']) => (variationBankActive ? variationEdits.pitchSettings({ scale }) : seq.setPitchScale(tab, scale)),
            allowHarmonyPitchScale: !!pitch.onNoteMin,
            pitchDisplayRoot: pitchSettings?.root ?? pitch.displayRoot,
            pitchDisplayScaleIntervals: displayScale,
            pitchModeOverride: pitchSettings?.mode,
            pitchValuesAreScaleDegrees: variationBankActive,
            hidePitchNoteRange: !pitch.onNoteMin || sub?.followTriggerHits === false,
            pitchNoteMin: pitch.noteMin,
            pitchNoteMax: pitch.noteMax,
            onChangePitchNoteMin: pitch.onNoteMin,
            onChangePitchNoteMax: pitch.onNoteMax,
          } : {})}
        />
      </div>
    );
  };

  return (
    <Stack
      lanes={lanes}
      paperGridSteps={nativePaperGrid ? (selectedVariation?.steps ?? activeSeq.trigger.steps) : undefined}
      paperPage={paperPage}
      onSelectPreviewStep={(kind,step)=>onSelectStep(kind,step,lanes.find(item=>item.kind===kind)?.length??1)}
      openLane={isSequencerStackLaneKind(seq.openLane) ? seq.openLane : null}
      onOpenLane={(kind) => seq.setOpenLane(kind ?? 'trigger')}
      onSetEnabled={(kind, enabled) => {
        if (kind === 'pitch' && enabled) onEnablePitch?.();
        if (!variationBankActive) { seq.setSubLaneEnabled(tab, kind, enabled); return; }
        // A variation without this lane's state starts it at the variation's own length.
        const known = selectedVariation?.lane.state.subLaneStates?.[kind];
        variationEdits.laneState(kind, enabled && !known
          ? { enabled, steps: selectedVariation?.steps ?? 5, followTriggerHits: false }
          : { enabled });
      }}
      onLength={(kind, length) => variationBankActive ? variationEdits.laneState(kind, { steps: length }) : seq.setSubLaneSteps(tab, kind, length)}
      onDirection={(kind, direction) => variationBankActive ? variationEdits.laneState(kind, { direction }) : seq.setSubLaneDirection(tab, kind, direction)}
      onAdvance={(kind, advance) => variationBankActive
        ? variationEdits.laneState(kind, { followTriggerHits: advance === 'hits' })
        : seq.setSubLaneFollowTriggerHits(tab, kind, advance === 'hits')}
      renderEditor={renderEditor}
    >
      {children}
    </Stack>
  );
};

export default PartLaneStack;
