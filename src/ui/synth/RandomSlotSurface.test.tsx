import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_STATE, type SliderState } from '../state';
import { RandomSlotSurface } from './RandomSlotSurface';
import { randomNotesField, randomChordField, randomNotesExample, randomAuthoredRange } from './RandomSlotVisualization';
import { createHarmonyState, type HarmonyState } from '../../audio/harmony';
import { synthRandomSettingsFromState } from '../sequencer/synthRandomSlot';
import {
  disableRandomNotesWithoutSource,
  enableRandomNotesSourceForEdit,
  randomNotesLanesWithoutSource,
} from '../sequencer/randomSlotSources';
import { normalizeSynthSequencerFaceState } from '../sequencer/sequencerModeTypes';

const noop = () => undefined;

function render(state: SliderState, laneNumber: number, isPadSource = true, harmonyState?:HarmonyState|null, runtime:Record<string,{mode:string;dualRange?:{min:number;max:number}}>={}): string {
  const Slider = ((props: { paramKey: string; label: string }) => (
    <span data-slider={props.paramKey}>{props.label}</span>
  )) as never;
  const Select = ((props: { label: string }) => <span data-select={props.label} />) as never;
  return renderToStaticMarkup(
    <RandomSlotSurface
      laneNumber={laneNumber}
      state={state}
      isPadSource={isPadSource}
      harmonyState={harmonyState}
      onParamChange={noop}
      onSelectChange={noop}
      sliderProps={((key:string) => runtime[key]??{mode:'single'}) as never}
      SliderComponent={Slider}
      SelectComponent={Select}
    />,
  );
}

function withRandomSlot(state: SliderState, lane: number): SliderState {
  const faces = normalizeSynthSequencerFaceState(state.synthSequencerFaces);
  faces.slots[lane - 1] = { ...faces.slots[lane - 1]!, mode: 'random' };
  return { ...state, synthSequencerFaces: faces };
}

test('a Random Chords slot shows its own shared sliders and the voice assignment', () => {
  const html = render({ ...DEFAULT_STATE, synthEuclid5RandomMode: 'chords' }, 5);
  assert.match(html, /data-slider="synthEuclid5RandomWaveSpread"/);
  assert.match(html, /data-slider="synthEuclid5RandomOctave"/);
  assert.doesNotMatch(html, /synthEuclid5RandomDensity/);
  assert.equal((html.match(/voice-mask-btn/g) ?? []).length, 8, 'eight pad voices');
  assert.match(html, /Split pads/);
  assert.match(html, /Fit chord/);
});

test('a Random Notes slot shows density, register, clock and tension, bound to its own keys', () => {
  const html = render({ ...DEFAULT_STATE, synthEuclid6RandomMode: 'notes' }, 6);
  for (const param of ['Density', 'NotesOctave', 'OctaveRange', 'TensionValue']) {
    assert.match(html, new RegExp(`data-slider="synthEuclid6Random${param}"`));
  }
  assert.match(html, /data-select="Clock"/);
  assert.doesNotMatch(html, /voice-mask-btn/);
});

test('chords on a non-pad source hide the pad-only controls', () => {
  const html = render({ ...DEFAULT_STATE, synthEuclid5RandomMode: 'chords' }, 5, false);
  assert.doesNotMatch(html, /voice-mask-btn/);
  assert.doesNotMatch(html, /Split pads/);
  assert.doesNotMatch(html, /Fit chord/);
});

test('a Random Notes slot brings its source up and stops when the source goes away', () => {
  const base = withRandomSlot({
    ...DEFAULT_STATE,
    synthEuclid5RandomMode: 'notes',
    synthEuclid5Source: 'lead2',
    synthEuclid5Enabled: true,
    lead2Enabled: false,
  }, 5);
  assert.deepEqual(randomNotesLanesWithoutSource(base), [5], 'enabled against a muted source');
  assert.equal(disableRandomNotesWithoutSource(base).synthEuclid5Enabled, false);

  const next = { ...base };
  enableRandomNotesSourceForEdit(next, 'synthEuclid5Source');
  assert.equal(next.lead2Enabled, true, 'choosing the source switches it on');
  assert.deepEqual(randomNotesLanesWithoutSource(next), []);

  const chords = { ...base, synthEuclid5RandomMode: 'chords' as const };
  assert.deepEqual(randomNotesLanesWithoutSource(chords), [], 'Random Chords does not follow the source toggle');
});


