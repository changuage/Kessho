import React from 'react';
import type { SliderState } from '../state';
import { normalizeSynthRandomValue, type SynthRandomSettings } from '../sequencer/synthRandomSlot';
import { formatMidiNoteName } from '../sequencer/anchorWalkerMath';
import { getPhraseDurationForClockSource } from '../../audio/transport';
import { chordIntervalSecondsFromState } from '../../audio/chordPhraseTiming';
import { getEffectiveTension, type HarmonyState } from '../../audio/harmony';
import { getScaleNotesInRange } from '../../audio/scales';
import { createRng } from '../../audio/rng';
import { padEuclidOwnedVoiceMask } from '../../audio/coreProductArrangementVoiceMapping';
import { normalizeSynthEuclidSource } from '../../audio/coreProductSourceMapping';

const PIGMENT: Record<string, string> = {
  pad1: '#bf5d3d', pad2: '#b38548', lead1: '#cb8c26', lead2: '#936685', sample1: '#507a90', sample2: '#7a8964',
};
const CLOCK_LABELS = { globalPhrase: 'Global phrase', localPhrase: 'Local phrase', globalBeat: 'Global beat', localBeat: 'Local beat' } as const;
export type RandomRangeParam = 'Density'|'NotesOctave'|'OctaveRange'|'WaveSpread'|'Octave'|'TensionValue';
export type RandomRanges = Partial<Record<RandomRangeParam,{min:number;max:number}>>;
export function randomAuthoredRange(param:RandomRangeParam, mode:string, range?:{min:number;max:number}) {
  if(mode==='single'||!mode||!range||!Number.isFinite(range.min)||!Number.isFinite(range.max))return undefined;
  const a=normalizeSynthRandomValue(param,range.min),b=normalizeSynthRandomValue(param,range.max);
  return {min:Math.min(a,b),max:Math.max(a,b)};
}
function limits(settings:SynthRandomSettings,ranges:RandomRanges,param:RandomRangeParam){
  return ranges[param]??{min:settings[param],max:settings[param]};
}
function exampleSettings(settings:SynthRandomSettings,ranges:RandomRanges){
  const example={...settings};
  for(const param of Object.keys(ranges) as RandomRangeParam[]){
    const range=ranges[param]!;
    example[param]=Math.max(range.min,Math.min(range.max,settings[param]));
  }
  return example;
}
const rangeLabel=(r:{min:number;max:number},format=(n:number)=>String(Number(n.toFixed(2))))=>r.min===r.max?format(r.min):format(r.min)+'–'+format(r.max);
const MIDI_MIN = 24, MIDI_MAX = 127, MAX_DRAWS = 38;
const padColors = (source: string) => PIGMENT[source] ?? PIGMENT.pad1!;
const signed = (value: number) => value > 0 ? `+${value}` : String(value);
const seconds = (value: number) => `${Number(value.toFixed(value < 1 ? 2 : 1))}s`;

/** Authored candidate bounds, not a generated phrase. Mirrors native Random notes
 * count and register bounds; actual scale, chance and target availability are native. */
