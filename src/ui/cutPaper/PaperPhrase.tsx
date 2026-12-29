import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { notesCellNotes, notesLaneCellIndex, type NotesCell, type SynthSequenceVariation } from '../sequencer/synthSequenceVariations';
import { formatMidiNoteName } from '../synth/synthNoteNames';
import { clampSequencerRatchet, ratchetSubLaneStepIndex } from '../../audio/seqEvolveCore';
import { paperChordLabel } from './PaperChordLabel';
import { PaperMark } from '../global/PaperMark';
import { usePatternAttackPulses, type PatternAttackScope } from '../sequencer/usePatternAttackPulses';
const sourceMarks:Record<string,[number,string]>={pad1:[1,'#bf5d3d'],lead1:[3,'#cb8c26'],pad2:[0,'#b38548'],lead2:[4,'#936685'],sample1:[5,'#507a90'],sample2:[2,'#7a8964']};

/** The score is a projection of the existing authored trigger/Notes mapping.
 * No generated/random notes or independent playback clock are created here. */
export interface PaperPhraseProps {
  pattern: readonly boolean[];
  labels: readonly (number | null | undefined)[];
  cells: readonly NotesCell[];
  selectedCells: readonly number[];
  probability: readonly number[];
  ratchet: readonly number[];
  legacyRatchetSteps?: number;
  legacyRatchetEnabled?: boolean;
  legacyProbabilityEnabled?: boolean;
  variation?: SynthSequenceVariation | null;
  playhead: number;
  patternAttackScope?: PatternAttackScope;
  keyRoot: number;
  scaleId: number;
  onSelectCell: (cell: number) => void;
  disabled?: boolean;
  printed: boolean;
  paperPage?: {start:number;count:number};
  source?: string;
}

export function projectPaperPhrase(pattern: PaperPhraseProps['pattern'], labels: PaperPhraseProps['labels'], cells: PaperPhraseProps['cells'], root: number, scale: number) {
  return pattern.flatMap((active, step) => {
    const cellIndex = labels[step];
    const cell = cellIndex == null ? undefined : cells[cellIndex];
    if (!active) return [];
    const notes = cell ? notesCellNotes(cell) : [];
    const fixed = cell?.kind === 'chord' && cell.chord?.behavior === 'fixed' && notes.length > 0;
    const pitches = fixed ? notes.map(note => note.midi).filter(Number.isFinite) : [];
    const pitch = pitches.length ? Math.min(...pitches) : null;
    const mark = cell?.kind === 'rest' ? '' : cell?.kind === 'harmony' ? 'H'
      : fixed && pitches.length === 1 ? formatMidiNoteName(pitches[0]!)
      : cell?.kind === 'chord' && cell.chord ? paperChordLabel(cell.chord, root, scale) || 'Chord' : '';
    return [{ step, cellIndex, kind: cell?.kind, pitch, mark, pitches }];
  });
}

/** Project only explicit fixed authored values. Range lanes remain unknown;
 * an authored hit-ordinal is not a claim about actual accepted runtime hits. */
export function paperAuthoredVisualValues(variation: SynthSequenceVariation | null | undefined, step: number, hitOrdinal: number) {
  const value = (lane: 'expression'|'morph'|'distance') => {
    const config=variation?.lane.state.subLaneStates?.[lane];
    const values=variation?.lane.overrides[lane]?.[0];
    if (!config?.enabled || config.valueMode==='range' || !Array.isArray(values) || !values.length) return undefined;
    const position=config.followTriggerHits===true ? hitOrdinal : step;
    const index=notesLaneCellIndex({length:Math.max(1,config.steps),direction:config.direction,advance:config.followTriggerHits?'hits':'steps',articulation:'chord'},position);
    const v=values[index];
    return typeof v==='number' && Number.isFinite(v) ? Math.max(0,Math.min(1,v)) : undefined;
  };
  return { expression:value('expression'),morph:value('morph'),distance:value('distance') };
}

/** Use actual serialized active masks and independent first-loop lane geometry.
 * Missing/dormant overrides are unknown here; the engine owns its fallback. */
