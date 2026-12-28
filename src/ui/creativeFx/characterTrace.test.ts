import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calibratedCharacter,resolveCharacter,holdCharacter} from '../../audio/coreProductCreativeFx';
import {reverbTargetTrace,type TraceTargets} from './characterTrace';
import {inverseArrival} from './inverseArrival';
const target=(s:ReturnType<typeof calibratedCharacter>):TraceTargets=>{
 const {macro:m,advanced:a}=resolveCharacter(s);
 return {character:s.character,size:m[0]!,decay:m[1]!,distance:m[2]!,bloom:m[3]!,tone:m[4]!,motion:m[5]!,pre:m[6]!,density:a[0]!,bass:a[1]!,width:a[2]!,rate:a[3]!,trail:a[4]!,treble:a[5]!,ret:45};
};
test('actual authored timing graphic changes on controls; no decorative trace or fake signal',()=>{
 const seen=new Set<string>();
 for(let i=0;i<13;i++)for(const compact of [false,true])for(const bloom of [-100,-80,0,86,100]){
  const v=target(holdCharacter(calibratedCharacter(i),'bloom',bloom)),g=reverbTargetTrace(v,compact,'bloom');
  assert(!/NaN|Infinity|<script|https?:\/\//.test(g.svg));assert(!g.svg.includes('<use'));
  assert(g.svg.includes(compact?'0 0 460 454':'0 0 1000 288'));
  assert(g.svg.includes('4 reflection taps')&&g.svg.includes('8 delay lines'));
  assert.equal(g.svg,reverbTargetTrace(v,compact,'bloom').svg);
  if(bloom<=-10)assert(g.detail.includes('100% inverse'));
  if(bloom===0)assert(g.detail.includes('50% inverse'));
  if(bloom>=10)assert(g.detail.includes('0% inverse'));
  seen.add(g.svg);
 }
 assert(seen.size>30); // saturated input weights legitimately share geometry at some settings
 const v=target(calibratedCharacter(4));
 assert(reverbTargetTrace(v,false,'distance').detail.includes('distant tap'));
 assert(reverbTargetTrace(v,false,'motion').detail.includes('±0.14'));
 assert(reverbTargetTrace(v,false,'tone').detail.includes('Conditioning'));
 assert(reverbTargetTrace(v,false,'ret').detail.includes('45%'));
});

test('measured-grid interpolation preserves authentic inverse timing and meaningful Bloom/Size feedback',()=>{
 const a=inverseArrival(-10,92,18),b=inverseArrival(-100,92,18),c=inverseArrival(-80,60,18);
 assert(Math.abs(a[0]!-406.167)<.001);assert(Math.abs(a[2]!-1473.312)<.001);
 assert(Math.abs(b[0]!-764.25)<.001);assert(Math.abs(b[2]!-1207.708)<.001);
 assert(b[0]!>a[0]!&&b[2]!-b[0]!<a[2]!-a[0]!);assert(c[1]!<b[1]!);
 const p=inverseArrival(-80,92,18,23),q=inverseArrival(-80,92,18);
 assert(p.every((v,i)=>Math.abs(v-q[i]!-23)<1e-8));
});

test('Nebula time, inverse blend and very long decay fit the trace',()=>{
  const voice=calibratedCharacter(15);
  const trace={...target(voice),timeMs:1000,warp:0,blend:65};
  const g=reverbTargetTrace(trace,false,'bloom');
  assert(g.detail.includes('65% inverse'));
  assert(g.svg.includes('1000 ms')&&g.svg.includes('180 s'));
  assert(!/NaN|Infinity/.test(g.svg));
  assert(reverbTargetTrace(trace,false,'warp').detail.includes('1000–1000 ms'));
});
