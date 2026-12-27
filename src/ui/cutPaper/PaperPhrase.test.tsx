import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRestNotesCell, createDefaultNotesLane, notesLaneCellIndex, type NotesCell, type SynthSequenceVariation } from '../sequencer/synthSequenceVariations';
import PaperPhrase, { paperAuthoredTriggerControls, paperAuthoredVisualValues, projectPaperPhrase } from './PaperPhrase';

const fixed = (notes:number[]):NotesCell=>({kind:'chord',gateBeats:1,articulation:'inherit',chord:{behavior:'fixed',degree:0,quality:'diatonic',extensions:[],voicing:{inversion:0,spread:0,register:0,bass:'inversion'},notes:notes.map(midi=>({midi,velocity:1}))}});
test('authored projection links repeated cell owners, fixed pitches, chord crowns and explicit rests',()=>{
 const pattern=[true,false,true,true,true,false,true];
 const lane={...createDefaultNotesLane(3),advance:'hits' as const,direction:'reverse' as const};
 let hit=0; const labels=pattern.map(on=>on?notesLaneCellIndex(lane,hit++):null);
 const cells=[fixed([60,64,67]),createRestNotesCell(),fixed([72])];
 const marks=projectPaperPhrase(pattern,labels,cells,60,0);
 assert.deepEqual(marks.map(m=>[m.step,m.cellIndex,m.kind,m.pitch]),[[0,2,'chord',72],[2,1,'rest',null],[3,0,'chord',191/3],[4,2,'chord',72],[6,1,'rest',null]]);
 assert.equal(marks[2]?.pitches.length,3); assert.ok(marks[0]?.mark.includes('C'));
 const html=renderToStaticMarkup(<PaperPhrase pattern={pattern} labels={labels} cells={cells} selectedCells={[2]} probability={[.5,1,1,1,1,1,1]} ratchet={[2]} playhead={4} lastAttack={4} lastPlayedCell={2} keyRoot={60} scaleId={0} printed onSelectCell={()=>{}}/>);
 assert.match(html,/Step 1, Notes cell 3/);assert.match(html,/Step 5, Notes cell 3/);assert.match(html,/50%/);assert.match(html,/cp-chance-arc/);assert.match(html,/cp-phrase-ratchet/);assert.match(html,/selected sounded/);
 const legacy=renderToStaticMarkup(<PaperPhrase pattern={pattern} labels={labels} cells={cells} selectedCells={[]} probability={[]} ratchet={[]} playhead={-1} lastAttack={-1} keyRoot={60} scaleId={0} printed={false} onSelectCell={()=>{}}/>);
 assert.doesNotMatch(legacy,/cp-phrase-leaf|cp-phrase-bud/);assert.match(legacy,/notes follow engine/);
});
test('only actual fixed authored values are drawn, with independent lane direction and advance',()=>{
 const variation={lane:{state:{subLaneStates:{expression:{enabled:true,steps:3,direction:'pingpong',followTriggerHits:true},morph:{enabled:true,steps:2,direction:'reverse',followTriggerHits:false},distance:{enabled:true,steps:3,direction:'forward',followTriggerHits:true,valueMode:'range',rangeMin:0,rangeMax:1}}},overrides:{expression:[[.2,.7,1]],morph:[[.1,.9]],distance:[[.2,.5,.9]]}}} as unknown as SynthSequenceVariation;
 assert.deepEqual(paperAuthoredVisualValues(variation,2,3),{expression:.7,morph:.9,distance:undefined});
 assert.deepEqual(paperAuthoredVisualValues(variation,3,4),{expression:.2,morph:.1,distance:undefined});
 assert.deepEqual(paperAuthoredVisualValues(null,0,0),{expression:undefined,morph:undefined,distance:undefined});
});

test('valid imported ratchets retain 8 and dormant/short lanes never leak stale values',()=>{
 const variation={lane:{state:{subLaneStates:{probability:{enabled:false,steps:2,direction:'forward'},ratchet:{enabled:true,steps:2,direction:'reverse',followTriggerHits:false}}},overrides:{probability:[[0,.25]],ratchet:[[8,3,7,6]]}}} as unknown as SynthSequenceVariation;
 assert.deepEqual(paperAuthoredTriggerControls({variation,probability:[.3],ratchet:[2]},1,0),{probability:undefined,ratchet:8});
 assert.deepEqual(paperAuthoredTriggerControls({variation,probability:[.3],ratchet:[2]},4,0),{probability:undefined,ratchet:3});
 assert.deepEqual(paperAuthoredTriggerControls({probability:[.3],ratchet:[2,8,7],legacyRatchetSteps:2},3,1),{probability:undefined,ratchet:8});
 assert.deepEqual(paperAuthoredTriggerControls({probability:[.3],ratchet:[2,8,7],legacyRatchetEnabled:false,legacyProbabilityEnabled:false},0,0),{probability:undefined,ratchet:undefined});
});
