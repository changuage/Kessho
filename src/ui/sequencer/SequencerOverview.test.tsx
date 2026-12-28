import { PartTimingSummary, partTimingExceptions } from '../global/PartTimingSummary';
import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { createDefaultSynthSequencerFaceState } from './sequencerModeTypes';
import { SequencerOverview, type SequencerOverviewRow } from './SequencerOverview';
import { createSequencer } from '../../audio/drumSequencer';
import { PartLaneStack } from './PartLaneStack';
import { WalkerGridLanes } from '../synth/WalkerGridLanes';
import type { UseEuclideanSequencerResult } from './useEuclideanSequencer';
import { SequencerPartTiming } from './SequencerPartTiming';
import { DEFAULT_STATE } from '../state';
import { SequencerTimingControls } from './SequencerTimingControls';
import { SequencerSlider } from './SequencerSlider';

test('Overview renders six parts with the right actions and independent routing', () => {
  const { slots } = createDefaultSynthSequencerFaceState();
  const types = ['euclid', 'anchorWalker', 'orbit', 'anchorWalker', 'random', 'random'] as const;
  const rows = slots.map(({ partId }, index): SequencerOverviewRow => ({
    index, partId, type: types[index]!, name: 'Part ' + (index + 1),
    enabled: true, solo: false, dimmed: false, sound: 'pad1', color: '#abc',
    extraRoutes: index === 1 ? 2 : 0,
    randomMode: index === 5 ? 'notes' : 'chords',
    variation: index === 0 ? { value: 'B', options: ['A', 'B'], chained: false } : null,
    steps: index < 2 ? { pattern: [true, false], playhead: 0, locked: index === 0 } : null,
    macro: index < 2 ? null : <span>Macro</span>,
    printStrip: index === 5 ? <span>Take 6B</span> : null,
  }));
  const noop = () => {};
  const html = renderToStaticMarkup(
    <SequencerOverview rows={rows} soundOptions={[{ value: 'pad1', label: 'Pad 1' }]}
      showActivity printDisabled={false} onOpen={noop} onToggleEnabled={noop} onToggleSolo={noop}
      onSound={noop} onType={noop} onRandomMode={noop} onVariation={noop} onStep={noop} onPrint={noop} />,
  );
  const sections = html.split('<section').slice(1);
  assert.equal(sections.length, 6);
  for (const [index, section] of sections.entries()) {
    if (index < 2) {
      const trigger = section.match(/<button[^>]+aria-label="Part \d trigger 1"[^>]*>/)?.[0];
      assert.ok(trigger);
      assert.equal(trigger.includes('disabled'), index === 0);
    }
    assert.ok(section.includes('aria-label="Part ' + (index + 1) + ' sound"'));
    assert.ok(section.includes('aria-label="' + (index ? 'Print' : 'Record') + ' Part ' + (index + 1) + '"'));
    assert.equal(section.includes('sov-variation'), index === 0);
    assert.equal(section.includes('sov-steps'), index < 2);
    assert.equal(section.includes('sov-recent'), index >= 2);
    assert.equal(section.includes('sov-extra'), index === 1);
    assert.equal(section.includes('random mode'), index >= 4);
    assert.equal(section.includes('Take 6B'), index === 5);
  }
});

test('the compact slider preserves musical units at the minimum, midpoint and maximum', () => {
  for (const [value, label] of [[-1, '-1.00'], [0, '0.00'], [1, '1.00']] as const) {
    const html = renderToStaticMarkup(
      <SequencerSlider label="Speed offset" min={-1} max={1} step={0.01} value={value} onChange={() => {}} />,
    );
    assert.ok(html.includes('role="slider"'));
    assert.ok(html.includes('aria-valuetext="' + label + '"'));
  }
});

