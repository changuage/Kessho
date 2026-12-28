import assert from 'node:assert/strict';
import test from 'node:test';
import { CoreProductRuntime } from './coreProductRuntime';

function probe(){
  let state='running';
  let release!:()=>void;
  const context={get state(){return state;},suspend:()=>new Promise<void>(resolve=>{release=()=>{state='suspended';resolve();};})};
  const pending=new Map<number,unknown>();
  const runtime=Object.assign(Object.create(CoreProductRuntime.prototype),{
    playbackRevision:0,playbackRequested:true,browserAudioSession:{setPlaybackRequested:()=>undefined},
    pauseMediaSessionPlayback:()=>undefined,context,nativeRuntime:null,pendingSequencerVariationCommits:pending,
  }) as CoreProductRuntime;
  return {runtime,pending,release:()=>release(),resume:()=>{(runtime as unknown as {playbackRevision:number}).playbackRevision++;state='running';}};
}

test('verified browser Stop rejects only unsettled synth receipts, cannot synthesize accepted receipt',async()=>{
  const p=probe();
  let rejects=0, resolves=0;
  let caught:unknown;
  p.pending.set(1,{sequencerId:1,reject:(e:Error)=>{rejects++;caught=e;},resolve:()=>{resolves++;}});
  p.pending.set(2,{sequencerId:2,reject:()=>{throw Error('drum receipt unaffected');}});
  const stop=p.runtime.suspend();
  assert.equal(rejects,0,'must wait verified suspension');
  p.release();await stop;
  assert.equal(rejects,1);assert.equal(resolves,0);
  assert.equal((caught as Error).name,'AbortError');
  assert.equal(p.pending.has(1),false);assert.equal(p.pending.has(2),true);
});

test('superseded Stop does not discard a newer playback receipt',async()=>{
  const p=probe();let rejects=0;
  p.pending.set(1,{sequencerId:1,reject:()=>{rejects++;}});
  const stop=p.runtime.suspend();p.resume();p.release();await stop;
  assert.equal(rejects,0);assert.equal(p.pending.has(1),true);
});

test('synth transaction that races a Stop before runtime readiness never posts into suspended renderer',async()=>{
  const p=probe();let ready!:()=>void;
  Object.assign(p.runtime,{ensureStarted:()=>new Promise<void>(resolve=>{ready=resolve;}),submitVariationBank:()=>assert.fail('stale transaction posted')});
  const commit=p.runtime.commitSynthSequenceVariationBank(0,null);
  const rejected=assert.rejects(commit,{name:'AbortError'});
  const stop=p.runtime.suspend();p.release();await stop;
  ready();await rejected;
});
