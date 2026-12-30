import assert from 'node:assert/strict';
import test from 'node:test';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {LocalStoragePresetStore,getPresetStore,setPresetStore} from './PresetStore';
import {usePresets,type UsePresetsResult} from './usePresets';
import {DEFAULT_STATE} from '../ui/state';
import type {PresetLevel, PresetSummary} from './types';
function installHookHost() {
  const values = new Map<string,string>();
  const storage: Storage = {
    get length(){return values.size;},key:i=>[...values.keys()][i]??null,
    getItem:k=>values.get(k)??null,setItem:(k,v)=>{values.set(k,String(v));},
    removeItem:k=>{values.delete(k);},clear:()=>{values.clear();},
  };
  const doc:any={visibilityState:'visible',activeElement:null,body:null,addEventListener:()=>{},removeEventListener:()=>{}};
  const container:any={nodeType:1,tagName:'DIV',namespaceURI:'http://www.w3.org/1999/xhtml',ownerDocument:doc,addEventListener:()=>{},removeEventListener:()=>{}};
  doc.documentElement=container;
  const win:any={document:doc,location:{search:'?localPresets=1'},localStorage:storage,addEventListener:()=>{},removeEventListener:()=>{},setTimeout,clearTimeout};
  for(const name of ['HTMLIFrameElement','HTMLElement','SVGElement','Element','Node'])win[name]=class {};
  const replacements:Record<string,unknown>={window:win,document:doc,localStorage:storage,IS_REACT_ACT_ENVIRONMENT:true};
  const previous=new Map(Object.keys(replacements).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  for(const [k,v]of Object.entries(replacements))Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:v});
  const root=createRoot(container);
  return {root,restore:async()=>{await act(async()=>root.unmount());for(const [k,v]of previous){if(v)Object.defineProperty(globalThis,k,v);else Reflect.deleteProperty(globalThis,k);}}};
}

function deferred(){let release!:()=>void;const promise=new Promise<void>(r=>{release=r;});return {promise,release};}
class GatedStore extends LocalStoragePresetStore {
 gate:{captured:ReturnType<typeof deferred>;release:ReturnType<typeof deferred>}|null=null;
 counts=new Map<string,number>();
 async list(type:PresetLevel,scope?:string):Promise<PresetSummary[]>{
  const k=type+':'+scope;this.counts.set(k,(this.counts.get(k)??0)+1);
  const snapshot=await super.list(type,scope);
  if(this.gate&&type==='state'&&scope==='global'){const gate=this.gate;this.gate=null;gate.captured.release();await gate.release.promise;}
  return snapshot;
 }
}
test('Global family save refreshes both already mounted morph preset hooks and ignores stale list',async()=>{
 const host=installHookHost(),previous=getPresetStore(),store=new GatedStore();setPresetStore(store);
 let family:UsePresetsResult|null=null,a:UsePresetsResult|null=null,b:UsePresetsResult|null=null,unrelated:UsePresetsResult|null=null;
 const opts={customExtract:()=>({masterVolume:.3})};
 function Probe(){family=usePresets('state','global',opts);a=usePresets('state','global');b=usePresets('state','global');unrelated=usePresets('source','delay');return null;}
 const requireHook=(h:UsePresetsResult|null)=>{assert.ok(h);return h as UsePresetsResult;};
 const names=(h:UsePresetsResult|null)=>requireHook(h).presets.map(x=>x.name);
 const oldGate={captured:deferred(),release:deferred()};let stale:Promise<void>|undefined;
 try{
  await act(async()=>host.root.render(React.createElement(Probe)));
  assert.deepEqual(names(a),[]);assert.deepEqual(names(b),[]);assert.deepEqual(names(unrelated),[]);
  const unrelatedCount=store.counts.get('source:delay');
  store.gate=oldGate;
  await act(async()=>{stale=requireHook(a).refresh();await oldGate.captured.promise;});
  await act(async()=>{const result=await requireHook(family).save('Fresh in both slots',DEFAULT_STATE);assert.ok(result);});
  assert.deepEqual(names(a),['Fresh in both slots']);
  assert.deepEqual(names(b),['Fresh in both slots']);
  assert.deepEqual(names(family),['Fresh in both slots']);
  assert.equal(store.counts.get('source:delay'),unrelatedCount,'unrelated scope should not refetch');
  oldGate.release.release();await act(async()=>{await stale;});
  assert.deepEqual(names(a),['Fresh in both slots'],'older stale response cannot override newer catalog');
  const beforeNoop=store.counts.get('state:global');
  await act(async()=>{assert.ok(await requireHook(family).save('Fresh in both slots',DEFAULT_STATE));});
  assert.equal(store.counts.get('state:global'),beforeNoop,'unchanged save should not invalidate the catalog');
  await act(async()=>{assert.ok(await requireHook(family).rename('Fresh in both slots','Renamed in both slots'));});
  assert.deepEqual(names(a),['Renamed in both slots']);assert.deepEqual(names(b),['Renamed in both slots']);
  await act(async()=>{assert.ok(await requireHook(family).remove('Renamed in both slots'));});
  assert.deepEqual(names(a),[]);assert.deepEqual(names(b),[]);assert.deepEqual(names(family),[]);
  assert.equal(store.counts.get('source:delay'),unrelatedCount);
 }finally{oldGate.release.release();await host.restore();setPresetStore(previous);}
});

test('Studio header lists local saves, renames and deletions without changing view',async()=>{
  const {usePresetLibraryLoader}=await import('../ui/usePresetLibraryLoader');
  const host=installHookHost(), previous=getPresetStore(), store=new LocalStoragePresetStore();
  setPresetStore(store);
  let api:UsePresetsResult|undefined;
  let names:string[]=[];
  const opts={
    cloudEnabled:false,cloudPresetAllowed:false,usesCapacitorLocalPresetLibrary:false,
    usesCloudBackedStatePresetLibrary:false,cloudPresetStoreReadyPromiseRef:{current:Promise.resolve()},
    loadBundledPresets:async()=>[{name:'Bundled'}],
    loadCapacitorLocalPresets:async()=>store.list('state','global'),
    loadCloudBackedPresets:async()=>assert.fail('local preview must not read the cloud'),
    onPresetsLoaded:(items:{name:string}[])=>{names=items.map(p=>p.name);},
    onPresetsLoadFailed:(e:unknown)=>{throw e;},
    toCloudSharedPreset:()=>assert.fail('local only'),onCloudSharedPresetLoaded:()=>{},
  };
  function Probe(){
    usePresetLibraryLoader<{name:string}>(opts);
    api=usePresets('state','global',{customExtract:()=>({masterVolume:.35})});
    return null;
  }
  try{
    await act(async()=>host.root.render(React.createElement(Probe)));
    assert.deepEqual(names,['Bundled']);
    await act(async()=>{assert.ok(await api!.save('Studio copy',DEFAULT_STATE));});
    assert.deepEqual(names,['Studio copy','Bundled']);
    await act(async()=>{assert.ok(await api!.rename('Studio copy','Edited'));});
    assert.deepEqual(names,['Edited','Bundled']);
    await act(async()=>{assert.ok(await api!.remove('Edited'));});
    assert.deepEqual(names,['Bundled']);
  }finally{await host.restore();setPresetStore(previous);}
});
