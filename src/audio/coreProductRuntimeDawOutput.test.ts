import assert from 'node:assert/strict';
import test from 'node:test';
import { CoreProductRuntime } from './coreProductRuntime';
import { createDawOutputRoute, createDefaultDawOutputRoutingConfig } from './dawOutputRouting';

test('runtime posts only real sink and worklet pairs, preserves configured routes through rejected sink and device reselect',async()=>{
 const saved=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{userAgent:'Test Desktop',platform:'Linux',maxTouchPoints:0}});
 const sent:any[]=[];
 let actual=2,capacity=8,rejectChannels=false,rejectSink=false;
 const destination={
   get maxChannelCount(){return capacity;},
   get channelCount(){return actual;},set channelCount(count:number){if(rejectChannels)throw Error('rejected channelCount');actual=count;},
   channelCountMode:'explicit',channelInterpretation:'discrete',
 };
 const outputGain={channelCount:2,channelCountMode:'explicit',channelInterpretation:'discrete'};
 const runtime=Object.assign(Object.create(CoreProductRuntime.prototype),{
  context:{destination,setSinkId:async()=>{if(rejectSink)throw Error('sink rejected');}},
  outputGain,
  node:{port:{postMessage:(event:unknown)=>sent.push(event)}},
  workletOutputChannelCount:8,dawOutputDeviceReady:true,dawOutputDeviceId:null,
  dawOutputRouting:createDefaultDawOutputRoutingConfig(),
 }) as CoreProductRuntime;
 const routes=[createDawOutputRoute('pad1',3)!,createDawOutputRoute('pad2',5)!];
 const cfg={enabled:true,channelCount:8,routes};
 try{
  runtime.setDawOutputRouting(cfg);
  assert.equal(actual,8);assert.equal(outputGain.channelCount,8);assert.equal(sent[sent.length - 1].config.routes.length,2);
  capacity=2;runtime.setDawOutputRouting(cfg);
  assert.equal(actual,2);assert.equal(outputGain.channelCount,2);assert.equal(sent[sent.length - 1].config.enabled,false);assert.equal(sent[sent.length - 1].config.routes.length,0);
  capacity=8;rejectChannels=true;runtime.setDawOutputRouting(cfg);
  assert.equal(actual,2);assert.equal(sent[sent.length - 1].config.enabled,false);
  rejectChannels=false;rejectSink=true;assert.equal(await runtime.setDawOutputDeviceId('unavailable'),false);
  assert.equal(sent[sent.length - 1].config.enabled,false);
  rejectSink=false;assert.equal(await runtime.setDawOutputDeviceId('available'),true);
  assert.equal(sent[sent.length - 1].config.enabled,true);assert.equal(sent[sent.length - 1].config.routes.length,2);
  assert.equal(cfg.routes.length,2);
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{userAgent:'iPhone',platform:'iPhone',maxTouchPoints:5}});
  runtime.setDawOutputRouting(cfg);assert.equal(sent[sent.length - 1].config.enabled,false);assert.equal(outputGain.channelCount,2);
 }finally{if(saved)Object.defineProperty(globalThis,'navigator',saved);else Reflect.deleteProperty(globalThis,'navigator');}
});