export function randomNotesField(settings: SynthRandomSettings, state: SliderState, ranges:RandomRanges={}) {
  // ProductArrangementSequencer.cpp: float density*3; 32-bit uniform in [0,1).
  const density=limits(settings,ranges,'Density'),octave=limits(settings,ranges,'NotesOctave'),span=limits(settings,ranges,'OctaveRange');
  const baseCount = Math.fround(Math.fround(density.min) * 3);
  const maxBaseCount = Math.fround(Math.fround(density.max) * 3);
  const minDraws = Math.max(1, Math.floor(baseCount + .5));
  const maxDraws = Math.max(1, Math.floor(maxBaseCount + (1 - 2 ** -32) * 2 + .5));
  const rawLow = 64 + octave.min * 12;
  const low = Math.max(MIDI_MIN, rawLow);
  const high = Math.min(MIDI_MAX, 64 + octave.max * 12 + span.max * 12);
  const globalTension = Number.isFinite(state.tension) ? Math.max(0, Math.min(1, state.tension)) : .3;
  const tension = getEffectiveTension(globalTension, settings.TensionMode, settings.TensionValue);
  const chordBias = tension < 0 ? .9 : .9 - tension * .4;
  const biasFor=(value:number)=>{const t=getEffectiveTension(globalTension,settings.TensionMode,value);return t<0?.9:.9-t*.4;};
  const tensionRange=limits(settings,ranges,'TensionValue');
  const biases=[biasFor(tensionRange.min),biasFor(tensionRange.max)];
  return { low, high, lowMax:Math.max(MIDI_MIN,64+octave.max*12), highMin:Math.min(MIDI_MAX,64+octave.min*12+span.min*12), minDraws, maxDraws, chordBias, biasMin:Math.min(...biases),biasMax:Math.max(...biases),density,octave,span, phraseSeconds: getPhraseDurationForClockSource(state, settings.PhraseSource) };
}

/** Separate, stable illustrative stream. This never touches Product RNG, queues
 * a note, starts playback, advances a timer or mutates a stored parameter. */
function exampleSeed(state: SliderState, laneNumber: number, kind: 'notes'|'chords') {
  const partId = state.synthSequencerFaces?.slots?.[laneNumber-1]?.partId ?? `lane-${laneNumber}`;
  return createRng(`random-authored-example-v1|${kind}|${partId}`);
}
const pitchClass=(midi:number)=>((Math.round(midi)%12)+12)%12;
export type RandomExampleNote = { midi:number; phase:number; velocity:number };
export function randomNotesExample(settings:SynthRandomSettings,state:SliderState,laneNumber:number,harmony:HarmonyState|null|undefined):RandomExampleNote[] {
  if(!harmony || !Number.isFinite(harmony.effectiveRoot) || !harmony.scaleFamily?.intervals?.length)return [];
  const chord=(harmony.runtimeHarmonyReady ? harmony.runtimeNotePoolMidi : harmony.currentChord?.midiNotes)?.filter(Number.isFinite);
  if(!chord?.length)return []; // no invented labels or harmony fallback
  const field=randomNotesField(settings,state);
  const available=getScaleNotesInRange(harmony.scaleFamily,field.low,field.high,pitchClass(harmony.effectiveRoot)).slice(0,64);
  if(!available.length)return [];
  const chordClasses=new Set(chord.map(pitchClass));
  const chordTones=available.filter(midi=>chordClasses.has(pitchClass(midi)));
  const passingTones=available.filter(midi=>!chordClasses.has(pitchClass(midi)));
  const rng=exampleSeed(state,laneNumber,'notes');
  const count=Math.max(1,Math.floor(Math.fround(Math.fround(settings.Density)*3)+rng()*2+.5));
  const notes:RandomExampleNote[]=[];
  for(let i=0;i<count;i++){
    const phase=rng();let pool=available;
    if(available.length>1&&chordTones.length>0){pool=passingTones.length===0||rng()<field.chordBias?chordTones:passingTones;}
    const midi=pool[Math.min(pool.length-1,Math.floor(rng()*pool.length))]!;
    notes.push({midi,phase,velocity:.5+rng()*.4});
  }
  return notes.sort((a,b)=>a.phase-b.phase);
}

export type RandomVoiceStatus = 'selected' | 'off' | 'reserved' | 'limit';
export type RandomVoiceField = { voice: number; status: RandomVoiceStatus; source: string };

/** Voice-mask allocation is an authored view of the same native limit_mask rule,
 * excluding the pad mask already owned by ordinary sequencer lanes. No note pitch
 * or attack time is inferred from this allocation. */
