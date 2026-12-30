import assert from 'node:assert/strict';
import test from 'node:test';
import { placeSceneSignalPopover } from './sceneSignalPopoverPosition';

const view = (width: number, height: number, left=0, top=0) => ({ width, height, left, top });
const anchor = (left: number, top: number, width: number, height: number) => ({
  left, top, width, right:left+width, bottom:top+height
});
function contained(a: ReturnType<typeof anchor>, v: ReturnType<typeof view>) {
  const p = placeSceneSignalPopover(a,v);
  assert.ok(p);
  assert.ok(p.x - p.width/2 >= v.left+12 && p.x+p.width/2 <= v.left+v.width-12);
  const top = p.placement === 'top' ? p.y-12-p.maxHeight : p.y+12;
  assert.ok(top >= v.top+12 && top+p.maxHeight <= v.top+v.height-12);
  return p;
}
test('short landscape uses the larger visible side and caps inspector height for internal scroll',()=>{
  const p = contained(anchor(340,173,40,38),view(667,375));
  assert.equal(p.placement,'top');
  assert.equal(p.maxHeight,149);
  assert.equal(p.y,173);
});
test('small phone clamps either horizontal edge while retaining node-relative gap',()=>{
  const a=contained(anchor(-8,50,45,34),view(320,568));
  assert.equal(a.placement,'bottom');
  assert.equal(a.width,238);
  const b=contained(anchor(300,510,20,34),view(320,568));
  assert.equal(b.placement,'top');
});
test('keyboard or zoom uses actual visual viewport offsets and shrinks to narrow visible width',()=>{
  const a=contained(anchor(73,228,45,24),view(220,330,56,96));
  assert.equal(a.width,196);
  assert.equal(a.placement,'bottom');
  assert.equal(placeSceneSignalPopover(anchor(10,30,10,10),view(220,330,56,96)),null);
});
test('unusable viewport does not mount a clipped inactive inspector',()=>{
  assert.equal(placeSceneSignalPopover(anchor(0,20,40,70),view(320,110)),null);
});
