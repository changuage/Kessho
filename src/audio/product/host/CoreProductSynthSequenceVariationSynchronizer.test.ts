import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CoreProductSynthSequenceVariationSynchronizer,
  type CoreProductSynthSequenceVariationRuntimeBridge,
} from './CoreProductSynthSequenceVariationSynchronizer';
import { createDefaultNotesLane, createPlainNotesCell, createRestNotesCell, normalizeSynthSequenceVariationBank, type SynthSequenceVariationBank } from '../../../ui/sequencer/synthSequenceVariations';

function bank(): SynthSequenceVariationBank {
  const lane = {
    overrides: { triggerToggles: [[{ step: 0, value: true }]] },
    state: { clockDiv: '1/4' as const, swing: 0, pitchSettings: { mode: 'notes' as const, root: 60, scale: 'Chromatic' as const } },
  };
  const cells = Array.from({ length: 32 }, () => createRestNotesCell());
  cells[0] = createPlainNotesCell(lane, 1);
  const variation = { id: 'A' as const, steps: 4, spanBeats: 4, lane, notesLane: createDefaultNotesLane(4), cells };
  const raw: SynthSequenceVariationBank = { schemaVersion: 2 as const, phraseBeats: 4, clockDiv: '1/4', chainEnabled: false, playVariation: 0, chainOrder: ['A'], variations: { A: variation } };
  return normalizeSynthSequenceVariationBank(raw)!;
}

test('bootstrap, restore, and null preset state send only changed targets', async () => {
  const synchronizer = new CoreProductSynthSequenceVariationSynchronizer(4);
  const calls: Array<{ lane: number; bank: SynthSequenceVariationBank | null }> = [];
  const runtime: CoreProductSynthSequenceVariationRuntimeBridge = {
    commitSynthSequenceVariationBank: async (lane, next) => {
      calls.push({ lane, bank: next });
      return true;
    },
  };
  const source = [bank(), null, null, null];
  synchronizer.setTargetsFromState(source);
  await synchronizer.sync(() => runtime);
  await synchronizer.sync(() => runtime);
  await synchronizer.replay(() => runtime);
  synchronizer.setTargetsFromState([null, null, null, null]);
  await synchronizer.sync(() => runtime);

  assert.equal(calls.length, 3);
  assert.equal(calls[0]?.lane, 0);
  assert.ok(calls[0]?.bank);
  assert.ok(calls[1]?.bank);
  assert.deepEqual(calls[2], { lane: 0, bank: null });
});

test('a rejected bank receipt retains the previously accepted target', async () => {
  const synchronizer = new CoreProductSynthSequenceVariationSynchronizer(4);
  const previous = bank();
  const rejected = {
    ...previous,
    phraseBeats: 8,
    variations: { A: { ...previous.variations.A!, steps: 8, spanBeats: 8 } },
  };
  synchronizer.setTargetsFromState([previous]);
  let reject = false;
  const calls: Array<SynthSequenceVariationBank | null> = [];
  const runtime: CoreProductSynthSequenceVariationRuntimeBridge = {
    commitSynthSequenceVariationBank: async (_lane, next) => {
      calls.push(next);
      if (reject) return false;
      return true;
    },
  };
  await synchronizer.sync(() => runtime);
  reject = true;
  await assert.rejects(synchronizer.commit(0, rejected, () => runtime), /not applied/);
  reject = false;
  await synchronizer.replay(() => runtime);

  assert.equal(calls.length, 3);
  assert.deepEqual(calls[2], previous);
});

