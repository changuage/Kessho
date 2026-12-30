#!/usr/bin/env python3
"""Current approved Earth board: actual user-level source access, persistence and seeded timing visualization."""
import argparse,json,re,time,traceback,mimetypes
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright,expect
ap=argparse.ArgumentParser();ap.add_argument('--dist',required=True);ap.add_argument('--chromium',required=True);ap.add_argument('--output',required=True);ap.add_argument('--width',type=int,default=1440);args=ap.parse_args();out=Path(args.output);out.mkdir(parents=True,exist_ok=True);mimetypes.add_type('application/wasm','.wasm')
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(Path(args.dist).resolve())));Thread(target=srv.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{srv.server_port}/'
proof={'stages':{},'issues':[],'errors':[],'external':[]}
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=args.chromium,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--mute-audio']);ctx=b.new_context(viewport={'width':args.width,'height':1000 if args.width>=1000 else 844},has_touch=args.width<500,is_mobile=args.width<500);p=ctx.new_page();p.set_default_timeout(30000);p.route('**/*',lambda rt:rt.continue_() if rt.request.url.startswith((url,'blob:','data:')) else (proof['external'].append(rt.request.url),rt.abort()));p.on('pageerror',lambda e:proof['errors'].append(str(e)))
 p.add_init_script('''(()=>{const d=Object.getOwnPropertyDescriptor(MessagePort.prototype,'onmessage'),map=new WeakMap();window.earthQA=[];Object.defineProperty(MessagePort.prototype,'onmessage',{configurable:d.configurable,enumerable:d.enumerable,get(){const h=map.get(this),v=d.get.call(this);return h&&h.wrapped===v?h.original:v;},set(fn){if(typeof fn!=='function')return d.set.call(this,fn);const wrapped=function(e){let m=e.data;if(m?.type==='snapshot-applied'||m?.type==='snapshot-rejected'||m?.type==='error')window.earthQA.push(m);if(m?.type==='telemetry'||m?.type==='visual-telemetry'){let t=m.telemetry;window.earthQA.push({type:'telemetry',running:t?.transportRunning,rms:t?.masterOutputRms,peak:t?.masterOutputPeak,lastErrorCode:t?.lastErrorCode})}return fn.call(this,e);};map.set(this,{original:fn,wrapped});return d.set.call(this,wrapped);}});})();''')
 def rec(name,value):proof['stages'][name]=value;print(name,flush=True);(out/'proof.json').write_text(json.dumps(proof,indent=2))
 def fit():d=p.evaluate('({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth})');assert d['scroll']<=d['client']+1,d;return d
 def ed():return p.locator('.earth-studio .phone[open] .editor' if args.width<768 else '.earth-studio aside .editor')
 def close():
  if args.width<768:ed().get_by_role('button',name=re.compile('Done')).click();p.locator('.earth-studio .phone').wait_for(state='hidden')
 def sliders(e):return e.locator('.sl-slider-label').all_text_contents()
 try:
  p.goto(url+'?localPresets=1',wait_until='domcontentloaded');p.get_by_role('button',name='Advanced Mode').click();p.locator('.app-tab-bar').get_by_role('button',name='Earth',exact=True).click();root=p.locator('.earth-studio');root.wait_for();board=root.locator('.board');board.wait_for();fit()
  water=board.get_by_role('region',name='Water',exact=True);nature=board.get_by_role('region',name='Nature',exact=True);insects=board.get_by_role('region',name='Insects',exact=True)
  assert [water.locator('.source').count(),nature.locator('.source').count(),insects.locator('.source').count()]==[6,2,2]
  matrix=board.get_by_role('region',name='Earth level and sends',exact=True);assert [matrix.get_by_role('group',name=f+' sends').locator('.dest').count() for f in ['Water','Nature','Insects']]==[5,5,5]
  rec('source_roster_and_matrix',{'water':6,'nature':2,'insects':2,'familyDestinations':[5,5,5]})
  # Both independent slots use the full catalogue and can select one identical recording.
  sel1=board.get_by_role('combobox',name='Nature 01 sample');sel2=board.get_by_role('combobox',name='Nature 02 sample');choices=sel1.locator('option').evaluate_all('(xs)=>xs.map(x=>x.value)');assert len(choices)>=4 and choices==sel2.locator('option').evaluate_all('(xs)=>xs.map(x=>x.value)');both=choices[-1];sel1.select_option(both);sel2.select_option(both);expect(sel1).to_have_value(both);expect(sel2).to_have_value(both)
  nrows=nature.locator('.source');
  for i in range(2):
   power=nrows.nth(i).get_by_role('switch');
   if power.get_attribute('aria-checked')!='true':power.click()
   expect(power).to_have_attribute('aria-checked','true')
  master=matrix.get_by_role('switch',name='Nature bus');expect(master).to_have_attribute('aria-checked','true');master.click();expect(master).to_have_attribute('aria-checked','false');assert all(nrows.nth(i).get_by_role('switch').get_attribute('aria-checked')=='true' for i in range(2));master.click();expect(master).to_have_attribute('aria-checked','true');assert all(nrows.nth(i).get_by_role('switch').get_attribute('aria-checked')=='true' for i in range(2));rec('nature_assignments_non_destructive_mute',{'catalog':choices,'value':both,'twoChildFlagsPreserved':True})
  # Each visible Water layer can open its real editor, including advanced controls.
  counts=[]
  for i in range(6):
   row=water.locator('.source').nth(i);label=row.locator('.sourceName span').inner_text();row.locator('.sourceName').click();e=ed();expect(e.locator('h1')).to_have_text(label)
   for summary in e.locator('details > summary').all():
    if not summary.locator('..').get_attribute('open'):summary.click()
   found=sliders(e);assert len(found)>1,(label,found);counts.append({'name':label,'sliders':found});close()
  water.get_by_role('button',name=re.compile('Presets & morph')).click();e=ed();expect(e.locator('h1')).to_have_text('Shared Water');e.get_by_text('Density return',exact=True).click();shared=sliders(e);assert all(x in shared for x in ['Morph','Intensity','Distance','Hard Drops','Water Drops','Bubbling','Feedback','Tone','Ring','Return']);close();rec('water_all_editors',{'layers':counts,'shared':shared})
  # Nature's dynamic diagram must recompute from actual user parameter edits, not decorative motion.
  nature.locator('.sourceName').first.click();e=ed();assert 'Slice duration' in sliders(e) and 'Slice density' in sliders(e);diagram=e.locator('svg').filter(has=p.get_by_text('Playback preview',exact=True));diagram.wait_for();
  def geometry():return diagram.locator('g[clip-path] path').evaluate_all('(ps)=>ps.map(x=>x.getAttribute("d"))')
  duration=e.get_by_role('slider',name='Slice duration',exact=True);density=e.get_by_role('slider',name='Slice density',exact=True)
  before=geometry();duration.focus();duration.press('Home');p.wait_for_timeout(200);short=geometry();duration.press('End');p.wait_for_timeout(200);long=geometry();density.focus();density.press('Home');p.wait_for_timeout(200);gaps=geometry();gap_text=diagram.get_by_text(re.compile('First gap|First overlap|No gap')).text_content();density.press('End');p.wait_for_timeout(200);overlap=geometry();overlap_text=diagram.get_by_text(re.compile('First gap|First overlap|No gap')).text_content();assert short!=long and gaps!=overlap,(len(short),len(long),len(gaps),len(overlap));p.screenshot(path=str(out/'nature-timing.png'));close();rec('nature_seeded_timeline',{'before':len(before),'short':len(short),'long':len(long),'low':gap_text,'high':overlap_text,'geometryChanged':True})
  # Insect families both have complete real editors and preset choice.
  iv=[]
  for i in range(2):
   row=insects.locator('.source').nth(i);power=row.get_by_role('switch');
   if power.get_attribute('aria-checked')!='true':power.click()
   row.locator('.sourceName').click();e=ed();found=sliders(e);assert len(found)>=7,found;iv.append(found);close()
  rec('insect_two_editors',iv)
  # Current real project Play succeeds after ordinary Earth controls.
  p.locator('.app-controls button[title="Start"]').click();p.locator('.app-controls button[title="Stop"]').wait_for(timeout=90000);deadline=time.monotonic()+30
  while time.monotonic()<deadline:
   rows=p.evaluate('window.earthQA');
   if any(r.get('type')=='snapshot-applied' and r.get('appliedAtFrame',0)>0 for r in rows) and any(r.get('running') and (r.get('rms') or 0)>0 for r in rows if r.get('type')=='telemetry'):break
   p.wait_for_timeout(250)
  rows=p.evaluate('window.earthQA');assert not any(r.get('type') in ('error','snapshot-rejected') for r in rows),rows;assert any(r.get('type')=='snapshot-applied' for r in rows);assert any(r.get('running') and (r.get('rms') or 0)>0 for r in rows if r.get('type')=='telemetry');p.locator('.app-controls button[title="Stop"]').click();p.locator('.app-controls button[title="Start"]').wait_for();rec('actual_earth_project_play',{'receipts':[r for r in rows if r.get('type')=='snapshot-applied'],'maxRms':max(r.get('rms') or 0 for r in rows if r.get('type')=='telemetry')});
  d1=fit();p.get_by_role('button',name=re.compile('Switch to .* theme')).click();p.wait_for_timeout(200);d2=fit();p.screenshot(path=str(out/'earth-theme.png'));rec('themes_fit',{'before':d1,'after':d2})
 except Exception as e:proof['issues'].append({'error':str(e),'trace':traceback.format_exc()});print('FAIL',str(e),flush=True);p.screenshot(path=str(out/'held.png'))
 finally:proof['raw']=p.evaluate('window.earthQA');(out/'proof.json').write_text(json.dumps(proof,indent=2));ctx.close();b.close()
srv.shutdown();raise SystemExit(1 if proof['issues'] or proof['errors'] or proof['external'] else 0)