export function randomChordField(settings: SynthRandomSettings, state: SliderState, laneNumber: number, isPadSource: boolean) {
  const source = normalizeSynthEuclidSource(state[`synthEuclid${laneNumber}Source` as 'synthEuclid1Source']);
  const padSource = source === 'pad2' ? 'pad2' : 'pad1';
  const owned = isPadSource ? padEuclidOwnedVoiceMask(state as unknown as Record<string, unknown>) : 0;
  const available = settings.VoiceMask & ~owned & 0xff;
  const preferred = available & (padSource === 'pad2' ? settings.Pad2VoiceAssign : ~settings.Pad2VoiceAssign);
  const eligible = isPadSource ? settings.PadSplit ? available : preferred || available : 0xff;
  let selectedCount = 0;
  const voices: RandomVoiceField[] = Array.from({ length: 8 }, (_, index) => {
    const bit = 1 << index;
    const target = isPadSource ? settings.PadSplit ? (settings.Pad2VoiceAssign & bit ? 'pad2' : 'pad1') : padSource : source;
    let status: RandomVoiceStatus = 'limit';
    if (isPadSource && !(settings.VoiceMask & bit)) status = 'off';
    else if (isPadSource && owned & bit) status = 'reserved';
    else if ((eligible & bit) && selectedCount < settings.VoiceCount) { status = 'selected'; selectedCount += 1; }
    return { voice: index + 1, status, source: target };
  });
  const intervalSeconds = chordIntervalSecondsFromState(state.chordRate, getPhraseDurationForClockSource(state, state.harmonyClockSource ?? 'globalPhrase'));
  return { voices, selectedCount, intervalSeconds, spreadSeconds: intervalSeconds * settings.WaveSpread, source };
}

function percentageY(midi: number) { return (MIDI_MAX - midi) / (MIDI_MAX - MIDI_MIN) * 100; }
const noteName = formatMidiNoteName;

