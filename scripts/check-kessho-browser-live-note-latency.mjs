#!/usr/bin/env node
import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { buildGraphCapturePreviewBundle, capturePreviewOutDir, loadPlaywright, lowNoisePatch, startPreview, withQuery } from './lib/browserProductRuntime.mjs';
import { writeJsonReport, writeMarkdownReport } from './product-core/lib/reporting.mjs';

// This silent, parallel tap lives only in the instrumented browser. The timestamp
// is the first non-silent frame, independent of when the main thread reads it.
const processor = `
class OnsetMeter extends AudioWorkletProcessor {
  constructor() {
    super();
    this.waiting = false;
    this.quiet = 0;
    this.port.onmessage = () => { this.waiting = true; };
  }
  process(inputs) {
    const channels = inputs[0];
    if (!channels.length) return true;
    for (let i = 0; i < channels[0].length; i++) {
      if (Math.abs(channels[0][i]) <= 0.0001 && Math.abs(channels[1]?.[i] ?? 0) <= 0.0001) {
        this.quiet++;
        if (this.waiting && this.quiet >= sampleRate * 0.05) {
          this.waiting = false;
          this.armed = true;
          this.port.postMessage({ ready: true });
        }
      } else {
        this.quiet = 0;
        if (this.armed) {
          this.armed = false;
          this.port.postMessage({ frame: currentFrame + i });
        }
      }
    }
    return true;
  }
}
registerProcessor('onset-meter', OnsetMeter);`;

// With six musical parts sounding continuously there is no silent reference.
// Measure trusted input → dispatch and the processor's own render windows.
const tempoTake = process.env.KESSHO_LATENCY_TAKE === '1';
const sixParts = tempoTake || process.env.KESSHO_LATENCY_SIX_PARTS === '1';
const { normalizeSynthSequencerFaceState } = await tsImport('../src/ui/sequencer/sequencerModeTypes.ts', import.meta.url);

function sixPartPatch() {
  const patch = {
    synthEuclideanMasterEnabled: true, synthEuclidClockSource: 'globalBeat',
    transportPrimaryClock: 'bpm', sequencerMasterBPM: 120, synthEuclidBaseBPM: 120,
    padEnabled: true, lead2Enabled: true, padLevel: .35, lead2Level: .35,
  };
  for (const [index, hits] of [5, 6, 4, 7, 5, 8].entries()) {
    const key = 'synthEuclid' + (index + 1);
    patch[key + 'Enabled'] = true;
    patch[key + 'Source'] = ['pad1', 'lead1', 'lead2'][index % 3];
    patch[key + 'Steps'] = 16;
    patch[key + 'Hits'] = hits;
    patch[key + 'Rotation'] = index;
    patch[key + 'Level'] = .4;
  }
  return patch;
}

function installMeter(loaded) {
  let product;
  let input;
  let tap;
  const OriginalNode = window.AudioWorkletNode;
  window.AudioWorkletNode = class extends OriginalNode {
    constructor(...args) {
      super(...args);
      if (args[1] !== 'kessho-core-product') return;
      product = this;
      const send = this.port.postMessage.bind(this.port);
      this.port.postMessage = (data, ...rest) => {
        if (input && input.posted === undefined) {
          const noteOn = (e) => e?.eventKind === 16 && (e.value & 240) === 144 && e.value3 > 0;
          if (noteOn(data.event) || data.events?.some(noteOn)) {
            input.posted = performance.now();
            if (loaded) window.noteMeter.result = { dispatchMs: input.posted - input.start };
          }
        }
        send(data, ...rest);
      };
    }
  };
  function record(event) {
    if (!event.isTrusted || !product) return;
    if (event.type === 'keydown' ? event.code !== 'KeyA' || event.repeat
      : !event.target.closest('.synth-keyboard-key')) return;
    input = { start: performance.now(), frame: Math.round(product.context.currentTime * product.context.sampleRate) };
  }
  window.addEventListener('keydown', record, true);
  window.addEventListener('pointerdown', record, true);
  window.noteMeter = {
    async connect(source) {
      const ctx = product.context;
      if (loaded) {
        this.windows = [];
        this.clocks = [];
        product.port.addEventListener('message', ({ data }) => {
          if (data.type === 'recorded-capture-batch') {
            const b = data.batch;
            this.clocks.push({ beat: b.clockBeat - b.originBeat, bpm: b.clockBpm, phase: b.phase,
              overflow: b.overflowCount, time: b.clockContextTime });
          }
          if (data.type !== 'telemetry') return;
          const t = data.telemetry;
          // More than one consumer can request the same completed render.
          if (this.windows.at(-1)?.frame === t.absoluteSampleTime) return;
          this.windows.push({
            bpm: t.transportBpm,
            frame: t.absoluteSampleTime, hits: t.synthSequencerHitCounts,
            cpu: t.renderCpuPercent, peak: t.renderCpuPeakPercent, missed: t.missedQuantumCount,
          });
        });
        product.port.postMessage({ type: 'enablePerf', enabled: true });
        return { sampleRate: ctx.sampleRate, baseLatency: ctx.baseLatency, outputLatency: ctx.outputLatency };
      }
      const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
      tap = new OriginalNode(ctx, 'onset-meter');
      product.connect(tap);
      tap.connect(ctx.destination);
      tap.port.onmessage = ({ data }) => {
        if (data.ready) this.ready = true;
        else if (!input || input.posted === undefined) this.error = 'Audio before matching live note dispatch';
        else this.result = {
          dispatchMs: input.posted - input.start,
          renderMs: (data.frame - input.frame) * 1000 / ctx.sampleRate,
          receiptMs: performance.now() - input.start,
        };
      };
      return { sampleRate: ctx.sampleRate, baseLatency: ctx.baseLatency, outputLatency: ctx.outputLatency };
    },
    arm() {
      this.result = this.error = input = null;
      this.ready = loaded;
      if (!loaded) tap.port.postMessage('arm');
    },
  };
}