test('a target replacement during an in-flight receipt is sent on the next sync', async () => {
  const synchronizer = new CoreProductSynthSequenceVariationSynchronizer(4);
  const first = bank();
  const second = {
    ...first,
    phraseBeats: 8,
    variations: { A: { ...first.variations.A!, steps: 8, spanBeats: 8 } },
  };
  synchronizer.setTargetsFromState([first]);
  const calls: Array<SynthSequenceVariationBank | null> = [];
  let release!: (accepted: boolean) => void;
  const delayedReceipt = new Promise<boolean>((resolve) => { release = resolve; });
  const runtime: CoreProductSynthSequenceVariationRuntimeBridge = {
    commitSynthSequenceVariationBank: async (_lane, next) => {
      calls.push(next);
      if (calls.length === 1) return delayedReceipt;
      return true;
    },
  };

  const firstSync = synchronizer.sync(() => runtime);
  await Promise.resolve();
  synchronizer.setTargetsFromState([second]);
  release(true);
  await firstSync;
  await synchronizer.sync(() => runtime);

  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.phraseBeats, 4);
  assert.equal(calls[1]?.phraseBeats, 8);
});

test('persisted variation selection and chain edits each produce one bank transaction', async () => {
  const synchronizer = new CoreProductSynthSequenceVariationSynchronizer(4);
  const initial = bank();
  const selected: SynthSequenceVariationBank = {
    ...initial,
    phraseBeats: 8,
    playVariation: 1,
    chainOrder: ['A', 'B'],
    variations: { ...initial.variations, B: { ...initial.variations.A!, id: 'B' } },
  };
  const calls: Array<SynthSequenceVariationBank | null> = [];
  const runtime: CoreProductSynthSequenceVariationRuntimeBridge = {
    commitSynthSequenceVariationBank: async (_lane, next) => { calls.push(next); return true; },
  };
  synchronizer.setTargetsFromState([selected]);
  await synchronizer.sync(() => runtime);
  synchronizer.setTargetsFromState([selected]);
  await synchronizer.sync(() => runtime);
  const chained = { ...selected, chainEnabled: true };
  synchronizer.setTargetsFromState([chained]);
  await synchronizer.sync(() => runtime);
  await synchronizer.sync(() => runtime);
  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.playVariation, 1);
  assert.equal(calls[1]?.chainEnabled, true);
});

test('UI bank-only resize and clock patches reach the host queue and encoded runtime payload', async () => {
  const { CoreProductStatePatchQueue } = await import('./CoreProductStatePatchQueue');
  const { collectChangedStatePatch } = await import('../../../ui/audioEngineStatePatch');
  const { encodeSynthSequenceVariationBank } = await import('../synthSequenceVariationEncoder');
  const synchronizer = new CoreProductSynthSequenceVariationSynchronizer(4);
  const initial = bank();
  initial.phraseBeats = 8;
  initial.variations.A = { ...initial.variations.A!, steps: 8, spanBeats: 8 };
  let state: Record<string, unknown> = { synthSequenceVariationBanks: [initial] };
  const payloads: DataView[] = [];
  const bridge = { commitSynthSequenceVariationBank: async (_lane: number, next: SynthSequenceVariationBank | null) => {
    payloads.push(new DataView(encodeSynthSequenceVariationBank(next)));
    return true;
  } };
  const queue = new CoreProductStatePatchQueue({
    latestSliderState: () => state,
    applyProductState: async (next) => {
      state = next;
      synchronizer.setTargetsFromState(next.synthSequenceVariationBanks);
      await synchronizer.sync(() => bridge);
      return { applied: true, mode: 'event' };
    },
  });
  await queue.apply(state, 'product-patch');
  const resized = { ...initial, phraseBeats: 24, variations: { A: { ...initial.variations.A!, steps: 24, spanBeats: 24 } } };
  const resizedState = { ...state, synthSequenceVariationBanks: [resized] };
  await queue.apply(collectChangedStatePatch(state as never, resizedState as never), 'product-patch');
  const triplet: SynthSequenceVariationBank = { ...resized, clockDiv: '1/8T', phraseBeats: 8,
    variations: { A: { ...resized.variations.A, spanBeats: 8,
      lane: { ...resized.variations.A.lane, state: { ...resized.variations.A.lane.state, clockDiv: '1/8T' } },
    } },
  };
  await queue.apply(collectChangedStatePatch(state as never, { ...state, synthSequenceVariationBanks: [triplet] } as never), 'product-patch');
  assert.deepEqual(payloads.map((payload) => payload.getUint32(40, true)), [8, 24, 24]);
  assert.deepEqual(payloads.map((payload) => payload.getUint32(44, true)), [4, 4, 12]);
});

