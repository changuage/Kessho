import React, { useState } from 'react';
import type { LaneDirection } from '../../../audio/drumSeqTypes';
import SeqSparkline, { type SeqSparklineProps } from './SeqSparkline';
import LaneSettingsRow, { type LaneAdvance } from './LaneSettingsRow';
import { lanePlayhead } from './lanePlayhead';
import './lanes.css';

/** Every lane the stack can show besides the always-present Trigger and Notes. */
export const SEQUENCER_STACK_LANES = [
  { kind: 'pitch', label: 'Pitch' },
  { kind: 'expression', label: 'Expression' },
  { kind: 'morph', label: 'Morph' },
  { kind: 'distance', label: 'Distance' },
  { kind: 'nudge', label: 'Nudge' },
  { kind: 'probability', label: 'Probability' },
  { kind: 'ratchet', label: 'Ratchet' },
  { kind: 'trigCondition', label: 'Trig conditions' },
] as const;

export type SequencerStackLaneKind = typeof SEQUENCER_STACK_LANES[number]['kind'];

export function isSequencerStackLaneKind(value: string): value is SequencerStackLaneKind {
  return SEQUENCER_STACK_LANES.some((lane) => lane.kind === value);
}

export interface SequencerStackLane {
  kind: SequencerStackLaneKind;
  enabled: boolean;
  color: string;
  length: number;
  maxLength: number;
  direction: LaneDirection;
  advance: LaneAdvance;
  /** Shape and playhead for the one-line summary. */
  paperRange?: [number,number];
  sparkline: Omit<SeqSparklineProps, 'label' | 'color' | 'steps' | 'direction' | 'enabled' | 'expanded' | 'onClick' | 'onToggleEnabled'>;
}

export interface SequencerLaneStackProps {
  lanes: readonly SequencerStackLane[];
  /** The lane whose detail panel is open, or null. Only an enabled lane shows its panel. */
  openLane: SequencerStackLaneKind | null;
  onOpenLane: (kind: SequencerStackLaneKind | null) => void;
  onSetEnabled: (kind: SequencerStackLaneKind, enabled: boolean) => void;
  onLength: (kind: SequencerStackLaneKind, length: number) => void;
  onDirection: (kind: SequencerStackLaneKind, direction: LaneDirection) => void;
  onAdvance: (kind: SequencerStackLaneKind, advance: LaneAdvance) => void;
  /** The lane's value editor, shown in the detail panel under its settings row. */
  renderEditor: (kind: SequencerStackLaneKind) => React.ReactNode;
  disabled?: boolean;
  paperGridSteps?: number;
  paperPage?: {start:number;count:number};
  onSelectPreviewStep?: (kind: SequencerStackLaneKind, step:number)=>void;
  /** The Trigger and Notes lanes, always shown above the summaries. */
  children?: React.ReactNode;
}

const labelOf = (kind: SequencerStackLaneKind) => SEQUENCER_STACK_LANES.find((lane) => lane.kind === kind)!.label;

/**
 * The Part lane stack: Trigger and Notes always, every other enabled lane as a
 * one-line summary, one detail panel beneath for the lane that is open, and
 * one control to add or turn on an inactive lane.
 */
