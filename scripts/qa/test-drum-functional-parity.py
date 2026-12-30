#!/usr/bin/env python3
"""Latest f26c72b2 Drum Pitch independent lane and preset contract, actual UI/native proof."""
import argparse,json,math,mimetypes,time,traceback,re
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright,expect
ap=argparse.ArgumentParser();ap.add_argument('--dist',required=True);ap.add_argument('--chromium',required=True);ap.add_argument('--output',required=True);ap.add_argument('--width',type=int,default=1440);args=ap.parse_args();out=Path(args.output);out.mkdir(parents=True,exist_ok=True);dist=Path(args.dist).resolve();mimetypes.add_type('application/wasm','.wasm')
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(dist)));Thread(target=srv.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{srv.server_port}/'
observer=r'''(() => {
 let rows=[],desc=Object.getOwnPropertyDescriptor(MessagePort.prototype,'onmessage'),map=new WeakMap(),post=MessagePort.prototype.postMessage;
 window.__playAudit=rows;
 Object.defineProperty(MessagePort.prototype,'onmessage',{configurable:desc.configurable,enumerable:desc.enumerable,get(){const h=map.get(this),v=desc.get.call(this);return h&&h.wrapped===v?h.original:v;},set(h){if(typeof h!=='function'){map.delete(this);return desc.set.call(this,h);}
 const wrapped=function(e){let m=e.data;if(m?.type==='snapshot-applied'||m?.type==='snapshot-rejected')rows.push({kind:'receipt',t:performance.now(),message:m});if(m?.type==='visual-telemetry'||m?.type==='telemetry'){let t=m.telemetry,ui=t?.sequencerUiState;window.__fluxSigs??={};for(const idx of [0,4]){let dl=ui?.drumLanes?.[idx];if(dl){let sig=JSON.stringify([ui.revision,dl]);if(sig!==window.__fluxSigs[idx]){window.__fluxSigs[idx]=sig;rows.push({kind:'nativeDrumLane',laneIndex:idx,t:performance.now(),frame:t.absoluteSampleTime,revision:ui.revision,lane:dl});}}}let signature=JSON.stringify([t?.transportRunning,t?.synthSequencerHitCounts,t?.drumSequencerHitCounts,t?.synthSequencerCurrentSteps,t?.drumSequencerCurrentSteps]);if(signature!==window.__playSig){window.__playSig=signature;rows.push({kind:'telemetry',t:performance.now(),messageType:m.type,frame:t.absoluteSampleTime,running:t.transportRunning,synthHits:t.synthSequencerHitCounts,drumHits:t.drumSequencerHitCounts,synthSteps:t.synthSequencerCurrentSteps,drumSteps:t.drumSequencerCurrentSteps})}if(Number.isFinite(t?.masterOutputRms)||Number.isFinite(t?.masterLimiterGainReductionDb)||Array.isArray(t?.workletGraphTapPeaks))rows.push({kind:'outputMetrics',t:performance.now(),frame:t.absoluteSampleTime,rms:t.masterOutputRms,limiter:t.masterLimiterGainReductionDb,graphPeaks:t.workletGraphTapPeaks});if(t?.interactionEvents?.length)rows.push({kind:'voices',t:performance.now(),events:t.interactionEvents.filter(x=>x.type===6||x.type===7||x.type===8),overflow:t.interactionEventOverflowCount});}return h.call(this,e);};map.set(this,{original:h,wrapped});return desc.set.call(this,wrapped);}});
 MessagePort.prototype.postMessage=function(m,...args){if(m?.type==='snapshot'&&m.snapshot?.byteLength===170052){const v=new DataView(m.snapshot),u=(o)=>v.getUint32(o,true),f=(o)=>v.getFloat32(o,true),source=j=>{let o=14548+j*5252;return {id:u(o+4),enabled:u(o),level:f(o+32)}},lanes=(base)=>Array.from({length:6},(_,j)=>{let o=base+4+j*100;return {lane:j+1,enabled:u(o),muted:u(o+4),source:u(o+8),steps:u(o+12),hits:u(o+16),mode:u(o+96)}});rows.push({kind:'snapshot',t:performance.now(),requestId:m.snapshotRequestId,metadata:m.metadata,running:u(8),sources:Array.from({length:8},(_,j)=>source(j)),synth:lanes(56564),drums:lanes(111352)});}if(m?.type==='interaction-demand')rows.push({kind:'demand',t:performance.now(),demandMask:m.demandMask,sourceMask:m.sourceMask});if(m?.type==='event'||m?.type==='events')for(const e of (m.type==='event'?[m.event]:m.events??[])){if(e?.eventKind===3||e?.eventKind===4||e?.eventKind===14||[28,29,82,83].includes(e?.eventKind)||([7,8,28,29,82,83].includes(e?.eventKind)&&e?.targetId===2&&e?.index===0))rows.push({kind:'event',t:performance.now(),event:e});}return post.call(this,m,...args);};
})()'''
proof={'stages':{},'issues':[],'errors':[],'external':[]}
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=args.chromium,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--mute-audio']);ctx=b.new_context(viewport={'width':args.width,'height':844 if args.width<500 else 1000},has_touch=args.width<500,is_mobile=args.width<500,device_scale_factor=1);p=ctx.new_page();p.set_default_timeout(30000);p.add_init_script(observer);p.route('**/*',lambda rt:rt.continue_() if rt.request.url.startswith((url,'blob:','data:')) else (proof['external'].append(rt.request.url),rt.abort()));p.on('pageerror',lambda e:proof['errors'].append(str(e)))
 def rows():return p.evaluate('window.__playAudit')
 def mark():return p.evaluate('window.__playAudit.length')
 def since(n):return p.evaluate('(n)=>window.__playAudit.slice(n)',n)
 def log(name,x):proof['stages'][name]=x;print(name,json.dumps({k:v for k,v in x.items() if k not in ('raw','rms')},ensure_ascii=False)[:5000],flush=True);(out/'proof.json').write_text(json.dumps(proof,indent=2))
 def check(name,fn):
  try:fn()
  except Exception as e:proof['issues'].append({'stage':name,'error':str(e),'trace':traceback.format_exc()});print('FAIL',name,str(e),flush=True);(out/f'{name}-FAIL-raw.json').write_text(json.dumps(rows(),indent=2))
 def nav(name):q=p.locator('.app-tab-bar').get_by_role('button',name=name,exact=True);q.click();p.wait_for_timeout(200)
 def load_composition(name):
  btn=p.locator('.studio-picker[title="Presets"]:visible');btn.wait_for(timeout=90000);btn.click();dlg=p.get_by_role('dialog',name='State presets',exact=True);dlg.get_by_role('searchbox',name='Search presets').fill(name);dlg.get_by_role('button',name='Load '+name,exact=True).click();dlg.wait_for(state='hidden',timeout=90000)
 def save_sequence(lib,name):
  lib.get_by_title('Save Sequence',exact=True).click();dlg=p.get_by_role('dialog',name='Save Euclidean Pattern',exact=True);field=dlg.get_by_role('textbox',name='Preset name');field.fill(name);dlg.get_by_role('button',name='Save copy',exact=True).click();dlg.wait_for(state='hidden',timeout=30000)
 def load_sequence(lib,name):
  lib.locator('.studio-picker').click();dlg=p.get_by_role('dialog',name='Euclidean Pattern presets',exact=True);dlg.get_by_role('searchbox',name='Search presets').fill(name);dlg.get_by_role('button',name='Load '+name,exact=True).click();dlg.wait_for(state='hidden',timeout=30000)
 def save_composition(name):
  p.locator('.app-controls .studio-project').get_by_role('button',name='Save Composition',exact=True).click();dlg=p.get_by_role('dialog',name='Save Composition',exact=True);dlg.get_by_role('textbox',name='Preset name').fill(name);dlg.get_by_role('button',name='Save copy',exact=True).click();dlg.wait_for(state='hidden',timeout=30000)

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
  p.goto(url+'?localPresets=1',wait_until='domcontentloaded');load_composition('String Waves');p.get_by_role('button',name='Advanced Mode').click();nav('Drums')
  d=p.locator('.drum-root');d.wait_for();local=d.locator('button[data-sequencer-transport=drums]');player=d.get_by_role('group',name='Sequence 1 player',exact=True);row=player.locator('..')
  if not player.count():d.get_by_role('combobox',name='Add sequence',exact=True).select_option('kick')
  row.locator('.row-name').click();player.get_by_role('button',name='Steps',exact=True).click()
  def pattern():return row.locator('.flower-strip button').evaluate_all('(es)=>es.map(e=>e.getAttribute("aria-pressed"))')
  def stage(name,data):log(name,data);p.screenshot(path=str(out/(name+'.png')))
  def expect_fit():assert p.evaluate('document.documentElement.scrollWidth-innerWidth')<=1
  original=pattern();assert len(original)>=2
  evo=d.locator('.paper-evolution');evo.locator('summary').click();enable=evo.get_by_role('button',name='Evolve',exact=True)
  if enable.get_attribute('aria-pressed')!='true':enable.click()
  expect(enable).to_have_attribute('aria-pressed','true')
  every=evo.get_by_role('spinbutton',name='Every',exact=True);every.press('Home');every.press('ArrowRight');assert every.get_attribute('aria-valuenow')=='2'
  evo.get_by_role('button',name='Advanced',exact=False).click();evo.get_by_role('button',name='Strict',exact=True).click();evo.get_by_role('button',name='Manual',exact=True).click()
  expect(evo.get_by_role('slider',name='Write offset',exact=True)).to_be_visible()
  nav('Global');nav('Drums');d=p.locator('.drum-root');player=d.get_by_role('group',name='Sequence 1 player',exact=True);row=player.locator('..');row.locator('.row-name').click();evo=d.locator('.paper-evolution');evo.locator('summary').click();expect(evo.get_by_role('button',name='Evolve',exact=True)).to_have_attribute('aria-pressed','true');assert evo.get_by_role('spinbutton',name='Every',exact=True).get_attribute('aria-valuenow')=='2'
  stage('evolutionRestore',{'every':2,'armed':True});expect_fit()
  # Verify ordinary local sequence save, deliberate changes, and recall as user.
  evo.get_by_role('button',name='Advanced',exact=False).click()
  strict=evo.get_by_role('button',name='Strict',exact=True);manual=evo.get_by_role('button',name='Manual',exact=True)
  assert ' active' in strict.get_attribute('class') and ' active' in manual.get_attribute('class'), 'advanced evolution settings lost on page return'
  library=d.locator('.paper-library');library.locator('summary').click();save_sequence(library,'Drum parity evolution QA')
  every=evo.get_by_role('spinbutton',name='Every',exact=True);every.press('End');expect(every).to_have_attribute('aria-valuenow','32');evo.get_by_role('button',name='Biased',exact=True).click();evo.get_by_role('button',name='Auto',exact=True).click()
  save_sequence(library,'Drum parity evolution changed QA')
  load_sequence(library,'Drum parity evolution QA');expect(every).to_have_attribute('aria-valuenow','2');expect(strict).to_have_class(re.compile('active'));expect(manual).to_have_class(re.compile('active'));stage('evolutionSequencePreset',{'name':'Drum parity evolution QA','every':2,'strict':True,'manual':True});library.locator('summary').click()
  # Real runtime bridge commands. Old explicit Dice captures a new home;
  # disabled sub-lanes must remain inactive, so test two deliberately enabled ones.
  every.press('End');expect(every).to_have_attribute('aria-valuenow','32')
  for lane in ('Probability','Ratchet'):
   d.get_by_role('group',name='Enable subsequence',exact=True).get_by_role('button',name=lane,exact=True).click()
  local=d.locator('button[data-sequencer-transport=drums]');local.click();p.locator('.app-controls button[title="Stop"]').wait_for(timeout=90000)
  def native_lane(rr,laneIndex=0):return next((r['lane'] for r in reversed(rr) if r['kind']=='nativeDrumLane' and r['laneIndex']==laneIndex),None)
  def masks(lane):return {k:v for k,v in lane.items() if 'OverrideSet' in k}
  def paid(lane):return {k:lane[k] for k in ('probability','ratchet','probabilityOverrideSetLow','probabilityOverrideSetHigh','ratchetOverrideSetLow','ratchetOverrideSetHigh')}
  baseline=wait_until(lambda:native_lane(rows()),15);assert baseline,'native initial lane missing';before_ui=pattern();n=mark()
  dice=evo.get_by_role('button',name=re.compile('Randomize lane'))
  if not dice.count():dice=evo.locator('.seq-evolve-dice')
  dice.click();diced=wait_until(lambda:next((r['lane'] for r in since(n) if r['kind']=='nativeDrumLane' and r['laneIndex']==0 and masks(r['lane'])!=masks(baseline)),None),15);assert diced,'native dice did not mutate lane'
  assert any(r['kind']=='event' and r['event']['eventKind']==29 and r['event'].get('targetId')==2 and r['event'].get('index')==0 for r in since(n));p.wait_for_timeout(2500);quiet_native=native_lane(rows());dice_ui=pattern()
  assert quiet_native['probabilityOverrideSetLow'] or quiet_native['probabilityOverrideSetHigh'],'active probability override lost after feedback'
  assert quiet_native['ratchetOverrideSetLow'] or quiet_native['ratchetOverrideSetHigh'],'active ratchet override lost after feedback'
  assert paid(quiet_native)!=paid(baseline),'active Dice values unchanged from baseline'
  edit_mark=mark();row.locator('.flower-strip button').first.click();expect(row.locator('.flower-strip button').first).to_have_attribute('aria-pressed','false' if dice_ui[0]=='true' else 'true');edited=pattern();assert edited!=dice_ui;p.wait_for_timeout(500)
  rmark=mark();evo.get_by_role('button',name='Reset',exact=True).click();restored=wait_until(lambda:(x if (x:=native_lane(since(rmark))) and pattern()==dice_ui else None),15);assert restored,'native reset did not restore captured dice home';assert any(r['kind']=='event' and r['event']['eventKind'] in (7,28) and r['event'].get('targetId')==2 and r['event'].get('index')==0 for r in since(rmark)),'native reset emitted no control or lane restore';p.wait_for_timeout(1200);after_ui=pattern();after_native=native_lane(rows());stage('evolutionNativeCommands',{'baselinePattern':before_ui,'dicePattern':dice_ui,'editedPattern':edited,'resetPattern':after_ui,'beforeActive':paid(baseline),'diceActive':paid(diced),'quietActive':paid(quiet_native),'resetActive':paid(after_native),'nativeBaselineToggles':baseline['triggerToggles'],'nativeDiceToggles':quiet_native['triggerToggles'],'nativeResetToggles':after_native['triggerToggles']})
  assert after_ui==dice_ui,('reset did not restore captured Dice home triggers',dice_ui,edited,after_ui)
  assert paid(after_native)==paid(quiet_native),'reset failed to restore captured active probability/ratchet values'
  global_stop()
  original=pattern()
  # Keep the authored Steps shape; Flux review must not mutate on Cancel.
  evo.get_by_role('button',name='Evolve',exact=True).click();player.get_by_role('button',name='Flux',exact=True).click();f=d.get_by_role('button',name='Print to Steps',exact=True);f.click();review=d.get_by_role('region',name='Review Flux print',exact=True);review.get_by_role('combobox',name='Destination variation').select_option('A');expect(review.get_by_role('button',name='Replace A',exact=True)).to_be_visible();review.get_by_role('button',name='Cancel',exact=True).click();expect(player.get_by_role('button',name='Flux',exact=True)).to_have_attribute('aria-pressed','true')
  f.click();review.get_by_role('combobox',name='Destination variation').select_option('B');btn=review.get_by_role('button',name=re.compile('Keep print|Replace B'));btn.click();expect(player.get_by_role('button',name='Steps',exact=True)).to_have_attribute('aria-pressed','true')
  var=d.get_by_role('combobox',name='Drum variation');expect(var).to_have_value('B');printed=pattern();assert printed
  d.get_by_role('button',name='Undo Flux print',exact=True).click();expect(player.get_by_role('button',name='Flux',exact=True)).to_have_attribute('aria-pressed','true');stage('fluxUndo',{'before':original,'printed':printed,'restoredMode':'Flux'})
  f.click();review.get_by_role('combobox',name='Destination variation').select_option('B');review.get_by_role('button',name=re.compile('Keep print|Replace B')).click();expect(var).to_have_value('B');var.select_option('A');assert pattern()==original,(pattern(),original);var.select_option('B');assert pattern()==printed,(pattern(),printed);stage('fluxRecall',{'A':original,'B':printed});expect_fit()
  # Actual old Groove generator program; use existing Pattern take session.
  player.get_by_role('button',name='Groove',exact=True).click();gp=d.get_by_role('region',name='Groove Kit 1');expect(gp).to_be_visible()
  n=mark();local=d.locator('button[data-sequencer-transport=drums]');local.click();p.locator('.app-controls button[title="Stop"]').wait_for(timeout=90000)
  rr=wait_until(lambda: since(n) if any(any(h) for h in native_hits(since(n),'drumHits')) else None,30)
  assert rr,'native drum hits absent'
  gp.get_by_role('combobox',name='Print mode').select_option('pattern');gp.get_by_role('combobox',name='Destination variation').select_option('C');gp.get_by_role('button',name='Write',exact=True).click()
  keep=d.get_by_role('button',name=re.compile('Keep take|Replace C'));keep.click();expect(player.get_by_role('button',name='Steps',exact=True)).to_have_attribute('aria-pressed','true',timeout=30000)
  undo=d.get_by_role('button',name=re.compile('Undo print'));undo.click();expect(player.get_by_role('button',name='Groove',exact=True)).to_have_attribute('aria-pressed','true');stage('grooveTakeUndo',{'nativeHits':native_hits(rr,'drumHits'),'raw':since(n)});expect_fit()
  global_stop()
  # Representative actual extra visible lane (source tests independently cover both 5/6).
  if args.width>=500:
   fifth=d.get_by_role('group',name='Sequence 5 player',exact=True);fifth.wait_for();frow=fifth.locator('..');frow.locator('.row-name').click();fifth.get_by_role('button',name='Steps',exact=True).click();f_evo=d.locator('.paper-evolution');f_evo.locator('summary').click();f_enable=f_evo.get_by_role('button',name='Evolve',exact=True)
   if f_enable.get_attribute('aria-pressed')!='true':f_enable.click()
   f_evo.get_by_role('spinbutton',name='Every',exact=True).press('End')
   add=d.get_by_role('group',name='Enable subsequence',exact=True)
   for name in ('Probability','Ratchet'):
    choice=add.get_by_role('button',name=name,exact=True)
    if choice.count():choice.click()
   d.locator('button[data-sequencer-transport=drums]').click();p.locator('.app-controls button[title="Stop"]').wait_for(timeout=90000);wait_until(lambda:native_lane(rows(),4),15)
   n=mark();f_evo.locator('.seq-evolve-dice').click();f_dice=wait_until(lambda:next((z['lane'] for z in since(n) if z['kind']=='nativeDrumLane' and z['laneIndex']==4 and z['lane']['probabilityOverrideSetLow'] and z['lane']['ratchetOverrideSetLow']),None),15);assert f_dice,'lane5 native Dice absent';p.wait_for_timeout(2500);f_quiet=native_lane(rows(),4);assert f_quiet['probabilityOverrideSetLow'] and f_quiet['ratchetOverrideSetLow'];fp=frow.locator('.flower-strip button');fpat=lambda:fp.evaluate_all('(es)=>es.map(e=>e.getAttribute("aria-pressed"))');f_home=fpat();fp.first.click();assert fpat()!=f_home
   n=mark();f_evo.get_by_role('button',name='Reset',exact=True).click();f_reset=wait_until(lambda:(x if (x:=native_lane(since(n),4)) and fpat()==f_home else None),15);assert f_reset,'lane5 captured trigger home not restored';p.wait_for_timeout(1200);assert paid(native_lane(rows(),4))==paid(f_quiet),'lane5 native values lost after Reset';stage('evolutionLane5',{'diceActive':paid(f_dice),'quietActive':paid(f_quiet),'resetActive':paid(native_lane(rows(),4)),'pattern':f_home});global_stop()
  # Full saved arrangement retains old Groove selection rather than silently printing it.
  nav('Global');save_composition('Drum parity Groove arrangement QA')
  proof['rawBeforeReload']=rows();p.reload(wait_until='domcontentloaded');load_composition('Drum parity Groove arrangement QA');p.get_by_role('button',name='Advanced Mode').click();nav('Drums');d=p.locator('.drum-root');player=d.get_by_role('group',name='Sequence 1 player',exact=True);row=player.locator('..');row.locator('.row-name').click();expect(player.get_by_role('button',name='Groove',exact=True)).to_have_attribute('aria-pressed','true');expect(d.get_by_role('region',name='Groove Kit 1')).to_be_visible()
  n=mark();d.locator('button[data-sequencer-transport=drums]').click();p.locator('.app-controls button[title="Stop"]').wait_for(timeout=90000);rr=wait_until(lambda: since(n) if any(any(h) for h in native_hits(since(n),'drumHits')) else None,30);assert rr,'restored Groove native drum hits absent';stage('grooveArrangementRecall',{'name':'Drum parity Groove arrangement QA','mode':'Groove','nativeHits':native_hits(rr,'drumHits'),'raw':rr});global_stop()
 except Exception as e:proof['issues'].append({'stage':'setupOrStop','error':str(e),'trace':traceback.format_exc()});print('FAIL setupOrStop',str(e),flush=True)
 finally:
  if proof['issues']:p.screenshot(path=str(out/'held.png'));(out/'held-dom.txt').write_text(p.locator('body').inner_text())
  proof['raw']=rows();(out/'proof.json').write_text(json.dumps(proof,indent=2));ctx.close();b.close()
srv.shutdown();raise SystemExit(1 if proof['issues'] or proof['errors'] or proof['external'] else 0)
