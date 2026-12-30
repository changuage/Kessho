#!/usr/bin/env python3
"""Real normal Legacy Play/Stop and independent Synth/Drum transport contract."""
import argparse,json,math,mimetypes,time,traceback,re
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright,expect
ap=argparse.ArgumentParser();ap.add_argument('--dist',required=True);ap.add_argument('--chromium',required=True);ap.add_argument('--output',required=True);ap.add_argument("--width",type=int,default=1440);args=ap.parse_args();out=Path(args.output);out.mkdir(parents=True,exist_ok=True);dist=Path(args.dist).resolve();mimetypes.add_type('application/wasm','.wasm')
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(dist)));Thread(target=srv.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{srv.server_port}/'
observer=r'''(() => {
 let rows=[],desc=Object.getOwnPropertyDescriptor(MessagePort.prototype,'onmessage'),map=new WeakMap(),post=MessagePort.prototype.postMessage;
 window.__playAudit=rows;
 Object.defineProperty(MessagePort.prototype,'onmessage',{configurable:desc.configurable,enumerable:desc.enumerable,get(){const h=map.get(this),v=desc.get.call(this);return h&&h.wrapped===v?h.original:v;},set(h){if(typeof h!=='function'){map.delete(this);return desc.set.call(this,h);}
 const wrapped=function(e){let m=e.data;if(m?.type==='snapshot-applied'||m?.type==='snapshot-rejected')rows.push({kind:'receipt',t:performance.now(),message:m});if(m?.type==='visual-telemetry'||m?.type==='telemetry'){let t=m.telemetry,signature=JSON.stringify([t?.transportRunning,t?.synthSequencerHitCounts,t?.drumSequencerHitCounts,t?.synthSequencerCurrentSteps,t?.drumSequencerCurrentSteps]);if(signature!==window.__playSig){window.__playSig=signature;rows.push({kind:'telemetry',t:performance.now(),messageType:m.type,frame:t.absoluteSampleTime,running:t.transportRunning,synthHits:t.synthSequencerHitCounts,drumHits:t.drumSequencerHitCounts,synthSteps:t.synthSequencerCurrentSteps,drumSteps:t.drumSequencerCurrentSteps})}if(Number.isFinite(t?.masterOutputRms)||Number.isFinite(t?.masterLimiterGainReductionDb)||Array.isArray(t?.workletGraphTapPeaks))rows.push({kind:'outputMetrics',t:performance.now(),frame:t.absoluteSampleTime,rms:t.masterOutputRms,limiter:t.masterLimiterGainReductionDb,graphPeaks:t.workletGraphTapPeaks});if(t?.interactionEvents?.length)rows.push({kind:'voices',t:performance.now(),events:t.interactionEvents.filter(x=>x.type===6||x.type===7||x.type===8),overflow:t.interactionEventOverflowCount});}return h.call(this,e);};map.set(this,{original:h,wrapped});return desc.set.call(this,wrapped);}});
 MessagePort.prototype.postMessage=function(m,...args){if(m?.type==='snapshot'&&m.snapshot?.byteLength===170052){const v=new DataView(m.snapshot),u=(o)=>v.getUint32(o,true),f=(o)=>v.getFloat32(o,true),source=j=>{let o=14548+j*5252;return {id:u(o+4),enabled:u(o),level:f(o+32)}},lanes=(base)=>Array.from({length:6},(_,j)=>{let o=base+4+j*100;return {lane:j+1,enabled:u(o),muted:u(o+4),source:u(o+8),steps:u(o+12),hits:u(o+16),mode:u(o+96)}});rows.push({kind:'snapshot',t:performance.now(),requestId:m.snapshotRequestId,metadata:m.metadata,running:u(8),bpm:f(12),phraseSeconds:f(28),sources:Array.from({length:8},(_,j)=>source(j)),synth:lanes(56564),drums:lanes(111352)});}if(m?.type==='interaction-demand')rows.push({kind:'demand',t:performance.now(),demandMask:m.demandMask,sourceMask:m.sourceMask});if(m?.type==='event'||m?.type==='events')for(const e of (m.type==='event'?[m.event]:m.events??[])){if(e?.eventKind===3||e?.eventKind===4||e?.eventKind===14)rows.push({kind:'event',t:performance.now(),event:e});}return post.call(this,m,...args);};
})()'''
proof={'stages':{},'issues':[],'errors':[],'external':[]}
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=args.chromium,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--mute-audio']);ctx=b.new_context(viewport={'width':args.width,'height':1000 if args.width>=1000 else 844});p=ctx.new_page();p.set_default_timeout(30000);p.add_init_script(observer);p.route('**/*',lambda rt:rt.continue_() if rt.request.url.startswith((url,'blob:','data:')) else (proof['external'].append(rt.request.url),rt.abort()));p.on('pageerror',lambda e:proof['errors'].append(str(e)))
 def rows():return p.evaluate('window.__playAudit')
 def mark():return p.evaluate('window.__playAudit.length')
 def since(n):return p.evaluate('(n)=>window.__playAudit.slice(n)',n)
 def log(name,x):proof['stages'][name]=x;print(name, 'recorded', flush=True);(out/'proof.json').write_text(json.dumps(proof,indent=2))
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
 def snapshot_summary(rr):
  snaps=receipt_snapshots(rr);accepted=[x for x in snaps if x.get('receipt')];start=next((x for x in rr if x.get('kind')=='event' and x['event']['eventKind']==3),None)
  initial=next((x for x in accepted if x.get('metadata',{}).get('reason')=='runtime-start'),None)
  assert initial and start,('no native startup receipt/START',[(x.get('requestId'),x.get('metadata')) for x in snaps]);assert initial['metadata']['encodedSnapshotHash']==initial['receipt']['encodedSnapshotHash'];assert initial['t']<initial['receiptTime']<start['t'];return initial
 def summary(rr):
  sh=native_hits(rr,'synthHits');dh=native_hits(rr,'drumHits');vs=events(rr);return {'snapshots':receipt_snapshots(rr),'events':[x for x in rr if x.get('kind')=='event'], 'synthMax':[max(h[i] for h in sh if len(h)>i) for i in range(len(sh[0]))] if sh else [], 'drumMax':[max(h[i] for h in dh if len(h)>i) for i in range(len(dh[0]))] if dh else [], 'voices':vs,'running':any(x.get('running') for x in rr if x['kind']=='telemetry'),'outputRmsMax':max([x.get('rms',0) or 0 for x in rr if x['kind']=='outputMetrics'] or [0])}
 def synth_overview():
  nav('Synth');s=p.locator('.synth-root');s.get_by_role('button',name='Overview',exact=True).click();s.locator('.sov-row[data-row="0"]').wait_for();return s
 def drum_page():
  nav('Drums');d=p.locator('.drum-root');d.locator('button[data-sequencer-transport=drums]').wait_for();return d
 def expect_actual(n,steps=True,drums=True):
  def observed():
   rr=since(n);s=summary(rr);return rr if (not steps or len(s['synthMax'])>2 and s['synthMax'][2]>0 and any(e['type']==6 and e['origin']==1 and e['flags']==3 for e in s['voices'])) and (not drums or any(s['drumMax'])) and s['running'] else None
  rr=wait_until(observed,40) or since(n);s=summary(rr);assert s['running'];assert not steps or len(s['synthMax'])>2 and s['synthMax'][2]>0 and any(e['type']==6 and e['origin']==1 and e['flags']==3 for e in s['voices']),('no real Steps allocation',s['synthMax']);assert not drums or any(s['drumMax']),('no real Drum hits',s['drumMax']);return rr
 def assert_snapshot(initial,steps,drums):
  # Native armed Pattern lanes remain enabled for timing even when authored muted; only enabled AND unmuted contributes audible output.
  active=lambda row: bool(row['enabled'] and not row['muted'])
  assert active(initial['synth'][2])==steps,initial['synth'];assert all(not active(z) for z in initial['synth'][3:]),initial['synth'];assert any(active(z) for z in initial['drums'])==drums,initial['drums'];assert [active(z) for z in initial['synth'][:2]]==[True,True] and [z['mode'] for z in initial['synth'][:2]]==[3,3]
 def start_global():
  n=mark();p.locator('.app-controls button[title="Start"]').click();p.locator('.app-controls button[title="Stop"]').wait_for(timeout=90000);return n
 def stop_global(label):
  record=global_stop();assert any(x['event']['eventKind']==4 for x in record['events']),record;log(label,record)
 try:
  # User actually opens an untouched Preview and presses ordinary Play, rather than a helper preload.
  p.goto(url+'?localPresets=1',wait_until='domcontentloaded');p.get_by_title('Presets',exact=True).wait_for(timeout=90000)
  # The unified Studio intentionally starts with new renderers. Explicit stock
  # String Waves is the unchanged historical user arrangement under test.
  p.get_by_title('Presets',exact=True).click();picker=p.get_by_role('dialog',name='State presets',exact=True);picker.get_by_role('button',name='Load String Waves',exact=True).click();picker.wait_for(state='hidden',timeout=90000)
  n=mark();p.locator('.cp-snow-transport[aria-label="Play"]').click();p.locator('.cp-snow-transport[aria-label="Stop"]').wait_for(timeout=90000);p.get_by_role('button',name='Advanced Mode').click();s=synth_overview();local=s.locator('button[data-sequencer-transport=synth]');
  rr=wait_until(lambda: since(n) if any(x.get('kind')=='receipt' for x in since(n)) else None,15) or since(n);initial=snapshot_summary(rr);assert_snapshot(initial,False,False);assert local.get_attribute('aria-label')=='Start sequencer';assert 'Pattern clock off' in s.locator('.cp-sequencer-transport-status').inner_text();assert 'Random lanes enabled' in s.locator('.cp-sequencer-transport-status').inner_text();log('fresh_default',{**summary(rr),'initial':initial});
  # Existing local transport UI explicitly arms a Steps lane and actual Drum group.
  s.get_by_role('button',name='Part',exact=True).click();s.get_by_role('button',name='Seq 3',exact=True).click();n=mark();local.click();expect(local).to_have_attribute('aria-label','Stop sequencer');s.get_by_role('button',name='Overview',exact=True).click();lane=s.locator('.sov-row[data-row="2"]').get_by_role('button',name=re.compile(' on$'));
  if lane.get_attribute('aria-pressed')!='true':lane.click()
  d=drum_page();dr=d.locator('button[data-sequencer-transport=drums]');
  if dr.get_attribute('aria-label')=='Play drums':dr.click()
  expect(dr).to_have_attribute('aria-label','Stop drums');s=synth_overview();rr=expect_actual(n);log('both_armed_live',summary(rr));
  # Global Stop must not rewrite either authored master. Then resume via normal global Start.
  stop_global('global_stop_1');s=synth_overview();local=s.locator('button[data-sequencer-transport=synth]');expect(local).to_have_attribute('aria-label','Start sequencer');assert 'Pattern clock armed' in s.locator('.cp-sequencer-transport-status').inner_text();d=drum_page();expect(d.locator('button[data-sequencer-transport=drums]')).to_have_attribute('aria-label','Play drums');
  # Save a fresh full arrangement while both masters are armed but globally stopped.
  p.locator('.app-controls .studio-project').get_by_role('button',name='Save Composition',exact=True).click();dlg=p.get_by_role('dialog',name='Save Composition',exact=True);dlg.get_by_role('textbox',name='Preset name').fill('Transport resume QA');dlg.get_by_role('button',name='Save copy',exact=True).click();dlg.wait_for(state='hidden',timeout=30000);p.get_by_title('Presets',exact=True).click();dlg=p.get_by_role('dialog',name='State presets',exact=True);dlg.get_by_role('searchbox',name='Search presets').fill('Transport resume QA');dlg.get_by_role('button',name='Load Transport resume QA',exact=True).wait_for();dlg.get_by_role('button',name='Close presets',exact=True).click();dlg.wait_for(state='hidden');log('armed_preset_saved',{'name':'Transport resume QA','via':'Unified Save Composition / local preset picker'})
  assert len([x for x in rows() if x['kind']=='event' and x['event']['eventKind']==3])==1,'navigation/save after Stop auto-started';n=start_global();s=synth_overview();rr=expect_actual(n);initial=snapshot_summary(rr);assert_snapshot(initial,True,True);log('global_resume_both',{**summary(rr),'initial':initial});p.screenshot(path=str(out/'both-running.png'))
  # The second global Stop is followed by a passive source edit, which must not restart audio.
  stop_global('global_stop_2');s=synth_overview();s.get_by_role('button',name='Part',exact=True).click();s.get_by_role('button',name='Seq 3',exact=True).click();source=s.get_by_label('Seq 3 source',exact=True);orig=source.input_value();alt='pad1' if orig!='pad1' else 'lead1';n=mark();source.select_option(alt);expect(source).to_have_value(alt);source.select_option(orig);expect(source).to_have_value(orig);p.wait_for_timeout(800);assert p.locator('.app-controls button[title="Start"]').is_visible();assert not any(x['kind']=='event' and x['event']['eventKind']==3 for x in since(n));log('stopped_edit_no_restart',{'before':orig,'temporarySource':alt,'after':source.input_value(),'startCount':0});
  # A local Play on the *already armed* group must resume the global clock, not turn that group off.
  n=mark();s.locator('button[data-sequencer-transport=synth]').click();p.locator('.app-controls button[title="Stop"]').wait_for(timeout=90000);s=synth_overview();rr=expect_actual(n);initial=snapshot_summary(rr);assert_snapshot(initial,True,True);log('local_resume_both',{**summary(rr),'initial':initial});
  # Local Stop disarms only Synth (Random stays independent); global remains alive. Then global restart should honor it.
  s.locator('button[data-sequencer-transport=synth]').click();expect(s.locator('button[data-sequencer-transport=synth]')).to_have_attribute('aria-label','Start sequencer');assert p.locator('.app-controls button[title="Stop"]').is_visible();d=drum_page();expect(d.locator('button[data-sequencer-transport=drums]')).to_have_attribute('aria-label','Stop drums');stop_global('global_stop_3');
  n=start_global();s=synth_overview();rr=expect_actual(n,steps=False,drums=True);initial=snapshot_summary(rr);assert_snapshot(initial,False,True);p.wait_for_timeout(2500);rr=since(n);assert not any(summary(rr)['synthMax']),summary(rr)['synthMax'];log('global_resume_only_drums',{**summary(rr),'initial':initial});
  d=drum_page();dr=d.locator('button[data-sequencer-transport=drums]');dr.click();expect(dr).to_have_attribute('aria-label','Play drums');assert p.locator('.app-controls button[title="Stop"]').is_visible();stop_global('global_stop_4');n=start_global();s=synth_overview();p.wait_for_timeout(1000);rr=since(n);initial=snapshot_summary(rr);assert_snapshot(initial,False,False);assert not any(summary(rr)['synthMax']) and not any(summary(rr)['drumMax']);log('explicit_off_preserved',{**summary(rr),'initial':initial});stop_global('final_global_stop');
  # Header tempo remains the sole shared project authority on Synth and Drums.
  s=synth_overview();tempo=p.get_by_role('spinbutton',name='Shared tempo');initialTempo=int(tempo.input_value());assert tempo.get_attribute('readonly') is not None;assert 'follows phrase length' in (tempo.get_attribute('title') or '');nav('Global');g=p.locator('.global-root');clock=g.locator('select').filter(has=p.locator('option[value="bpm"]'));
  if not clock.is_visible():g.get_by_text('Transport & Sync',exact=True).click()
  clock.select_option('bpm');expect(clock).to_have_value('bpm');s=synth_overview();tempo=p.get_by_role('spinbutton',name='Shared tempo');assert tempo.get_attribute('readonly') is None;target=initialTempo+1 if initialTempo<300 else initialTempo-1;tempo.fill(str(target));tempo.press('Tab');expect(tempo).to_have_value(str(target));d=drum_page();expect(p.get_by_role('spinbutton',name='Shared tempo')).to_have_value(str(target));n=start_global();rr=wait_until(lambda:since(n) if any(x.get('kind')=='receipt' for x in since(n)) else None,15) or since(n);initial=snapshot_summary(rr);assert abs(initial['bpm']-target)<.01,initial;log('shared_tempo',{'old':initialTempo,'new':target,'nativeBpm':initial['bpm'],'authority':'bpm'});stop_global('tempo_test_stop');
  # Both themes must fit the transport status strip at the checked width.
  s=synth_overview();dims=p.evaluate('({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth})');assert dims['scroll']<=dims['client']+1,dims;p.get_by_role('button',name=re.compile('Switch to .* theme')).click();p.wait_for_timeout(150);dims2=p.evaluate('({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth})');assert dims2['scroll']<=dims2['client']+1,dims2;log('responsive_themes',{'before':dims,'after':dims2});p.screenshot(path=str(out/'after-stop-theme.png'));
  # Reload the page and recall the actual saved arrangement, never inject a private state fixture.
  proof['rawBeforeReload']=rows();p.reload(wait_until='domcontentloaded');p.get_by_title('Presets',exact=True).click();dialog=p.get_by_role('dialog',name='State presets',exact=True);dialog.get_by_role('searchbox',name='Search presets').fill('Transport resume QA');dialog.get_by_role('button',name='Load Transport resume QA',exact=True).click();dialog.wait_for(state='hidden',timeout=90000);p.get_by_role('button',name='Advanced Mode').click();n=start_global();s=synth_overview();rr=expect_actual(n);initial=snapshot_summary(rr);assert_snapshot(initial,True,True);log('saved_arrangement_reopen',{**summary(rr),'initial':initial});stop_global('reopened_global_stop')
 except Exception as e:proof['issues'].append({'stage':'setupOrStop','error':str(e),'trace':traceback.format_exc()});print('FAIL setupOrStop',str(e),flush=True)
 finally:proof['raw']=rows();(out/'proof.json').write_text(json.dumps(proof,indent=2));ctx.close();b.close()
srv.shutdown();raise SystemExit(1 if proof['issues'] or proof['errors'] or proof['external'] else 0)