test('a pending playback receipt follows the moved part without restarting its bank', async () => {
  const sync = new CoreProductSynthSequenceVariationSynchronizer(6);
  const take = bank();
  const calls: Array<[number, number | undefined]> = [];
  let release!: (accepted: boolean) => void;
  const receipt = new Promise<boolean>(resolve => { release = resolve; });
  const runtime: CoreProductSynthSequenceVariationRuntimeBridge = {
    commitSynthSequenceVariationBank: async (lane, _, partId) => {
      calls.push([lane, partId]);
      return receipt;
    },
  };
  const layout = (ids: number[]) => sync.setTargetsFromState(ids.map(id => id === 6 ? take : null), {
    synthSequencerFaces: { slots: ids.map(partId => ({ partId, mode: 'euclid' })) },
  });
  layout([1, 2, 3, 4, 5, 6]);
  const pending = sync.sync(() => runtime);
  await Promise.resolve();
  layout([1, 2, 3, 4, 6, 5]);
  sync.moveApplied([0, 1, 2, 3, 5, 4]);
  release(true);
  await pending;
  await sync.sync(() => runtime);
  assert.deepEqual(calls, [[5, 6]]);
});

test('a late Print receipt cannot transfer a bank to another part with an identical empty bank', async () => {
  const sync = new CoreProductSynthSequenceVariationSynchronizer(6);
  const empty = Array(6).fill(null);
  const layout = (ids: number[]) => ({
    synthSequencerFaces: { slots: ids.map(partId => ({ partId, mode: 'random' })) },
    synthEuclid5RandomMode: 'notes', synthEuclid6RandomMode: 'notes',
  });
  const a = layout([1, 2, 3, 4, 5, 6]);
  const b = layout([1, 2, 3, 4, 6, 5]);
  sync.setTargetsFromState(empty, a);
  let release!: (accepted: boolean) => void;
  const receipt = new Promise<boolean>(resolve => { release = resolve; });
  const calls: Array<[number, boolean]> = [];
  const runtime: CoreProductSynthSequenceVariationRuntimeBridge = {
    commitSynthSequenceVariationBank: async (lane, next) => {
      calls.push([lane, Boolean(next)]);
      return calls.length === 1 ? receipt : true;
    },
  };
  const inFlight = sync.commit(5, bank(), () => runtime);
  await Promise.resolve();
  const queued = sync.commit(4, bank(), () => runtime);
  sync.setTargetsFromState(empty, b);
  release(true);
  assert.equal(await inFlight, false);
  assert.equal(await queued, false);
  await sync.replay(() => runtime);
  assert.deepEqual(calls, [[5, true], [5, false]], 'restore the empty lane once and never replay the stale take');
});

test('stopped authored host commit accepts without runtime or a fake applied signature; next Play replays once', async () => {
  const { CoreProductHostStateApplyCoordinator }=await import('./CoreProductHostStateApplyCoordinator');
  let running=false, ready=false;
  const calls:Array<SynthSequenceVariationBank|null>=[];
  const runtime={get renderRunning(){return running},commitSynthSequenceVariationBank:async(_lane:number,next:SynthSequenceVariationBank|null)=>{calls.push(next);return true;}};
  const host=new CoreProductHostStateApplyCoordinator({runtime,runtimeReady:()=>ready,running:()=>running} as unknown as ConstructorParameters<typeof CoreProductHostStateApplyCoordinator>[0]);
  const before=bank();
  host.setVariationTargetsFromState({synthSequenceVariationBanks:[before]});
  assert.equal(await host.commitVariationBank(0,null),true);
  assert.deepEqual(calls,[]);
  // UI owns publication; this is its guarded state acknowledgement.
  host.setVariationTargetsFromState({synthSequenceVariationBanks:[before]});
  await host.syncVariations();
  assert.deepEqual(calls,[]);
  ready=true;running=true;
  await host.syncVariations();await host.syncVariations();
  assert.deepEqual(calls,[before]);
  // Running commit is not optimistic; it must take the native receipt.
  assert.equal(await host.commitVariationBank(0,null),true);
  host.setVariationTargetsFromState({synthSequenceVariationBanks:[null]});
  await host.syncVariations();
  assert.deepEqual(calls,[before,null]);
});