test('Random Notes authored field maps exact native register window, candidate draw bounds, and tension bias; no fabricated notes', () => {
  const state = { ...DEFAULT_STATE, synthEuclid6RandomMode: 'notes' as const, synthEuclid6RandomNotesOctave: -4,
    synthEuclid6RandomOctaveRange: 4, synthEuclid6RandomDensity: 12, synthEuclid6RandomTensionMode: 'bypass' as const };
  const settings = synthRandomSettingsFromState(state, 6);
  const result = randomNotesField(settings, state);
  assert.deepEqual([result.low,result.high,result.minDraws,result.maxDraws], [24,64,36,38]);
  assert.equal(result.chordBias,.9);
  const html = render(state,6,false);
  assert.match(html,/data-random-visual="notes" data-field-kind="authored"/);
  assert.match(html,/data-range-low="24" data-range-high="64"/);
  assert.match(html,/data-min-draws="36" data-max-draws="38"/);
  assert.match(html,/not a playback trace/);
  assert.equal((html.match(/data-fill="certain"/g)??[]).length,36);
  assert.equal((html.match(/data-fill="possible"/g)??[]).length,2);
  const high = {...state,synthEuclid6RandomNotesOctave:4,synthEuclid6RandomOctaveRange:4,synthEuclid6RandomDensity:.1,synthEuclid6RandomTensionMode:'locked' as const,synthEuclid6RandomTensionValue:.5};
  const highResult=randomNotesField(synthRandomSettingsFromState(high,6),high);
  assert.deepEqual([highResult.low,highResult.high,highResult.minDraws,highResult.maxDraws],[112,127,1,2]);
  assert.equal(highResult.chordBias,.7);
});

test('Random Chords visual allocation respects native voice limit, occupied pad voices, split assignment and non-pad voices',()=>{
  const base = withRandomSlot({...DEFAULT_STATE,synthEuclideanMasterEnabled:true,synthEuclid1Enabled:true,synthEuclid1Source:'pad1',synthEuclid1VoiceMask:3,
    synthEuclid5Source:'pad1',synthEuclid5RandomMode:'chords',synthEuclid5RandomVoiceMask:255,synthEuclid5RandomVoiceCount:3,
    synthEuclid5RandomPadSplit:true,synthEuclid5RandomPad2VoiceAssign:0b00010100,synthEuclid5RandomWaveSpread:.5},5);
  const field=randomChordField(synthRandomSettingsFromState(base as unknown as Record<string,unknown>,5),base,5,true);
  assert.equal(field.selectedCount,3);
  assert.deepEqual(field.voices.map(v=>v.status),['reserved','reserved','selected','selected','selected','limit','limit','limit']);
  assert.deepEqual(field.voices.filter(v=>v.status==='selected').map(v=>[v.voice,v.source]),[[3,'pad2'],[4,'pad1'],[5,'pad2']]);
  assert.equal(field.spreadSeconds,field.intervalSeconds*.5);
  const html=render(base,5);
  assert.match(html,/data-field-kind="authored"/);
  assert.match(html,/data-eligible-count="3"/);
  assert.equal((html.match(/data-voice-status="selected"/g)??[]).length,3);
  assert.equal((html.match(/data-voice-status="reserved"/g)??[]).length,2);
  const single={...base,synthEuclid5RandomPadSplit:false};
  const singleField=randomChordField(synthRandomSettingsFromState(single,5),single,5,true);
  assert.deepEqual(singleField.voices.filter(v=>v.status==='selected').map(v=>v.voice),[4,6,7]);
  const noPad={...base,synthEuclid5Source:'lead1' as const,synthEuclid5RandomVoiceMask:0};
  const lead=randomChordField(synthRandomSettingsFromState(noPad,5),noPad,5,false);
  assert.deepEqual(lead.voices.filter(v=>v.status==='selected').map(v=>v.voice),[1,2,3]);
});