function stats(rows, key) {
  const values = rows.map(r => r[key]).sort((a, b) => a - b);
  assert(values.every(x => Number.isFinite(x) && x >= 0), 'Invalid ' + key + ': ' + values);
  const at = p => Number(values[Math.ceil(values.length * p) - 1].toFixed(3));
  return { p50: at(0.5), p95: at(0.95), max: at(1) };
}

async function measure(browser, url, modulation, count) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(10000);
  try {
    await page.addInitScript(installMeter, sixParts);
    await page.goto(withQuery(url, { parity: '1' }), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__kesshoProductRuntimeProbe?.startState !== undefined);
    await page.evaluate(async ({ patch, modulation }) => {
      const probe = window.__kesshoProductRuntimeProbe;
      const setup = { activeTab: 'synth', statePatch: patch };
      if (modulation) {
        await probe.configureRuntimeWalk({ ...setup, key: 'lead1Level', range: { min: 0.45, max: 0.95 } });
      } else await probe.startState(setup);
    }, { modulation, patch: {
      ...lowNoisePatch(), leadEnabled: true, lead1Attack: 0.001, lead1Release: 0.01,
      lead1Level: 0.7, synthLevel: 0.8, masterVolume: 0.7, randomWalkMode: 'globalWalk',
      randomWalkSpeed: 4.5, synthEuclid5Enabled: false, synthEuclid6Enabled: false,
      synthSequencerFaces: normalizeSynthSequencerFaceState({ version: 2,
        slots: Array.from({ length: 6 }, (_, index) => ({ mode: 'euclid', partId: index + 1 })),
      }),
      ...(sixParts ? sixPartPatch() : {}),
    } });
    if (tempoTake) {
      await page.locator('.synth-root .seq-slot-strip .seq-tab').nth(1).locator(':scope > span').click();
      await page.locator('.synth-root').getByRole('button', { name: 'Record', exact: true }).click();
      await page.getByLabel('Take length').selectOption('16');
      await page.getByLabel('Destination variation').selectOption('B');
    } else {
      const toggle = page.locator('.synth-keyboard-toggle');
      await toggle.waitFor();
      if (!await page.locator('.synth-keyboard-panel').isVisible()) await toggle.click();
      await page.locator('.synth-keyboard-source-btn').filter({ hasText: /^Lead 1$/ }).click();
    }
    const key = page.locator('.synth-keyboard-key').filter({
      has: page.locator('.synth-keyboard-key-shortcut').filter({ hasText: /^A$/ }),
    });
    await key.scrollIntoViewIfNeeded();
    const audio = await page.evaluate(source => window.noteMeter.connect(source), processor);
    if (sixParts) {
      await page.waitForTimeout(2000);
      await page.evaluate(() => {
        window.noteMeter.windows.length = 0;
        window.noteMeter.timer = setInterval(() => window.__kesshoProductRuntimeProbe.readProductStateProbe(), 250);
      });
    }
    if (tempoTake) {
      const strip = page.locator('.recorded-note-capture');
      await strip.getByRole('button', { name: 'Next bar' }).click();
      await strip.getByText(/^0 notes$/).waitFor();
    }
    const positions = new Set();
    const groups = { keyboard: [], pointer: [] };
    for (let n = -2; n < count * 2; n++) {
      const type = n % 2 === 0 ? 'keyboard' : 'pointer';
      if (sixParts) await page.waitForTimeout(120);
      await page.evaluate(async changeTempo => {
        const meter = window.noteMeter;
        const clock = meter.clocks?.at(-1);
        if (changeTempo && clock?.phase === 'recording') {
          const bpm = clock.beat >= 7 ? 144 : clock.beat >= 1 ? 90 : 120;
          if (clock.bpm !== bpm && meter.requested !== bpm) {
            meter.requested = bpm;
            await window.__kesshoProductRuntimeProbe.applyStatePatch({ patch: { sequencerMasterBPM: bpm } });
          }
        }
        meter.arm();
      }, tempoTake);
      await page.waitForFunction(() => window.noteMeter.ready, null, { timeout: 3000 });
      if (type === 'keyboard') await page.keyboard.down('KeyA');
      else {
        const box = await key.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.8);
        await page.mouse.down();
      }
      try {
        await page.waitForFunction(() => window.noteMeter.result || window.noteMeter.error, null, { timeout: 2000 });
        const row = await page.evaluate(() => {
          if (window.noteMeter.error) throw Error(window.noteMeter.error);
          return window.noteMeter.result;
        });
        if (n >= 0) groups[type].push(row);
      } finally {
        if (type === 'keyboard') await page.keyboard.up('KeyA');
        else await page.mouse.up();
      }
      if (modulation) {
        const value = await page.evaluate(() => window.__kesshoProductRuntimeProbe.readRuntimeWalkProbe('lead1Level').position);
        if (Number.isFinite(value)) positions.add(value);
      }
    }
    assert(!modulation || positions.size >= 2, 'Lead level modulation did not move');
    if (sixParts) {
      let take;
      if (tempoTake) {
        const strip = page.locator('.recorded-note-capture');
        await strip.getByRole('button', { name: 'Keep take' }).waitFor();
        const clocks = await page.evaluate(() => window.noteMeter.clocks);
        const tempos = [...new Set(clocks.map(c => c.bpm))];
        const last = clocks.at(-1);
        const notes = parseInt(await strip.locator('.live-overdub-status').innerText(), 10);
        take = { tempos, notes, beats: last?.beat, updates: clocks.length };
        console.log('Recorded take', take);
        assert(tempos.join() === '120,90,144' && last.phase === 'ready', 'Unexpected recording clock');
        assert(last.beat >= 16 && last.beat < 16.02 && notes > 1, 'Wrong take length or missing notes');
        assert(clocks.every((c, i) => !c.overflow && (!i || c.beat >= clocks[i-1].beat)), 'Clock regressed or take overflowed');
      }
      const windows = await page.evaluate(() => {
        clearInterval(window.noteMeter.timer);
        return window.noteMeter.windows;
      });
      assert(windows.length > 1, 'No callback measurements');
      const hits = Array.from({ length: 6 }, (_, index) => Math.max(...windows.map(w => w.hits[index] ?? 0)));
      assert(windows.some(w => w.bpm === 120), 'Expected 120 BPM. Observed ' + windows[0].bpm);
      const cpu = stats(windows, 'cpu');
      const peak = stats(windows, 'peak');
      const seconds = +((windows.at(-1).frame - windows[0].frame) / audio.sampleRate).toFixed(2);
      const missed = windows.reduce((total, w) => total + w.missed, 0);
      console.log('Six-part activity', { hits, seconds, cpu, peak, missed, take, windows: windows.length });
      assert(hits.every(x => x > 0) && cpu.max > 0, 'Inactive lane or callback meter');
      return Object.entries(groups).map(([input, rows]) => ({
        input, modulation, audio, positions: positions.size, count: rows.length, dispatch: stats(rows, 'dispatchMs'),
        hits, seconds, cpu, peak, missed, take, windows: windows.length, rows,
      }));
    }
    return Object.entries(groups).map(([input, rows]) => ({
      input, modulation, audio, positions: positions.size, count: rows.length, dispatch: stats(rows, 'dispatchMs'),
      render: stats(rows, 'renderMs'), receipt: stats(rows, 'receiptMs'), rows,
    }));
  } catch (error) {
    console.error('Synth controls', await page.locator('.sequencer-panel').first().innerText({ timeout: 1000 })
      .then(text => text.slice(0, 340), () => 'Unavailable'));
    throw error;
  } finally { await page.close(); }
}

