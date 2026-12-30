import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const root=resolve(process.env.KESSHO_SOURCE_ROOT??'.');
const require=createRequire(resolve(root,'package.json'));
const {chromium}=require('playwright');
const report=resolve(process.env.KESSHO_BROWSER_REPORT_DIR??join(root,'artifacts','texture-browser'));
fs.mkdirSync(report,{recursive:true});
const url=process.env.KESSHO_BROWSER_URL??process.argv[2]??'http://127.0.0.1:39843/';
const target=new URL(url);
assert.ok(target.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(target.hostname)&&!target.username&&!target.password&&!target.search&&!target.hash,'Require isolated bare local HTTP Preview; never a production or user profile.');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(target.hostname),'Use disposable local Preview only');
const browser=await chromium.launch({...(process.env.KESSHO_CHROMIUM_PATH?{executablePath:process.env.KESSHO_CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--mute-audio']});
const rows=[];
async function run(width,height){
 const c=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,hasTouch:width<500,isMobile:width<500});
 const p=await c.newPage();p.setDefaultTimeout(45000);
 const errors=[],external=[],runtimeFiles=[];
 p.on('pageerror',e=>errors.push(String(e)));
 p.on('response',r=>{if(/kessho_core\.wasm|kessho-core-product\.worklet\.js/.test(r.url()))runtimeFiles.push({url:r.url(),status:r.status()});});
 await p.route('**/*',route=>{const u=route.request().url();if(u.startsWith('blob:')||u.startsWith('data:')||new URL(u).origin===target.origin)return route.continue();external.push(u);return route.abort();});
 await p.addInitScript(()=>{
   window.__textureTrace={in:[],out:[],nodes:[]};
   const Native=window.AudioWorkletNode;if(!Native)return;
   window.AudioWorkletNode=new Proxy(Native,{construct(target,args,newTarget){
     const n=Reflect.construct(target,args,newTarget);
     if(args[1]!=='kessho-core-product')return n;
     const trace=window.__textureTrace;trace.nodes.push(args[1]);const send=n.port.postMessage.bind(n.port);
     n.port.postMessage=(m,...rest)=>{
       if(m&&typeof m==='object'){
         const ev=m.event?[m.event]:Array.isArray(m.events)?m.events:[];
         const selected=ev.filter(x=>[1,8,9].includes(x.eventKind)||[124,134,942].includes(x.paramId)).map(x=>({kind:x.eventKind,param:x.paramId,value:x.value,target:x.targetId}));
         if(selected.length||['snapshot','event','events','request-telemetry'].includes(m.type))trace.out.push({type:m.type,requestId:m.snapshotRequestId,metadata:m.metadata?{revision:m.metadata.revision,encodedSnapshotHash:m.metadata.encodedSnapshotHash}:null,events:selected});
       }
       return send(m,...rest);
     };
     n.port.addEventListener('message',e=>{
       const v=e.data;if(!v||typeof v!=='object')return;
       if(['ready','snapshot-applied','snapshot-rejected','error','telemetry','visual-telemetry'].includes(v.type)){
         const tel=v.telemetry??v;
         trace.in.push({type:v.type,requestId:v.requestId,revision:v.revision,frame:v.appliedAtFrame,hash:v.encodedSnapshotHash,error:v.message??v.error,
           running:tel.transportRunning,peak:tel.masterOutputPeak,input:tel.masterInputPeak,lastErrorCode:tel.lastErrorCode});
        }
     });
     return n;
   }});
 });
 try{
   await p.goto(url,{waitUntil:'domcontentloaded'});
   const loadStringWaves=async(advanced=false)=>{
     await p.locator(advanced?'.studio-project .studio-picker':'.snowflake-cut-paper .studio-picker').click({timeout:40000});
     const picker=p.getByRole('dialog',{name:'State presets'});await picker.getByRole('searchbox').fill('String Waves');
     await picker.getByTitle('Load String Waves',{exact:true}).click();await picker.waitFor({state:'hidden'});
   };
   await loadStringWaves();await p.getByRole('button',{name:'Advanced Mode'}).click();
   const nav=async name=>{const b=p.locator('.app-tab-bar').getByRole('button',{name,exact:true});await b.scrollIntoViewIfNeeded();await b.click();};
   const texture=async()=>{await nav('Texture');const x=p.locator('.cp-fx-texture');await x.waitFor();return x;};
   const setSlider=async(loc,name,key)=>{let slider=loc.getByRole('slider',{name,exact:true});if(!(await slider.count()))slider=loc.getByRole('slider',{name:name+' maximum',exact:true});await slider.scrollIntoViewIfNeeded();await slider.focus();await slider.press(key);return slider.getAttribute('aria-valuenow');};
   const checkFit=async()=>await p.evaluate(()=>({body:document.body.scrollWidth,client:document.documentElement.clientWidth}));
   await nav('Delay');
   const compatibility=p.getByRole('group',{name:'Delay compatibility',exact:true});await compatibility.waitFor();
   const studio=compatibility.getByRole('button',{name:'Set up Studio',exact:true});
   const legacy=p.locator('.delay-root');await legacy.waitFor();const clocked=legacy.getByRole('button',{name:'Clocked',exact:true});await clocked.click();
   const filter=legacy.getByRole('combobox').filter({has:legacy.getByRole('option',{name:'HP',exact:true})});
   if(await filter.count()) await filter.selectOption('highpass');
   const a=legacy.locator('.delay-card').filter({hasText:'Echo Line'}).first();
   const fb0=await setSlider(a,'Feedback','Home');const fb1=await setSlider(a,'Feedback','End'); assert.notEqual(fb0,fb1);
   assert.match(await clocked.getAttribute('class'),/active/);assert.ok(await legacy.isVisible());assert.equal(await p.getByRole('region',{name:'Delay Studio',exact:true}).count(),0);
   await studio.click();const confirm=p.getByRole('group',{name:'Confirm Delay renderer change'});await confirm.waitFor();await confirm.getByRole('button',{name:'Cancel',exact:true}).click();assert.ok(await legacy.isVisible());
   await studio.click();await confirm.getByRole('button',{name:'Activate Studio',exact:true}).click();await p.getByRole('region',{name:'Delay Studio',exact:true}).waitFor();
   const original=p.getByRole('button',{name:'Use Original Delay controls',exact:true});
   assert.equal(await original.isVisible(),false);await p.locator('.studio-delay-compatibility summary').click();await original.click();
   await confirm.getByRole('button',{name:'Activate Original',exact:true}).click();await legacy.waitFor();
   let x=await texture(); const edit=async name=>{await x.getByRole('button',{name:'Edit '+name,exact:true}).click();return x.locator('article[data-focused=true]');};
   const power=async name=>{const s=x.getByRole('switch',{name,exact:true});if(await s.getAttribute('aria-checked')==='false')await s.click();};
   await power('Erosion');let ed=await edit('Erosion');const medium=ed.getByRole('combobox',{name:'Texture renderer and medium'});assert.equal(await medium.inputValue(),'legacy');
   const matrix=ed.getByRole('region',{name:'Original Erosion modulation matrix'});await ed.getByText('Modulation matrix · Original',{exact:true}).click();await matrix.waitFor();
   const sliders=matrix.getByRole('slider');assert.equal(await sliders.count(),30);const m0=await setSlider(matrix,'Slow Wow','Home'),m1=await setSlider(matrix,'Slow Wow','End');assert.notEqual(m0,m1);
   const matrixFit=await checkFit();assert.ok(matrixFit.body<=matrixFit.client+2,JSON.stringify(matrixFit));
   await medium.selectOption('cassette');assert.equal(await matrix.count(),0);assert.equal(await medium.locator('option[value="legacy"]').count(),0);
   const textureCompatibility=ed.getByRole('button',{name:'Use Original Texture controls',exact:true});assert.equal(await textureCompatibility.isVisible(),false);
   await ed.getByText('Compatibility',{exact:true}).click();await textureCompatibility.click();assert.equal(await medium.inputValue(),'legacy');
   assert.equal(await medium.locator('option[value="legacy"]').count(),1);
   await loadStringWaves(true);x=await texture();await power('Erosion');ed=await edit('Erosion');assert.equal(await ed.getByRole('combobox',{name:'Texture renderer and medium'}).inputValue(),'legacy');
   await power('EQ 1');await power('EQ 2');await power('Sidechain');const bus=x.getByRole('button',{name:'Dynamics Bus power'});assert.equal(await bus.getAttribute('aria-pressed'),'true');await bus.click();
   for(const name of ['EQ 1','EQ 2','Sidechain'])assert.equal(await x.getByRole('switch',{name,exact:true}).getAttribute('aria-checked'),'false');assert.equal(await x.getByRole('switch',{name:'Erosion',exact:true}).getAttribute('aria-checked'),'true');
   // Actual product runtime event witness using ordinary Start, then live matrix and group changes.
   await power('EQ 1');await power('EQ 2');await power('Sidechain');await p.locator('.cp-header-transport button[title="Start"]').click();await p.locator('.cp-header-transport button[title="Stop"]').waitFor();
   await p.waitForFunction(()=>window.__textureTrace.in.some(r=>r.type==='snapshot-applied')&&window.__textureTrace.in.some(r=>r.running===true),{},{timeout:90000});
   x=await texture();ed=await edit('Erosion');const liveMatrix=ed.getByRole('region',{name:'Original Erosion modulation matrix'});if(!(await liveMatrix.isVisible()))await ed.getByText('Modulation matrix · Original',{exact:true}).click();
   const before=await p.evaluate(()=>window.__textureTrace.out.length);await setSlider(liveMatrix,'Slow Wow','Home');await setSlider(liveMatrix,'Slow Wow','End');await x.getByRole('button',{name:'Dynamics Bus power'}).click();
   await p.waitForFunction(n=>{const ev=window.__textureTrace.out.slice(n).flatMap(x=>x.events||[]);return ev.some(x=>x.param===1011)&&[1161,1177,985].every(k=>ev.some(x=>x.param===k&&x.value===0));},before,{timeout:45000});
   const trace=await p.evaluate(()=>window.__textureTrace);const live=trace.out.slice(before).flatMap(r=>r.events||[]).filter(r=>[1011,1161,1177,985].includes(r.param));
   await p.locator('.cp-header-transport button[title="Stop"]').click();await p.locator('.cp-header-transport button[title="Start"]').waitFor();
   assert.equal(errors.length,0); assert.equal(external.length,0);rows.push({width,legacyFeedback:[fb0,fb1],matrix:[m0,m1],matrixFit,live,accepted:trace.in.filter(r=>r.type==='snapshot-applied'),errors,external});
 }catch(e){try{await p.screenshot({path:`${report}/StudioFXParity-${width}-FAIL.png`,fullPage:true});const trace=await p.evaluate(()=>window.__textureTrace);fs.writeFileSync(`${report}/StudioFXParity-${width}-FAIL.json`,JSON.stringify({error:String(e),trace,errors,external,runtimeFiles},null,2));}catch{}throw e;}finally{await c.close();}
}
try{for(const dims of [[1440,1000],[390,844]])await run(...dims);}finally{fs.writeFileSync(join(report,'StudioFXParity.json'),JSON.stringify(rows,null,2));await browser.close();}
console.log(rows);
