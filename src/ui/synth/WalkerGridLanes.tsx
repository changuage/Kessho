import React from 'react';
import { SEQUENCER_SUB_LANE_COLORS } from '../../designSystem/colors';
import NumberStepper from '../sliderSystem/NumberStepper';
import OverrideLaneEditor from '../sequencer/lanes/OverrideLaneEditor';
import SeqLane from '../sequencer/lanes/SeqLane';
import { EUCLIDEAN_STEP_MAX } from '../sequencer/sequencerLimits';
import type { UseEuclideanSequencerResult } from '../sequencer/useEuclideanSequencer';

export interface WalkerGridLanesProps {
  seq: UseEuclideanSequencerResult;
  /** Trigger step the transport is on, or -1. */
  playhead: number;
}

/**
 * A step-grid Walker moves on its slot's own trigger lane, thinned by the
 * Probability lane, so both stay visible beneath the Walker surface.
 */
export const WalkerGridLanes: React.FC<WalkerGridLanesProps> = ({ seq, playhead }) => {
  const tab = seq.activeTab;
  const activeSeq = seq.activeSeq;
  const trigger = activeSeq.trigger;
  const hitCount = seq.hitCounts[tab] ?? 0;
  const euclidean = !trigger.sourceOrigin || trigger.sourceOrigin === 'euclidean';
  // A Probability lane that is off reads its values at the trigger step, as native does.
  const probabilityLane = seq.subLaneStates[tab]?.probability;
  const laneOn = probabilityLane?.enabled === true;

  return (
    <section className="walker-grid-lanes" aria-label="Walker step grid">
      <div className="walker-grid-lane-head">
        <strong>Trigger</strong>
        <NumberStepper
          value={trigger.steps}
          min={2}
          max={EUCLIDEAN_STEP_MAX}
          label="Steps"
          onChange={(value) => seq.setParam(tab, 'Steps', value)}
        />
        {euclidean ? (
          <NumberStepper
            value={trigger.hits}
            min={0}
            max={trigger.steps}
            label="Hits"
            onChange={(value) => seq.setParam(tab, 'Hits', value)}
          />
        ) : (
          <span>Hits {trigger.hits}</span>
        )}
      </div>
      <SeqLane
        sequencer={activeSeq}
        lane="trigger"
        color={activeSeq.color}
        playhead={playhead}
        hitCount={hitCount}
        onToggleTriggerStep={(step) => seq.toggleTriggerStep(tab, step)}
      />
      <div className="walker-grid-lane-head">
        <strong>Probability</strong>
      </div>
      <OverrideLaneEditor
        kind="probability"
        color={SEQUENCER_SUB_LANE_COLORS.probability}
        length={laneOn ? probabilityLane.steps : trigger.steps}
        probability={trigger.probability}
        ratchet={trigger.ratchet}
        trigCondition={trigger.trigCondition ?? []}
        direction={laneOn ? probabilityLane.direction : 'forward'}
        playhead={playhead}
        hitCount={seq.candidateCounts[tab] ?? 0}
        advance={laneOn && probabilityLane.followTriggerHits ? 'hits' : 'steps'}
        selectedStep={null}
        onSetProbability={(step, value) => seq.setStepProbability(tab, step, value)}
        onResetProbability={(step) => seq.resetStepProbability(tab, step)}
      />
    </section>
  );
};

export default WalkerGridLanes;
