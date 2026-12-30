from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright
import json,mimetypes,re,time,traceback,os,math,tempfile
source=Path(os.environ['ORBIT_AUDIT_DIST']).resolve(strict=True)
assert source.is_dir() and (source/'index.html').is_file(), 'Set ORBIT_AUDIT_DIST to a built local Studio Preview'
# Explicit report path or disposable system directory, never beside the harness.
report_env=os.environ.get('PRINT_OUTPUT_DIR')
r=Path(report_env).expanduser().resolve() if report_env else Path(tempfile.mkdtemp(prefix='kessho-print-studio-')).resolve()
assert not r.is_relative_to(source), 'Keep evidence outside the served build'
assert r!=Path(__file__).resolve().parent, 'Keep evidence outside the harness source directory'
r.mkdir(parents=True,exist_ok=True)
print('PRINT_OUTPUT_DIR',r,flush=True)
mimetypes.add_type('application/wasm','.wasm')
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
s=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(source)));Thread(target=s.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{s.server_port}/'
# Read-only witness of normal worklet messages; preserve original handler and payload.
observer="""(() => {
 const rows=[], desc=Object.getOwnPropertyDescriptor(MessagePort.prototype,'onmessage'), hmap=new WeakMap(),post=MessagePort.prototype.postMessage;
 window.__printAudit=rows;
 if(!desc?.get||!desc?.set)throw Error('MessagePort onmessage unavailable');
 Object.defineProperty(MessagePort.prototype,'onmessage',{configurable:desc.configurable,enumerable:desc.enumerable,get(){const h=hmap.get(this),v=desc.get.call(this);return h&&h.wrapped===v?h.original:v;},set(h){if(typeof h!=='function'){hmap.delete(this);return desc.set.call(this,h);}
 const wrapped=function(e){const m=e.data;if(m?.type==='recorded-capture-batch'){const b=m.batch;if(b.events?.length||b.phase==='ready'||b.phase==='error'||b.finalEventId!==null)rows.push({kind:'capture',t:performance.now(),batch:b});}
 if(m?.type==='visual-telemetry'||m?.type==='telemetry'){
 const t=m.telemetry;
 if(t?.transportRunning&&Array.isArray(t.synthSequencerHitCounts)){
  const signature=JSON.stringify([m.type,t.synthSequencerHitCounts,t.synthSequencerCurrentSteps,t.synthVariationAttackSteps]);
  if(signature!==window.__printTelemetrySig){window.__printTelemetrySig=signature;rows.push({kind:'telemetry',messageType:m.type,t:performance.now(),sampleFrame:t.absoluteSampleTime,bpm:t.transportBpm,hits:t.synthSequencerHitCounts,steps:t.synthSequencerCurrentSteps,attacks:t.synthVariationAttackSteps});}
 }
 if(t?.interactionEvents?.length)rows.push({kind:'voiceEvents',t:performance.now(),events:t.interactionEvents.filter(x=>x.type===6),overflow:t.interactionEventOverflowCount});
 }
 const attackEvents=m?.type==='pattern-attacks'?m.events:m?.type==='visual-telemetry'?m.telemetry?.interactionEvents:null;if(attackEvents?.some(x=>x.type===18))rows.push({kind:'patternAttacks',messageType:m.type,t:performance.now(),overflow:m.type==='pattern-attacks'?m.overflowCount:m.telemetry?.interactionEventOverflowCount,events:attackEvents.filter(x=>x.type===18)});
 if(m?.type==='sequencer-variation-receipt')rows.push({kind:'receipt',t:performance.now(),requestId:m.requestId,lane:m.laneIndex,accepted:m.accepted,revision:m.revision,activeRevision:m.activeRevision,error:m.error});
 return h.call(this,e);};hmap.set(this,{original:h,wrapped});return desc.set.call(this,wrapped);}});
 MessagePort.prototype.postMessage=function(m,...args){
 if(m?.type==='request-visual-telemetry')rows.push({kind:'visualTelemetryRequest',t:performance.now()});
 if(m?.type==='interaction-demand')rows.push({kind:'interactionDemand',t:performance.now(),demandMask:m.demandMask,sourceMask:m.sourceMask});
 if(m?.type==='recorded-capture-control')rows.push({kind:'control',t:performance.now(),request:m.request});
 if(m?.type==='sequencer-variation-bank-set'&&m.sequencerId===1){const v=new DataView(m.payload), active=v.getUint32(28,true),variants=[];
 for(let i=0;i<4;i++){const o=40+i*27028,steps=v.getUint32(o,true),div=v.getUint32(o+4,true),mask=v.getUint32(o+12,true),notes=[];for(let j=0;j<Math.min(steps,32);j++){const c=o+1684+j*792;const n=v.getUint32(c+8,true),kind=v.getUint32(c,true);if(n>32)throw Error('bad note count');for(let k=0;k<n;k++){const a=c+152+20*k;notes.push({step:j,kind,midi:v.getFloat32(a,true),velocity:v.getFloat32(a+4,true),gate:v.getFloat32(a+8,true),offset:v.getFloat32(a+12,true),destination:v.getUint32(a+16,true)});}}
 variants.push({steps,div,mask,notes});}
 const row={kind:'bank',t:performance.now(),requestId:m.requestId,lane:m.laneIndex,partId:v.getUint32(v.byteLength-8,true),active,variants};rows.push(row);
 crypto.subtle.digest('SHA-256',m.payload.slice(0)).then(buf=>row.sha=[...new Uint8Array(buf)].map(x=>x.toString(16).padStart(2,'0')).join(''));
 }
 if(m?.type==='event'||m?.type==='events')for(const e of (m.type==='event'?[m.event]:m.events??[])){if(e?.eventKind===3)rows.push({kind:'START',t:performance.now()});}
 return post.call(this,m,...args);};
})()"""
cases=[('walker',1440,'stopped',3,'anchorWalker'),('orbit',1440,'stopped',3,'orbit'),('walker',390,'live',3,'anchorWalker'),('orbit',390,'live',3,'orbit'),('randomNotes',1440,'stopped',1,'random'),('randomChords',1440,'stopped',2,'random')]
wanted=os.environ.get('PRINT_CASES','')
if wanted:
 requested=set(wanted.split(','));available={f'{x[0]}-{x[1]}' for x in cases}
 assert requested<=available,('unknown case',requested-available)
 cases=[x for x in cases if f'{x[0]}-{x[1]}' in requested]
assert cases,'no Print workflow selected'
allrows=[]
with sync_playwright() as pw:
 for source_name,w,entry,lane,mode in cases:
  tag=os.environ.get('PRINT_PREFIX','')+f'{source_name}-{w}'
  b=pw.chromium.launch(executable_path=os.environ['ORBIT_AUDIT_CHROMIUM'],headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--mute-audio'])
  c=b.new_context(viewport={'width':w,'height':1000 if w==1440 else 844},has_touch=w<500,is_mobile=w<500,device_scale_factor=1)
  p=c.new_page();p.set_default_timeout(12000);errors=[];external=[];row={'source':source_name,'width':w,'entry':entry,'lane':lane,'stages':{}};allrows.append(row)
  p.add_init_script(observer)
  p.route('**/*',lambda rt:rt.continue_() if rt.request.url.startswith((url,'blob:','data:')) else (external.append(rt.request.url),rt.abort()))
  p.on('pageerror',lambda e: errors.append(str(e)))
  def mark(k,v):row['stages'][k]=v;print(tag,k,json.dumps(v,ensure_ascii=False),flush=True)
  def shot(k):
   p.screenshot(path=str(r/f'{tag}-{k}.png'))
   assert p.evaluate('document.documentElement.scrollWidth-innerWidth')==0,'horizontal overflow'
  def root():return p.locator('.synth-root')
  def nav(label):p.locator('.app-tab-bar').get_by_role('button',name=label,exact=True).click()
  def synth():
   nav('Synth');root().wait_for(timeout=20000);root().get_by_role('button',name=f'Seq {lane}',exact=True).click()
  def state():return {'mode':root().get_by_role('combobox',name='Sequencer type').input_value(),'source':root().get_by_role('combobox',name=f'Seq {lane} source').input_value(),'muted':root().get_by_role('button',name=f'Mute Seq {lane}',exact=True).get_attribute('aria-pressed')}
  def activate():
   m=root().get_by_role('button',name=f'Mute Seq {lane}',exact=True)
   if m.get_attribute('aria-pressed')=='true':m.click()
   assert m.get_attribute('aria-pressed')=='false'
  def play():
   p.locator('.seq-play-btn').click();p.locator('.cp-header-transport button[title="Stop"]').wait_for(timeout=22000)
  def global_play_armed():
   status=root().locator('.cp-sequencer-transport-status');assert 'Pattern clock armed' in status.inner_text(),status.inner_text()
   p.locator('.cp-header-transport button[title="Start"]').click();p.locator('.cp-header-transport button[title="Stop"]').wait_for(timeout=22000)
   assert 'Pattern clock on' in status.inner_text(),status.inner_text()
  def stop():
   bt=p.locator('.cp-header-transport button[title="Stop"]')
   if bt.count() and bt.is_visible():bt.click()
   p.wait_for_timeout(250)
  def wait_mode(m):
   for _ in range(75):
    if state()['mode']==m:return
    p.wait_for_timeout(250)
   raise AssertionError(('mode failed',m,state()))
  def rows():return p.evaluate('window.__printAudit')
  def active_variations():return root().locator('[aria-label^="Variation "]').evaluate_all('(es)=>es.map(e=>({label:e.getAttribute("aria-label"),title:e.title,text:e.textContent}))')
  def load(name='String Waves'):
   picker=p.get_by_title('Presets',exact=True);picker.wait_for(timeout=40000);picker.click()
   d=p.get_by_role('dialog',name='State presets',exact=True);d.get_by_role('searchbox',name='Search presets').fill(name)
   d.get_by_role('button',name='Load '+name,exact=True).click(timeout=30000);d.wait_for(state='hidden',timeout=90000);p.wait_for_timeout(300)
  def enter_advanced():
   advanced=p.get_by_role('button',name='Advanced Mode',exact=True)
   if advanced.count() and advanced.is_visible():advanced.click()
   p.locator('.app-controls .studio-project').wait_for(timeout=20000)
  def save_copy(name):
   p.locator('.app-controls .studio-project').get_by_role('button',name='Save Composition',exact=True).click()
   d=p.get_by_role('dialog',name='Save Composition',exact=True);d.get_by_role('textbox',name='Preset name').fill(name)
   d.get_by_role('button',name='Save copy',exact=True).click();d.wait_for(state='hidden',timeout=30000)
   p.get_by_title('Presets',exact=True).click();d=p.get_by_role('dialog',name='State presets',exact=True);d.get_by_role('searchbox',name='Search presets').fill(name)
   d.get_by_role('button',name='Load '+name,exact=True).wait_for(timeout=30000);d.get_by_role('button',name='Close presets',exact=True).click();d.wait_for(state='hidden')
  def assert_bank_notes(events,bank,dest,beats):
   v=bank['variants'][dest];actual=v['notes'];assert v['steps']>0 and v['div']>0 and v['steps']<=32
   expect=[]
   for e in events:
    phase=e['onsetBeats']%beats;step=min(v['steps']-1,math.floor(phase/(4/v['div'])+1e-6));offset=max(0,phase-step*(4/v['div']))
    expect.append((step,e['pitch'],min(1,max(0,e['velocity'])),min(64,max(1e-6,e['durationBeats'])),offset,e.get('sourceId',0)))
   actual=[(n['step'],n['midi'],n['velocity'],n['gate'],n['offset'],n['destination']) for n in actual]
   expect.sort();actual.sort()
   assert len(actual)==len(expect)>0,(len(actual),len(expect),expect,actual)
   for a,e in zip(actual,expect):
    assert a[:2]==e[:2] and all(abs(x-y)<0.00015 for x,y in zip(a[2:5],e[2:5])) and a[5]==e[5],(a,e)
   assert v['mask']==sum(1<<j for j in set(e[0] for e in expect)),(v['mask'],expect)
   return {'noteCount':len(actual),'gridSteps':v['steps'],'division':v['div'],'triggerCount':len(set(x[0] for x in actual)),'exactTimingPitchVelocityGateDestination':True}
  try:
   p.goto(url,wait_until='domcontentloaded');load();enter_advanced();synth()
   st=state();mark('factory',st)
   if lane==3:
    assert st['mode']=='euclid' and st['muted']=='true'
    cell=root().locator('.notes-cell[data-cell="0"]')
    if cell.get_attribute('aria-pressed')!='true':cell.click()
    root().get_by_role('group',name='Cell kind').get_by_role('button',name='Note',exact=True).click();root().get_by_role('group',name='Chord keyboard').get_by_role('button',name='C4',exact=True).press('Enter');assert 'C4' in cell.get_attribute('aria-label')
    root().get_by_role('group',name='Cell actions').get_by_role('button',name='Close',exact=True).click()
    trigger=root().get_by_role('button',name='Trigger step 1',exact=True)
    if trigger.get_attribute('aria-pressed')=='false':trigger.click()
    before=active_variations();mark('existingPattern',before)
    root().get_by_role('combobox',name='Sequencer type').select_option(mode);wait_mode(mode)
   else:assert st['mode']=='random'
   activate()
   if source_name=='walker':
    walker=root().locator('.anchor-walker-root');walker.wait_for();auto=walker.get_by_role('button',name=re.compile('^Auto'))
    auto.click()
   if entry=='live':
    play();p.wait_for_timeout(1100)
   started_at=len(rows());root().get_by_role('button',name='Print',exact=True).click();panel=root().locator('.recorded-note-capture');panel.wait_for()
   selector=panel.get_by_label('Destination variation');target=selector.input_value();dest='ABCD'.index(target)
   if lane==3:assert target!='A',('existing authored A should be preserved',target)
   length=panel.get_by_label('Take length');opts=length.locator('option').evaluate_all('(es)=>es.map(e=>Number(e.value))');beats=8 if 8 in opts else min(opts);length.select_option(str(beats))
   mark('armed',{'panel':panel.inner_text(),'destination':target,'beats':beats,'entry':entry,'mode':state()['mode']});shot('armed')
   panel.get_by_role('button',name='Next bar' if entry=='live' else 'Start',exact=True).click()
   keep=panel.get_by_role('button',name=re.compile('^Keep take$|^Replace '))
   keep.wait_for(timeout=75000);mark('ready',{'text':panel.inner_text(),'enabled':keep.is_enabled()});shot('ready')
   assert keep.is_enabled(),panel.inner_text()
   raw=rows()[started_at:];controls=[x['request'] for x in raw if x['kind']=='control' and x['request']['action']=='start'];assert len(controls)==1,controls
   control=controls[0];assert control['source']==source_name and control['sourceLaneIndex']==lane-1 and control['targetLaneIndex']==lane-1 and control['durationBeats']==beats,control
   batches=[x['batch'] for x in raw if x['kind']=='capture' and x['batch']['sessionToken']==control['sessionToken']]
   events={e['eventId']:e for ba in batches for e in ba['events'] if 0<=e['onsetBeats']<beats}
   cap=list(events.values());assert cap and all(e['source']==source_name for e in cap),cap
   assert not any(ba['overflowCount'] or ba.get('error') for ba in batches),batches
   assert any(ba['phase']=='ready' for ba in batches),batches[-4:]
   mark('capture',{'capturedNoteCount':len(cap),'source':source_name,'readyWatermark':batches[-1].get('finalEventId'),'durationBeats':beats})
   prekeep=len(rows());p.evaluate("""() => {
   window.__printVisualCallbacks=[];
   window.__printVisualMutationObserver=new MutationObserver(mutations=>{
      if(!mutations.some(m=>m.target instanceof Element&&(m.target.closest('.cp-phrase')||m.target.classList.contains('cp-phrase'))))return;
      const lit=[...document.querySelectorAll('.cp-phrase-bud.sounded')].map(e=>e.getAttribute('aria-label'));
      if(lit.length){const a=window.__printVisualCallbacks,last=a[a.length-1];if(!last||JSON.stringify(last.lit)!==JSON.stringify(lit))a.push({t:performance.now(),lit});}
   });
   window.__printVisualMutationObserver.observe(document.body,{attributes:true,attributeFilter:['class'],childList:true,subtree:true});
   }""");keep.click();wait_mode('euclid')
   undo=root().get_by_role('button',name=re.compile('Undo print'));undo.wait_for(timeout=30000)
   p.wait_for_timeout(350)
   after=rows()[prekeep:]
   banks=[x for x in after if x['kind']=='bank' and x['lane']==lane-1 and x['active']==dest and x['variants'][dest]['notes']]
   assert banks,after
   committed=banks[0]
   assert any(x['kind']=='receipt' and x['requestId']==committed['requestId'] and x['accepted'] and x['revision']==x['activeRevision'] for x in after),after
   content=assert_bank_notes(cap,committed,dest,beats)
   if lane==3:
    earlier=[x for x in rows()[:prekeep] if x['kind']=='bank' and x['lane']==lane-1 and x['variants'][0]['steps']>0]
    assert earlier and committed['variants'][0]==earlier[-1]['variants'][0],('previous A changed on print',earlier,committed)
   mark('committed',{'destination':target,'bank':content,'acceptedRevision':True,'variations':active_variations(),'previousAUnchanged':True if lane==3 else None});shot('pattern')
   playtake=root().get_by_role('button',name=re.compile(f'^Play {lane}{target}$'))
   if playtake.count() and playtake.is_visible():playtake.click()
   if not p.locator('.cp-header-transport button[title="Stop"]').count():play()
   expected_steps=sorted({n['step'] for n in committed['variants'][dest]['notes']})
   expected_pitches=sorted({n['midi'] for n in committed['variants'][dest]['notes']})
   expected_counts={pitch:sum(n['midi']==pitch for n in committed['variants'][dest]['notes']) for pitch in expected_pitches}
   # Observe at least two actual phrase spans in Part mode, using audio sample
   # progress instead of wall time; the UI's regular full telemetry is enough.
   phase_summary=None
   for _ in range(90):
    p.wait_for_timeout(500)
    phase_summary=p.evaluate("""({from:offset,lane})=>{
     const phase=window.__printAudit.slice(offset).filter(x=>x.kind==='telemetry'&&x.hits[lane-1]>0&&x.attacks!==undefined);
     const last=phase.at(-1),first=phase[0];
     return {frames:phase.length?last.sampleFrame-first.sampleFrame:0,bpm:last?.bpm??60,attackSteps:[...new Set(phase.map(x=>(x.attacks>>>(5*(lane-1)))&31))]};
    }""",{'from':prekeep,'lane':lane})
    if phase_summary['frames']>=2*beats*60/phase_summary['bpm']*48000:break
   lit=p.evaluate('window.__printVisualCallbacks');p.evaluate('window.__printVisualMutationObserver.disconnect()')
   vis_steps=sorted({int(re.match(r'Step (\d+)',lab).group(1))-1 for x in lit for lab in x['lit'] if re.match(r'Step (\d+)',lab)})
   shown=p.locator('.cp-phrase-bud').evaluate_all('(es)=>es.map(e=>e.getAttribute("aria-label"))')
   expected_visible=sorted({int(re.match(r'Step (\d+)',lab).group(1))-1 for lab in shown if re.match(r'Step (\d+)',lab)}.intersection(expected_steps))
   if True: # Native attack feedback is mandatory in every final Studio case.
    owner=committed['partId'];assert owner>0,committed
    assert all(x.get('overflow',0)==0 for x in rows()[prekeep:] if x['kind']=='patternAttacks'),'interaction ring overflow'
    event_rows=[{**a,'receivedAt':x['t'],'messageType':x['messageType']} for x in rows()[prekeep:] if x['kind']=='patternAttacks' for a in x['events'] if a['child']==owner and a['flags']&255==lane]
    actual_steps=sorted({(a['flags']>>8)&31 for a in event_rows}); assert actual_steps==expected_steps,(actual_steps,expected_steps,len(event_rows))
    assert all(((a['flags']>>18)&3)==dest and ((a['flags']>>13)&31)==((a['flags']>>8)&31) for a in event_rows),event_rows
    assert len({(a['sampleFrame'],a['flags'],a['value'],a['strength']) for a in event_rows})==len(event_rows),'duplicate actual pattern attack'
    assert all(any(e['receivedAt']<=x['t']+40 and x['t']-e['receivedAt']<=550 and ((e['flags']>>8)&31)==int(re.match(r'Step (\d+)',lab).group(1))-1 for e in event_rows) for x in lit for lab in x['lit'] if re.match(r'Step (\d+)',lab)),(lit,event_rows)
    assert all(i in vis_steps for i in expected_visible),(expected_visible,vis_steps)
    mark('actualPatternAttackFeedback',{'owner':owner,'eventCount':len(event_rows),'steps':actual_steps,'events':event_rows,'compactTransport':any(a['messageType']=='pattern-attacks' for a in event_rows),'visualTelemetryRequestsDuringPattern':sum(x['kind']=='visualTelemetryRequest' and min(e['receivedAt'] for e in event_rows)<=x['t']<=max(e['receivedAt'] for e in event_rows) for x in rows()[prekeep:]),'interactionDemands':[x for x in rows()[prekeep:] if x['kind']=='interactionDemand'],'allVisibleMutationsCorrelateWithActualEngineAttack':True});assert any(a['messageType']=='pattern-attacks' for a in event_rows)
   mark('partVisualFeedback',{'expectedAttackSteps':expected_steps,'observedReportedAttackSteps':phase_summary['attackSteps'],'audioFrames':phase_summary['frames'],'audioBpm':phase_summary['bpm'],'expectedVisibleSteps':expected_visible,'highlightedVisibleSteps':vis_steps,'actualMutationHighlights':lit,'visualFeedbackComplete':all(i in vis_steps for i in expected_visible)})
   shot('playing')
   # Pattern Part mode intentionally no longer demands the live event stream.
   # The ordinary Overview does (other factory Random parts remain active).
   # Navigate normally while transport stays on. No instrumented demand or
   # artificial worklet messages; record genuine allocated sequence voices.
   overview_start=len(rows());root().get_by_role('button',name='Overview',exact=True).click();root().locator('.sov').wait_for()
   metrics=None
   for _ in range(120):
    p.wait_for_timeout(500)
    metrics=p.evaluate("""({from:offset,lane,pitches})=>{
      const rr=window.__printAudit.slice(offset),events=rr.filter(x=>x.kind==='voiceEvents').flatMap(x=>x.events).filter(e=>e.origin===1&&e.flags===lane&&e.tap===2);
      return {counts:Object.fromEntries(pitches.map(p=>[p,events.filter(e=>e.value===p).length])),eventCount:events.length};
    }""",{'from':overview_start,'lane':lane,'pitches':expected_pitches})
    if all(metrics['counts'][str(p)]>=2*n for p,n in expected_counts.items()):break
   rr=rows()
   events=sorted([e for x in rr[overview_start:] if x['kind']=='voiceEvents' for e in x['events'] if e['origin']==1 and e['flags']==lane and e['tap']==2],key=lambda e:e['sampleFrame'])
   initial=sorted([e for x in rr[:prekeep] if x['kind']=='voiceEvents' for e in x['events'] if e['flags']==lane and e['tap']==2],key=lambda e:e['sampleFrame'])
   mark('actualVoiceReplay',{'expectedCountsPerCycle':expected_counts,'actualVoiceCounts':metrics['counts'],'actualVoiceEvents':events,'originalVoiceEvents':initial,'allExpectedAllocatedTwice':all(metrics['counts'][str(p)]>=2*n for p,n in expected_counts.items())})
   assert all(metrics['counts'][str(p)]>=2*n for p,n in expected_counts.items()),('actual overview two-loop voice allocation missing',metrics)
   assert all(e['value'] in expected_pitches for e in events),('unexpected voice allocation',events)
   shot('overview-playing')
   root().get_by_role('button',name='Part',exact=True).click();assert state()['mode']=='euclid'
   undo=root().get_by_role('button',name=re.compile('Undo print'));undo.wait_for()
   stop()
   status=root().locator('.cp-sequencer-transport-status');assert 'Pattern clock armed' in status.inner_text(),status.inner_text()
   mark('stoppedArrangement',{'masterArmed':True,'laneEnabled':state()['muted']=='false','mode':state()['mode']});assert state()['muted']=='false'
   # Desktop persists the real printed bank via ordinary Save As then bare reload; phone tests genuine stopped Undo + next Play.
   if w==1440:
    name='QA '+source_name+' Printed Copy';save_copy(name)
    row['originalRuntimeTrace']=rows();p.reload(wait_until='domcontentloaded');load(name);enter_advanced();synth();assert state()['mode']=='euclid',state()
    mark('reload',{'state':state(),'variations':active_variations()})
    activate();before_replay=len(rows());global_play_armed();p.wait_for_timeout(1100)
    rr=rows();restored=[x for x in rr if x['kind']=='bank' and x['lane']==lane-1 and x['active']==dest and x['variants'][dest]['notes']]
    assert restored and restored[-1]['variants'][dest]==committed['variants'][dest],('reload changed printed content',restored)
    assert any(x['kind']=='receipt' and x['requestId']==restored[-1]['requestId'] and x['accepted'] and x['revision']==x['activeRevision'] for x in rr)
    replay=rr[before_replay:];stidx=next(i for i,x in enumerate(replay) if x['kind']=='START')
    startup=[x for x in replay[:stidx] if x['kind']=='bank' and x['lane']==lane-1 and x['active']==dest and x['variants'][dest]['notes']]
    assert startup and startup[-1]['variants'][dest]==committed['variants'][dest],('reload START before authored bank',replay)
    assert any(x['kind']=='receipt' and x['requestId']==startup[-1]['requestId'] and x['accepted'] and x['revision']==x['activeRevision'] for x in replay[:stidx]),replay
    mark('reloadExact',{'printedBankRestored':True,'globalStartAfterAcceptedBank':True});shot('reloaded');stop()
   else:
    beforeundo=len(rows());t0=time.monotonic();undo.click();wait_mode(mode)
    assert not p.locator('.cp-header-transport button[title="Stop"]').count()
    mark('stoppedUndo',{'state':state(),'elapsedMs':round((time.monotonic()-t0)*1000)});shot('undo')
    markstart=len(rows());global_play_armed();p.wait_for_timeout(1200)
    replay=rows()[markstart:];stidx=next(i for i,x in enumerate(replay) if x['kind']=='START')
    sends=[x for x in replay[:stidx] if x['kind']=='bank' and x['lane']==lane-1]
    assert sends and sends[-1]['variants'][dest]['steps']==0 and sends[-1]['variants'][0]==committed['variants'][0],('stopped undo wrong bank',replay)
    assert all(any(a['kind']=='receipt' and a['requestId']==x['requestId'] and a['accepted'] and a['revision']==a['activeRevision'] for a in replay[:stidx]) for x in sends)
    mark('undoReplay',{'restoredBeforeStart':True,'mode':state()['mode']});stop()
   assert not errors and not external,(errors,external)
   row['passed']=True
   row['visualPass']=row['stages'].get('partVisualFeedback',{}).get('visualFeedbackComplete',False)
  except Exception as e:
   row['passed']=False;row['failure']=str(e);print(tag,'FAILED',str(e),traceback.format_exc(),flush=True)
   try:shot('FAIL')
   except:pass
  finally:
   row['pageErrors']=errors;row['external']=external
   try:row['readOnlyRuntimeTrace']=rows()
   except:pass
   (r/('PrintWorkflow-'+os.environ.get('PRINT_RUN','R1')+'.json')).write_text(json.dumps(allrows,indent=2,ensure_ascii=False));print(tag,'DONE',row.get('passed'),flush=True);c.close();b.close()
s.shutdown()
print('FINAL',[(x['source'],x['width'],x['passed']) for x in allrows],flush=True)
assert all(x['passed'] for x in allrows)