test('verified Stop interrupts a pending real receipt without optimistic success; empty/current target is replayed exactly once', async()=>{
  const { CoreProductHostStateApplyCoordinator }=await import('./CoreProductHostStateApplyCoordinator');
  let running=true,ready=true;
  let settle!:(reason:Error)=>void;
  let entered! :()=>void;
  const started=new Promise<void>(resolve=>{entered=resolve;});
  let interrupt=true;
  const calls:Array<SynthSequenceVariationBank|null>=[];
  const runtime={get renderRunning(){return running},commitSynthSequenceVariationBank:async(_lane:number,next:SynthSequenceVariationBank|null)=>{
    calls.push(next);
    if(interrupt){
      entered();
      return new Promise<boolean>((_,reject)=>{settle=reject;});
    }
    return true;
  }};
  const host=new CoreProductHostStateApplyCoordinator({runtime,runtimeReady:()=>ready,running:()=>running} as unknown as ConstructorParameters<typeof CoreProductHostStateApplyCoordinator>[0]);
  host.setVariationTargetsFromState({synthSequenceVariationBanks:[bank()]});
  const pending=host.syncVariations();
  const rejected=assert.rejects(pending,/interrupted by Stop/);
  await started;
  // Actual authored bank publication while stopped must not await the old
  // render queue. In-flight native outcome is unknown, not counted accepted.
  running=false;
  assert.equal(await host.commitVariationBank(0,null),true);
  host.setVariationTargetsFromState({synthSequenceVariationBanks:[null]});
  settle(Object.assign(new Error('interrupted by Stop'),{name:'AbortError'}));
  await rejected;
  await host.syncVariations();
  assert.equal(calls.length,1);
  interrupt=false;running=true;
  await host.syncVariations();await host.syncVariations();
  assert.deepEqual(calls,[bank(),null]);
});

test('explicit in-flight Print interrupted by Stop is rejected and stale late data is overwritten from authored target on restart',async()=>{
  const sync=new CoreProductSynthSequenceVariationSynchronizer(1);
  const target=bank();
  let reject!: (error:Error)=>void;
  let interrupt=true;
  let running=true;
  const calls:Array<SynthSequenceVariationBank|null>=[];
  const bridge={commitSynthSequenceVariationBank:async(_lane:number,next:SynthSequenceVariationBank|null)=>{
    calls.push(next);
    return interrupt?new Promise<boolean>((_,r)=>{reject=r;}):true;
  }};
  sync.setTargetsFromState([null]);
  const pending=sync.commit(0,target,()=>running?bridge:null,()=>!running);
  const rejected=assert.rejects(pending,{name:'AbortError'});
  await Promise.resolve();
  running=false;reject(Object.assign(new Error('Stop'),{name:'AbortError'}));
  await rejected;
  await sync.sync(()=>null);
  interrupt=false;running=true;
  await sync.sync(()=>bridge);await sync.sync(()=>bridge);
  assert.deepEqual(calls,[target,null]);
});

