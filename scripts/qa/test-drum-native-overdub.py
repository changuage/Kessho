#!/usr/bin/env python3
"""Loopback-only real mobile REC: native beat, touch/keyboard and Stop/part disposal."""
import argparse, json, mimetypes, time, traceback
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright, expect
ap = argparse.ArgumentParser()
ap.add_argument('--dist', required=True)
ap.add_argument('--chromium', required=True)
ap.add_argument('--output', required=True)
args = ap.parse_args()
dist = Path(args.dist).resolve(strict=True)
out = Path(args.output).resolve()
assert (dist/'index.html').is_file() and not out.is_relative_to(dist)
out.mkdir(parents=True, exist_ok=False)
mimetypes.add_type('application/wasm', '.wasm')
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass
server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(dist)))
Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/'
# Read-only witness: original handler receives original payload; no simulated native events.
observer = r"""(() => {
  const rows = window.__qaRows = [], d = Object.getOwnPropertyDescriptor(MessagePort.prototype,'onmessage'), hmap=new WeakMap(), post=MessagePort.prototype.postMessage;
  let latest=null;
  Object.defineProperty(MessagePort.prototype,'onmessage',{configurable:d.configurable,enumerable:d.enumerable,get(){const h=hmap.get(this),v=d.get.call(this);return h&&h.wrapped===v?h.original:v;},set(h){if(typeof h!=='function'){hmap.delete(this);return d.set.call(this,h);}
    function wrapped(e){let m=e.data;if(m?.type==='telemetry'||m?.type==='visual-telemetry'){let t=m.telemetry;
      if(Number.isFinite(t?.beatPosition)&&Array.isArray(t?.drumSequencerCurrentSteps)){
        latest={kind:'clock',t:performance.now(),source:m.type,running:t.transportRunning,frame:t.absoluteSampleTime,beat:t.beatPosition,steps:t.drumSequencerCurrentSteps,revision:t.sequencerUiStateRevision??null};
        if(latest.running)rows.push(latest);
      }
    }return h.call(this,e);}
    hmap.set(this,{original:h,wrapped});return d.set.call(this,wrapped);}});
  MessagePort.prototype.postMessage=function(m,...args){
    if(m?.type==='event'||m?.type==='events')for(const e of (m.type==='event'?[m.event]:m.events??[])){if([3,4,17,81].includes(e?.eventKind))rows.push({kind:'event',t:performance.now(),event:e});}
    return post.call(this,m,...args);
  };
  document.addEventListener('click',e=>{const el=e.target.closest?.('[aria-label="Audition Noise"]');if(el)rows.push({kind:'input',name:'noise',t:performance.now(),native:latest,trusted:e.isTrusted});},true);
  document.addEventListener('keydown',e=>{if(e.key==='j')rows.push({kind:'input',name:'membrane',t:performance.now(),native:latest,trusted:e.isTrusted});},true);
  const oscillator=AudioContext.prototype.createOscillator;
  AudioContext.prototype.createOscillator=function(...args){rows.push({kind:'oscillator',t:performance.now()});return oscillator.apply(this,args);};
})()"""
proof = {'stages':{}, 'errors':[], 'external':[], 'issues':[]}
def decode(event):
    return [int(event.get(f,0)) >> shift & 255 for f in ('value','value2','value3','value4') for shift in (0,8)]
