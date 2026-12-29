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
   await p.getByRole('button',{name:'Presets',exact:true}).click();
   const picker=p.getByRole('dialog',{name:'Snowflake preset loader'});
   await picker.getByTitle('Load String Waves',{exact:true}).click();
   await picker.waitFor({state:'hidden'});
   await p.getByRole('button',{name:'Advanced Mode'}).click();
   const nav=async name=>{const b=p.locator('.app-tab-bar').getByRole('button',{name,exact:true});await b.scrollIntoViewIfNeeded();await b.click();};
   const texture=async()=>{await nav('Texture');const x=p.locator('.cp-fx-texture');await x.waitFor();return x;};
   let x=await texture();
   const edit=async name=>{await x.getByRole('button',{name:'Edit '+name,exact:true}).click();return x.locator('article[data-focused=true]');};
   const power=async name=>{const s=x.getByRole('switch',{name,exact:true});if(await s.getAttribute('aria-checked')==='false')await s.click();};
   const setSlider=async(loc,name,key)=>{
      let s=loc.getByRole('slider',{name,exact:true});if(!(await s.count()))s=loc.getByRole('slider',{name:name+' maximum',exact:true});
      await s.scrollIntoViewIfNeeded();await s.focus();await s.press(key);return s.getAttribute('aria-valuenow');
   };
   await power('Drift');await power('Erosion');
   let ed=await edit('Erosion');await ed.getByRole('combobox',{name:'Texture renderer and medium'}).selectOption('cassette');
   await setSlider(ed,'Mix','End');await setSlider(ed,'Wear','End');
   ed=await edit('Drift');await ed.getByRole('combobox',{name:'Drift profile'}).selectOption('shallowWater');
   await setSlider(ed,'Mix','End');await setSlider(ed,'Depth','End');
   assert.equal(await x.getByRole('switch',{name:'Drift',exact:true}).getAttribute('aria-checked'),'true');
   await nav('Patch');
   const source=width<500?p.locator('.cp-mobile-patch-sources').getByRole('button',{name:'Pad 1',exact:true}):p.getByRole('button',{name:'Pad 1 route controls',exact:true});
   if(width<500){const rack=p.locator('.cp-patch-rack-done');if(await rack.isVisible())await rack.click();}
   await source.scrollIntoViewIfNeeded();await source.click();
   let popup=p.locator('.fx-node-popup');if(!(await popup.count()))popup=p.locator('.cp-patch-inspector');await popup.waitFor();
   let send=popup.getByRole('slider',{name:'Degrade',exact:true});
   if(!(await send.count()))send=popup.getByRole('slider',{name:'Degrade maximum',exact:true});
   await send.scrollIntoViewIfNeeded();await send.focus();await send.press('Home');const route0=await send.getAttribute('aria-valuenow');await send.press('End');const route1=await send.getAttribute('aria-valuenow');assert.notEqual(route0,route1);
   const freeze=popup.getByRole('slider',{name:'Freeze',exact:true});await freeze.scrollIntoViewIfNeeded();await freeze.focus();await freeze.press('End');
   assert.equal(Number(await freeze.getAttribute('aria-valuenow')),100);

   await popup.getByRole('button',{name:'Done',exact:true}).click();
   x=await texture();await x.getByRole('button',{name:'Meters',exact:true}).click();
   await p.getByTitle('Start',{exact:true}).click();
   await p.getByTitle('Stop',{exact:true}).waitFor({timeout:60000});
   await p.waitForFunction(()=>window.__textureTrace.nodes.length>0&&window.__textureTrace.in.some(r=>r.type==='ready')&&window.__textureTrace.in.some(r=>r.type==='snapshot-applied'&&Number(r.frame)>0),{},{timeout:60000});
   await p.waitForFunction(()=>window.__textureTrace.in.some(r=>r.running===true&&r.peak>1e-5),{},{timeout:60000});
   const before=await p.evaluate(()=>window.__textureTrace.out.length);
   ed=await edit('Erosion');
   const model=ed.getByRole('combobox',{name:'Texture renderer and medium'});
   const liveOption=await model.evaluate(e=>({value:e.value,legacyDisabled:e.querySelector('option[value=legacy]').disabled,options:[...e.options].map(o=>[o.value,o.disabled])}));
   console.log(width,'actual running model option',JSON.stringify(liveOption),'notes',await ed.locator('.cp-texture-mode-note').innerText());
   assert.equal(liveOption.value,'cassette');assert.equal(liveOption.legacyDisabled,true);
   await model.selectOption('digital');
   await p.waitForFunction(n=>window.__textureTrace.out.slice(n).some(r=>r.events.some(e=>e.kind===1&&e.param===942&&e.value===20)),before,{timeout:30000});
   await p.waitForTimeout(300);
   const profileBefore=await p.evaluate(()=>window.__textureTrace.out.length);
   ed=await edit('Drift');await ed.getByRole('combobox',{name:'Drift profile'}).selectOption('abyssWater');
   await p.waitForFunction(n=>window.__textureTrace.out.slice(n).some(r=>r.events.some(e=>e.kind===1&&e.param===942&&e.value===19)),profileBefore,{timeout:30000});
   await p.waitForFunction(n=>window.__textureTrace.out.slice(n).some(r=>r.events.some(e=>e.kind===1&&e.param===942)),before,{timeout:30000});
   await p.waitForTimeout(1000);
   const live=await p.evaluate(()=>window.__textureTrace);
   const liveEdits=live.out.slice(before).flatMap(r=>r.events).filter(e=>e.param===942);
   const laterSnapshots=live.out.slice(before).filter(r=>r.type==='snapshot'&&r.requestId!=null);
   assert.ok(liveEdits.some(e=>e.value===20)&&liveEdits.some(e=>e.value===19), 'V2 live change lacked exact native events');
   const routeBefore=await p.evaluate(()=>window.__textureTrace.out.length);
   await nav('Patch');
   if(width<500){const rack=p.locator('.cp-patch-rack-done');if(await rack.isVisible())await rack.click();}
   await source.scrollIntoViewIfNeeded();await source.click();await popup.waitFor();
   const routeValues={};
   for(const [slider,param] of [[send,124],[freeze,134]]){
     const n=await p.evaluate(()=>window.__textureTrace.out.length);
     await slider.scrollIntoViewIfNeeded();await slider.focus();await slider.press('Home');
     const off=Number(await slider.getAttribute('aria-valuenow'));assert.equal(off,0);
     await p.waitForFunction(({n,param})=>window.__textureTrace.out.slice(n).some(r=>r.events.some(e=>e.kind===1&&e.target===1&&e.param===param&&e.value===0)),{n,param},{timeout:30000});
     const m=await p.evaluate(()=>window.__textureTrace.out.length);
     await slider.press('End');const on=Number(await slider.getAttribute('aria-valuenow'));assert.equal(on,100);
     await p.waitForFunction(({m,param})=>window.__textureTrace.out.slice(m).some(r=>r.events.some(e=>e.kind===1&&e.target===1&&e.param===param&&e.value===1)),{m,param},{timeout:30000});
     routeValues[param]=[off,on];
   }
   await popup.getByRole('button',{name:'Done',exact:true}).click();
   // KesshoProductTypes.h: KESSHO_PRODUCT_OK = 1 (negative values are errors).
   const afterSends=await p.evaluate(()=>window.__textureTrace.in.length);
   await p.waitForFunction(n=>window.__textureTrace.in.slice(n).some(r=>r.type==='telemetry'&&r.running===true&&r.peak>1e-5&&r.lastErrorCode===1),afterSends,{timeout:30000});
   const routeTrace=await p.evaluate(()=>window.__textureTrace);const routeEdits=routeTrace.out.slice(routeBefore).flatMap(r=>r.events).filter(e=>e.kind===1&&e.target===1&&[124,134].includes(e.param));
   for(const param of [124,134]){assert.ok(routeEdits.some(e=>e.param===param&&e.value===0));assert.ok(routeEdits.some(e=>e.param===param&&e.value===1));}
   const [liveRoute0,liveRoute1]=routeValues[124];
   x=await texture();
   const studio=x.getByRole('group',{name:'Texture engines'});
   assert.equal(await studio.getByRole('button').count(),8);assert.equal(await studio.getByRole('switch').count(),8);
   assert.equal(await x.locator('.cp-texture-editor:visible').count(),width<500?1:2);
   const fit=await x.evaluate(e=>({client:e.clientWidth,scroll:e.scrollWidth}));assert.ok(fit.scroll<=fit.client+2,JSON.stringify(fit));
   const initialTheme=await p.locator('.cp-theme-toggle').getAttribute('aria-label');
   assert.ok(initialTheme==='Switch to dark theme'||initialTheme==='Switch to light theme');
   await p.screenshot({path:`${report}/CombinedTextureR4-${width}-${initialTheme==='Switch to dark theme'?'light':'dark'}.png`,fullPage:true});
   const theme=p.locator('.cp-theme-toggle');const beforeTheme=await theme.getAttribute('aria-label');await theme.click();assert.notEqual(await theme.getAttribute('aria-label'),beforeTheme);
   await p.screenshot({path:`${report}/CombinedTextureR4-${width}-${initialTheme==='Switch to dark theme'?'dark':'light'}.png`,fullPage:true});
   await p.getByTitle('Stop',{exact:true}).click();await p.getByTitle('Start',{exact:true}).waitFor();
   const trace=await p.evaluate(()=>window.__textureTrace);
   assert.equal(errors.length,0,JSON.stringify(errors));
   assert.equal(trace.in.filter(x=>x.type==='error'||x.type==='snapshot-rejected').length,0);
   rows.push({width,height,route:[route0,route1],liveRoute:[liveRoute0,liveRoute1],actualRunningPeak:Math.max(...trace.in.filter(x=>x.running===true).map(x=>x.peak??0)),routeEdits,workingSnapshots:trace.in.filter(x=>x.type==='snapshot-applied'),liveEdits,routeValues,initialTheme,fit,visibleEditors:width<500?1:2,postEditNativeHealthy:true,runtimeFiles,errors,blockedExternal:external.length,trace});
 }catch(e){try{await p.screenshot({path:`${report}/CombinedTextureR4-${width}-FAIL.png`,fullPage:true});const trace=await p.evaluate(()=>window.__textureTrace);fs.writeFileSync(`${report}/CombinedTextureR4-${width}-FAIL.json`,JSON.stringify({error:String(e),trace,errors,external,runtimeFiles},null,2));}catch{}throw e;}finally{await c.close();}
}
try{for(const dims of [[1440,1000],[390,844]])await run(...dims);}
finally{fs.writeFileSync(join(report,'TextureCombinedBrowserR4.json'),JSON.stringify(rows,null,2));await browser.close();}
console.log(rows.map(r=>({width:r.width,route:r.route,peak:r.actualRunningPeak,receipts:r.workingSnapshots.length,liveEdits:r.liveEdits,errors:r.errors})));
