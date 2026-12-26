import assert from 'node:assert/strict';

export async function compareMigratedPreset(browser, base) {
  const product = await loadAndPlay(browser, base, 'core-product');
  const reference = await loadAndPlay(browser, base, 'web-ts');
  assert.deepEqual(product, reference);
  console.log('String Waves matched across both browser engines');
}

async function loadAndPlay(browser, base, engine) {
  const url = new URL(base);
  url.search = new URLSearchParams({ engine, engineAB: '1', localPresets: '1' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    // Use the same seed bucket without stopping the reference scheduler.
    await page.clock.install({ time: new Date('2026-12-13T00:02:00Z') });
    await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    await page.locator('button[title="Presets"]').click();
    await page.locator('button[title="Load String Waves"]').click();
    await page.locator('.snowflake-preset-loader').waitFor({ state: 'hidden' });
    await page.locator('button[title="Advanced Mode"]').click();
    await page.locator('.app-tab-bar button').filter({ hasText: /Synth\s*$/ }).first().click();
    const synth = page.locator('.synth-root');
    for (const [part, mode, source] of [[5, 'chords', 'pad1'], [6, 'notes', 'lead1']]) {
      await synth.locator('.seq-slot-strip .seq-tab').nth(part - 1).locator(':scope > span').click();
      await synth.locator('[data-random-mode="' + mode + '"]').waitFor();
      assert.equal(await synth.getByLabel('Seq ' + part + ' source').inputValue(), source);
    }
    await page.evaluate(async engine => {
      const core = engine === 'core-product';
      const host = core ? (await import('/src/audio/coreProductEngineHost.ts')).coreProductEngineHost
        : (await import('/src/audio/reference/webTs/engine.ts')).audioEngine;
      const { RETIRED_ARRANGEMENT_STATE_KEYS } = await import('/src/ui/state.ts');
      const { CORE_PRODUCT_SOURCE_IDS } = await import('/src/audio/coreProductEvents.ts');
      const events = [];
      if (core) {
        host.subscribeRecordedNoteCapture(batch => {
          if (batch.overflowCount || batch.error) throw Error(batch.error || 'Capture overflow');
          for (const e of batch.events) events.push([e.source, e.sourceId, e.pitch]);
        });
      } else {
        const target = host.randomParts.host;
        const play = target.play;
        target.play = (source, pitch, ...args) => {
          events.push([source === 'pad1' ? 'randomChords' : 'randomNotes', CORE_PRODUCT_SOURCE_IDS[source], pitch]);
          play(source, pitch, ...args);
        };
      }
      window.presetCheck = {
        host, events,
        read() {
          const state = core ? host.latestSliderState : host.sliderState;
          const { currentBucket, harmonyState: h } = host.getState();
          return {
            currentBucket, root: h.effectiveRoot, scale: h.scaleFamily.name,
            chord: h.currentChord.midiNotes,
            retired: RETIRED_ARRANGEMENT_STATE_KEYS.filter(key => key in state),
            parts: [5, 6].map(n => {
              const k = 'synthEuclid' + n;
              const { mode, partId } = state.synthSequencerFaces.slots[n - 1];
              return { mode, partId, enabled: state[k + 'Enabled'], source: state[k + 'Source'], generator: state[k + 'RandomMode'] };
            }),
          };
        },
      };
    }, engine);
    await page.locator('.app-controls button[title="Start"]').click();
    await page.waitForFunction(() => {
      const state = window.presetCheck.host.getState();
      return state.isRunning && state.harmonyState?.currentChord?.midiNotes?.length;
    });
    const data = await page.evaluate(() => window.presetCheck.read());
    console.log(engine, JSON.stringify(data));
    assert.deepEqual(data.retired, []);
    assert.ok(data.parts.every(p => p.mode === 'random' && p.enabled && p.partId));
    assert.notEqual(data.parts[0].partId, data.parts[1].partId);
    for (const [lane, source, target] of [[4, 'randomChords', 1], [5, 'randomNotes', 3]]) {
      const request = { sessionToken: source, source, sourceLaneIndex: lane, targetLaneIndex: lane,
        policy: 'rolling', mode: 'replace', durationBeats: 16, beatsPerBar: 4, gridSteps: 16 };
      if (engine === 'core-product') await page.evaluate(request =>
        window.presetCheck.host.setRecordedNoteCapture({ ...request, action: 'start', enabled: true }), request);
      await page.waitForFunction(source => window.presetCheck.events.some(e => e[0] === source), source, { timeout: 42000 });
      if (engine === 'core-product') await page.evaluate(request =>
        window.presetCheck.host.setRecordedNoteCapture({ ...request, action: 'cancel', enabled: false }), request);
      const notes = await page.evaluate(source => window.presetCheck.events.filter(e => e[0] === source), source);
      console.log(engine, source, notes.slice(0, 3));
      assert.ok(notes.every(([, route, midi]) => route === target && midi > 0 && midi <= 127));
    }
    assert.deepEqual(errors, []);
    return data;
  } catch (error) {
    console.error(engine, errors, await page.evaluate(() => window.presetCheck?.events.slice(-5)));
    throw error;
  } finally { await page.close(); }
}
