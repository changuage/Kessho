import {ENGINE_GROUPS} from './engineGroups';
import {destinations} from './fan';
import {ROUTING_SOURCE_REGISTRY} from '../routing';

import assert from 'node:assert/strict';
import test from 'node:test';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {DEFAULT_STATE,type SliderMode} from '../state';
import {readSnowflakeDualControlRange,useSnowflakeV2,type SnowflakeV2State} from './useSnowflakeV2';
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

test('Snowflake send keyboard and pointer modify authored range through the same actual hook path',async()=>{
 const host=installHookHost();let api:SnowflakeV2State|null=null;
 const key='pad1ReverbSend';
 let state={...DEFAULT_STATE,padEnabled:true,synthLevel:.8,pad1ReverbSend:.25,pad2Enabled:false,leadEnabled:false,lead2Enabled:false,drumEnabled:false,granularEnabled:false};
 let range={min:.2,max:.6};let mode:SliderMode='walk';let rangeCalls=0,scalarCalls=0;
 function Probe(){
  api=useSnowflakeV2(state,(k,v)=>{assert.equal(k,key);state={...state,[k]:v};scalarCalls++;},{
   sliderModes:{[key]:mode},dualSliderRanges:{[key]:range},onDualRangeChange:(k,min,max)=>{assert.equal(k,key);range={min,max};rangeCalls++;},
  });
  return null;
 }
 const render=async()=>act(async()=>host.root.render(React.createElement(Probe)));
 const current=()=>{assert.ok(api);return api as SnowflakeV2State;};
 const midpoint=()=>Number(((range.min+range.max)/2).toFixed(4));
 try{
  await render();const slot=current().arms.find(a=>!a.isMirror&&a.engine.id==='pad1')!.slot;
  const authored=readSnowflakeDualControlRange(key,0,1,{[key]:mode},{[key]:range});
  assert.deepEqual(authored,{minNorm:.2,maxNorm:.6,midNorm:.4});
  await act(async()=>current().onStarKeyChange(slot,'reverb',authored!.midNorm+.01));await render();
  assert.equal(rangeCalls,1);assert.equal(midpoint(),.41);assert.equal(scalarCalls,1);
  await act(async()=>current().onStarKeyChange(slot,'reverb',.42));await render();
  assert.equal(midpoint(),.42);
  // Runtime projection differs from authored midpoint, as during real modulation.
  state={...state,[key]:.1};await render();
  await act(async()=>current().onStarPointPointerDown(slot,'reverb',100,100));
  await act(async()=>current().onStarDrag(100,93.6,1));await render();
  assert.equal(midpoint(),.52,'pointer starts from authored midpoint, not current live value');
  assert.equal(rangeCalls,3);assert.equal(scalarCalls,3);
  await act(async()=>current().onStarDragEnd());await act(async()=>current().onStarClose(slot));
  await act(async()=>current().onStarKeyChange(slot,'reverb',0));await render();
  assert.equal(midpoint(),0);assert.equal(range.min,0);assert.equal(range.max,0);
  // A collapsed range restores the previous width proportionally on next
  // authored gesture; End clamps the actual width against the upper edge.
  await act(async()=>current().onStarKeyChange(slot,'reverb',.1));await render();
  assert.equal(midpoint(),.1);assert.ok(range.max>range.min);
  await act(async()=>current().onStarKeyChange(slot,'reverb',1));await render();
  assert.equal(range.max,1);assert.ok(range.min<1);
  mode='single';await render();const before=rangeCalls;await act(async()=>current().onStarKeyChange(slot,'reverb',.7));await render();
  assert.equal(rangeCalls,before,'single send still scalar only');assert.equal(state[key],.7);
 }finally{await host.restore();}
});


test('Snowflake existing level keyboard still commits authored midpoint and range',async()=>{
 const host=installHookHost();let api:SnowflakeV2State|null=null;
 const key='synthLevel';let state={...DEFAULT_STATE,padEnabled:true,synthLevel:.4,pad2Enabled:false,leadEnabled:false,lead2Enabled:false,drumEnabled:false,granularEnabled:false};
 let range={min:.2,max:.6};let calls=0;
 function Probe(){api=useSnowflakeV2(state,(k,v)=>{assert.equal(k,key);state={...state,[k]:v};},{
  sliderModes:{[key]:'walk'},dualSliderRanges:{[key]:range},onDualRangeChange:(k,min,max)=>{assert.equal(k,key);range={min,max};calls++;},
 });return null;}
 try{
  await act(async()=>host.root.render(React.createElement(Probe)));assert.ok(api);
  const a=api as SnowflakeV2State,slot=a.arms.find(x=>!x.isMirror&&x.engine.id==='pad1')!.slot;
  await act(async()=>a.onLevelKeyChange(slot,.41));
  assert.equal(calls,1);assert.equal(Number(((range.min+range.max)/2).toFixed(4)),.41);
  assert.ok(Math.abs(state[key]-.41)<1e-12);
 }finally{await host.restore();}
});

test('tap, drag and keyboard route all 72 source and return controls by their registry keys', async () => {
  const host = installHookHost();
  let api: SnowflakeV2State;
  const state = { ...DEFAULT_STATE, insectsEnabled: true, nature1Enabled: true };
  const changes: string[] = [];
  function Probe() {
    api = useSnowflakeV2(state, (k) => changes.push(k));
    return null;
  }
  try {
    for (const engine of ENGINE_GROUPS) {
      for (const other of ENGINE_GROUPS) Object.assign(state, { [other.levelKey]: 0 });
      Object.assign(state, {
        [engine.levelKey]: 0.7,
        ...(engine.enabledKey ? { [engine.enabledKey]: true } : {}),
      });
      await act(async () => host.root.render(<Probe />));
      const arm = api!.arms.find((a) => !a.isMirror && a.engine.id === engine.id);
      assert.ok(arm, engine.id);
      const slot = arm.slot;
      await act(async () => {
        api.onLevelDragStart(slot, { currentTarget: {}, clientX: 60, clientY: 100 } as React.PointerEvent);
        api.onLevelDragEnd();
      });
      assert.ok(api!.stars[slot]?.isOpen);
      const row = ROUTING_SOURCE_REGISTRY.find((r) => r.id === engine.id)!;
      for (const { key } of destinations) {
        const target = row.sends[key];
        const start = changes.length;
        await act(async () => {
          api.onStarKeyChange(slot, key, 0.44);
          api.onStarPointPointerDown(slot, key, 80, 80);
          api.onStarDrag(80, 76, 1);
          api.onStarDragEnd();
        });
        assert.deepEqual(changes.slice(start), target ? [target, target] : []);
      }
    }
    assert.equal(changes.length, 144);
  } finally {
    await host.restore();
  }
});