function NotesField({ settings, state, source, laneNumber, harmonyState, ranges }: { settings: SynthRandomSettings; state: SliderState; source: string; laneNumber:number; harmonyState?:HarmonyState|null; ranges:RandomRanges }) {
  const field = randomNotesField(settings, state,ranges);
  const representative=exampleSettings(settings,ranges);
  const exampleField=randomNotesField(representative,state);
  const modulated=Object.keys(ranges).length>0;
  const example = randomNotesExample(representative,state,laneNumber,harmonyState);
  const drawLabel = field.minDraws === field.maxDraws ? `${field.minDraws}` : `${field.minDraws}–${field.maxDraws}`;
  const bias = Math.round(exampleField.chordBias * 100);
  const biasLabel=rangeLabel({min:Math.round(field.biasMin*100),max:Math.round(field.biasMax*100)})+'%';
  const description = `Authored note field. Pitch window ${noteName(field.low)} to ${noteName(field.high)}; ${drawLabel} candidate draws per phrase, ${CLOCK_LABELS[settings.PhraseSource]} ${seconds(field.phraseSeconds)}. ${example.length?`Deterministic illustrative phrase of ${example.length} notes from the available harmony, not future events.`:'Actual notes and positions are not shown.'}`;
  return <section className="cp-random-field cp-random-notes" data-random-visual="notes" data-field-kind="authored" aria-label={description} style={{'--random-pigment': padColors(source)} as React.CSSProperties}>
    <header className="cp-random-field-heading"><strong>Random Notes</strong><small>Authored field · not a playback trace</small></header>
    <div className="cp-random-register-heading"><span>Pitch window</span><strong>{noteName(field.low)}–{noteName(field.high)}</strong><span>{rangeLabel(field.octave,signed)} oct · {rangeLabel(field.span)} oct range</span></div>
    <div className="cp-random-register" role="img" aria-label={`Register window ${noteName(field.low)} through ${noteName(field.high)}, actual harmony selects pitches within it${example.length?`; illustrative phrase: ${example.map(note=>noteName(note.midi)).join(', ')} — not future events`: ''}`}>
      {[24,48,72,96,120].map(midi => <div key={midi} className="cp-random-register-tick" style={{top:`${percentageY(midi)}%`}}><span>{noteName(midi)}</span><i/></div>)}
      <div className="cp-random-range-band" data-range-low={field.low} data-range-high={field.high} style={{top:`${percentageY(field.high)}%`,height:`${percentageY(field.low)-percentageY(field.high)}%`}}/>
      {(ranges.NotesOctave||ranges.OctaveRange)&&<>
        <div className="cp-random-register-edge" data-edge="lower" data-edge-min={field.low} data-edge-max={field.lowMax} title="Possible lower bounds of the register window" style={{top:`${percentageY(field.lowMax)}%`,height:`${percentageY(field.low)-percentageY(field.lowMax)}%`}}/>
        <div className="cp-random-register-edge" data-edge="upper" data-edge-min={field.highMin} data-edge-max={field.high} title="Possible upper bounds of the register window" style={{top:`${percentageY(field.high)}%`,height:`${percentageY(field.highMin)-percentageY(field.high)}%`}}/>
      </>}
      {modulated&&<div className="cp-random-example-band" data-example-low={exampleField.low} data-example-high={exampleField.high} style={{top:`${percentageY(exampleField.high)}%`,height:`${percentageY(exampleField.low)-percentageY(exampleField.high)}%`}}/>}
      <div className="cp-random-time-edge" aria-hidden="true"/>
      {!!example.length&&<div className="cp-random-example-plot" data-example-kind="deterministic" data-example-count={example.length} role="img" aria-label={`Illustrative phrase in order: ${example.map(note=>noteName(note.midi)).join(', ')}. Not future events or playback.`}>
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
          <path className="cp-random-example-thread" d={`M${example.map(note=>`${note.phase*1000} ${percentageY(note.midi)*10}`).join(' L')}`} fill="none" vectorEffect="non-scaling-stroke"/>
          {example.map((note,index)=><path key={index} className="cp-random-example-stem" d={`M${note.phase*1000} 1000V${percentageY(note.midi)*10}`} fill="none" vectorEffect="non-scaling-stroke"/>)}
        </svg>
        {example.map((note,index)=>{
          const leftGap=index===0?1:note.phase-example[index-1]!.phase;
          const rightGap=index===example.length-1?1:example[index+1]!.phase-note.phase;
          const label=example.length<=12&&Math.min(leftGap,rightGap)>.055;
          return <span key={index} className="cp-random-example-bud" title={`Example ${noteName(note.midi)}`} data-example-midi={note.midi} style={{left:`${note.phase*100}%`,top:`${percentageY(note.midi)}%`,'--bud-size':`${7+(note.velocity-.5)*8}px`} as React.CSSProperties}><i/>{label&&<b data-below={percentageY(note.midi)<15?'true':undefined}>{noteName(note.midi)}</b>}</span>;
        })}
      </div>}
    </div>
    <div className="cp-random-phrase-axis"><span>Phrase start</span><strong>{CLOCK_LABELS[settings.PhraseSource]}</strong><span>{seconds(field.phraseSeconds)}</span></div>
    <div className="cp-random-summary-grid">
      <div className="cp-random-summary-item"><div><span>Candidate draws / phrase</span><strong>{drawLabel}</strong></div>{ranges.Density&&<small>Density {rangeLabel(field.density)}</small>}<div className="cp-random-draws" aria-hidden="true" data-min-draws={field.minDraws} data-max-draws={field.maxDraws}>{Array.from({length:MAX_DRAWS},(_,i)=><i key={i} data-fill={i<field.minDraws?'certain':i<field.maxDraws?'possible':'empty'}/>)}</div></div>
      <div className="cp-random-summary-item"><div><span>Chord-tone preference</span><strong>{biasLabel}</strong></div><div className="cp-random-bias" aria-hidden="true"><i style={{width:`${bias}%`}}/>{ranges.TensionValue&&<b className="cp-random-bias-range" style={{left:`${field.biasMin*100}%`,width:`${(field.biasMax-field.biasMin)*100}%`}}/>}</div><small>Only when both pitch pools exist</small></div>
    </div>
    <p className="cp-random-field-note">{example.length?`Illustrative generated result · ${example.length} notes from the available harmony${modulated?' · dashed example window inside authored range; narrow strips show possible edges':''} · not future events.`:'Shared harmony determines the pitch pool; note timing and pitches are drawn by the engine.'}</p>
  </section>;
}