export const SequencerLaneStack: React.FC<SequencerLaneStackProps> = ({
  lanes, openLane, onOpenLane, onSetEnabled, onLength, onDirection, onAdvance, renderEditor, disabled, paperGridSteps, paperPage, onSelectPreviewStep, children,
}) => {
  const [addOpen, setAddOpen] = useState(false);
  const paperOrder:SequencerStackLaneKind[]=['pitch','probability','expression','morph','distance','ratchet','nudge','trigCondition'];
  const active = lanes.filter((lane) => lane.enabled);
  if(paperGridSteps)active.sort((a,b)=>paperOrder.indexOf(a.kind)-paperOrder.indexOf(b.kind));
  const showChoices = !!paperGridSteps && !active.length && !paperPage;
  const inactive = lanes.filter((lane) => !lane.enabled);
  const open = active.find((lane) => lane.kind === openLane) ?? null;

  return (
    <div className="seq-lane-stack">
      {children}
      {active.length > 0 ? (
        <div className="seq-spark-container seq-lane-summaries" role="group" aria-label="Active lanes">
          {active.map((lane) => (
            paperGridSteps ? <div key={lane.kind} className="cp-paper-lane-summary" data-lane-kind={lane.kind} style={{'--lane-color':lane.color,'--cp-grid-length':paperPage?.count??Math.max(paperGridSteps,lane.length)} as React.CSSProperties}>
              <div className="cp-paper-lane-left"><button className="cp-paper-lane-title" type="button" aria-expanded={open?.kind===lane.kind} onClick={()=>onOpenLane(open?.kind===lane.kind?null:lane.kind)}>{lane.kind==='probability'?'Chance':labelOf(lane.kind)} <small>{lane.length}</small></button>
              <span><button type="button" aria-label={labelOf(lane.kind)+' advance'} disabled={disabled} onClick={()=>onAdvance(lane.kind,lane.advance==='hits'?'steps':'hits')}>{lane.advance==='hits'?'Hits':'Steps'}</button> <button type="button" aria-label={labelOf(lane.kind)+' direction'} disabled={disabled} onClick={()=>onDirection(lane.kind,lane.direction==='forward'?'reverse':lane.direction==='reverse'?'pingpong':'forward')}>{lane.direction==='forward'?'→':lane.direction==='reverse'?'←':'↔'}</button></span></div>
              <div className="cp-paper-lane-cells">{Array.from({length:paperPage?.count??Math.max(paperGridSteps,lane.length)},(_,index)=>{
                const i=(paperPage?.start??0)+index;
                if (i>=lane.length) return <span key={i} className="cp-paper-lane-placeholder">·</span>;
                const raw=lane.sparkline.values[i], known=typeof raw==='number'&&Number.isFinite(raw), value=known?Math.max(0,Math.min(1,raw)):0;
                const current=lanePlayhead(lane.length,lane.direction,lane.sparkline.playheadMode??'hit',lane.sparkline.playhead??-1,lane.sparkline.hitCount??0)===i;
                const signed = lane.sparkline.mode === 'signed' && known ? Math.max(-1, Math.min(1, raw)) : null;
                const display=lane.kind==='ratchet' && known?Math.round(raw*4)+'×':lane.paperRange?'Range':known?(lane.kind==='pitch'||lane.kind==='nudge'||lane.kind==='trigCondition'?'Authored value':Math.round(value*100)+'%'):'Unspecified';
                return <button key={i} type="button" className={'cp-paper-lane-cell'+(current?' current':'')} aria-current={current?'step':undefined} aria-label={labelOf(lane.kind)+' cell '+(i+1)+', '+display} title={display} onClick={()=>{onSelectPreviewStep?.(lane.kind,i);onOpenLane(lane.kind);}}>
                 {lane.kind==='ratchet' ? <strong>{display}</strong> : signed !== null ? <i style={{position:'absolute', bottom:(50+Math.min(signed,0)*50)+'%', height:Math.max(3,Math.abs(signed)*50)+'%'}}/> : lane.paperRange?<span className="cp-paper-lane-band" style={{bottom:lane.paperRange[0]*100+'%',height:(lane.paperRange[1]-lane.paperRange[0])*100+'%'}}/> : known?<i style={{height:Math.max(3, value*100)+'%',...(lane.kind==='morph'?{background:`color-mix(in srgb,#bd8d49 ${(1-value)*100}%,#9475a5)`}:{})}}/>:null}
                </button>;
              })}</div>
            </div> : <SeqSparkline
              key={lane.kind}
              {...lane.sparkline}
              label={labelOf(lane.kind)}
              color={lane.color}
              steps={lane.length}
              direction={lane.direction}
              enabled
              expanded={open?.kind === lane.kind}
              onClick={() => onOpenLane(open?.kind === lane.kind ? null : lane.kind)}
            />
          ))}
        </div>
      ) : null}
      {open ? (
        <section className="seq-lane-panel" aria-label={`${labelOf(open.kind)} lane`} data-lane={open.kind}>
          <header className="seq-lane-panel-head">
            <strong>{labelOf(open.kind)}</strong>
            <button type="button" className="seq-lane-panel-btn" onClick={() => onOpenLane(null)}>Close</button>
          </header>
          <LaneSettingsRow
            lane={labelOf(open.kind)}
            length={open.length}
            maxLength={open.maxLength}
            direction={open.direction}
            advance={open.advance}
            disabled={disabled}
            onLength={(length) => onLength(open.kind, length)}
            onDirection={(direction) => onDirection(open.kind, direction)}
            onAdvance={(advance) => onAdvance(open.kind, advance)}
          />
          {renderEditor(open.kind)}
          <div className="seq-lane-panel-foot">
            <button
              type="button"
              className="seq-lane-panel-btn"
              disabled={disabled}
              onClick={() => { onSetEnabled(open.kind, false); onOpenLane(null); }}
            >
              Turn lane off
            </button>
          </div>
        </section>
      ) : null}
      {inactive.length > 0 ? (
        <div className="seq-lane-add">
          {showChoices ? <strong>Subsequences</strong> : <button
            type="button"
            className="seq-lane-panel-btn"
            aria-expanded={addOpen}
            aria-controls="seq-lane-add-list"
            onClick={() => setAddOpen((value) => !value)}
          >
            Add lane
          </button>}
          {showChoices || addOpen ? (
            <div className="seq-lane-add-list" id="seq-lane-add-list" role="group" aria-label="Add or turn on a lane">
              {inactive.map((lane) => (
                <button
                  key={lane.kind}
                  type="button"
                  className="seq-lane-panel-btn"
                  disabled={disabled}
                  onClick={() => {
                    onSetEnabled(lane.kind, true);
                    onOpenLane(lane.kind);
                    setAddOpen(false);
                  }}
                >
                  {labelOf(lane.kind)}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export default SequencerLaneStack;
