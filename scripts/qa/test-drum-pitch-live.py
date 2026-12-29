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
 const wrapped=function(e){let m=e.data;if(m?.type==='snapshot-applied'||m?.type==='snapshot-rejected')rows.push({kind:'receipt',t:performance.now(),message:m});if(m?.type==='visual-telemetry'||m?.type==='telemetry'){let t=m.telemetry,ui=t?.sequencerUiState,dl=ui?.drumLanes?.[0];if(dl){let sig=JSON.stringify([ui.revision,dl]);if(sig!==window.__fluxSig){window.__fluxSig=sig;rows.push({kind:'nativeDrumLane',t:performance.now(),frame:t.absoluteSampleTime,revision:ui.revision,lane:dl});}}let signature=JSON.stringify([t?.transportRunning,t?.synthSequencerHitCounts,t?.drumSequencerHitCounts,t?.synthSequencerCurrentSteps,t?.drumSequencerCurrentSteps]);if(signature!==window.__playSig){window.__playSig=signature;rows.push({kind:'telemetry',t:performance.now(),messageType:m.type,frame:t.absoluteSampleTime,running:t.transportRunning,synthHits:t.synthSequencerHitCounts,drumHits:t.drumSequencerHitCounts,synthSteps:t.synthSequencerCurrentSteps,drumSteps:t.drumSequencerCurrentSteps})}if(Number.isFinite(t?.masterOutputRms)||Number.isFinite(t?.masterLimiterGainReductionDb)||Array.isArray(t?.workletGraphTapPeaks))rows.push({kind:'outputMetrics',t:performance.now(),frame:t.absoluteSampleTime,rms:t.masterOutputRms,limiter:t.masterLimiterGainReductionDb,graphPeaks:t.workletGraphTapPeaks});if(t?.interactionEvents?.length)rows.push({kind:'voices',t:performance.now(),events:t.interactionEvents.filter(x=>x.type===6||x.type===7||x.type===8),overflow:t.interactionEventOverflowCount});}return h.call(this,e);};map.set(this,{original:h,wrapped});return desc.set.call(this,wrapped);}});
 MessagePort.prototype.postMessage=function(m,...args){if(m?.type==='snapshot'&&m.snapshot?.byteLength===170052){const v=new DataView(m.snapshot),u=(o)=>v.getUint32(o,true),f=(o)=>v.getFloat32(o,true),source=j=>{let o=14548+j*5252;return {id:u(o+4),enabled:u(o),level:f(o+32)}},lanes=(base)=>Array.from({length:6},(_,j)=>{let o=base+4+j*100;return {lane:j+1,enabled:u(o),muted:u(o+4),source:u(o+8),steps:u(o+12),hits:u(o+16),mode:u(o+96)}});rows.push({kind:'snapshot',t:performance.now(),requestId:m.snapshotRequestId,metadata:m.metadata,running:u(8),sources:Array.from({length:8},(_,j)=>source(j)),synth:lanes(56564),drums:lanes(111352)});}if(m?.type==='interaction-demand')rows.push({kind:'demand',t:performance.now(),demandMask:m.demandMask,sourceMask:m.sourceMask});if(m?.type==='event'||m?.type==='events')for(const e of (m.type==='event'?[m.event]:m.events??[])){if(e?.eventKind===3||e?.eventKind===4||e?.eventKind===14||([7,8].includes(e?.eventKind)&&e?.targetId===2&&e?.index===0))rows.push({kind:'event',t:performance.now(),event:e});}return post.call(this,m,...args);};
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
  p.goto(url+'?localPresets=1',wait_until='domcontentloaded');p.get_by_role('button',name='Presets',exact=True).wait_for(timeout=90000);p.get_by_role('button',name='Presets',exact=True).click();dlg=p.get_by_role('dialog',name='Snowflake preset loader');dlg.get_by_title('Load String Waves',exact=True).click();dlg.wait_for(state='hidden',timeout=90000);p.get_by_role('button',name='Advanced Mode').click();
  def read_route():
   nav('Patch');p.get_by_role('tab',name='Matrix',exact=True).click();m=p.locator('.cp-patch-matrix-workspace');m.wait_for();
   if args.width<500:m.locator('.routing-matrix-mobile-picker').get_by_role('button',name='Reverb',exact=True).click()
   q=m.get_by_role('slider',name='Lead 1 → Reverb',exact=True)
   if q.count() and q.first.is_visible():return [float(q.first.get_attribute('aria-valuenow'))]
   return [float(m.get_by_role('slider',name='Lead 1 → Reverb '+x,exact=True).get_attribute('aria-valuenow')) for x in ('minimum','maximum')]
  initialRoute=read_route();nav('Drums');d=p.locator('.drum-root');d.wait_for();local=d.locator('button[data-sequencer-transport=drums]');player=d.get_by_role('group',name='Sequence 1 player',exact=True);player.get_by_role('button',name='Steps',exact=True).click();row=d.locator('.paper-row').filter(has=p.get_by_role('group',name='Sequence 1 player',exact=True));row.locator('.row-name').click();voice=row.get_by_role('combobox',name='Sound for sequence 1').input_value();assert voice in ('sub','kick','click','beepHi','beepLo','noise','membrane'),voice;base={'sub':35,'kick':36,'click':37,'beepHi':51,'beepLo':50,'noise':42,'membrane':38}[voice]
  def pattern():return [v=='true' for v in row.locator('.flower-strip button').evaluate_all('(es)=>es.map(e=>e.getAttribute("aria-pressed"))')]
  def spin(q):return int(float(q.get_attribute('aria-valuenow')))
  def val(q):return int(float(q.get_attribute('aria-valuenow')))
  def press(q,k):q.press(k);p.wait_for_timeout(150)
  def cells():return [int(float(x)) for x in d.locator('.drum-pitch-cell').evaluate_all('(es)=>es.map(e=>e.getAttribute("aria-valuenow"))')]
  def shot(name):p.screenshot(path=str(out/f'{name}.png'));assert p.evaluate('document.documentElement.scrollWidth-innerWidth')<=1
  original=pattern();assert len(original)>=2 and any(original);pitch=d.locator('[data-lane="pitch"]');
  if not pitch.count():d.get_by_role('group',name='Enable subsequence').get_by_role('button',name='Pitch',exact=True).click()
  else:pitch.get_by_role('button',name='Pitch',exact=True).click()
  pitch.wait_for();mode=pitch.get_by_role('combobox',name='Pitch mode');mode.wait_for();mode.select_option('Chromatic');length=pitch.get_by_role('spinbutton',name='Length',exact=True);press(length,'Home');press(length,'ArrowRight');press(length,'ArrowRight');assert spin(length)==3;assert len(cells())==3;assert pattern()==original,'pitch length altered trigger pattern';root=pitch.get_by_role('spinbutton',name='Root',exact=True);actual_root=spin(root);c1=pitch.get_by_role('slider',name='Pitch step 1',exact=True);c2=pitch.get_by_role('slider',name='Pitch step 2',exact=True);c3=pitch.get_by_role('slider',name='Pitch step 3',exact=True);press(c1,'End');press(c2,'Home');press(c3,'Delete');stopped=cells();assert actual_root+stopped[0]==base+24 and actual_root+stopped[1]==base-24;assert pattern()==original;shot('stopped-semitones');log('stoppedPitch',{'voice':voice,'baseMidi':base,'root':actual_root,'pitch':stopped,'triggerPattern':original})
  # Actual pointer edit: desktop drag; mobile tap. Restore exact initial third cell.
  c3.scroll_into_view_if_needed();box=c3.bounding_box();assert box;
  if args.width<500:p.touchscreen.tap(box['x']+box['width']/2,box['y']+box['height']*.2)
  else:
   x=box['x']+box['width']/2;y=box['y']+box['height']/2;p.mouse.move(x,y);p.mouse.down();p.mouse.move(x,y-12,steps=4);p.mouse.up()
  p.wait_for_timeout(250);pointer=cells();assert pointer[:2]==stopped[:2] and pointer[2]!=stopped[2],(stopped,pointer);press(c3,'Delete');assert cells()==stopped;log('pointerPitch',{'before':stopped,'pointer':pointer,'restored':cells(),'touch':args.width<500});
  # Mode conversion should preserve *actual* sounding MIDI for every authored semitone step.
  mode.select_option('notes');absolute=cells();assert absolute==[min(127,max(0,actual_root+x)) for x in stopped],(absolute,stopped);mode.select_option('Chromatic');assert cells()==stopped;shot('mode-roundtrip');log('modeRoundtrip',{'notes':absolute,'semitones':cells()});
  # Ordinary global Play then independent local drum transport; no manufactured demand/state.
  n=mark();p.locator('.app-controls button[title="Start"]').click();p.locator('.app-controls button[title="Stop"]').wait_for(timeout=90000);local.click();expect(local).to_have_attribute('aria-label','Stop drums');assert wait_until(lambda: any(any(h) for h in native_hits(since(n),'drumHits')),45),'no native drum hits';
  def native_expected(a,wanted):
   return wait_until(lambda:next((z for z in reversed(since(a)) if z['kind']=='nativeDrumLane' and z['lane'].get('midiNote') is not None and len(z['lane']['midiNote'])>=len(wanted) and all(abs(x-y)<1e-4 for x,y in zip(z['lane']['midiNote'],wanted))),None),25)
  init=wait_until(lambda:next((z for z in reversed(since(n)) if z['kind']=='nativeDrumLane' and z['lane'].get('midiNote') is not None),None),15);log('startupNativePitch',{'expectedMidi':[actual_root+x for x in stopped],'native':init,'raw':since(n)});assert init,'no actual native startup pitch arrays';
  if init['lane']['midiNote']!=[actual_root+x for x in stopped]:proof['issues'].append({'stage':'startupNativePitch','error':'native authored pitch differs','expected':[actual_root+x for x in stopped],'actual':init['lane']['midiNote'],'nativeBase':init['lane'].get('baseMidiNote')});
  # Move one authored step by exactly one semitone while playing, preserving all other steps.
  n=mark();press(c1,'ArrowDown');after=cells();assert after==[stopped[0]-1,*stopped[1:]],(stopped,after);witness=wait_until(lambda:next((z for z in reversed(since(n)) if z['kind']=='nativeDrumLane' and z['lane'].get('midiNote') is not None),None),15);assert witness,'no actual native live pitch array';
  if witness['lane']['midiNote']!=[actual_root+x for x in after]:proof['issues'].append({'stage':'liveNativePitch','error':'native authored pitch differs','expected':[actual_root+x for x in after],'actual':witness['lane']['midiNote'],'nativeBase':witness['lane'].get('baseMidiNote')});
  assert pattern()==original;log('livePitch',{'before':stopped,'after':after,'native':witness,'raw':since(n)});shot('live-pitch');
  # Independent direction and step-vs-hit advance, plus ordinary clock control.
  direction=pitch.get_by_role('button',name='Pitch direction');advance=pitch.get_by_role('button',name='Pitch advance');d0=direction.inner_text();n=mark();direction.click();p.wait_for_timeout(180);d1=direction.inner_text();assert d0!=d1;oldAdvance=advance.inner_text();advance.click();p.wait_for_timeout(180);newAdvance=advance.inner_text();assert oldAdvance!=newAdvance;native=wait_until(lambda:next((z for z in reversed(since(n)) if z['kind']=='nativeDrumLane' and z['lane'].get('stepValueConfigSteps',[0]*9)[4]==3 and z['lane'].get('stepValueConfigEnabledMask',0)&16 and z['lane'].get('stepValueConfigDirections',[0]*9)[4]=={'→':0,'←':1,'↔':2}[d1] and bool(z['lane'].get('stepValueConfigFollowTriggerHitsMask',0)&16)==(newAdvance=='On hits')),None),20);log('independentLane',{'direction':[d0,d1],'advance':[oldAdvance,newAdvance],'native':native,'raw':since(n)});assert native;assert pattern()==original;clock=d.locator('.seq-body .seq-clock-select');oldClock=clock.input_value();options=clock.locator('option').evaluate_all('(es)=>es.map(x=>x.value)');newClock=next(x for x in options if x!=oldClock);n=mark();clock.select_option(newClock);p.wait_for_timeout(400);assert clock.input_value()==newClock and cells()==after and pattern()==original;assert any(x['kind']=='event' and x['event'].get('paramId')==205 for x in since(n)) or any(x['kind']=='nativeDrumLane' and x['lane'].get('clockDivision')!=init['lane'].get('clockDivision') for x in since(n));log('clockIndependence',{'before':oldClock,'after':newClock,'raw':since(n)});
  # Save ordinary sequence preset, alter pitch, then recall via actual picker.
  library=d.locator('.paper-library');library.locator('summary').click();scope=library.locator('.seq-sequence-preset-dropdown');scope.wait_for();scope.get_by_title('Save Sequence',exact=True).click();name=p.get_by_placeholder('Preset name',exact=True);name.fill('Drum Pitch QA Disposable');name.press('Enter');name.wait_for(state='hidden');picker=scope.locator('select').first;picker.locator('option').filter(has_text='Drum Pitch QA Disposable').wait_for(state='attached');press(c1,'Home');assert cells()!=after;n=mark();picker.select_option(label='Drum Pitch QA Disposable');p.wait_for_timeout(600);assert cells()==after and pattern()==original and clock.input_value()==newClock;restored=wait_until(lambda:next((z for z in reversed(since(n)) if z['kind']=='nativeDrumLane' and z['lane'].get('midiNote') is not None),None),15);assert restored;
  if restored['lane']['midiNote']!=[actual_root+x for x in after]:proof['issues'].append({'stage':'recallNativePitch','error':'native authored pitch differs','expected':[actual_root+x for x in after],'actual':restored['lane']['midiNote'],'nativeBase':restored['lane'].get('baseMidiNote')});
  log('sequenceRecall',{'restoredPitch':cells(),'trigger':pattern(),'clock':clock.input_value(),'native':restored,'raw':since(n)});shot('sequence-recall');
  # Playhead and genuine emissions; interaction value is drum identity not pitch. No acoustic pitch inference.
  n=mark();r=wait_until(lambda:next((z for z in reversed(since(n)) if z['kind']=='telemetry' and z.get('drumHits') and z['drumHits'][0]>0),None),20);assert r;rr=since(n);log('runningDrumProof',{'nativeHits':native_hits(rr,'drumHits'),'drumAllocations':[z for z in events(rr) if z.get('type')==7],'rms':[z for z in rr if z['kind']=='outputMetrics'],'visibleLanePlayhead':p.locator('.drum-pitch-cell[aria-current="step"]').count()});
  local.click();expect(local).to_have_attribute('aria-label','Play drums');assert p.locator('.app-controls button[title="Stop"]').is_visible();routeAfter=read_route();log('routeRetention',{'before':initialRoute,'after':routeAfter});assert routeAfter==initialRoute;log('globalStop',global_stop());assert any(x['event']['eventKind']==4 for x in proof['stages']['globalStop']['events']);
 except Exception as e:proof['issues'].append({'stage':'latestDrumPitch','error':str(e),'trace':traceback.format_exc()});print('FAIL latestDrumPitch',str(e),flush=True);p.screenshot(path=str(out/'FAIL.png'),timeout=3000)
 finally:proof['raw']=rows();(out/'proof.json').write_text(json.dumps(proof,indent=2));ctx.close();b.close()
srv.shutdown();raise SystemExit(1 if proof['issues'] or proof['errors'] or proof['external'] else 0)
