import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch(process.env.CI ? {channel:'chrome'} : {});
try {
 for(const width of [1280,390]){
  const page=await browser.newPage({viewport:{width,height:855}});
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',err=>{errors.push(err.message);console.error(err.message)});
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   return ['blob:','data:'].includes(url.protocol)||url.hostname==='127.0.0.1'?route.continue():route.abort();
  });
  const start=async()=>{
   await page.goto('http://127.0.0.1:4173/');
   await page.getByRole('button',{name:'Presets',exact:true}).click();
   await page.getByTitle('Load String Waves',{exact:true}).click();
   await page.getByRole('button',{name:'Advanced Mode'}).click();
   const tab=page.locator('.app-tab-bar').getByRole('button',{name:/delay/i}).first();
   await tab.click();
   await page.locator('#slot1').waitFor();
  };
  try{
   await start();
   const delay=page.locator('section[aria-label="Delay Studio"]');
   await delay.locator('#slot0').selectOption({label:'After rain'});
   await delay.locator('#slot1').selectOption({label:'Thin ice'});
   await delay.locator('#policy').selectOption({label:'Handoff'});
   await delay.locator('#middle').click();
   await delay.locator('#moreB').click();
   await delay.locator('.heads .stack').first().getByRole('button',{name:'Reverse'}).click();
   const reverse=await delay.locator('.heads .stack').first().getByRole('button',{name:'Reverse'}).getAttribute('aria-pressed');
   const name='Delay QA '+width+' — Under the winter pines, a long echo';
   await delay.getByTitle('Save',{exact:true}).click();
   const field=page.getByPlaceholder('Preset name',{exact:true});
   await field.fill(name);await field.press('Enter');await field.waitFor({state:'hidden'});
   const picker=delay.getByTitle('source preset',{exact:true});
   await picker.locator('option').filter({hasText:name}).waitFor({state:'attached'});
   await page.goto("about:blank");await start();
   await picker.selectOption({value:name});
   await page.waitForFunction(()=>document.querySelector('[aria-label="Delay Studio"] .night, [aria-label="Delay Studio"] > div:last-child')?.shadowRoot?.getElementById('policy')?.value==='Handoff');
   assert.equal(await delay.locator('#position').inputValue(),'50');
   assert.equal(await delay.locator('#slot1').inputValue(),'Thin ice');
   assert.equal(await delay.locator('#slot0').inputValue(),'After rain');
   await delay.locator('#edit1').click();await delay.locator('#moreB').click();
   assert.equal(await delay.locator('.heads .stack').first().getByRole('button',{name:'Reverse'}).getAttribute('aria-pressed'),reverse);
   await delay.locator('#slot0').selectOption({label:name+' · 2'});
   await delay.locator('#edit0').filter({hasText:name+' · 2'}).waitFor();
   for (const selector of ['#slot1','#quickA','#quickB','.heads']) {
    const rect=await delay.locator(selector).boundingBox();
    assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= width + 1, selector+' fits the viewport');
   }
   assert.equal(await delay.locator('#slot1').inputValue(),'Thin ice');
   assert.equal(await delay.locator('#position').inputValue(),'50');
   assert.equal(await delay.locator('#policy').inputValue(),'Handoff');
   await delay.locator('#slot0').selectOption({label:'After rain'});
   await delay.locator('#journey').click();await page.waitForTimeout(700);
   assert.notEqual(await delay.locator('#position').inputValue(),'50');
   assert.equal(await delay.locator('#journey').getAttribute('aria-pressed'),'true');
   await delay.locator('#position').press('Home');
   assert.equal(await delay.locator('#journey').getAttribute('aria-pressed'),'false');
   assert.equal(await delay.locator('#position').inputValue(),'0');
   assert.ok(await delay.locator('#aPlot .echo').count());
   assert.ok(await delay.locator('#bPlot .echo').count());
   assert.deepEqual(errors,[]);
   console.log(width,'passed save, reload, recall, journey and takeover');
  }catch(e){console.log((await page.locator('body').innerText()).slice(0,800));throw e}
  await page.close();
 }
}finally{await browser.close()}