const count = Number(process.env.KESSHO_LATENCY_SAMPLES ?? 30);
assert(Number.isSafeInteger(count) && count > 0);
if (!process.env.KESSHO_BASE_URL) buildGraphCapturePreviewBundle();
const server = process.env.KESSHO_BASE_URL ? { url: process.env.KESSHO_BASE_URL } : await startPreview(4189, capturePreviewOutDir);
const report = { generatedAt: new Date().toISOString(), status: 'running', cases: [] };
const path = 'docs/reports/kessho-browser-live-note-latency' + (tempoTake ? '-tempo-take' : sixParts ? '-six-parts' : '') + '-latest';
let browser;
try {
  const { chromium } = await loadPlaywright();
  browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  report.browser = browser.version();
  for (const modulation of [false, true]) {
    const result = await measure(browser, server.url, modulation, count);
    report.cases.push(...result);
    for (const r of result) console.log(r.input, { modulation, count, dispatch: r.dispatch, ...(r.render && { render: r.render }) });
  }
  report.status = 'pass';
} catch (error) {
  report.status = 'fail';
  report.error = error.message;
  throw error;
} finally {
  await browser?.close();
  await server.stop?.();
  writeJsonReport(path + '.json', report);
  writeMarkdownReport(path + '.md', sixParts ? [
    '# Six-part Synth input and callback timing', '', report.generatedAt + ' · Chromium ' + report.browser + ' · ' + report.status, '',
    'Six 16-step parts share Pad 1, Lead 1 and Lead 2. ' + (tempoTake
      ? 'Part 2 records a 16-beat take as the transport changes from 120 to 90 to 144 BPM. Input continues after review opens.'
      : 'The transport stays at 120 BPM.') + ' Input timing ends at posting the live note to the worklet. Continuous audio precludes the isolated onset measurement.', '',
    '| Input | Lead level | Notes | Dispatch p50 / p95 (ms) | Callback budget p50 / p95 | Overruns |',
    '| --- | --- | ---: | ---: | ---: | ---: |',
    ...report.cases.map(r => '| ' + [r.input, r.modulation ? 'Walk' : 'Off', r.count,
      r.dispatch.p50 + ' / ' + r.dispatch.p95, r.cpu.p50 + '% / ' + r.cpu.p95 + '%', r.missed].join(' | ') + ' |'), '',
    'The worklet times its render calls. Percentages describe the distribution of window averages and depend on browser timer precision. Keyboard and pointer alternate in the same run and share the callback figures.',
    ...report.cases.filter(r => r.input === 'keyboard').map(r => (r.modulation ? 'Walk' : 'Off') + ' recorded ' + r.windows + ' windows over ' + r.seconds + ' s. Peak hit counters by part were ' + r.hits.join(', ') + '. Slowest block used ' + r.peak.max + '% of budget.' + (r.take ? ' Recorded ' + r.take.notes + ' notes over ' + r.take.beats.toFixed(3) + ' beats.' : '')),
    ...(report.error ? ['', report.error] : []),
  ] : [
    '# Browser live note timing', '', report.generatedAt + ' · Chromium ' + report.browser + ' · ' + report.status, '',
    'The Synth keyboard plays isolated Lead 1 notes after warmup. Each attack follows at least 50 ms of silence. The threshold is 0.0001 on either channel. Values are in milliseconds.', '',
    '| Input | Level modulation | Notes | Dispatch p50 / p95 | Render p50 / p95 | Receipt p95 |',
    '| --- | --- | ---: | ---: | ---: | ---: |',
    ...report.cases.map(r => '| ' + [r.input, r.modulation ? 'Walk' : 'Off', r.count, r.dispatch.p50 + ' / ' + r.dispatch.p95,
      r.render.p50 + ' / ' + r.render.p95, r.receipt.p95].join(' | ') + ' |'), '',
    'Dispatch measures browser event handling up to posting the note to the worklet. Render measures the audio clock advance from the event to the first audible frame. Receipt includes the return message to the main thread. These intervals overlap. Physical input, device buffering and speaker latency require separate measurement.',
    ...(report.error ? ['', report.error] : []),
  ]);
}