export function paperAuthoredTriggerControls(props: Pick<PaperPhraseProps,'variation'|'probability'|'ratchet'|'legacyRatchetSteps'|'legacyRatchetEnabled'|'legacyProbabilityEnabled'>, step:number, hitOrdinal:number) {
  const value=(field:'probability'|'ratchet')=>{
    const variation=props.variation;
    if (!variation) {
      if(field==='ratchet')return props.legacyRatchetEnabled===false ? undefined : props.ratchet[ratchetSubLaneStepIndex(step,props.legacyRatchetSteps??props.ratchet.length)];
      return props.legacyProbabilityEnabled===false ? undefined : props.probability[step];
    }
    const config=variation.lane.state.subLaneStates?.[field];
    const values=variation.lane.overrides[field]?.[0];
    if(config?.enabled===false||!Array.isArray(values)||!values.length)return undefined;
    const index=notesLaneCellIndex({length:Math.max(1,config?.steps??values.length),direction:config?.direction??'forward',advance:config?.followTriggerHits?'hits':'steps',articulation:'chord'},config?.followTriggerHits?hitOrdinal:step);
    return values[index];
  };
  const probability=value('probability'), ratchet=value('ratchet');
  return {probability:typeof probability==='number'&&Number.isFinite(probability)?Math.max(0,Math.min(1,probability)):undefined,
    ratchet:typeof ratchet==='number'&&Number.isFinite(ratchet)?clampSequencerRatchet(ratchet):undefined};
}

/** The visible phrase and editable rows have exactly one shared page. */
export function paperPageGeometry(length: number, anchor: number, compact: boolean) {
  const count = compact || length <= 8 ? 8 : 16;
  const pages = Math.max(1,Math.ceil(length/count));
  const start = Math.min(Math.max(0,Math.floor(anchor/count)),pages-1)*count;
  return {start,count,pages};
}

/** Fit one uniformly scaled paper score to actual row width and 4px gaps. */
export function paperScoreGeometry(count: number, chartHeight: number, columnWidth: number, paged: boolean) {
  const width = Math.max(paged?320:640, count*42, columnWidth*chartHeight/146);
  const x = (index:number) => {
    const center=index+.5;
    return columnWidth>4*(count-1)
      ? ((center*(columnWidth+4)/count-2)/columnWidth)*width
      : center*width/count;
  };
  return {width,x};
}

