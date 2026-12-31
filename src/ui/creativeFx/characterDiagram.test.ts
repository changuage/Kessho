import assert from 'node:assert/strict';
import test from 'node:test';
import { calibratedCharacter, resolveCharacter } from '../../audio/coreProductCreativeFx';
import { characterDiagramSize, characterDiagramTarget, editCharacterDiagram, shiftCharacterDiagramRange } from './characterDiagram';
const base=calibratedCharacter(4);
test('Character graph does not rewrite fixed or synced time into curve mode',()=>{
 const fixed={...base,time:300}; const next=editCharacterDiagram(fixed,'size',.7,120);
 assert.equal(next.macroPins,fixed.macroPins);assert.equal(next.time,327);assert.match(characterDiagramSize(next,120).label,/327 ms/);
 const synced={...base,time:-1};const s=editCharacterDiagram(synced,'size',.5,120);assert.ok(s.time!<0);assert.equal(s.macroPins,synced.macroPins);assert.match(characterDiagramSize(s,120).label,/sync/);
 const clamped={...base,time:-4};assert.equal(editCharacterDiagram(clamped,'size',1,120).time,-4);
 const curve=editCharacterDiagram(base,'size',.42,120);assert.equal(curve.time,undefined);assert.equal(resolveCharacter(curve).macro[0],42);
});
test('Character graph decay preserves explicit feedback and edits the selected physical target',()=>{
 const f={...base,time:240,feedback:80};const changed=editCharacterDiagram(f,'decay',.7,120);
 assert.ok(changed.feedback!==undefined&&changed.feedback!==80);assert.equal(changed.time,240);assert.equal(changed.macroPins,f.macroPins);
 assert.ok(Math.abs(resolveCharacter(changed,120).macro[1]!-characterDiagramTarget('decay',.7).value)<1e-8);
});
test('Graph handles use the shared A/B keys and shift the complete range without deleting or shrinking it',()=>{
 const first=characterDiagramTarget('early',.8);assert.equal(first.spec.key,'reverbCharacterDistance');assert.equal(first.value,20);
 assert.deepEqual(shiftCharacterDiagramRange('early',0,{min:15,max:45}),{min:70,max:100});
 assert.deepEqual(shiftCharacterDiagramRange('width',0,{min:30,max:60}),{min:0,max:30});
 assert.deepEqual(shiftCharacterDiagramRange('size',.6,{min:20,max:40}),{min:50,max:70});
 assert.equal(shiftCharacterDiagramRange('size',.5,{min:90,max:10}),null);
});