test('Steps summaries, open editors and Walker Grid distinguish rejected triggers from audible hits', () => {
  const sub = { enabled: true, steps: 4, direction: 'forward', followTriggerHits: true };
  const seq = {
    activeTab: 5, activeSeq: createSequencer(5),
    hitCounts: [0, 0, 0, 0, 0, 1], candidateCounts: [0, 0, 0, 0, 0, 2],
    subLaneStates: Array.from({ length: 6 }, () => ({
      pitch: sub, probability: sub, ratchet: sub, trigCondition: sub,
    })),
  } as unknown as UseEuclideanSequencerResult;
  const noop = () => {};
  const stack = (openLane: 'probability' | 'ratchet' | 'trigCondition', playhead = 2) =>
    renderToStaticMarkup(<PartLaneStack seq={{ ...seq, openLane }} playhead={playhead}
      selectedStep={0} keyboardStep={() => null} keyboardTargetLabel="" onSelectStep={noop}
      pitch={{ displayRoot: 60, displayScaleIntervals: [0, 2, 4], noteMin: 48, noteMax: 72,
        onNoteMin: noop, onNoteMax: noop, onMode: noop }}
      />);
  const playing = (html: string) =>
    Array.from(html.split('seq-override-grid')[1]!.matchAll(/<div class="seq-step( playing)?"/g))
      .findIndex(match => match[1] !== undefined);
  const html = stack('probability');
  assert.deepEqual(Array.from(html.matchAll(/class="spark-playhead" x="(\d+)"/g), match => Number(match[1])),
    [0, 50, 0, 50], 'pitch and ratchet show hit one, probability and trig conditions show candidate two');
  assert.equal(playing(html), 1);
  assert.equal(playing(stack('trigCondition')), 1);
  assert.equal(playing(stack('ratchet')), 0);
  assert.equal(playing(renderToStaticMarkup(<WalkerGridLanes seq={seq} playhead={2} />)), 1);
  assert.equal(playing(stack('probability', -1)), -1);
  assert.equal(stack('probability', -1).includes('spark-playhead'), false);
  const native=(playhead:number)=>renderToStaticMarkup(<PartLaneStack seq={{...seq,openLane:'probability'}} nativePaperGrid playhead={playhead}
      selectedStep={0} keyboardStep={()=>null} keyboardTargetLabel="" onSelectStep={noop}
      pitch={{displayRoot:60,displayScaleIntervals:[0,2,4],noteMin:48,noteMax:72,onNoteMin:noop,onNoteMax:noop,onMode:noop}}/>);
  const curr=Array.from(native(2).matchAll(/class="cp-paper-lane-cell current" aria-current="step" aria-label="([^"]+)"/g),m=>m[1]!.split(',')[0]);
  assert.deepEqual(curr,['Pitch cell 1','Probability cell 2','Ratchet cell 1','Trig conditions cell 2']);
  assert.doesNotMatch(native(-1),/cp-paper-lane-cell current/);

});

test('the common timing controls show triplets, 1/64 and the musical swing percentage', () => {
  for (const [clock, swing, label] of [['1/8T', 0.25, '25%'], ['1/64', 0.75, '75%']] as const) {
    const html = renderToStaticMarkup(<SequencerTimingControls laneIndex={5} clock={clock} swing={swing}
      onClock={() => {}} onSwing={() => {}} />);
    assert.deepEqual(Array.from(html.matchAll(/<option value="([^"]+)"/g), match => match[1]),
      ['1/4', '1/4T', '1/8', '1/8T', '1/16', '1/16T', '1/32', '1/32T', '1/64']);
    assert.ok(html.includes('value="' + clock + '" selected=""'));
    assert.ok(html.includes('aria-valuetext="' + label + '"'));
    assert.equal(html.includes('type="range"'), false);
  }
});

test('the part header distinguishes clock ownership, first join and unmute', () => {
  const state = { ...DEFAULT_STATE, synthEuclidClockSource: 'globalBeat', synthEuclid6JoinPolicy: 'grid',
    synthEuclid6ResumeQuantization: 'nextBar' } as const;
  const html = renderToStaticMarkup(<SequencerPartTiming state={state} kind="synth" laneIndex={5} onSelectChange={() => {}} />);
  assert.ok(html.includes('Timing · Global · Grid'));
  assert.ok(html.includes('aria-label="Synth 6 beat source"'));
  assert.ok(html.includes('value="inherit" selected=""'));
  assert.ok(html.includes('value="grid" selected=""'));
  assert.ok(html.includes('Unmute: Next Bar'));
  const drum = renderToStaticMarkup(<SequencerPartTiming state={state} kind="drum" laneIndex={4} onSelectChange={() => {}} />);
  assert.ok(drum.includes('Timing · Local · Bar'));
  assert.ok(drum.includes('Unmute: Next Beat'));
});

test('Global lists the effective independent clocks and skips master followers', () => {
  const state = { ...DEFAULT_STATE, synthEuclidClockSource: 'globalBeat', drumEuclidClockSource: 'globalBeat',
    synthSequencerFaces: createDefaultSynthSequencerFaceState() } as const;
  for (const slot of state.synthSequencerFaces.slots) slot.mode = 'euclid';
  assert.ok(renderToStaticMarkup(<PartTimingSummary state={state} />).includes('All parts follow the master'));
  state.synthSequencerFaces.slots[2]!.mode = 'random';
  state.synthSequencerFaces.slots[4]!.mode = 'random';
  const clocks = partTimingExceptions({ ...state, drumEuclid6ClockSource: 'localBeat', drumEuclid6JoinPolicy: 'grid',
    synthEuclid1ClockSource: 'localBeat', synthEuclid1JoinPolicy: 'bar',
    harmonyClockSource: 'localPhrase', harmonySyncPolicy: 'nextPhrase',
    synthEuclid3RandomMode: 'notes', synthEuclid3RandomPhraseSource: 'localPhrase',
    synthEuclid5RandomMode: 'chords' });
  assert.deepEqual([...clocks], [['Own phrase · Next phrase', ['Harmony']], ['Local beat · Bar', ['Synth 1']],
    ['Own phrase', ['Synth 3']], ['Harmony', ['Synth 5']], ['Local beat · Grid', ['Kit 6']]]);
});
