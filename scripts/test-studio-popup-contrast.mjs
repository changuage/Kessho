import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SOURCE_COLORS,DYNAMICS_ENGINE_COLORS,TAB_HERO_COLORS } from '../src/designSystem/colors.ts';
const palette={...Object.fromEntries(['pad1','pad2','lead1','lead2','sample1','sample2','drums','water','nature','insects','granular','delayA','delayB','reverb'].map(k=>[k,SOURCE_COLORS[k]])),...Object.fromEntries(['sidechain','drift','degrade','saturation','endChain'].map(k=>[k,DYNAMICS_ENGINE_COLORS[k]])),patch:TAB_HERO_COLORS.routing};
const rgb=h=>h.slice(1).match(/../g).map(x=>parseInt(x,16));
const lum=a=>a.map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4}).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
const ratio=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
const css=readFileSync('src/ui/cutPaper/nativeStudio.css','utf8');
const shares={light:[],dark:[]};
for(const selector of ['.scene-signal-popover-row>span:nth-child(2)','.fx-popup-slider .sl-slider-value']){
 for(const [theme,prefix] of [['dark','#root .cp-surface '],['light','#root .cp-surface[data-kessho-theme="light"] ']]){
  const line=css.split('\n').filter(l=>l.startsWith(prefix+selector+'{color:color-mix(in srgb,'));
  assert.equal(line.length,1);const match=/ (\d+(?:\.\d+)?)%,var\(--cp-ink\)/.exec(line[0]);assert.ok(match,line[0]);
  shares[theme].push(Number(match[1])/100);
 }
}
assert.deepEqual(shares,{light:[.25,.25],dark:[.68,.68]});
for(const [theme,bg,ink,share]of[['light','#fff7e9','#192d42',shares.light[0]],['dark','#1b2b3c','#ffefda',shares.dark[0]]]){
 const values=Object.entries(palette).map(([name,h])=>[name,ratio(rgb(h).map((x,i)=>Math.round(x*share+rgb(ink)[i]*(1-share))),rgb(bg))]).sort((a,b)=>a[1]-b[1]);
 assert.ok(values.every(([,v])=>v>=4.8),JSON.stringify(values));console.log(theme,'20 real source/FX/Patch accents minimum ratio',values[0], 'all',values.map(([k,v])=>[k,Math.round(v*100)/100]));
}
const oldLight=Object.values(palette).map(h=>ratio(rgb(h).map((x,i)=>Math.round(x*.68+rgb('#192d42')[i]*.32)),rgb('#fff7e9')));
assert.ok(Math.min(...oldLight)<4.5,'previous actual pale accent was not distinguishably broken');
console.log('Real source palette numeric contrast proof passed; dark 68% unchanged.');
