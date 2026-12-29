#!/usr/bin/env python3
"""Real normal Legacy Play/Stop and independent Synth/Drum transport contract."""
import argparse,json,math,mimetypes,time,traceback,re
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright,expect
ap=argparse.ArgumentParser();ap.add_argument('--dist',required=True);ap.add_argument('--chromium',required=True);ap.add_argument('--output',required=True);args=ap.parse_args();out=Path(args.output);out.mkdir(parents=True,exist_ok=True);dist=Path(args.dist).resolve();mimetypes.add_type('application/wasm','.wasm')
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(dist)));Thread(target=srv.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{srv.server_port}/'
observer=r'''(() => {
 let rows=[],desc=Object.getOwnPropertyDescriptor(MessagePort.prototype,'onmessage'),map=new WeakMap(),post=MessagePort.prototype.postMessage;
 window.__playAudit=rows;
 Object.defineProperty(MessagePort.prototype,'onmessage',{configurable:desc.configurable,enumerable:desc.enumerable,get(){const h=map.get(this),v=desc.get.call(this);return h&&h.wrapped===v?h.original:v;},set(h){if(typeof h!=='function'){map.delete(this);return desc.set.call(this,h);}
 const wrapped=function(e){let m=e.data;if(m?.type==='snapshot-applied'||m?.type==='snapshot-rejected')rows.push({kind:'receipt',t:performance.now(),message:m});if(m?.type==='visual-telemetry'||m?.type==='telemetry'){let t=m.telemetry,signature=JSON.stringify([t?.transportRunning,t?.synthSequencerHitCounts,t?.drumSequencerHitCounts,t?.synthSequencerCurrentSteps,t?.drumSequencerCurrentSteps]);if(signature!==window.__playSig){window.__playSig=signature;rows.push({kind:'telemetry',t:performance.now(),messageType:m.type,frame:t.absoluteSampleTime,running:t.transportRunning,synthHits:t.synthSequencerHitCounts,drumHits:t.drumSequencerHitCounts,synthSteps:t.synthSequencerCurrentSteps,drumSteps:t.drumSequencerCurrentSteps})}if(Number.isFinite(t?.masterOutputRms)||Number.isFinite(t?.masterLimiterGainReductionDb)||Array.isArray(t?.workletGraphTapPeaks))rows.push({kind:'outputMetrics',t:performance.now(),frame:t.absoluteSampleTime,rms:t.masterOutputRms,limiter:t.masterLimiterGainReductionDb,graphPeaks:t.workletGraphTapPeaks});if(t?.interactionEvents?.length)rows.push({kind:'voices',t:performance.now(),events:t.interactionEvents.filter(x=>x.type===6||x.type===7||x.type===8),overflow:t.interactionEventOverflowCount});}return h.call(this,e);};map.set(this,{original:h,wrapped});return desc.set.call(this,wrapped);}});
 MessagePort.prototype.postMessage=function(m,...args){if(m?.type==='snapshot'&&m.snapshot?.byteLength===170052){const v=new DataView(m.snapshot),u=(o)=>v.getUint32(o,true),f=(o)=>v.getFloat32(o,true),source=j=>{let o=14548+j*5252;return {id:u(o+4),enabled:u(o),level:f(o+32)}},lanes=(base)=>Array.from({length:6},(_,j)=>{let o=base+4+j*100;return {lane:j+1,enabled:u(o),muted:u(o+4),source:u(o+8),steps:u(o+12),hits:u(o+16),mode:u(o+96)}});rows.push({kind:'snapshot',t:performance.now(),requestId:m.snapshotRequestId,metadata:m.metadata,running:u(8),sources:Array.from({length:8},(_,j)=>source(j)),synth:lanes(56564),drums:lanes(111352)});}if(m?.type==='interaction-demand')rows.push({kind:'demand',t:performance.now(),demandMask:m.demandMask,sourceMask:m.sourceMask});if(m?.type==='event'||m?.type==='events')for(const e of (m.type==='event'?[m.event]:m.events??[])){if(e?.eventKind===3||e?.eventKind===4||e?.eventKind===14)rows.push({kind:'event',t:performance.now(),event:e});}return post.call(this,m,...args);};
})()'''
proof={'stages':{},'issues':[],'errors':[],'external':[]}
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=args.chromium,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--mute-audio']);ctx=b.new_context(viewport={'width':1440,'height':1000});p=ctx.new_page();p.set_default_timeout(30000);p.add_init_script(observer);p.route('**/*',lambda rt:rt.continue_() if rt.request.url.startswith((url,'blob:','data:')) else (proof['external'].append(rt.request.url),rt.abort()));p.on('pageerror',lambda e:proof['errors'].append(str(e)))
 def rows():return p.evaluate('window.__playAudit')
 def mark():return p.evaluate('window.__playAudit.length')
 def since(n):return p.evaluate('(n)=>window.__playAudit.slice(n)',n)
 def log(name,x):proof['stages'][name]=x;print(name,json.dumps(x,ensure_ascii=False),flush=True);(out/'proof.json').write_text(json.dumps(proof,indent=2))
 def check(name,fn):
  try:fn()
  except Exception as e:proof['issues'].append({'stage':name,'error':str(e),'trace':traceback.format_exc()});print('FAIL',name,str(e),flush=True);(out/f'{name}-FAIL-raw.json').write_text(json.dumps(rows(),indent=2))
 def nav(name):q=p.locator('.app-tab-bar').get_by_role('button',name=name,exact=True);q.click();p.wait_for_timeout(200)
 def wait_until(fn,timeout=45):
  end=time.monotonic()+timeout
  while time.monotonic()<end:
   x=fn()
   if x:return x
   p.wait_for_timeout(450)
  return None
 def events(rr):return [e for x in rr if x['kind']=='voices' for e in x['events']]
 def native_hits(rr,key):return [x[key] for x in rr if x['kind']=='telemetry' and x.get(key)]
 def receipt_snapshots(rr):
  receipts={x['message'].get('requestId'):x for x in rr if x['kind']=='receipt' and x['message']['type']=='snapshot-applied'}
  return [dict(x,receipt=receipts.get(x.get('requestId'),{}).get('message'),receiptTime=receipts.get(x.get('requestId'),{}).get('t')) for x in rr if x['kind']=='snapshot']
 def global_stop():
  bt=p.locator('.app-controls button[title="Stop"]');snow=p.locator('.cp-snow-transport[aria-label="Stop"]');n=mark()
  if bt.is_visible():bt.click();bt.wait_for(state='detached',timeout=30000)
  elif snow.is_visible():snow.click();snow.wait_for(state='detached',timeout=30000)
  p.wait_for_timeout(600);rr=since(n);return {'events':[x for x in rr if x['kind']=='event'],'telemetry':[x for x in rr if x['kind']=='telemetry'][-5:],'allocations':events(rr)}
 try:
  p.goto(url+'?localPresets=1',wait_until='domcontentloaded');p.get_by_role('button',name='Presets',exact=True).wait_for(timeout=90000);p.get_by_role('button',name='Presets',exact=True).click();d=p.get_by_role('dialog',name='Snowflake preset loader');d.get_by_title('Load String Waves',exact=True).click();d.wait_for(state='hidden',timeout=90000)
  def normal_play():
   n=mark();p.locator('.cp-snow-transport[aria-label="Play"]').click();p.locator('.cp-snow-transport[aria-label="Stop"]').wait_for(timeout=90000);p.wait_for_timeout(400);p.get_by_role('button',name='Advanced Mode').click();nav('Synth');s=p.locator('.synth-root');local=s.locator('button[data-sequencer-transport=synth]').get_attribute('aria-label');s.get_by_role('button',name='Overview',exact=True).click();p.locator('.sov-row[data-row="0"]').wait_for();
   def found():
    rr=since(n);vs=events(rr);visible=s.locator('.sov-recent').evaluate_all('(es)=>es.filter(e=>e.querySelector("span")).map(e=>e.getAttribute("aria-label"))');return rr if {1,2}.issubset({e['flags'] for e in vs if e.get('origin') in (1,3) and e.get('tap')==2 and e.get('type') in (6,8)}) and {'Seq 1 recent notes','Seq 2 recent notes'}.issubset(visible) else None
   rr=wait_until(found,45) or since(n);vs=[e for e in events(rr) if e.get('origin') in (1,3) and e.get('tap')==2 and e.get('type') in (6,8)];recent=s.locator('.sov-recent').evaluate_all('(es)=>es.map(e=>({label:e.getAttribute("aria-label"),notes:[...e.querySelectorAll("span")].map(n=>n.textContent)}))');snap=receipt_snapshots(rr);log('normalPlay',{'localSynthLabel':local,'startEvents':[x for x in rr if x['kind']=='event'],'snapshots':snap,'synthHits':native_hits(rr,'synthHits'),'drumHits':native_hits(rr,'drumHits'),'allocatedVoices':vs,'outputMetrics':[x for x in rr if x['kind']=='outputMetrics'],'visibleRecentNotes':recent,'rowText':s.locator('.sov-row').all_inner_texts()});p.screenshot(path=str(out/'normal-play-overview.png'));assert any(x['kind']=='event' and x['event']['eventKind']==3 for x in rr);assert any(x['kind']=='telemetry' and x.get('running') for x in rr);assert {1,2}.issubset({e['flags'] for e in vs}),vs;assert all(any(r['label']==f'Seq {i} recent notes' and r['notes'] for r in recent) for i in (1,2));initial=next(x for x in snap if x.get('receipt'));start=next(x for x in rr if x['kind']=='event' and x['event']['eventKind']==3);assert initial['metadata']['encodedSnapshotHash']==initial['receipt']['encodedSnapshotHash'];assert initial['t']<initial['receiptTime']<start['t'];assert [(z['enabled'],z['muted'],z['source'],z['mode']) for z in initial['synth'][:2]]==[(1,0,3,3),(1,0,1,3)];assert all(z['enabled']==0 for z in initial['synth'][2:]+initial['drums']);assert not [e for e in vs if e['flags'] not in (1,2) or e['child'] != {1:3,2:1}[e['flags']]],vs;assert not any(any(h) for h in native_hits(rr,'drumHits'));names=['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'];note=lambda n:names[n%12]+str(n//12-1);
   for i in (1,2):
    actual=[note(round(e['value'])) for e in vs if e['flags']==i];rendered=next(x['notes'] for x in recent if x['label']==f'Seq {i} recent notes');assert any(actual[j:j+len(rendered)]==rendered for j in range(len(actual)-len(rendered)+1)),(actual,rendered)
  check('normalPlay',normal_play)
  stop=global_stop();log('globalStop',stop);assert any(x['event']['eventKind']==4 for x in stop['events']),stop
  def synth_local():
   nav('Synth');s=p.locator('.synth-root');s.get_by_role('button',name='Part',exact=True).click();s.get_by_role('button',name='Seq 3',exact=True).click();local=s.locator('button[data-sequencer-transport=synth]');old=local.get_attribute('aria-label');n=mark();local.click();p.locator('.app-controls button[title="Stop"]').wait_for(timeout=90000);expect(local).to_have_attribute('aria-label','Stop sequencer');s.get_by_role('button',name='Overview',exact=True).click();p.wait_for_timeout(500)
   lane=s.locator('.sov-row[data-row="2"]').get_by_role('button',name=re.compile(' on$'));initialRow=lane.get_attribute('aria-pressed');
   if initialRow!='true':lane.click();expect(lane).to_have_attribute('aria-pressed','true')
   def found():
    rr=since(n);return rr if any(len(h)>2 and h[2]>0 for h in native_hits(rr,'synthHits')) and any(e['type']==6 and e['origin']==1 and e['flags']==3 and e['child']==3 for e in events(rr)) else None
   rr=wait_until(found,30) or since(n);log('synthLocalStart',{'beforeLocal':old,'rowInitiallyOn':initialRow,'snapshots':receipt_snapshots(rr),'synthHits':native_hits(rr,'synthHits'),'drumHits':native_hits(rr,'drumHits'),'voices':events(rr),'rowText':s.locator('.sov-row[data-row="2"]').inner_text()});p.screenshot(path=str(out/'synth-local-playing.png'));assert any(len(h)>2 and h[2]>0 for h in native_hits(rr,'synthHits'));assert any(e['type']==6 and e['origin']==1 and e['flags']==3 and e['child']==3 for e in events(rr))
   n=mark();local.click();expect(local).to_have_attribute('aria-label','Start sequencer');p.wait_for_timeout(800);rr=since(n);log('synthLocalStop',{'globalStillRunning':p.locator('.app-controls button[title="Stop"]').is_visible(),'snapshots':receipt_snapshots(rr),'synthHits':native_hits(rr,'synthHits')});assert p.locator('.app-controls button[title="Stop"]').is_visible()
  check('synthLocal',synth_local);log('synthGlobalStop',global_stop())
  def drums_local():
   nav('Drums');d=p.locator('.drum-root');local=d.locator('button[data-sequencer-transport=drums]');n=mark();local.click();p.locator('.app-controls button[title="Stop"]').wait_for(timeout=90000);expect(local).to_have_class(re.compile(r'\bplaying\b'))
   def found():
    rr=since(n);return rr if any(any(h) for h in native_hits(rr,'drumHits')) else None
   rr=wait_until(found,30) or since(n);log('drumsLocalStart',{'snapshots':receipt_snapshots(rr),'synthHits':native_hits(rr,'synthHits'),'drumHits':native_hits(rr,'drumHits'),'voices':events(rr),'rows':d.locator('.paper-row').all_inner_texts()});assert any(any(h) for h in native_hits(rr,'drumHits'));p.screenshot(path=str(out/'drums-local-playing.png'))
   n=mark();nav('Synth');s=p.locator('.synth-root');s.get_by_role('button',name='Overview',exact=True).click();p.wait_for_timeout(1500);nav('Drums');expect(local).to_have_class(re.compile(r'\bplaying\b'));rr=since(n);log('pageSwitchRunning',{'drumHits':native_hits(rr,'drumHits'),'synthHits':native_hits(rr,'synthHits'),'globalRunning':p.locator('.app-controls button[title="Stop"]').is_visible()});assert p.locator('.app-controls button[title="Stop"]').is_visible();n=mark();local.click();expect(local).not_to_have_class(re.compile(r'\bplaying\b'));log('drumsLocalStop',{'globalStillRunning':p.locator('.app-controls button[title="Stop"]').is_visible(),'snapshots':receipt_snapshots(since(n))})
  check('drumsLocal',drums_local);log('finalGlobalStop',global_stop())
 except Exception as e:proof['issues'].append({'stage':'setupOrStop','error':str(e),'trace':traceback.format_exc()});print('FAIL setupOrStop',str(e),flush=True)
 finally:proof['raw']=rows();(out/'proof.json').write_text(json.dumps(proof,indent=2));ctx.close();b.close()
srv.shutdown();raise SystemExit(1 if proof['issues'] or proof['errors'] or proof['external'] else 0)
