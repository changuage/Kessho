import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CoreProductRuntime} from './coreProductRuntime';
import {CREATIVE_FORM_FLAG,CREATIVE_CHARACTER_FLAG} from './coreProductCreativeFx';

test('actual stopped web renderer replacement closes only the old context and keeps capture listener',async()=>{
 const runtime=new CoreProductRuntime();
 const privateRuntime=runtime as unknown as {context:unknown;readyPromise:Promise<void>|null;recordedCaptureListeners:Set<unknown>;playbackRequested:boolean};
 let closed=0;const context={state:'suspended',close:async()=>{closed++;context.state='closed'}};
 privateRuntime.context=context;privateRuntime.readyPromise=Promise.resolve();
 const listener=()=>{};privateRuntime.recordedCaptureListeners.add(listener);
 assert.equal(await runtime.replaceStoppedCreativeFx(CREATIVE_FORM_FLAG),true);
 assert.equal(closed,1);assert.equal(runtime.preparedCreativeFlags,CREATIVE_FORM_FLAG);
 assert.equal(privateRuntime.context,null);assert.equal(privateRuntime.readyPromise,null);
 assert(privateRuntime.recordedCaptureListeners.has(listener));
 assert.equal(await runtime.replaceStoppedCreativeFx(CREATIVE_FORM_FLAG),false);
 assert.equal(await runtime.replaceStoppedCreativeFx(CREATIVE_CHARACTER_FLAG),false);assert.equal(runtime.preparedCreativeFlags,CREATIVE_CHARACTER_FLAG);
 runtime.dispose();
});
test('actual renderer replacement refuses active audio and malformed flags without mutation',async()=>{
 const runtime=new CoreProductRuntime();
 const internal=runtime as unknown as {context:unknown;playbackRequested:boolean};
 let closed=0;internal.context={state:'running',close:async()=>{closed++}};
 internal.playbackRequested=true;
 await assert.rejects(runtime.replaceStoppedCreativeFx(CREATIVE_FORM_FLAG),/Stop audio/);
 await assert.rejects(runtime.replaceStoppedCreativeFx(8),/Invalid/);
 assert.equal(runtime.preparedCreativeFlags,0);assert.equal(closed,0);
 internal.context=null;internal.playbackRequested=false;runtime.dispose();
});
