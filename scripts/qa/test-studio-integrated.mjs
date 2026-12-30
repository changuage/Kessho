import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const root=resolve(process.env.KESSHO_SOURCE_ROOT??'.');
const require=createRequire(resolve(root,'package.json'));
const {chromium}=require('playwright');
const report=resolve(process.env.KESSHO_BROWSER_REPORT_DIR??join(root,'artifacts','studio-live-usability'));
const url=process.env.KESSHO_BROWSER_URL??process.argv[2]??'http://127.0.0.1:39843/';
const target=new URL(url);
assert.ok(target.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(target.hostname)&&!target.username&&!target.password&&!target.search&&!target.hash,'Require isolated bare local HTTP Preview; never a production or user profile.');
fs.mkdirSync(report,{recursive:true});
const browser=await chromium.launch({...(process.env.KESSHO_CHROMIUM_PATH?{executablePath:process.env.KESSHO_CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--mute-audio']});
const rows=[];
async function run(width,height){
 const c=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,hasTouch:width<1000,isMobile:width<1000});
 const p=await c.newPage();p.setDefaultTimeout(45000);
 const errors=[],bad=[],external=[],steps=[];
 p.on('pageerror',e=>errors.push(String(e)));
 p.on('response',r=>{if(r.status()>=400&&r.url().startsWith(target.origin))bad.push([r.status(),r.url()])});
 await p.route('**/*',route=>{const u=route.request().url();if(u.startsWith('blob:')||u.startsWith('data:')||new URL(u).origin===target.origin)return route.continue();external.push(u);return route.abort();});
 await p.addInitScript(()=>{
   const seen=new WeakMap(),nodes=[],contexts=[],wire=[],meters=[],analysers=[];
   const editorTaps=[];
   window.__studioProof={contexts,wire,nodes:[],editorAudio:[]};
   const observe=ctx=>{
     if(seen.has(ctx))return seen.get(ctx);
     const id=contexts.length;seen.set(ctx,id);
     const rec={id,state:ctx.state,sampleRate:ctx.sampleRate};contexts.push(rec);
     ctx.addEventListener('statechange',()=>{rec.state=ctx.state;wire.push({context:id,type:'context-state',state:ctx.state,at:performance.now()})});
     return id;
   };
   const ctor=window.AudioContext;
   if(ctor){const wrapped=new Proxy(ctor,{construct(t,args,nt){const ctx=Reflect.construct(t,args,nt);observe(ctx);return ctx;}});window.AudioContext=wrapped;if(window.webkitAudioContext===ctor)window.webkitAudioContext=wrapped;}
   const originalConnect=window.AudioNode.prototype.connect,editorObserved=new WeakSet();
   window.AudioNode.prototype.connect=function(destination,...args){
     const result=Reflect.apply(originalConnect,this,[destination,...args]);
     if(destination===this.context.destination&&document.querySelector('.lead-editor-shell')&&this instanceof GainNode&&!editorObserved.has(this)){
       editorObserved.add(this);const analyser=this.context.createAnalyser();analyser.fftSize=2048;Reflect.apply(originalConnect,this,[analyser]);
       editorTaps.push({context:observe(this.context),analyser,samples:new Float32Array(analyser.fftSize)});
     }return result;
   };
   const Native=window.AudioWorkletNode;if(!Native)return;
   window.AudioWorkletNode=new Proxy(Native,{construct(t,args,nt){
     const n=Reflect.construct(t,args,nt);if(args[1]!=='kessho-core-product')return n;
     const context=observe(args[0]),id=nodes.length;nodes.push(n);window.__studioProof.nodes.push({id,context});
     const analyser=args[0].createAnalyser();analyser.fftSize=2048;n.connect(analyser);
     analysers.push({analyser,samples:new Float32Array(analyser.fftSize)});
     const send=n.port.postMessage.bind(n.port);meters.push(()=>{send({type:'meter-demand',enabled:true});send({type:'stem-demand',enabled:true});});
     n.port.postMessage=(msg,...rest)=>{
       if(msg&&typeof msg==='object'&&msg.type!=='request-telemetry'){
         const events=msg.event?[msg.event]:Array.isArray(msg.events)?msg.events:[];
         const snapshot=msg.type==='snapshot'&&msg.snapshot?.byteLength===170052?(()=>{
           const v=new DataView(msg.snapshot),u=o=>v.getUint32(o,true),f=o=>v.getFloat32(o,true);
           const lanes=base=>Array.from({length:6},(_,j)=>{const o=base+4+j*100;return {lane:j+1,enabled:u(o),muted:u(o+4),source:u(o+8),steps:u(o+12),hits:u(o+16),mode:u(o+96)}});
           return {running:u(8),bpm:f(12),sources:Array.from({length:8},(_,j)=>{const o=14548+j*5252;return {id:u(o+4),enabled:u(o),level:f(o+32)}}),synth:lanes(56564),drums:lanes(111352)};
         })():null;
         wire.push({id,context,direction:'out',type:msg.type,requestId:msg.snapshotRequestId,metadata:msg.metadata,snapshot,events:events.map(e=>({kind:e.eventKind,target:e.targetId,param:e.paramId,value:e.value})),at:performance.now()});
       }
       return send(msg,...rest);
     };
     n.port.addEventListener('message',e=>{
       const v=e.data;if(!v||typeof v!=='object')return;
       if(['ready','snapshot-applied','snapshot-rejected','error','telemetry','visual-telemetry','asset-registration-failed'].includes(v.type)){
         const tel=v.telemetry??v;
         wire.push({id,context,direction:'in',type:v.type,requestId:v.requestId,frame:v.appliedAtFrame,running:tel.transportRunning,peak:Math.max(tel.masterOutputPeak??0,tel.workletOutputPeak??0),nativeMasterPeak:tel.masterOutputPeak,actualWorkletPeak:tel.workletOutputPeak,activeVoices:tel.activeVoices,synthHits:tel.synthSequencerHitCounts,drumHits:tel.drumSequencerHitCounts,lastErrorCode:tel.lastErrorCode,error:v.error??v.message,at:performance.now()});
       }
     });
     return n;
   }});
   setInterval(()=>{for(const t of editorTaps){if(contexts[t.context]?.state!=='running')continue;t.analyser.getFloatTimeDomainData(t.samples);let peak=0;for(const v of t.samples)peak=Math.max(peak,Math.abs(v));window.__studioProof.editorAudio.push({context:t.context,peak,at:performance.now()});}nodes.forEach((n,id)=>{if(contexts[window.__studioProof.nodes[id].context]?.state!=='closed'){meters[id]();n.port.postMessage({type:'request-telemetry'});const sample=analysers[id];sample.analyser.getFloatTimeDomainData(sample.samples);let peak=0;for(const value of sample.samples)peak=Math.max(peak,Math.abs(value));wire.push({id,context:window.__studioProof.nodes[id].context,type:'analyser',peak,at:performance.now()});}})},200);
 });
 const record=(name,value)=>{steps.push({name,value});console.log(width,name,JSON.stringify(value));};
 const nav=async name=>{const b=p.locator('.app-tab-bar').getByRole('button',{name,exact:true});await b.scrollIntoViewIfNeeded();await b.click();};
 const openHeader=async()=>{await p.locator('.studio-project .studio-picker').click();const d=p.getByRole('dialog',{name:'State presets'});await d.waitFor();return d;};
 const pick=async()=>{const d=await openHeader();await d.getByRole('searchbox').fill('String Waves');await d.getByTitle('Load String Waves',{exact:true}).click();await d.waitFor({state:'hidden'});};
 const start=p.locator('.cp-header-transport').getByTitle('Start',{exact:true});
 const stop=p.locator('.cp-header-transport').getByTitle('Stop',{exact:true});
 const fit=async()=>{const dims=await p.evaluate(()=>{const e=document.documentElement,b=document.body;return {width:e.clientWidth,scrollWidth:Math.max(e.scrollWidth,b.scrollWidth),header:document.querySelector('.cp-header-transport')?.getBoundingClientRect().toJSON()}});assert.ok(dims.scrollWidth<=dims.width+2,JSON.stringify(dims));assert.ok(dims.header.width>0&&dims.header.right<=dims.width+1,JSON.stringify(dims));return dims;};
 const waitMain=async()=>{await p.waitForFunction(()=>window.__studioProof.wire.some(r=>r.type==='snapshot-applied'&&Number(r.frame)>0)&&window.__studioProof.wire.some(r=>r.running===true),undefined,{timeout:60000});};
 let freshAudioPass=false;
 try{
  await p.goto(url,{waitUntil:'domcontentloaded'});
  await p.getByRole('button',{name:'Advanced Mode'}).click();await start.click();await stop.waitFor({timeout:60000});await waitMain();
  const main=await p.evaluate(()=>window.__studioProof.nodes.find(n=>window.__studioProof.wire.some(r=>r.id===n.id&&r.running===true)));
  assert.ok(main);
  await p.waitForFunction(id=>window.__studioProof.wire.some(r=>r.id===id&&r.peak>1e-5&&(r.type==='analyser'||r.running===true)),main.id,{timeout:20000});freshAudioPass=true;
  const fresh=await p.evaluate(id=>({snapshot:window.__studioProof.wire.find(r=>r.id===id&&r.metadata?.reason==='runtime-start')?.snapshot,peak:Math.max(0,...window.__studioProof.wire.filter(r=>r.id===id).map(r=>r.peak??0)),voices:Math.max(0,...window.__studioProof.wire.filter(r=>r.id===id).map(r=>r.activeVoices??0))}),main.id);
  record('fresh Studio real first Play',{...main,...fresh,audible:freshAudioPass});
  {
    assert.ok(freshAudioPass&&fresh.snapshot);
    const lane=fresh.snapshot.synth[1];assert.deepEqual([lane.enabled,lane.muted,lane.source,lane.mode],[1,0,1,3]);
    assert.ok(fresh.snapshot.synth.filter((_,i)=>i!==1).every(l=>l.enabled===0));
    assert.ok(fresh.snapshot.drums.every(l=>l.enabled===0));
    await p.waitForFunction(id=>window.__studioProof.wire.some(r=>r.id===id&&r.activeVoices>0),main.id,{timeout:15000});
    await nav('Synth');const synth=p.locator('.synth-root');await synth.waitFor();const selected=synth.locator('.seq-slot-select[aria-pressed=true]');await selected.waitFor();
    assert.equal(await selected.getAttribute('aria-label'),'Seq 2');record('fresh Random Chords Seq2 actual selected UI and native allocation',lane);
  }
  await stop.click();await start.waitFor();
  await pick();await nav('Global');await p.locator('.global-root').waitFor();
  const headerName=await p.locator('.studio-project .studio-picker').innerText();assert.ok(headerName.includes('String Waves'));
  let master=p.getByRole('slider',{name:'Master Output',exact:true});if(!(await master.count()))master=p.getByRole('slider',{name:'Master Output maximum',exact:true});
  await master.scrollIntoViewIfNeeded();await master.focus();const beforeEdit=await master.getAttribute('aria-valuenow');
  await master.press('Home');await master.press('ArrowRight');const edited=await master.getAttribute('aria-valuenow');assert.notEqual(edited,beforeEdit);
  // Return to a clearly nonzero volume so working project and audition can both sound.
  await master.press('End');await master.press('ArrowLeft');const retained=await master.getAttribute('aria-valuenow');
  const pre=await p.evaluate(()=>window.__studioProof.wire.length);await start.click();await stop.waitFor({timeout:60000});
  await p.waitForFunction(n=>{const rows=window.__studioProof.wire.slice(n);return rows.some(r=>r.metadata?.reason==='runtime-start'&&r.snapshot&&rows.some(x=>x.type==='snapshot-applied'&&x.context===r.context&&x.requestId===r.requestId&&Number(x.frame)>0));},pre,{timeout:60000});
  const current=await p.evaluate(n=>{const rows=window.__studioProof.wire.slice(n);return rows.find(r=>r.metadata?.reason==='runtime-start'&&r.snapshot&&rows.some(x=>x.type==='snapshot-applied'&&x.context===r.context&&x.requestId===r.requestId&&Number(x.frame)>0));},pre);
  const project=current.context;
  // Exact prior stock native mode/source/mute/step/hit roster; fresh Seq2
  // initialization must not leak into a later explicit String Waves recall.
  assert.deepEqual(current.snapshot.synth.map(l=>[l.enabled,l.muted,l.source,l.mode,l.steps,l.hits]),[[1,0,3,3,16,4],[1,0,1,3,16,4],[0,1,3,0,16,4],[0,1,3,0,8,3],[0,1,3,0,16,2],[0,1,3,0,16,6]]);
  await p.waitForFunction(({ctx,n})=>window.__studioProof.wire.slice(n).some(r=>r.context===ctx&&r.running===true&&r.peak>1e-5),{ctx:project,n:pre},{timeout:60000});
  record('explicit String Waves exact stock native runtime-start receipt',current.snapshot.synth);
  const auditionBefore=await p.evaluate(()=>({contexts:window.__studioProof.contexts.length,at:performance.now()}));
  let d=await openHeader();await d.getByRole('searchbox').fill('String Waves');
  let listen=d.locator('.studio-preset-name[title="Preview String Waves"]');
  await listen.click();await d.locator('.studio-preset-name[title="Stop preview of String Waves"]').waitFor();
  await p.waitForFunction(({n,project})=>window.__studioProof.nodes.some(v=>v.context>=n&&v.context!==project&&window.__studioProof.wire.some(r=>r.id===v.id&&r.peak>1e-5&&r.lastErrorCode===1)),{n:auditionBefore.contexts,project},{timeout:20000});
  const audition=await p.evaluate(({n,project})=>window.__studioProof.nodes.find(v=>v.context>=n&&v.context!==project&&window.__studioProof.wire.some(r=>r.id===v.id&&r.peak>1e-5)),{n:auditionBefore.contexts,project});
  assert.notEqual(audition.context,project);
  // Cancel and restart a real preview; no project transport or patch commit.
  await d.locator('.studio-preset-name[title="Stop preview of String Waves"]').click();await listen.waitFor();
  await p.waitForFunction(id=>window.__studioProof.contexts[id].state==='closed',audition.context);
  const restartBefore=await p.evaluate(()=>window.__studioProof.contexts.length);await listen.click();
  await p.waitForFunction(n=>window.__studioProof.nodes.some(v=>v.context>=n&&window.__studioProof.wire.some(r=>r.id===v.id&&r.peak>1e-5&&r.lastErrorCode===1)),restartBefore,{timeout:20000});
  const restart=await p.evaluate(n=>window.__studioProof.nodes.find(v=>v.context>=n&&window.__studioProof.wire.some(r=>r.id===v.id&&r.peak>1e-5)).context,restartBefore);
  await p.keyboard.press('Escape');await d.waitFor({state:'hidden'});
  await p.waitForFunction(id=>window.__studioProof.contexts[id].state==='closed',restart);
  assert.equal(await master.getAttribute('aria-valuenow'),retained);assert.equal(await p.locator('.studio-project .studio-picker').innerText(),headerName);assert.ok(await stop.isVisible());
  const post=await p.evaluate(()=>window.__studioProof.wire.length);
  await p.waitForFunction(({post,project})=>window.__studioProof.wire.slice(post).some(r=>r.context===project&&r.running===true&&r.peak>1e-5),{post,project},{timeout:20000});
  record('running project isolated native audition and cancel/restart',{project,audition:audition.context,restart,masterBefore:beforeEdit,masterAfter:retained,headerName});
  // Product transport authority must survive a native telemetry sample that
  // was captured before the audio render clock suspended. Do not treat it
  // as proof the native STOP was already consumed. The next Play must obtain
  // its new stopped-state snapshot receipt before posting the native START.
  const stopWitness=async context=>{
    const n=await p.evaluate(()=>window.__studioProof.wire.length);await stop.click();await start.waitFor();
    await p.waitForFunction(({context,n})=>window.__studioProof.wire.slice(n).some(r=>r.context===context&&r.direction==='out'&&r.events?.some(e=>e.kind===4))&&['suspended','closed'].includes(window.__studioProof.contexts[context].state),{context,n});
    // Let late real telemetry arrive while stopped. The control must stay Play.
    await p.waitForTimeout(500);assert.ok(await start.isVisible());assert.equal(await stop.count(),0);
    return await p.evaluate(({context,n})=>({context,state:window.__studioProof.contexts[context].state,stop:window.__studioProof.wire.slice(n).find(r=>r.context===context&&r.direction==='out'&&r.events?.some(e=>e.kind===4))?.at,lastNativeRunning:window.__studioProof.wire.slice(n).filter(r=>r.context===context&&typeof r.running==='boolean').at(-1)?.running}),{context,n});
  };
  const stopped=await stopWitness(project);
  const replayFrom=await p.evaluate(()=>window.__studioProof.wire.length);await start.click();await stop.waitFor({timeout:60000});
  const replay=await p.waitForFunction(n=>{
    const rows=window.__studioProof.wire.slice(n);
    const i=rows.findIndex(r=>r.metadata?.reason==='runtime-start'&&r.snapshot?.running===0&&r.requestId!=null);if(i<0)return null;
    const src=rows[i];const j=rows.findIndex((r,k)=>k>i&&r.type==='snapshot-applied'&&r.context===src.context&&r.requestId===src.requestId&&Number(r.frame)>0);if(j<0)return null;
    const k=rows.findIndex((r,index)=>index>i&&r.direction==='out'&&r.context===src.context&&r.events?.some(e=>e.kind===3));if(k<=j)return null;
    const samples=rows.slice(k+1).filter(r=>r.context===src.context&&r.type==='telemetry'&&r.running===true&&r.nativeMasterPeak>1e-5&&r.lastErrorCode===1);
    if(window.__studioProof.contexts[src.context].state!=='running'||new Set(samples.map(r=>r.nativeMasterPeak)).size<2)return null;
    return {context:src.context,requestId:src.requestId,snapshot:src.snapshot.synth,ackAt:rows[j].at,ackFrame:rows[j].frame,startAt:rows[k].at,peaks:samples.slice(0,2).map(r=>r.nativeMasterPeak)};
  },replayFrom,{timeout:60000});const resumed=await replay.jsonValue();
  assert.deepEqual(resumed.snapshot,current.snapshot.synth);const stoppedAgain=await stopWitness(resumed.context);
  record('actual Stop after isolated audition, stale telemetry cannot re-arm UI, acknowledged fresh resume and second Stop',{stopped,resumed,stoppedAgain});
  d=await openHeader();await d.getByRole('button',{name:'Journey',exact:true}).click();await p.getByRole('dialog',{name:'Journey presets'}).waitFor();
  await p.getByRole('combobox',{name:'Sort presets'}).selectOption('az');
  await p.keyboard.press('Escape');await p.getByRole('dialog',{name:'Journey presets'}).waitFor({state:'hidden'});
  record('header State and Journey library controls',true);
  // Authored modulation shapes must use distinct actual profile paths.
  await nav('Global');
  for(const slot of ['A','B']){
    const s=p.getByRole('combobox',{name:'Mod '+slot+' type'});const shapes={};
    for(const mode of ['walk','sampleHold','shape']){
      await s.selectOption(mode);
      const v=p.getByRole('img',{name:new RegExp('^Mod '+slot+' .* visualizer$')});
      shapes[mode]=await v.locator('path').evaluateAll(a=>a.map(e=>e.getAttribute('d')).join(';'));
      assert.ok(shapes[mode].length>30);
    }
    assert.equal(new Set(Object.values(shapes)).size,3);
    record('Mod '+slot+' three distinct profiles',Object.fromEntries(Object.entries(shapes).map(([k,v])=>[k,v.length])));
  }
  // The actual moving seed responds to normal/reduced-motion media, while
  // the authored profile curve remains available in both.
  await p.emulateMedia({reducedMotion:'no-preference'});
  const dot=p.locator('.modulation-source--a .modulation-scope-dot');await dot.waitFor();
  const x0=await dot.evaluate(e=>e.cx.animVal.value);await p.waitForTimeout(500);const x1=await dot.evaluate(e=>e.cx.animVal.value);
  assert.notEqual(x0,x1,'normal-motion Mod visualizer seed is not moving');
  await p.emulateMedia({reducedMotion:'reduce'});await dot.waitFor({state:'hidden'});
  assert.ok(await p.locator('.modulation-source--a .modulation-scope svg').isVisible());
  assert.equal(await p.locator('.modulation-source--b .modulation-scope-dot').isVisible(),false);
  await p.emulateMedia({reducedMotion:'no-preference'});await dot.waitFor();
  record('actual moving Mod seed and reduced-motion behavior',{x0,x1});
  const themes=[];
  const measureContrast=loc=>loc.evaluate(e=>{
    const cv=document.createElement('canvas');cv.width=cv.height=1;const ctx=cv.getContext('2d',{willReadFrequently:true});
    const rgb=color=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data]};
    const lum=a=>a.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
    const background=node=>{
      const layers=[];for(let n=node;n;n=n.parentElement){const c=rgb(getComputedStyle(n).backgroundColor);if(c[3]>0)layers.push(c);if(c[3]===255)break;}
      let out=[255,255,255,255];for(const c of layers.reverse()){const a=c[3]/255;out=[...c.slice(0,3).map((v,i)=>Math.round(v*a+out[i]*(1-a))),255];}return out;
    };
    const selectors='.scene-signal-popover-row>span:first-child,.scene-signal-popover-row>span:nth-child(2),.fx-popup-slider .sl-slider-label,.fx-popup-slider .sl-slider-value';
    return [...e.querySelectorAll(selectors)].filter(x=>{const r=x.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(x).visibility!=='hidden';}).map(el=>{
      const bg=background(el),fg=rgb(getComputedStyle(el).color);
      return {text:el.textContent,bg,fg,contrast:(Math.max(lum(fg),lum(bg))+.05)/(Math.min(lum(fg),lum(bg))+.05)};
    });
  });
  for(let theme=0;theme<2;theme++){
    await nav('Global');await p.locator('.global-root').waitFor();
    const scenes=p.locator('g.scene-signal-node');await scenes.first().waitFor();
    const sceneResults=[];
    for(let i=0;i<await scenes.count();i++){
      const scene=scenes.nth(i);const label=await scene.getAttribute('aria-label');
      await scene.scrollIntoViewIfNeeded();await scene.focus();await scene.press('Enter');
      const pop=p.locator('.scene-signal-popover');await pop.waitFor();
      const colors=await measureContrast(pop);assert.ok(colors.length>=2&&colors.every(x=>x.contrast>=4.5),JSON.stringify({label,colors}));
      if(i===0)await p.screenshot({path:join(report,'popover-'+width+'-'+theme+'.png')});
      sceneResults.push({label,colors});await scene.press('Escape');await pop.waitFor({state:'hidden'});
    }
    await nav('Patch');await p.locator('.routing-root').waitFor();
    const mobilePatch=p.locator('.cp-mobile-patch-sources');const mobile=await mobilePatch.isVisible();
    const source=mobile?mobilePatch.getByRole('button',{name:'Pad 1',exact:true}):p.getByRole('button',{name:'Pad 1 route controls',exact:true});
    if(mobile){const rack=p.locator('.cp-patch-rack-done');if(await rack.isVisible())await rack.click();}
    await source.scrollIntoViewIfNeeded();await source.click();
    let popup=p.locator('.fx-node-popup');if(!(await popup.count()))popup=p.locator('.cp-patch-inspector');await popup.waitFor();
    const patch=await measureContrast(popup);assert.ok(patch.length>=2&&patch.every(x=>x.contrast>=4.5),JSON.stringify({patch}));
    await p.screenshot({path:join(report,'patch-'+width+'-'+theme+'.png')});
    await popup.getByRole('button',{name:'Done',exact:true}).click();
    const themeLabel=await p.locator('.cp-theme-toggle').getAttribute('aria-label');
    themes.push({label:themeLabel,scenes:sceneResults,patch,min:Math.min(...sceneResults.flatMap(r=>r.colors.map(c=>c.contrast)),...patch.map(c=>c.contrast))});
    await p.locator('.cp-theme-toggle').click();
  }
  record('both theme Global all visible popup nodes and Patch numeric contrast',themes.map(t=>({label:t.label,scenes:t.scenes.map(s=>({label:s.label,min:Math.min(...s.colors.map(c=>c.contrast))})),patchValues:t.patch.length,min:t.min})));
  // Dedicated lead editor. Each tab and each slot must remain genuinely usable.
  await nav('Synth');await p.locator('.synth-root').waitFor();const mobileSound=p.locator('.cp-mobile-sound-open');if(await mobileSound.isVisible())await mobileSound.click();
  const source=p.getByRole('combobox',{name:'Sound editor source'});await source.selectOption('lead1');
  await p.locator('[data-cp-source="lead1"]').getByRole('button',{name:'Edit preset',exact:true}).click();
  const editor=p.locator('.lead-editor-shell');await editor.waitFor();
  await p.waitForFunction(()=>!!document.querySelector('.lead-editor-name')?.value&&!document.querySelector('.lead-editor-name')?.disabled);
  const a=await editor.getByRole('textbox',{name:'Preset name'}).inputValue();
  const tabs=[];for(const label of ['Shape','Tone / Filter','Operators']){
    const t=editor.getByRole('button',{name:label,exact:true});await t.click();tabs.push(label);
  }
  await editor.locator('.lead-editor-slot-switch').getByRole('button',{name:'B',exact:true}).click();
  await p.getByRole('dialog',{name:/Lead 1 Slot B/}).waitFor();await p.waitForFunction(()=>!!document.querySelector('.lead-editor-name')?.value&&!document.querySelector('.lead-editor-name')?.disabled);
  const b=await editor.getByRole('textbox',{name:'Preset name'}).inputValue();
  await p.screenshot({path:join(report,'lead-'+width+'.png')});
  const field=editor.getByRole('textbox',{name:'Preset name'});await field.fill(b+' QA unsaved');
  await editor.locator('.lead-editor-slot-switch').getByRole('button',{name:'A',exact:true}).click();
  await editor.getByText('Apply, save, or revert before switching slots',{exact:true}).waitFor();
  assert.ok(await p.getByRole('dialog',{name:/Lead 1 Slot B/}).isVisible());
  await editor.getByRole('button',{name:'Revert',exact:true}).click();assert.equal(await field.inputValue(),b);
  const noteFrom=await p.evaluate(()=>window.__studioProof.editorAudio.length);await editor.getByRole('button',{name:'Original',exact:true}).click();
  await editor.getByRole('button',{name:'Play note',exact:true}).click();
  await p.waitForFunction(n=>window.__studioProof.editorAudio.slice(n).some(r=>r.peak>1e-5),noteFrom,{timeout:10000});
  const direct=await p.evaluate(n=>window.__studioProof.editorAudio.slice(n).find(r=>r.peak>1e-5),noteFrom);
  await editor.getByRole('button',{name:'Edited',exact:true}).click();
  const activeStep=editor.locator('.lead-editor-seq-step').first();await activeStep.click();assert.equal(await activeStep.getAttribute('title'),'Muted step');await activeStep.click();assert.equal(await activeStep.getAttribute('title'),'Active step');
  await editor.getByRole('button',{name:'Play seq',exact:true}).click();const seqButton=editor.getByRole('button',{name:'Stop seq',exact:true});await seqButton.waitFor();
  const moving=editor.locator('.lead-editor-seq-step.current');await moving.waitFor();const beforeStep=await moving.textContent();
  await p.waitForFunction(t=>{const e=document.querySelector('.lead-editor-seq-step.current');return !!e&&e.textContent!==t;},beforeStep,{timeout:5000});
  const afterStep=await moving.textContent();await seqButton.click();await editor.getByRole('button',{name:'Play seq',exact:true}).waitFor();await moving.waitFor({state:'hidden'});
  await p.keyboard.press('Escape');await editor.waitFor({state:'hidden'});await p.waitForFunction(n=>window.__studioProof.contexts[n].state==='closed',direct.context);assert.ok(await start.isVisible());
  record('Lead editor both slots, tabs, dirty revert, isolated original note and sequence',{a,b,tabs,direct,beforeStep,afterStep});
  // Representative L1/L2/L3 controls really share the isolated picker and
  // separate audition vs commit. No live project state is saved or overwritten.
  const scopePicker=async(trigger,label)=>{
    await trigger.waitFor();const beforeText=await trigger.innerText();
    await trigger.click();
    const sheet=p.locator('dialog.studio-library[open]');await sheet.waitFor();
    const row=sheet.locator('.studio-preset-row').first();await row.waitFor();
    const preview=row.locator('.studio-preset-name');
    const chosen=await preview.getAttribute('title');assert.match(chosen,/^Preview /);
    const load=row.getByRole('button',{name:/^Load /});assert.equal(await load.count(),1);
    const prev=await p.evaluate(()=>window.__studioProof.contexts.length);await preview.click();
    await p.waitForFunction(n=>window.__studioProof.nodes.some(v=>v.context>=n&&window.__studioProof.wire.some(r=>r.id===v.id&&r.peak>1e-5&&r.lastErrorCode===1)),prev,{timeout:20000});
    const selected=await p.evaluate(n=>window.__studioProof.nodes.find(v=>v.context>=n&&window.__studioProof.wire.some(r=>r.id===v.id&&r.peak>1e-5)).context,prev);
    await p.keyboard.press('Escape');await sheet.waitFor({state:'hidden'});
    await p.waitForFunction(n=>window.__studioProof.contexts[n].state==='closed',selected);
    assert.equal(await trigger.innerText(),beforeText);assert.ok(await start.isVisible());
    record(label+' actual isolated scope audition without Load',{chosen,context:selected});
  };
  await scopePicker(p.locator('[data-cp-source="lead1"] .sc-morph-row .studio-picker').first(),'L1 Lead slot');
  await nav('Drums');await p.locator('.drum-root').waitFor();await scopePicker(p.locator('.drums-kit-preset-card .studio-picker'),'L2 Drum kit');
  await nav('Delay');await p.locator('.delay-root').waitFor();await scopePicker(p.locator('.delay-source-preset-card .studio-picker'),'L3 Original Delay');
  // Verify current top-level Studio navigation and global header on both themes.
  const navigation=[];const routes=[['Patch','.routing-root'],['Global','.global-root'],['Synth','.synth-root'],['Drums','.drum-root'],['Earth','.earth-studio'],['Granular','.creative-fx-page, .granular-root'],['Delay','.creative-fx-page, .delay-root'],['Reverb','.creative-fx-page, .reverb-root'],['Texture','.cp-fx-texture']];
  for(let theme=0;theme<2;theme++){
   for(const [name,selector] of routes){
    await nav(name);
    // Legacy returns can show their stopped-only setup gate rather than Studio editor.
    const expected=p.locator(selector).first();
    if(!(await expected.count())&&['Granular','Delay','Reverb'].includes(name)){
      await p.waitForFunction(sel=>!!document.querySelector(sel)||/Set up Studio|Original Delay controls/.test(document.body.innerText),selector);
    }else await expected.waitFor();
    navigation.push({theme,name,...await fit()});
   }
   await p.locator('.cp-theme-toggle').click();
  }
  record('all nine tabs fit in both themes',navigation.map(n=>[n.theme,n.name,n.scrollWidth]));
  const proof=await p.evaluate(()=>window.__studioProof);
  assert.ok(!proof.wire.some(r=>['error','snapshot-rejected','asset-registration-failed'].includes(r.type)),JSON.stringify(proof.wire.filter(r=>['error','snapshot-rejected','asset-registration-failed'].includes(r.type))));
  assert.deepEqual(errors,[]);assert.deepEqual(bad,[]);
  rows.push({width,height,pass:freshAudioPass,steps,colors:themes,errors,bad,external,proof});
  fs.writeFileSync(join(report,'studio-live-'+width+'.json'),JSON.stringify(rows.at(-1),null,2));
 }catch(e){
  const proof=await p.evaluate(()=>window.__studioProof).catch(()=>null);
  const detail={width,height,pass:false,steps,error:String(e),errors,bad,external,proof};
  rows.push(detail);fs.writeFileSync(join(report,'studio-live-'+width+'-HELD.json'),JSON.stringify(detail,null,2));
  await p.screenshot({path:join(report,'held-'+width+'.png')}).catch(()=>{});
  console.error(width,e);throw e;
 }finally{await c.close();}
}
try{for(const width of (process.env.KESSHO_STUDIO_WIDTHS??'1440,820,390').split(',').map(Number)){await run(width,width===390?844:950);}}
finally{await browser.close();fs.writeFileSync(join(report,'StudioLiveUsability.json'),JSON.stringify(rows.map(({proof,...row})=>row),null,2))}
