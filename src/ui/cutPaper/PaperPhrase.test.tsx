import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRestNotesCell, createDefaultNotesLane, notesLaneCellIndex, type NotesCell, type SynthSequenceVariation } from '../sequencer/synthSequenceVariations';
import PaperPhrase, { paperAuthoredTriggerControls, paperAuthoredVisualValues, projectPaperPhrase, paperPageGeometry, paperScoreGeometry } from './PaperPhrase';

const fixed = (notes:number[]):NotesCell=>({kind:'chord',gateBeats:1,articulation:'inherit',chord:{behavior:'fixed',degree:0,quality:'diatonic',extensions:[],voicing:{inversion:0,spread:0,register:0,bass:'inversion'},notes:notes.map(midi=>({midi,velocity:1}))}});
test('authored projection links repeated cell owners, fixed pitches, chord crowns and explicit rests',()=>{
 const pattern=[true,false,true,true,true,false,true];
 const lane={...createDefaultNotesLane(3),advance:'hits' as const,direction:'reverse' as const};
 let hit=0; const labels=pattern.map(on=>on?notesLaneCellIndex(lane,hit++):null);
 const cells=[fixed([60,64,67]),createRestNotesCell(),fixed([72])];
 const marks=projectPaperPhrase(pattern,labels,cells,60,0);
 assert.deepEqual(marks.map(m=>[m.step,m.cellIndex,m.kind,m.pitch]),[[0,2,'chord',72],[2,1,'rest',null],[3,0,'chord',60],[4,2,'chord',72],[6,1,'rest',null]]);
 assert.equal(marks[2]?.pitches.length,3); assert.ok(marks[0]?.mark.includes('C'));
 const html=renderToStaticMarkup(<PaperPhrase pattern={pattern} labels={labels} cells={cells} selectedCells={[2]} probability={[.5,1,1,1,1,1,1]} ratchet={[2]} playhead={4} keyRoot={60} scaleId={0} printed onSelectCell={()=>{}}/>);
 assert.match(html,/Step 1, Notes cell 3/);assert.match(html,/Step 5, Notes cell 3/);assert.match(html,/50%/);assert.match(html,/cp-chance-arc/);assert.match(html,/cp-phrase-ratchet/);assert.match(html,/cp-phrase-bud selected/);assert.doesNotMatch(html,/sounded/); // coarse legacy telemetry cannot claim an allocated attack
 const legacy=renderToStaticMarkup(<PaperPhrase pattern={pattern} labels={labels} cells={cells} selectedCells={[]} probability={[]} ratchet={[]} playhead={-1} keyRoot={60} scaleId={0} printed={false} onSelectCell={()=>{}}/>);
 assert.doesNotMatch(legacy,/cp-phrase-leaf|cp-phrase-bud/);assert.match(legacy,/Notes follow the engine until explicitly authored/);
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

test('mobile page actually projects shared global indices and preserves first-loop hit identity',()=>{
 const pattern=Array.from({length:16},(_,i)=>[0,3,7,8,11,15].includes(i));
 const cells=[fixed([60,64,67,71]),fixed([67]),fixed([64]),fixed([71,74,78]),fixed([69])];let ordinal=0;
 const labels=pattern.map(v=>v?ordinal++%5:null);
 const html=renderToStaticMarkup(<PaperPhrase pattern={pattern} labels={labels} cells={cells} selectedCells={[3]} probability={[]} ratchet={[]} paperPage={{start:8,count:8}} playhead={8} keyRoot={65} scaleId={0} printed onSelectCell={()=>{}}/>);
 assert.doesNotMatch(html,/Step 1, Notes/);assert.match(html,/Step 9, Notes cell 4/);assert.match(html,/Step 16, Notes cell 1/);assert.match(html,/Cmaj7/);
});


test('every desktop/compact page covers the exact active global cell indices, preserving the resize anchor',()=>{
 for (let length=1;length<=32;length++) for(const compact of [false,true]) {
   const first=paperPageGeometry(length,0,compact);
   const covered:number[]=[];
   for(let page=0;page<first.pages;page++) {
     const next=paperPageGeometry(length,page*first.count,compact);
     assert.equal(next.start,page*first.count);
     for(let i=next.start;i<Math.min(length,next.start+next.count);i++)covered.push(i);
   }
   assert.deepEqual(covered,Array.from({length},(_,i)=>i));
   assert.ok(paperPageGeometry(length,99,compact).start<length);
 }
 assert.deepEqual(paperPageGeometry(16,8,true),{start:8,count:8,pages:2});
 assert.deepEqual(paperPageGeometry(16,8,false),{start:0,count:16,pages:1});
 assert.deepEqual(paperPageGeometry(32,23,false),{start:16,count:16,pages:2});
});

test('responsive score centers match native grid cells without distorting the marks',()=>{
 for(const cols of [8,16]) for(const px of [180,225,370,580,1050]) for(const height of [52,134]) {
   const g=paperScoreGeometry(cols,height,px,true);
   const cellWidth=(px-4*(cols-1))/cols;
   assert.ok(px/g.width*height<=146+1e-8);
   for(let i=0;i<cols;i++)assert.ok(Math.abs(g.x(i)*px/g.width-(i*(cellWidth+4)+cellWidth/2))<1e-7);
 }
});