export default function PaperPhrase(props: PaperPhraseProps) {
  const { pattern, selectedCells, playhead, onSelectCell, disabled, printed } = props;
  const actualAttacks = usePatternAttackPulses(props.patternAttackScope);
  const [markIndex,sourceColor]=sourceMarks[props.source??'pad1']??sourceMarks.pad1!;
  const marks = projectPaperPhrase(pattern, props.labels, props.cells, props.keyRoot, props.scaleId);
  const start = props.paperPage?.start??0;
  const count = Math.max(1,props.paperPage?.count??pattern.length);
  const baseline = printed ? 126 : 44;
  const chartHeight = printed ? 134 : 52;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [columnWidth, setColumnWidth] = useState(0);
  useEffect(() => {
    const column = scrollRef.current;
    if (!column) return;
    const measure = () => setColumnWidth(Math.round(column.getBoundingClientRect().width * 10) / 10);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize',measure);
      return () => window.removeEventListener('resize',measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(column);
    return () => observer.disconnect();
  }, []);
  // Keep the glyphs uniformly scaled on wide/landscape viewports. Expanding
  // only the viewBox when the height cap would letterbox avoids lateral drift.
  const geometry=paperScoreGeometry(count,chartHeight,columnWidth,Boolean(props.paperPage));
  const width=geometry.width;
  // Match the real native 4px gap and preserve global step identity on each page.
  const x=(step:number)=>geometry.x(step-start);
  // SVG coordinates scale to the rail. Keep figure labels at readable
  // screen sizes on compact phones, without stretching the paper marks.
  const textScale=columnWidth>0 ? width/columnWidth : 1;
  const numberSize=Math.max(10,9.5*textScale);
  const numberY=Math.max(13,11.5*textScale);
  const nameSize=(label:string)=>Math.min(Math.max(10,9.5*textScale),columnWidth>0 ? Math.max(6,((columnWidth+4)/count-4)*textScale/(Math.max(1,label.length)*.56)) : 10);
  const fixed = marks.flatMap(m => m.pitch == null ? [] : [m.pitch]);
  const low = fixed.length?Math.min(...fixed):48;
  const high = fixed.length?Math.max(low+7,...fixed):84;
  const y = (pitch: number | null) => pitch == null ? 83 : 108 - (pitch - low) / Math.max(7, high - low) * 62;
  return <section className="cp-phrase" aria-label="Authored phrase score">
    <div className="cp-phrase-caption" title={printed ? 'Authored first-loop projection, not a runtime prediction; height uses the lowest authored chord note, chance rings and ratchet divisions reflect stored values' : 'Notes follow the engine until explicitly authored'}><strong>Phrase</strong><small>{printed ? 'Pitch · Loop 01' : 'Engine notes'}</small></div>
    <div className="cp-phrase-scroll" ref={scrollRef}>
      <svg viewBox={`0 0 ${width} ${chartHeight}`} width="100%" role="group" aria-label="Phrase score, projected notes and trigger steps">
        <line x1="0" x2={width} y1={baseline} y2={baseline} className="cp-phrase-base" />
        {Array.from({length:count},(_,i)=>start+i).map(step => <g key={step} aria-hidden="true">
          <text x={x(step)} y={numberY} style={{fontSize:numberSize}}
            className={(playhead === step ? 'playing cp-phrase-number' : 'cp-phrase-number') + (actualAttacks.some(attack => attack.step === step) ? ' actual-attack' : '')}
            textAnchor="middle">{step<pattern.length?step + 1:''}</text>
          <line x1={x(step)} x2={x(step)} y1={baseline - 2} y2={baseline + 3} className="cp-phrase-tick" />
          
        </g>)}
        {printed && marks.filter(m => m.pitch != null && m.step>=start && m.step<start+count).length > 1 && <polyline points={marks.filter(m => m.pitch != null && m.step>=start && m.step<start+count).map(m => `${x(m.step)},${y(m.pitch)}`).join(' ')} className="cp-phrase-contour" />}
        {marks.map((m,hitOrdinal) => {
          if(m.step<start||m.step>=start+count)return null;
          const px = x(m.step), py = y(m.pitch), selected = m.cellIndex != null && selectedCells.includes(m.cellIndex);
          let attack: typeof actualAttacks[number] | undefined;
          for (const pulse of actualAttacks) if (pulse.step === m.step) attack = pulse;
          // First-loop projection can disagree with an actual Hits-mode cell.
          // Light the trigger, not a different authored pitch in that case.
          const live = !!attack && m.kind !== 'rest' && attack.cell === m.cellIndex;
          const controls=paperAuthoredTriggerControls(props,m.step,hitOrdinal);
          const probability=controls.probability, repeats=controls.ratchet??1;
          const chanceLabel=probability==null?'chance follows engine':`authored chance ${Math.round(probability*100)}%`;
          const ratchetLabel=controls.ratchet==null?'ratchet follows engine':`${controls.ratchet} ratchets`;
          if (!printed) return <g key={m.step} aria-label={`Step ${m.step+1}, ${chanceLabel}, ${ratchetLabel}`}>
            <path d={`M${px-5} ${baseline-11} l10 -.3 l-1 6 l-8 .5 Z`} className="cp-phrase-hit" opacity={probability==null?1:.28+probability*.72}/>
            {repeats>1 && Array.from({length:Math.min(4,repeats)-1},(_,i)=><line key={i} x1={px-5+i*10/Math.min(4,repeats)} x2={px-5+i*10/Math.min(4,repeats)} y1={baseline-12} y2={baseline-4} className="cp-phrase-tick"/>)}
            {repeats>4&&<text x={px} y={baseline-15} textAnchor="middle" className="cp-phrase-number">×{repeats}</text>}
          </g>;
          const selectable = printed && m.cellIndex != null && !disabled;
          const visuals=paperAuthoredVisualValues(props.variation,m.step,hitOrdinal);
          const budScale=visuals.expression==null?1:.55+visuals.expression*.72;
          const budStyle=visuals.morph==null?{'--cp-bud-fill':sourceColor} as CSSProperties:{'--cp-bud-fill':`color-mix(in srgb,#bd8d49 ${(1-visuals.morph)*100}%,#9475a5)`} as CSSProperties;
          const extra=Object.entries(visuals).filter(([,v])=>v!=null).map(([k,v])=>`, authored ${k} ${Math.round(v!*100)}%`).join('');
          return <g key={m.step} className={`cp-phrase-bud${selected ? ' selected' : ''}${live ? ' sounded' : ''}${attack && !live ? ' actual-trigger' : ''}`}
            data-actual-cell={attack ? attack.cell : undefined}
            data-actual-frame={attack ? attack.sampleFrame : undefined}
            style={budStyle}
            role={selectable ? 'button' : undefined} tabIndex={selectable ? 0 : undefined}
            aria-label={`Step ${m.step + 1}${m.cellIndex == null ? '' : ', Notes cell ' + (m.cellIndex + 1)}${m.mark ? ', ' + m.mark : ''}, ${chanceLabel}, ${ratchetLabel}${extra}${attack ? ', played Notes cell ' + (attack.cell + 1) : ''}`}
            onClick={selectable ? () => onSelectCell(m.cellIndex!) : undefined}
            onKeyDown={selectable ? event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelectCell(m.cellIndex!); } } : undefined}>
            <line x1={px} x2={px} y1={baseline} y2={py + 4} className="cp-phrase-stem" opacity={visuals.distance==null?1:1-.72*visuals.distance}/>
            {visuals.distance!=null&&visuals.distance>0&&<ellipse cx={px} cy={baseline-1} rx={2+visuals.distance*10} ry={1+visuals.distance*3} fill="none" stroke="var(--cp-blue)" opacity={.35+visuals.distance*.5}/>}
            {repeats > 1 && Array.from({length:Math.min(4,repeats)-1},(_,i)=>{const yy=baseline-(baseline-py)*(i+1)/Math.min(4,repeats); return <line key={i} x1={px-3} x2={px+3} y1={yy} y2={yy} className="cp-phrase-ratchet"/>;})}
            {repeats>4&&<text x={px+6} y={baseline-12} className="cp-phrase-number">×{repeats}</text>}
            {m.kind!=='rest' && probability!=null && probability < 1 && <g aria-hidden="true"><circle cx={px} cy={py} r="11" fill="none" className="cp-chance-track"/><circle cx={px} cy={py} r="11" fill="none" className="cp-chance-arc" pathLength="100" strokeDasharray={`${100*probability} 100`} transform={`rotate(-90 ${px} ${py})`}/></g>}
            <g transform={`translate(${px} ${py}) scale(${budScale}) translate(${-px} ${-py})`}>
            {m.kind === 'rest' && printed ? <circle cx={px} cy={py} r="3" className="cp-phrase-rest"/> : m.pitches.length > 1 ? <>
              {m.pitches.slice(0, 5).map((_, i, arr) => {
                const end = px + (i - (arr.length - 1) / 2) * 4;
                return <path key={i} d={`M${px} ${py+4} Q${end+1} ${py-1} ${end} ${py-8} Q${end-5} ${py-2} ${px} ${py+4}Z`} className="cp-phrase-leaf"/>;
              })}
            </> : <g className="cp-phrase-leaf"><PaperMark index={markIndex} color="var(--cp-bud-fill)" x={px} y={py} size={16}/></g>}
            </g>
            {m.mark && count <= 20 && <text x={px} y={py-12} style={{fontSize:nameSize(m.mark)}} textAnchor="middle" className="cp-phrase-name">{m.mark}</text>}
            <rect x={px-width/count/2} y={22} width={width/count} height={baseline-18} fill="transparent" />
          </g>;
        })}
      </svg>
    </div>
  </section>;
}
