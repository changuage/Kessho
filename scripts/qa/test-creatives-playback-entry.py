"""Ordinary user workflows, no product state injection; all evidence private loopback."""
import os,json,traceback
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright
root=Path(os.environ['KESSHO_REPORT_DIR']);root.mkdir(parents=True,exist_ok=True);dist=Path(os.environ['KESSHO_DIST']);exe=os.environ['KESSHO_BROWSER_EXECUTABLE']
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
s=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(dist)));Thread(target=s.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{s.server_port}/?localPresets=1';rows=[]
observer="""(()=>{let rows=[],map=new WeakMap(),desc=Object.getOwnPropertyDescriptor(MessagePort.prototype,'onmessage'),post=MessagePort.prototype.postMessage;window.__entryRows=rows;Object.defineProperty(MessagePort.prototype,'onmessage',{configurable:desc.configurable,enumerable:desc.enumerable,get(){const q=map.get(this),v=desc.get.call(this);return q?.wrapped===v?q.original:v;},set(h){if(typeof h!=='function'){map.delete(this);return desc.set.call(this,h)}const wrapped=function(e){let m=e.data;if(m?.type==='snapshot-applied'||m?.type==='snapshot-rejected'||m?.type==='error')rows.push({kind:m.type,time:performance.now(),message:m});if(m?.type==='telemetry'||m?.type==='visual-telemetry'){let t=m.telemetry;rows.push({kind:'telemetry',time:performance.now(),running:t?.transportRunning,frame:t?.absoluteSampleTime,peaks:t?.workletGraphTapPeaks??null,hits:t?.synthSequencerHitCounts,voices:t?.interactionEvents?.filter(v=>v.type===6||v.type===7||v.type===8)??[]});}return h.call(this,e)};map.set(this,{original:h,wrapped});return desc.set.call(this,wrapped)}});MessagePort.prototype.postMessage=function(m,...a){if(m?.type==='snapshot'){let v=m.creativeFx?.byteLength?new DataView(m.creativeFx):null;rows.push({kind:'snapshot',time:performance.now(),requestId:m.snapshotRequestId,metadata:m.metadata,creativeBytes:m.creativeFx?.byteLength??0,flags:v?v.getUint32(12,true):0});}if(m?.type==='event'||m?.type==='events')for(const e of (m.type==='event'?[m.event]:m.events??[])){if(e?.eventKind===3||e?.eventKind===4)rows.push({kind:'transport',time:performance.now(),event:e})};return post.call(this,m,...a)}})()"""
with sync_playwright() as pw:
 for mode in ['legacy-stop-enable-play','saved-creative-reload-play','separate-character-form-play']:
  b=pw.chromium.launch(executable_path=exe,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--mute-audio']);ctx=b.new_context(viewport={'width':1440,'height':1000});p=ctx.new_page();p.set_default_timeout(25000);row={'mode':mode,'console':[],'errors':[],'dialogs':[],'external':[],'attempts':[]};rows.append(row);p.add_init_script(observer)
  p.on('console',lambda m:row['console'].append({'type':m.type,'text':m.text}));p.on('pageerror',lambda e:row['errors'].append(str(e)));p.on('dialog',lambda d:(row['dialogs'].append(d.message),d.dismiss()));p.route('**/*',lambda x:x.continue_() if x.request.url.startswith((url.split('?')[0],'blob:','data:')) else (row['external'].append(x.request.url),x.abort()))
  def nav(name):p.locator('.app-tab-bar').get_by_role('button',name=name,exact=True).click()
  def load(name):p.get_by_role('button',name='Presets',exact=True).click();d=p.get_by_role('dialog',name='Snowflake preset loader');d.get_by_title('Load '+name,exact=True).click();d.wait_for(state='hidden',timeout=30000);p.get_by_role('button',name='Advanced Mode').click();p.get_by_role('region',name='Listening preview').wait_for()
  def play(label):
   before=len(row['dialogs']);start=p.locator('.app-controls button[title="Start"]');stop=p.locator('.app-controls button[title="Stop"]');start.click();
   for _ in range(40):
    p.wait_for_timeout(250)
    if stop.is_visible() or len(row['dialogs'])>before:break
   ok=stop.is_visible();out={'label':label,'playing':ok,'dialog':row['dialogs'][before:],'banner':p.get_by_role('region',name='Listening preview').inner_text(),'trace':p.evaluate('window.__entryRows')};row['attempts'].append(out);p.screenshot(path=str(root/(mode+'-'+label+'.png')));print(mode,label,ok, out['dialog'],flush=True)
   if ok:
    nav('Synth');p.get_by_role('button',name='Overview',exact=True).click();p.wait_for_timeout(2000);out['playingTrace']=p.evaluate('window.__entryRows');stop.click();start.wait_for(timeout=15000)
   return ok
  def enable():p.get_by_role('button',name='Enable Form + Character',exact=True).click();p.get_by_role('region',name='Listening preview').get_by_text('Form + Character active',exact=True).wait_for(timeout=90000)
  try:
   p.goto(url,wait_until='domcontentloaded');load('String Waves')
   if mode=='legacy-stop-enable-play':
    assert play('legacy');enable();play('creative-after-legacy-stop')
   elif mode=='saved-creative-reload-play':
    enable();nav('Global');g=p.locator('.global-root');g.wait_for();
    if not g.locator('.cp-state-presets').count():g.get_by_text('State Presets',exact=True).click()
    g=g.locator('.cp-state-presets');g.get_by_title('Save current state as String Waves',exact=True).click();field=p.get_by_placeholder('New preset name',exact=True);field.fill('Creative playback QA');p.get_by_role('button',name='Save As',exact=True).click();field.wait_for(state='hidden');assert 'Creative playback QA' in g.locator('select').locator('option').all_text_contents();p.reload(wait_until='domcontentloaded');load('Creative playback QA');row['recalledCreative']=p.get_by_role('region',name='Listening preview').inner_text();assert 'Form + Character active' in row['recalledCreative'];play('creative-after-reload')
   else:
    nav('Reverb');p.get_by_role('button',name='Character',exact=True).click();p.get_by_role('region',name='Character reverb').wait_for();play('character-only');nav('Granular');p.get_by_role('button',name='Form',exact=True).click();p.get_by_role('region',name='Granular Form').wait_for();play('both-after-separate-activation')
  except Exception as e:row['error']=traceback.format_exc();print(mode,'ERROR',str(e),flush=True)
  finally:
   row['trace']=p.evaluate('window.__entryRows??[]');(root/'EntryResult.json').write_text(json.dumps(rows,indent=2));ctx.close();b.close()
s.shutdown()

# Exit nonzero on any UI-only or native-only false positive.
expected={'legacy':0,'creative-after-legacy-stop':0x30000,'creative-after-reload':0x30000,'character-only':0x20000,'both-after-separate-activation':0x30000}
observed=[]
for row in rows:
 assert not row.get('error'),row
 assert not row['errors'],row['errors']
 for attempt in row['attempts']:
  name=attempt['label'];observed.append(name);assert attempt['playing'] and not attempt['dialog'],name
  trace=attempt['playingTrace'];candidate=next((x for x in reversed(trace) if x['kind']=='snapshot' and x['flags']==expected[name]),None);assert candidate is not None,('no matching native snapshot',name)
  receipt=next((x for x in trace if x['kind']=='snapshot-applied' and x['time']>=candidate['time'] and x['message'].get('requestId')==candidate['requestId'] and x['message'].get('revision')==candidate['metadata'].get('revision') and x['message'].get('encodedSnapshotHash')==candidate['metadata'].get('encodedSnapshotHash')),None)
  assert receipt is not None,('no exact native snapshot receipt',name)
  start=next((x for x in trace if x['kind']=='transport' and x['event']['eventKind']==3 and x['time']>=receipt['time']),None)
  assert start is not None,('native START did not follow accepted snapshot',name)
  assert any(x['kind']=='telemetry' and x['time']>=start['time'] and x.get('running') for x in trace),('no running audio transport',name)
assert sorted(observed)==sorted(expected),observed
print('All five ordinary creative entry paths have accepted snapshots and running Product Core transport')
