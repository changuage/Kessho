import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,dirname} from 'node:path';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const root=resolve(process.env.KESSHO_SOURCE_ROOT),req=createRequire(resolve(root,'package.json'));
const {chromium}=req('playwright');
const {createCoreProductSnapshot}=await import(pathToFileURL(resolve(root,'src/audio/coreProductSnapshot.ts')));
const {encodeCoreProductSnapshot}=await import(pathToFileURL(resolve(root,'src/audio/coreProductSnapshotEncoder.ts')));
const {FX_ROUTING_NODE_IDS}=await import(pathToFileURL(resolve(root,'src/audio/fxRoutingGraph.ts')));
const base=createCoreProductSnapshot({}),a=encodeCoreProductSnapshot(base);const n=FX_ROUTING_NODE_IDS.indexOf('reverb');base.routing.fxDynamicsBus[n]=1;
const b=encodeCoreProductSnapshot(base),diff=[];const a8=new Uint8Array(a),b8=new Uint8Array(b);for(let i=0;i<a8.length;i++)if(a8[i]!==b8[i])diff.push(i);assert.equal(diff.length,1);const busOffset=diff[0];console.log('Reverb canonical bus snapshot offset',busOffset);
const url=new URL(process.env.KESSHO_TEST_URL);assert.equal(url.hostname,'127.0.0.1','Use disposable local Preview only');url.searchParams.set('localPresets','1');
const out=resolve(process.env.KESSHO_PROOF),report=[];
const browser=await chromium.launch({executablePath:process.env.KESSHO_BROWSER_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--mute-audio']});
try{for(const width of (process.env.KESSHO_WIDTHS??'1440,390').split(',').map(Number)){
 const ctx=await browser.newContext({viewport:{width,height:width<500?844:1000},isMobile:width<500,hasTouch:width<500});
 const p=await ctx.newPage(), r={width,steps:[],errors:[],external:[],dialogs:[]};report.push(r);p.setDefaultTimeout(15000);
 p.on('pageerror',e=>r.errors.push(e.message));p.on('dialog',async d=>{r.dialogs.push(d.message());await d.dismiss()});
 await p.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin===url.origin||['blob:','data:'].includes(u.protocol))return route.continue();r.external.push(u.href);return route.abort()});
 await p.addInitScript(({busOffset})=>{
   const rows=[],d=Object.getOwnPropertyDescriptor(MessagePort.prototype,'onmessage'),map=new WeakMap(),post=MessagePort.prototype.postMessage;window.__qaRows=rows;
   Object.defineProperty(MessagePort.prototype,'onmessage',{configurable:d.configurable,enumerable:d.enumerable,get(){const q=map.get(this),v=d.get.call(this);return q&&q.wrapped===v?q.original:v;},set(h){if(typeof h!=='function'){map.delete(this);return d.set.call(this,h)}const wrapped=function(e){let m=e.data;if(m?.type==='snapshot-applied'||m?.type==='snapshot-rejected'||m?.type==='error')rows.push({kind:m.type,message:m});return h.call(this,e)};map.set(this,{original:h,wrapped});return d.set.call(this,wrapped)}});
   MessagePort.prototype.postMessage=function(m,...args){if(m?.type==='snapshot'&&m.snapshot?.byteLength>busOffset)rows.push({kind:'snapshot',requestId:m.snapshotRequestId,metadata:m.metadata,bus:new DataView(m.snapshot).getUint32(busOffset,true)});if(m?.type==='event'||m?.type==='events')for(const e of (m.type==='event'?[m.event]:m.events??[]))rows.push({kind:'event',event:e});return post.call(this,m,...args)};
 },{busOffset});
 const bt=(scope,name)=>scope.getByRole('button',{name,exact:true}),nav=async name=>{const b=p.locator('.app-tab-bar').getByRole('button',{name,exact:true});await b.scrollIntoViewIfNeeded();await b.click()};
 const screenshot=label=>p.screenshot({path:resolve(out,width+'-'+label+'.png'),fullPage:true});
 const record=(name,value)=>{r.steps.push({name,value});console.log(width,name,JSON.stringify(value).slice(0,500));};
 const rows=()=>p.evaluate(()=>window.__qaRows);
 const start=p.locator('.app-controls button[title="Start"]'),stop=p.locator('.app-controls button[title="Stop"]');
 const receipt=async(bus,mark)=>{const end=Date.now()+3000;while(Date.now()<end){const list=await rows();const event=list.slice(mark).find(x=>x.kind==='event'&&x.event.paramId===428&&x.event.value===bus);if(event)return{event};for(const x of list.slice(mark).filter(x=>x.kind==='snapshot'&&x.bus===bus&&x.requestId!=null)){const ack=list.find(y=>y.kind==='snapshot-applied'&&y.message.requestId===x.requestId&&y.message.encodedSnapshotHash===x.metadata?.encodedSnapshotHash);if(ack)return{x,ack};}await p.waitForTimeout(100)}return null};
 try{
  await p.goto(url.href,{waitUntil:'domcontentloaded'});await bt(p,'Presets').click();await p.getByTitle('Load String Waves',{exact:true}).click();await p.getByRole('dialog',{name:'Snowflake preset loader'}).waitFor({state:'hidden'});await bt(p,'Advanced Mode').click();
  await nav('Patch');await p.locator('.routing-root').waitFor();
  let rev=p.locator('[data-node="reverb"]');if(!await rev.count()){await p.getByRole('button',{name:/\+ Activate/}).click();await p.getByRole('button',{name:'Reverb, off',exact:true}).click();if(width<500)await p.locator('#fx-node-mobile-rack').getByRole('button',{name:'Done',exact:true}).click();}
  if(!await p.locator('[data-node="eq1"]').count()){if(!await p.getByRole('button',{name:'EQ 1, off',exact:true}).isVisible())await p.getByRole('button',{name:/\+ Activate/}).click();await p.getByRole('button',{name:'EQ 1, off',exact:true}).click();if(width<500&&await p.locator('#fx-node-mobile-rack').getByRole('button',{name:'Done',exact:true}).isVisible())await p.locator('#fx-node-mobile-rack').getByRole('button',{name:'Done',exact:true}).click();}
  await rev.waitFor();await start.click();await stop.waitFor({timeout:60000});
  await rev.focus();await rev.press('Enter');const select=p.getByLabel('Reverb Return destination',{exact:true});await select.waitFor();assert.equal(await select.inputValue(),'0');
  const mark=(await rows()).length;await select.selectOption('1');await p.locator('[data-terminal-insert="insert:reverb>eq1"]').waitFor();assert.equal(await p.locator('[data-master-return="reverb"]').count(),0);
  record('Patch Reverb insert', {selected:await select.inputValue(),wire:await p.locator('[data-terminal-insert="insert:reverb>eq1"]').getAttribute('aria-label'),receipt:await receipt(1,mark)});await screenshot('terminal');
  const mark2=(await rows()).length;await select.selectOption('0');await p.locator('[data-master-return="reverb"]').waitFor();assert.equal(await p.locator('[data-terminal-insert="insert:reverb>eq1"]').count(),0);record('Patch direct return',{receipt:await receipt(0,mark2)});await bt(p.locator('.cp-patch-inspector'),'Done').click();await stop.click();await start.waitFor();
  const pad=p.locator('.fx-source-pill[data-source="pad1"]');await pad.waitFor();await pad.focus();await pad.press('Enter');let reverbSlider=p.locator('.cp-patch-inspector .sl-slider').filter({has:p.locator('.sl-slider-label',{hasText:/^Reverb$/})}).last();await reverbSlider.waitFor();const head=reverbSlider.locator('.sl-slider-head');if(!(await reverbSlider.getAttribute('class')).includes('sl-slider--mode-single')){record('existing send mode',await reverbSlider.getAttribute('class'));}else{await head.dblclick();}
  await p.locator('.cp-patch-inspector').getByRole('slider',{name:'Reverb minimum',exact:true}).last().waitFor();
  const low=p.locator('.cp-patch-inspector').getByRole('slider',{name:'Reverb minimum',exact:true}).last(), high=p.locator('.cp-patch-inspector').getByRole('slider',{name:'Reverb maximum',exact:true}).last();
  record('Patch authored send before Snowflake',{low:await low.getAttribute('aria-valuenow'),high:await high.getAttribute('aria-valuenow')});
  await bt(p.locator('.cp-patch-inspector'),'Done').click();await p.getByTitle('Simple Mode',{exact:true}).click();
  const level=p.locator('[data-snow-level="pad1"]').first();await level.waitFor();await level.focus();await level.press('Enter');const send=p.getByRole('slider',{name:'Pad 1 Reverb send',exact:true}).first();await send.waitFor();const before=await send.getAttribute('aria-valuetext');await send.focus();await send.press('ArrowUp');await send.press('ArrowUp');const after=await send.getAttribute('aria-valuetext');assert.notEqual(after,before);assert.match(after,/midpoint, range/);record('Snowflake dual keyboard',{before,after});
  const box=await send.boundingBox();await p.mouse.move(box.x+box.width/2,box.y+box.height/2);await p.mouse.down();await p.mouse.move(box.x+box.width/2,box.y+box.height/2-12,{steps:4});await p.mouse.up();const pointer=await send.getAttribute('aria-valuetext');assert.notEqual(pointer,after);record('Snowflake dual pointer',{after,pointer});await screenshot('snow-send');
  assert.equal(r.errors.length,0);assert.equal(r.external.length,0);assert.equal(r.dialogs.length,0);r.passed=true;
 }catch(e){r.error=e.stack;console.error(width,e.message);try{await screenshot('FAIL');r.body=(await p.locator('body').innerText()).slice(0,8000)}catch{}}finally{r.trace=await rows().catch(()=>[]);await ctx.close();writeFileSync(resolve(out,'patch-snow-r3.json'),JSON.stringify(report,null,2));}
}}finally{await browser.close()}
assert.ok(report.every(x=>x.passed),'workflow holds');