test('startup-only renderer gate genuinely replays nonempty and unknown empty banks before running, ordinary stopped/preload gate unchanged',async()=>{
  const {CoreProductHostStateApplyCoordinator}=await import('./CoreProductHostStateApplyCoordinator');
  let running=false, ready=false, rendering=false, current=true, interrupt=false;
  const calls:Array<[number,SynthSequenceVariationBank|null]>=[];
  const runtime={get renderRunning(){return rendering;},commitSynthSequenceVariationBank:async(lane:number,next:SynthSequenceVariationBank|null)=>{
    calls.push([lane,next]);
    if(interrupt)throw Object.assign(new Error('Stop'),{name:'AbortError'});
    return true;
  }};
  const host=new CoreProductHostStateApplyCoordinator({runtime,runtimeReady:()=>ready,running:()=>running} as unknown as ConstructorParameters<typeof CoreProductHostStateApplyCoordinator>[0]);
  host.setVariationTargetsFromState({synthSequenceVariationBanks:[bank(),bank()]});
  await host.syncVariations();await host.replayVariations();
  assert.deepEqual(calls,[]);
  await assert.rejects(host.syncVariationsBeforeStart(()=>current),{name:'AbortError'});
  ready=true;rendering=true;
  await host.syncVariations();await host.replayVariations();
  assert.deepEqual(calls,[],'ordinary gate must not admit pre-start renderer');
  await host.syncVariationsBeforeStart(()=>current);
  assert.deepEqual(calls,[[0,bank()],[1,bank()]]);
  running=true;await host.syncVariations();assert.equal(calls.length,2,'no post-START duplicate');
  interrupt=true;await assert.rejects(host.commitVariationBank(1,null),{name:'AbortError'});
  running=false;host.setVariationTargetsFromState({synthSequenceVariationBanks:[bank(),null]});interrupt=false;
  await host.syncVariationsBeforeStart(()=>current);
  assert.deepEqual(calls.slice(2),[[1,null],[0,bank()],[1,null]],'refresh known bank and explicitly clear unknown bank');
  running=true;await host.syncVariations();assert.equal(calls.length,5);
  running=false;current=false;
  await assert.rejects(host.syncVariationsBeforeStart(()=>current),{name:'AbortError'});
  assert.equal(calls.length,5);
});

test('superseded startup replay stops issuing banks and later startup converges to latest authored state, no stale success',async()=>{
  const sync=new CoreProductSynthSequenceVariationSynchronizer(2);
  const target=bank(),changed={...target,chainEnabled:true};
  let current=true,release!:()=>void;
  let entered!:()=>void;const firstSent=new Promise<void>(resolve=>{entered=resolve;});
  let calls:Array<[number,SynthSequenceVariationBank|null]>=[];
  const bridge={commitSynthSequenceVariationBank:async(lane:number,next:SynthSequenceVariationBank|null)=>{
    calls.push([lane,next]);
    if(calls.length===1){entered();await new Promise<void>(resolve=>{release=resolve;});}
    return true;
  }};
  sync.setTargetsFromState([target,target]);
  const stale=sync.replayBeforeStart(()=>current?bridge:null);
  const rejected=assert.rejects(stale,{name:'AbortError'});
  await firstSent;current=false;sync.setTargetsFromState([changed,null]);release();
  await rejected;
  assert.equal(calls.length,1,'cancelled startup did not submit lane 2');
  await sync.replayBeforeStart(()=>bridge);
  await sync.sync(()=>bridge);
  assert.deepEqual(calls,[[0,target],[0,changed]]);

  // A state edit during a valid startup receipt must converge BEFORE START.
  const second=new CoreProductSynthSequenceVariationSynchronizer(1);
  const sent:Array<SynthSequenceVariationBank|null>=[];
  const active={commitSynthSequenceVariationBank:async(_lane:number,next:SynthSequenceVariationBank|null)=>{
    sent.push(next);
    if(sent.length===1)second.setTargetsFromState([changed]);
    return true;
  }};
  second.setTargetsFromState([target]);
  await second.replayBeforeStart(()=>active);await second.sync(()=>active);
  assert.deepEqual(sent,[target,changed]);
});