const statusLabels: Record<RandomVoiceStatus,string> = {selected:'eligible',off:'disabled',reserved:'reserved by another sequencer',limit:'outside current voice limit or assignment'};
function ChordField({ settings, state, laneNumber, isPadSource, ranges }: { settings: SynthRandomSettings; state: SliderState; laneNumber: number; isPadSource: boolean; ranges:RandomRanges }) {
  const spread=limits(settings,ranges,'WaveSpread'),octave=limits(settings,ranges,'Octave');
  const representative=exampleSettings(settings,ranges);
  const field = randomChordField(settings, state, laneNumber, isPadSource);
  const summary = field.voices.filter(voice => voice.status === 'selected').map(voice => `V${voice.voice} ${voice.source === 'pad1' ? 'Pad 1' : voice.source === 'pad2' ? 'Pad 2' : voice.source}`).join(', ');
  const description = `Authored chord voice allocation ${field.selectedCount} of ${settings.VoiceCount} requested voices. ${summary || 'No eligible voices'}. Attack window ${rangeLabel(spread,n=>String(Math.round(n*100)))} percent of harmony interval, not actual pitches or playback timing.`;
  const pad1 = field.voices.filter(voice=>voice.status==='selected'&&voice.source==='pad1').length;
  const pad2 = field.voices.filter(voice=>voice.status==='selected'&&voice.source==='pad2').length;
  const rng=exampleSeed(state,laneNumber,'chords');
  const exampleDelays=Array.from({length:8},()=>rng()*representative.WaveSpread).sort((a,b)=>a-b);
  return <section className="cp-random-field cp-random-chords" data-random-visual="chords" data-field-kind="authored" aria-label={description} style={{'--random-pigment':padColors(field.source)} as React.CSSProperties}>
    <header className="cp-random-field-heading"><strong>Random Chords</strong><small>Authored field · not a playback trace</small></header>
    <div className="cp-random-chord-layout">
      <div className="cp-random-crown-panel">
        <div className="cp-random-register-heading"><span>Voice crown</span><strong data-eligible-count={field.selectedCount}>{field.selectedCount}/{settings.VoiceCount} eligible</strong>{isPadSource&&<span>{pad1} Pad 1 · {pad2} Pad 2</span>}</div>
        <svg className="cp-random-crown" viewBox="0 0 320 106" role="img" aria-label={field.voices.map(voice=>`Voice ${voice.voice}: ${statusLabels[voice.status]}${voice.status==='selected'?` ${voice.source}`:''}`).join('; ')}>
          <path d="M160 82V92" fill="none" stroke="var(--cp-ink,currentColor)" strokeWidth="1.3"/>
          {field.voices.map((voice,index)=>{
            const x=22+index*(276/7), y=25, color=padColors(voice.source), used=voice.status==='selected';
            // Every branch is an indexed voice. There are no inferred pitches or timed notes.
            return <g key={voice.voice} data-voice={voice.voice} data-voice-status={voice.status} data-voice-source={voice.source} className="cp-random-crown-voice" style={{'--voice-pigment':color} as React.CSSProperties}>
              <title>{`Voice ${voice.voice}: ${statusLabels[voice.status]}${used?` · ${voice.source}`:''}`}</title>
              <path className="cp-random-crown-branch" d={`M160 82 Q${x} 70 ${x} ${y+9}`} fill="none" strokeWidth={used?1.5:1}/>
              <ellipse className="cp-random-crown-petal" cx={x} cy={y} rx="5.5" ry="10" transform={`rotate(${(index-3.5)*9} ${x} ${y+9})`}/>
              {voice.status==='reserved'&&<path d={`M${x-6} ${y-7}l12 14`} stroke="var(--cp-dim,currentColor)" strokeWidth="1.15"/>}
              <text className="cp-random-crown-number" x={x} y="12" textAnchor="middle">{voice.voice}</text>
            </g>;
          })}
          <path d="M150 91 Q160 95 170 91" fill="none" stroke="var(--cp-line,currentColor)" strokeWidth="1.3"/>
        </svg>
        {isPadSource&&<div className="cp-random-legend" aria-hidden="true"><span><i className="pad1"/>Pad 1</span><span><i className="pad2"/>Pad 2</span><span><i className="unselected"/>Inactive</span><span><i className="reserved"/>Reserved</span></div>}
      </div>
      <div className="cp-random-chord-timing">
        <div className="cp-random-register-heading"><span>Wave spread</span><strong>{rangeLabel(spread,n=>String(Math.round(n*100)))}%</strong><span>{rangeLabel({min:field.intervalSeconds*spread.min,max:field.intervalSeconds*spread.max},seconds)} window</span></div>
        <div className="cp-random-spread-rail" role="img" aria-label={`Authored stochastic attack window from chord start through ${rangeLabel(spread,n=>String(Math.round(n*100)))} percent of interval, with illustrative offsets only`} data-spread={settings.WaveSpread} data-spread-min={spread.min} data-spread-max={spread.max}><div className="cp-random-spread-fill" style={{width:`${spread.max*100}%`}}/><i style={{left:`${spread.max*100}%`}}/>{ranges.WaveSpread&&<i className="cp-random-spread-min" style={{left:`${spread.min*100}%`}}/>}{representative.WaveSpread>0&&field.voices.filter(voice=>voice.status==='selected').map(voice=><b className="cp-random-spread-example" key={voice.voice} title={`Voice ${voice.voice}: illustrative attack offset ${seconds(exampleDelays[voice.voice-1]!*field.intervalSeconds)}`} style={{left:`${exampleDelays[voice.voice-1]!*100}%`,background:padColors(voice.source),top:`${(voice.voice-1)%3*8+4}px`}}/>)}</div>
        <div className="cp-random-phrase-axis"><span>Chord start</span><strong>Harmony interval</strong><span>{seconds(field.intervalSeconds)}</span></div><small className="cp-random-example-label">{spread.max===0?'All selected voices together':`Illustrative stagger${ranges.WaveSpread?` at ${Math.round(representative.WaveSpread*100)}%`:''} · not scheduled attacks`}</small>
        <div className="cp-random-register-heading cp-random-transpose-heading"><span>Octave offset</span><strong>{rangeLabel(octave,signed)} oct</strong><span>{rangeLabel({min:octave.min*12,max:octave.max*12},signed)} st</span></div>
        <div className="cp-random-octave-ruler" aria-hidden="true">{Array.from({length:9},(_,i)=>i-4).map(oct=><i key={oct} data-in-range={oct>=octave.min&&oct<=octave.max?'true':undefined} data-current={oct===representative.Octave?'true':undefined}><span>{signed(oct)}</span></i>)}</div>
        <p className="cp-random-field-note">{isPadSource ? settings.FitEnvelope ? 'Pad hold fits the chord window.' : 'Pad hold follows its authored envelope.' : 'Hold follows the selected non-pad source.'}</p>
      </div>
    </div>
    <p className="cp-random-field-note">Shared harmony supplies the chord. The crown shows eligible voices, not pitches; actual attacks are randomly staggered inside the window.</p>
  </section>;
}

export function RandomSlotVisualization({ settings, state, laneNumber, isPadSource, harmonyState, ranges={} }: { settings: SynthRandomSettings; state: SliderState; laneNumber: number; isPadSource: boolean; harmonyState?:HarmonyState|null; ranges?:RandomRanges }) {
  const source = normalizeSynthEuclidSource(state[`synthEuclid${laneNumber}Source` as 'synthEuclid1Source']);
  return settings.Mode==='notes' ? <NotesField settings={settings} state={state} source={source} laneNumber={laneNumber} harmonyState={harmonyState} ranges={ranges}/> : <ChordField settings={settings} state={state} laneNumber={laneNumber} isPadSource={isPadSource} ranges={ranges}/>;
}
