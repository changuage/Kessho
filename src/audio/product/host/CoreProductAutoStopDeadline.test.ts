import assert from 'node:assert/strict';
import test from 'node:test';
import { CoreProductAutoStopDeadline } from './CoreProductAutoStopDeadline';
import { createCoreProductAutoStopEvent, createCoreProductStartEvent, createCoreProductStopEvent } from '../../coreProductEvents';
import type { CoreProductTelemetrySnapshot } from '../../coreProductTelemetry';

const t=(frame:number,target:number,running=true,enabled=true)=>({absoluteSampleTime:frame,autoStopTargetSampleFrame:target,transportRunning:running,autoStopEnabled:enabled,sampleRate:48000} as CoreProductTelemetrySnapshot);
test('acknowledged deadline is one shot, native sample frame not wall time; stale Stop and rearm ignored',()=>{
 const x=new CoreProductAutoStopDeadline();
 x.command(createCoreProductAutoStopEvent(1),t(1000,0,true,false));
 assert.equal(x.observe(t(1010,49010),true),false);
 assert.equal(x.observe(t(49009,49010,false,false),true),false);
 assert.equal(x.observe(t(49010,49010,false,false),true),true);
 assert.equal(x.observe(t(49010,49010,false,false),true),false);
 x.command(createCoreProductStartEvent(),t(49010,49010,false,false));
 assert.equal(x.observe(t(49010,49010,false,false),true),false);
 x.command(createCoreProductAutoStopEvent(2),t(49100,49010));
 assert.equal(x.observe(t(49200,49010),true),false);
 assert.equal(x.observe(t(49200,145200),true),false);
 x.command(createCoreProductAutoStopEvent(1),t(49300,145200));
 assert.equal(x.observe(t(49310,145200),true),false);
 assert.equal(x.observe(t(49320,97320),true),false);
 x.command(createCoreProductAutoStopEvent(null),t(49400,97320));
 assert.equal(x.observe(t(97320,97320,false,false),true),false);
 x.command(createCoreProductAutoStopEvent(1),t(98000,0));
 x.observe(t(98001,146001),true);
 x.command(createCoreProductStopEvent(),t(98001,146001));
 assert.equal(x.observe(t(146001,146001,false,false),true),false);
});

test('native retained expiry is recognized after hidden first acknowledgement, never from cancelled or old target',()=>{
 const x=new CoreProductAutoStopDeadline();
 x.command(createCoreProductAutoStopEvent(1),t(1000,0,true,false));
 assert.equal(x.observe(t(49010,49010,false,false),true),true);
 x.command(createCoreProductStartEvent(),t(49010,49010,false,false));
 x.command(createCoreProductAutoStopEvent(1),t(49010,49010,false,false));
 assert.equal(x.observe(t(49010,49010,false,false),true),false);
 assert.equal(x.observe(t(97010,97010,false,false),true),true);
});
