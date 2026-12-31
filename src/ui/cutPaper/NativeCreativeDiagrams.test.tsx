import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Readers, type BufferData, type Reader } from './PaperGranular';
import { TailDiagram } from './PaperReverb';
const voice: Reader = {enabled:true,anchor:.25,window:.4,length:2000,density:30,reverse:false,spray:.4,summary:'test authored'};
const data:BufferData={waveform:null,events:[{voice:0,position:.35,pan:-.75,pitch:7,gain:.21,lengthMs:472,flags:2,cloudStyle:0}],head:.5,positions:[.2,.3,.4,.5],live:true,compact:true,bufferSeconds:16};
function readers(live:boolean){return renderToStaticMarkup(<Readers form data={{...data,live}} voices={[voice,voice,voice,voice]} selected={0} select={()=>{}} anchor={()=>{}} windowEdit={()=>{}}/>)}
test('Form shows exactly the genuine reader events, never authored fake grain launches',()=>{
 const online=readers(true);assert.equal((online.match(/data-native-reader-launch="true"/g)??[]).length,1);assert.match(online,/data-position="0.35"/);assert.match(online,/data-length-ms="472"/);assert.match(online,/data-pan="-0.75"/);assert.match(online,/data-pitch="7"/);assert.match(online,/data-gain="0.21"/);assert.match(online,/data-reverse="true"/);assert.doesNotMatch(online,/M-5 0Q-4 -5/);
 const off=readers(false);assert.doesNotMatch(off,/data-native-reader-launch/);assert.doesNotMatch(off,/M-5 0Q-4 -5/);assert.match(off,/monitoring off/);
});
test('Character chart explicitly labels authored response and reflects actual Shimmer target',()=>{
 const html=renderToStaticMarkup(<TailDiagram character compact pre={.2} size={.4} early={.5} decay={.5} width={.6} diffusion={.8} shimmer={.45} damping={.5} sizeLabel="240 ms" decayLabel="9 s" onEdit={()=>{}}/>);
 assert.match(html,/data-authored-shimmer="0.45"/);assert.match(html,/Shimmer target/);assert.match(html,/not measured response/);
});