test('illustrative note field uses actual harmony pool, isolated deterministic stream and no fallback when harmony missing',()=>{
  const state={...DEFAULT_STATE,synthEuclid6RandomMode:'notes' as const,synthEuclid6RandomDensity:5,synthEuclid6RandomNotesOctave:0,synthEuclid6RandomOctaveRange:2};
  const settings=synthRandomSettingsFromState(state,6);
  const harmony=createHarmonyState('random-visual-example-test',.3,1,.5,8,'manual','Major (Ionian)',0,16);
  const before=JSON.stringify(state);
  const example=randomNotesExample(settings,state,6,harmony);
  assert.deepEqual(example,randomNotesExample(settings,state,6,harmony));
  assert.equal(JSON.stringify(state),before);
  const bounds=randomNotesField(settings,state);
  assert.ok(example.length>=bounds.minDraws&&example.length<=bounds.maxDraws);
  assert.ok(example.every((n,i)=>n.midi>=64&&n.midi<=88&&[0,2,4,5,7,9,11].includes(n.midi%12)&&n.phase>=0&&n.phase<1&&n.velocity>=.5&&n.velocity<.9&&(!i||example[i-1]!.phase<=n.phase)));
  assert.deepEqual(randomNotesExample(settings,state,6,null),[]);
  assert.deepEqual(randomNotesExample(settings,state,6,{...harmony,runtimeHarmonyReady:true,runtimeNotePoolMidi:[]}),[]);
  const rendered=render(state,6,false,harmony);
  assert.match(rendered,/data-example-kind="deterministic"/);
  assert.match(rendered,/not future events/);
  assert.equal((rendered.match(/data-example-midi=/g)??[]).length,example.length);
  assert.doesNotMatch(render(state,6,false,null),/data-example-midi/);
});

test('actual renderer dual ranges drive full note window edges and draw envelope, stale single range ignored',()=>{
  const state={...DEFAULT_STATE,synthEuclid6RandomMode:'notes' as const,synthEuclid6RandomDensity:.5,synthEuclid6RandomNotesOctave:0,synthEuclid6RandomOctaveRange:2};
  const ranges={Density:{min:.1,max:.7},NotesOctave:{min:-1,max:0},OctaveRange:{min:1,max:2}};
  const field=randomNotesField(synthRandomSettingsFromState(state,6),state,ranges);
  assert.deepEqual([field.low,field.high,field.lowMax,field.highMin,field.minDraws,field.maxDraws],[52,88,64,64,1,4]);
  const runtime=Object.fromEntries(Object.entries(ranges).map(([k,range])=>['synthEuclid6Random'+k,{mode:'walk',dualRange:range}]));
  const html=render(state,6,false,null,runtime);
  assert.match(html,/data-range-low="52" data-range-high="88"/);
  assert.match(html,/data-edge="upper" data-edge-min="64" data-edge-max="88"/);
  assert.match(html,/data-min-draws="1" data-max-draws="4"/);
  assert.match(html,/data-example-low="64" data-example-high="88"/);
  const changed=render(state,6,false,null,{...runtime,synthEuclid6RandomOctaveRange:{mode:'shape',dualRange:{min:2,max:3}}});
  assert.match(changed,/data-edge="upper" data-edge-min="76" data-edge-max="100"/);
  assert.match(render(state,6,false,null,{...runtime,synthEuclid6RandomDensity:{mode:'single',dualRange:{min:4,max:12}}}),/data-min-draws="2" data-max-draws="3"/);
  assert.equal(randomAuthoredRange('Density','single',{min:1,max:2}),undefined);
  assert.deepEqual(randomAuthoredRange('NotesOctave','shape',{min:7,max:-.6}),{min:-1,max:4});
});
test('chord spread and octave full authored bounds use actual renderer; pad buttons have meaningful accessible state',()=>{
  const state={...DEFAULT_STATE,synthEuclid5RandomMode:'chords' as const,synthEuclid5RandomWaveSpread:.5,synthEuclid5RandomOctave:0};
  const markup=render(state,5,true,null,{synthEuclid5RandomWaveSpread:{mode:'sampleHold',dualRange:{min:.1,max:.75}},synthEuclid5RandomOctave:{mode:'shape',dualRange:{min:-2,max:1}}});
  assert.match(markup,/data-spread-min="0.1" data-spread-max="0.75"/);
  assert.equal((markup.match(/data-in-range="true"/g)??[]).length,4);
  assert.match(markup,/data-voice-assignment="(?:off|pad1|pad2)" aria-pressed="(?:true|false)" aria-label="Voice 1:/);
  assert.doesNotMatch(markup,/linear-gradient/);
});
