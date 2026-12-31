import assert from 'node:assert/strict';
import test from 'node:test';
import { setupProductIOSMediaSession, stopProductIOSMediaSession, productMediaSessionAllowsBackgroundResume } from './productAudioMediaSession';
test('OS explicit pause is synchronous and blocks foreground resume; only explicit Play resumes; Stop clears handlers and metadata',async()=>{
 const actions:Record<string,(()=>void)|null>={};
 const session={playbackState:'none',metadata:null as unknown,setActionHandler:(key:string,fn:(()=>void)|null)=>{actions[key]=fn;}};
 const saved=Object.getOwnPropertyDescriptor(globalThis,'navigator');const meta=Object.getOwnPropertyDescriptor(globalThis,'MediaMetadata');
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaSession:session}});
 Object.defineProperty(globalThis,'MediaMetadata',{configurable:true,value:class {constructor(public info:unknown){}}});
 let suspend=0,resume=0,stop=0;
 try{
  setupProductIOSMediaSession({suspendProductRuntime:async()=>{suspend++;},resumeProductRuntime:async()=>{resume++;},stopProductRuntime:async()=>{stop++;}});
  assert.equal(productMediaSessionAllowsBackgroundResume(),true);
  assert.equal((session.metadata as {info:{title:string}}).info.title,'Kesshō');
  const late=actions.play!;
  actions.pause!();assert.equal(suspend,1);assert.equal(productMediaSessionAllowsBackgroundResume(),false);
  assert.equal(session.playbackState,'paused');
  actions.play!();await Promise.resolve();assert.equal(resume,1);assert.equal(session.playbackState,'playing');
  actions.stop!();assert.equal(stop,1);assert.equal(productMediaSessionAllowsBackgroundResume(),false);
  assert.equal(session.metadata,null);assert.equal(session.playbackState,'none');assert.deepEqual(actions,{play:null,pause:null,stop:null});
  late();assert.equal(resume,1);
 }finally{stopProductIOSMediaSession();if(saved)Object.defineProperty(globalThis,'navigator',saved);else Reflect.deleteProperty(globalThis,'navigator');if(meta)Object.defineProperty(globalThis,'MediaMetadata',meta);else Reflect.deleteProperty(globalThis,'MediaMetadata');}
});