try:
  with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=args.chromium, headless=True, args=['--no-sandbox','--disable-dev-shm-usage','--mute-audio'])
    context = browser.new_context(viewport={'width':390,'height':844}, has_touch=True, is_mobile=True, device_scale_factor=1)
    page = context.new_page(); page.set_default_timeout(30000); page.add_init_script(observer)
    page.on('pageerror', lambda e: proof['errors'].append(str(e)))
    page.route('**/*',lambda route:route.continue_() if route.request.url.startswith((url,'blob:','data:')) else (proof['external'].append(route.request.url),route.abort()))
    def rows(): return page.evaluate('window.__qaRows')
    def mark(): return page.evaluate('window.__qaRows.length')
    def wait(fn,seconds=15):
        until=time.monotonic()+seconds
        while time.monotonic()<until:
            value=fn()
            if value: return value
            page.wait_for_timeout(80)
        raise AssertionError('timeout waiting for genuine native observation')
    def observe_since(n): return rows()[n:]
    def log(name,data): proof['stages'][name]=data; print(name,json.dumps(data),flush=True)
    try:
        page.goto(url+'?localPresets=1',wait_until='domcontentloaded')
        page.get_by_role('button',name='Advanced Mode',exact=True).click()
        page.locator('.app-tab-bar').get_by_role('button',name='Drums',exact=True).click()
        root=page.locator('.drum-root')
        root.wait_for()
        player=root.get_by_role('group',name='Sequence 1 player',exact=True)
        if not player.count():
            root.get_by_role('combobox',name='Add sequence',exact=True).select_option('kick')
        player.locator('..').locator('.row-name').click()
        player.get_by_role('button',name='Steps',exact=True).click()
        rec=root.get_by_role('button',name='REC',exact=True)
        metro=root.get_by_role('button',name='Metro',exact=True)
        if metro.get_attribute('aria-pressed')=='true': metro.tap()
        expect(metro).to_have_attribute('aria-pressed','false')
        n=mark()
        rec.tap()
        expect(rec).to_have_attribute('aria-pressed','true')
        status=root.locator('.live-overdub-status')
        expect(status).to_have_text('Recording',timeout=30000)
        clocks=[r for r in observe_since(n) if r['kind']=='clock']
        assert len(clocks)>2 and clocks[-1]['beat']-clocks[0]['beat']>=4
        assert not any(r['kind']=='oscillator' for r in observe_since(n))
        assert any(r['kind']=='event' and r['event']['eventKind']==3 for r in observe_since(n))
        log('nativeCountIn',dict(first=clocks[0],last=clocks[-1],clicks=0))
        root.locator('.paper-voices').get_by_role('button',name='Noise',exact=True).tap()
        audition=root.get_by_role('button',name='Audition Noise',exact=True)
        audition.scroll_into_view_if_needed()
        # Each voice is added to a currently native-reported cell, not a cursor fallback.
        # If already authored, wait for a new cell and retry; all original input evidence remains.
        def hit(voice,bit,target,gesture):
            for _ in range(6):
                before=mark(); gesture()
                trigger=wait(lambda:next((r for r in observe_since(before) if r['kind']=='event' and r['event']['eventKind']==17 and r['event'].get('targetId')==target),None))
                input_row=next(r for r in observe_since(before) if r['kind']=='input' and r['name']==voice)
                assert input_row['trusted'] and input_row['native']['running']
                step=input_row['native']['steps'][0]
                page.wait_for_timeout(220)
                matching=[(r,decode(r['event'])) for r in observe_since(before) if r['kind']=='event' and r['event']['eventKind']==81 and r['event'].get('targetId')==0]
                for r,packed in matching:
                    if step//8==r['event']['index'] and packed[step%8]&bit:
                        return dict(step=step,input=input_row,trigger=trigger,kit=r,packed=packed)
                page.wait_for_timeout(300)
            raise AssertionError('audible input did not write its native lane cell')
        log('touchNoise',hit('noise',32,5,audition.tap))
        # Deliberately keep actual touch focus; a hardware key must still be a live drum hit while armed.
        assert page.evaluate("document.activeElement.matches('.drum-root button.vc-trigger-sm[data-voice=noise]')"), 'touch audition did not retain focus'
        log('keyboardMembrane',hit('membrane',64,6,lambda:page.keyboard.press('j')))
        stop=page.locator('.app-controls button[title="Stop"]')
        stop.click()
        expect(rec).to_have_attribute('aria-pressed','false')
        root.locator('.paper-voices').get_by_role('button',name='Noise',exact=True).tap()
        before=mark();audition.tap()
        wait(lambda:next((r for r in observe_since(before) if r['kind']=='event' and r['event']['eventKind']==17 and r['event'].get('targetId')==5),None))
        assert page.evaluate("document.activeElement.matches('.drum-root button.vc-trigger-sm[data-voice=noise]')")
        keyboard_mark=mark();page.keyboard.press('j');page.wait_for_timeout(650)
        assert not any(r['kind']=='event' and r['event']['eventKind']==17 and r['event'].get('targetId')==6 for r in observe_since(keyboard_mark))
        assert not any(r['kind']=='event' and r['event']['eventKind']==81 for r in observe_since(before))
        log('stopAndAudition',dict(disarmed=True,kitWrites=0,stoppedAuditionNative=True,stoppedAuditionFocusShortcutProtected=True))
        # Arm again and select another authored part (add through normal UI if absent).
        rec.tap();expect(rec).to_have_attribute('aria-pressed','true')
        player2=root.get_by_role('group',name='Sequence 2 player',exact=True)
        if not player2.count():root.get_by_role('combobox',name='Add sequence',exact=True).select_option('click')
        player2.locator('..').locator('.row-name').click()
        expect(rec).to_have_attribute('aria-pressed','false')
        log('partSwitch',dict(disarmed=True))
        assert not proof['errors'] and not proof['external']
    except Exception as exc:
        proof['issues'].append({'error':str(exc),'trace':traceback.format_exc()})
        page.screenshot(path=str(out/'held.png'))
        (out/'held-dom.txt').write_text(page.locator('body').inner_text())
    finally:
        proof['raw']=rows(); (out/'proof.json').write_text(json.dumps(proof,indent=2)); context.close(); browser.close()
finally: server.shutdown()
raise SystemExit(1 if proof['issues'] or proof['errors'] or proof['external'] else 0)
