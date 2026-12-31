import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { instantiateProductWorklet, waitForMessage } from '../lib/productWorkletHarness.mjs';
import { DEFAULT_STATE } from '../../src/ui/state.ts';
import { createCoreProductSnapshot, encodeCoreProductSnapshot } from '../../src/audio/coreProductSnapshot.ts';
import { createCoreProductStartEvent, createCoreProductStopEvent, createCoreProductAutoStopEvent, createCoreProductManualNoteEvent } from '../../src/audio/coreProductEvents.ts';
import { CoreProductAutoStopDeadline } from '../../src/audio/product/host/CoreProductAutoStopDeadline.ts';
import { createDawOutputRoute, constrainDawOutputRouting, filterDawOutputRoutingConfigForSources } from '../../src/audio/dawOutputRouting.ts';

const path='public/worklets/kessho-core-product.worklet.js';
const source=readFileSync(path,'utf8');
const raw=readFileSync('public/worklets/kessho_core.wasm');
const bytes=raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength);
const {processor:p,messages}=instantiateProductWorklet(path,source,bytes);
const ready=await waitForMessage(messages,m=>m.type==='error'||m.type==='ready');
assert.equal(ready.type,'ready',ready.message);
const state={...DEFAULT_STATE,padEnabled:true,pad1Enabled:true,pad1Level:.7,pad2Enabled:true,pad2Level:.7,leadEnabled:false,lead2Enabled:false,drumEnabled:false,granularEnabled:false};
const snapshot=createCoreProductSnapshot(state);
p.handleMessage({type:'snapshot',snapshotRequestId:1,metadata:{revision:1,encodedSnapshotHash:'timer-daw-native-proof'},snapshot:encodeCoreProductSnapshot(snapshot)});
const out=[[...Array.from({length:8},()=>new Float32Array(128))]];
const render=()=>{ for(const c of out[0]) c.fill(0); p.process([],out); return p.readTelemetry(); };
render();
assert.ok(messages.some(m=>m.type==='snapshot-applied'&&m.requestId===1));
const deadline=new CoreProductAutoStopDeadline();
const post=event=>{deadline.command(event,p.readTelemetry());p.handleMessage({type:'event',event});};
const start=()=>post(createCoreProductStartEvent());
const stop=()=>{post(createCoreProductAutoStopEvent(null));post(createCoreProductStopEvent());};
const arm=seconds=>post(createCoreProductAutoStopEvent(seconds));
start(); let t=render(); assert.equal(t.transportRunning,true);
arm(0.1);t=render(); assert.equal(t.autoStopEnabled,true); assert.equal(deadline.observe(t,true),false);
const first=t.autoStopTargetSampleFrame;
arm(0.2);t=render();assert.equal(t.autoStopEnabled,true);assert.ok(t.autoStopTargetSampleFrame>first);deadline.observe(t,true);
const reset=t.autoStopTargetSampleFrame;
while(t.absoluteSampleTime<first+128) {t=render();assert.equal(deadline.observe(t,true),false);}
assert.equal(t.transportRunning,true);
post(createCoreProductAutoStopEvent(null));t=render();assert.equal(t.autoStopEnabled,false);
while(t.absoluteSampleTime<reset+128){t=render();assert.equal(deadline.observe(t,true),false);}
assert.equal(t.transportRunning,true);
arm(0.1);t=render();const exact=t.autoStopTargetSampleFrame;assert.equal(deadline.observe(t,true),false);
let expired=0;
for(let i=0;i<100;i++){t=render();if(deadline.observe(t,true))expired++;if(!t.transportRunning)break;}
assert.equal(expired,1);assert.equal(t.transportRunning,false);assert.equal(t.autoStopEnabled,false);assert.equal(t.absoluteSampleTime,exact);
assert.equal(deadline.observe(t,true),false);start();t=render();assert.equal(t.transportRunning,true);
arm(0.2);t=render();deadline.observe(t,true);assert.equal(t.autoStopEnabled,true);stop();t=render();assert.equal(t.transportRunning,false);assert.equal(t.autoStopEnabled,false);assert.equal(deadline.observe(t,true),false);
start();t=render();assert.equal(t.transportRunning,true);
const cfg={enabled:true,channelCount:8,routes:[createDawOutputRoute('pad1',3),createDawOutputRoute('pad2',5)]};
const measure=config=>{
 p.handleMessage({type:'daw-output-routing',config});
 for(const source of [1,2]) p.handleMessage({type:'event',event:createCoreProductManualNoteEvent(source,source===1?60:67,.8,1000)});
 const maxima=Array(8).fill(0);
 for(let i=0;i<450;i++){render();for(let c=0;c<8;c++)for(const v of out[0][c])maxima[c]=Math.max(maxima[c],Math.abs(v));}
 return maxima;
};
const both=measure(constrainDawOutputRouting(cfg,8));
assert.ok(both[0]>1e-6&&both[1]>1e-6&&both[2]>1e-6&&both[3]>1e-6&&both[4]>1e-6&&both[5]>1e-6,JSON.stringify(both));
assert.deepEqual(both.slice(6),[0,0]);
const dormant=measure(constrainDawOutputRouting(filterDawOutputRoutingConfigForSources(cfg,['pad1']),8));
assert.ok(dormant[2]>1e-6&&dormant[3]>1e-6);assert.deepEqual(dormant.slice(4),[0,0,0,0]);
assert.equal(cfg.routes.length,2);
const restored=measure(constrainDawOutputRouting(cfg,8));
assert.ok(restored[4]>1e-6&&restored[5]>1e-6);
const stereo=measure(constrainDawOutputRouting(cfg,2));
assert.ok(stereo[0]>1e-6&&stereo[1]>1e-6);assert.deepEqual(stereo.slice(2),[0,0,0,0,0,0]);
assert.deepEqual(messages.filter(m=>m.type==='error'||m.type==='snapshot-rejected'),[]);
console.log(JSON.stringify({first,reset,exact,expired,both,dormant,restored,stereo,retainedRoutes:cfg.routes.length}));
