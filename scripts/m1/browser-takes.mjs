import assert from 'node:assert/strict';

export async function checkBrowserTakes(page, vp, capture) {
  page.setDefaultTimeout(12500);
  const synth = page.locator('.synth-root');
  const button = (parent, name) => parent.getByRole('button', { name, exact: true });
  const click = name => button(synth, name).click();
  const open = () => page.locator('.app-tab-bar button').filter({ hasText: /Synth\s*$/ }).first().click();
  const slot = n => synth.locator('.seq-slot-strip .seq-tab').nth(n - 1).locator(':scope > span').click();
  const strip = synth.locator('.recorded-note-capture');
  const dest = strip.getByLabel('Destination variation');
  const lane = synth.getByTestId('notes-lane');
  const keys = synth.locator('.take-keyboard');
  const status = strip.locator('.live-overdub-status');
  const bar = page.getByRole('navigation', { name: 'Harmony and sequencers' });
  const take = name => button(strip, name).click();
  const snapshot = () => lane.locator('.notes-cell').evaluateAll(nodes => nodes.map(n => n.getAttribute('aria-label')));
  const checkFit = async panel => {
    const bad = await panel.evaluate((container) => {
      const nodes = [container, ...container.querySelectorAll('button,select')];
      return nodes.filter(node => {
        const { x, right, width } = node.getBoundingClientRect();
        return width && (x < -1 || right > innerWidth + 1);
      }).map(node => node.className);
    });
    assert.deepEqual(bad, []);
  };
  const waitForTake = async name => {
    await button(strip, name).waitFor({ timeout: 35000 }).catch(async error => {
      throw Error(error.message + ' / ' + await strip.innerText());
    });
    assert.ok(await button(strip, name).isEnabled(), await strip.innerText());
    assert.equal(await strip.getByRole('progressbar').getAttribute('aria-valuenow'), '100');
    const path = await strip.locator('.take-timeline path').getAttribute('d');
    assert.equal(path.match(/M/g)?.length, parseInt(await status.innerText(), 10));
    assert.doesNotMatch(path, /NaN|Infinity/);
    await checkFit(strip);
    console.log(vp.width, name, await status.innerText());
  };
  const play = async note => {
    await strip.getByText(/^\d+ notes?$/).waitFor().catch(async error => {
      throw Error(error.message + ' / ' + await synth.locator('.sequencer-panel').innerText().then(s => s.slice(0, 240)));
    });
    if (vp.hasTouch) await keys.locator('.synth-keyboard-key').filter({ hasText: note }).tap();
    else await page.keyboard.press(note === 'C4' ? 'a' : 'd', { delay: 100 });
  };
  const listen = async part => {
    const playTake = button(synth, 'Play ' + part + 'B');
    if (await playTake.isVisible()) await playTake.click();
    await synth.locator('[aria-label="Variation B, playing"]').waitFor();
    await lane.locator('.notes-cell[aria-current="step"]').first().waitFor({ timeout: 30000 });
  };
  const selected = id => synth.locator('.seq-variation-strip [aria-selected=true][aria-label^="Variation ' + id + '"]').waitFor();
  page.on('console', message => {
    if (message.type() === 'error') console.error(vp.width, message.text().slice(0, 250));
  });
  await open();
  if (process.env.KESSHO_TAKE_FLOW === 'retry') {
    await button(synth, 'Overview').first().click();
    const row = synth.locator('.sov-row').nth(1);
    await row.getByRole('button', { name: /^Record / }).click();
    await row.locator('.take-keyboard').waitFor();
    await checkFit(strip);
    await checkFit(keys);
    await dest.selectOption('B');
    await strip.getByLabel('Take length').selectOption('4');
    await take('Start');
    await strip.getByText('No notes', { exact: true }).waitFor({ timeout: 20000 });
    assert.ok(await button(strip, 'Keep take').isDisabled());
    assert.equal(await strip.locator('.take-timeline path').count(), 0);
    await take('Again');
    await play('C4');
    // One horizontal note has zero geometric height before its stroke.
    // Check the painted viewport here and the path data in waitForTake.
    await strip.locator('.take-timeline svg').waitFor();
    await button(bar, 'Harmony').click();
    const indicator = bar.getByRole('button', { name: 'Synth', exact: true });
    await bar.locator('[aria-label="Synth"][data-take="Take ready"]').waitFor({ timeout: 20000 });
    await indicator.click();
    await waitForTake('Keep take');
    assert.equal(await dest.inputValue(), 'B');
    assert.equal(await strip.locator('.take-range').innerText(), 'C4');
    assert.match(await strip.innerText(), /Part 2/);
    await take('Keep take');
    await button(synth, 'Undo recording · 2B').waitFor({ timeout: 35000 });
    await button(synth, 'Part').first().click();
    await slot(2);
    await selected('B');
    await lane.locator('[aria-label*="C4"]').first().waitFor();
    await click('Undo recording · 2B');
    await selected('A');
    console.log(vp.width, 'Overview empty take, Again, Harmony return, Keep in B and Undo in Part passed');
    return;
  }
  await slot(1);
  await click('Record');
  await keys.waitFor();
  await checkFit(strip);
  await checkFit(keys);
  await capture('record-keys', synth.locator('.take-panel'));
  await dest.selectOption('B');
  await strip.getByLabel('Take length').selectOption('4');
  await take('Start');
  await play('C4');
  await waitForTake('Keep take');
  assert.equal(await strip.locator('.take-range').innerText(), 'C4');
  await capture('record-ready', strip);
  await take('Keep take');
  await selected('B');
  await listen(1);
  console.log(vp.width, 'Recorded B is playing');
  const first = await snapshot();
  assert.ok(first.some(note => note.includes('C4')), JSON.stringify(first));
  await click('Record');
  assert.equal(await dest.inputValue(), 'B');
  await take('Next bar');
  await play('E4');
  await waitForTake('Replace B');
  assert.equal(await strip.locator('.take-range').innerText(), 'E4');
  await take('Replace B');
  await button(synth, 'Undo recording · 1B').waitFor();
  const second = await snapshot();
  assert.ok(second.some(note => note.includes('E4')) && !second.some(note => note.includes('C4')), JSON.stringify(second));
  await button(bar, 'Harmony').click();
  await button(bar, 'Synth').click();
  await click('Undo recording · 1B');
  console.log(vp.width, 'Undo after Harmony round trip');
  await strip.waitFor({ state: 'hidden' });
  await lane.locator('[aria-label*="C4"]').first().waitFor();
  assert.deepEqual(await snapshot(), first);
  await click('Record');
  await take('Next bar');
  await take('Discard');
  await strip.waitFor({ state: 'hidden' });
  assert.deepEqual(await snapshot(), first);
  console.log(vp.width + 'px Steps Record, occupied B replacement, Undo and Discard passed');

  // Load a real bundled preset from the local library in a fresh audio context.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('button[title="Presets"]').click();
  await page.locator('button[title="Load String Waves"]').click();
  await page.locator('.snowflake-preset-loader').waitFor({ state: 'hidden' });
  await page.locator('button[title="Advanced Mode"]').click();
  await open();
  const prints = [];
  for (const [part, mode, source] of [[5, 'chords', 'pad1'], [6, 'notes', 'lead1']]) {
    await slot(part);
    const generator = synth.locator('[data-random-mode="' + mode + '"]');
    await generator.waitFor();
    await click('Print');
    await dest.selectOption('B');
    await strip.getByLabel('Take length').selectOption('16');
    await checkFit(strip);
    await strip.getByRole('button', { name: /^(Start|Next bar)$/ }).click();
    await slot(2);
    const visit = part === 5 ? 'Harmony' : 'Drums';
    await button(bar, visit).click();
    const indicator = bar.locator('[aria-label="Synth"]');
    await bar.locator('[aria-label="' + visit + '"][aria-current]').waitFor();
    assert.equal(await indicator.getAttribute('data-take'), 'Printing');
    await bar.locator('[aria-label="Synth"][data-take="Take ready"]').waitFor({ timeout: 35000 });
    await indicator.click();
    await waitForTake('Keep take');
    console.log(vp.width, 'Print completed on ' + visit);

    await capture('print-' + mode, strip);
    await take('Keep take');
    await button(synth, 'Undo print · ' + part + 'B').waitFor({ timeout: 35000 });
    await slot(part);
    await selected('B');
    assert.equal(await synth.getByLabel('Seq ' + part + ' source').inputValue(), source);
    await slot(1);
    await slot(part);
    await selected('B');
    await listen(part);
    console.log(vp.width, mode, 'B is playing');
    if (!vp.hasTouch) {
      // Copy a real printed chord to a silent cell, keeping every note's route.
      const cells = lane.locator('.notes-cell');
      const original = await snapshot();
      const from = original.findIndex(label => !label.includes(', rest'));
      const to = original.findIndex(label => label.includes(', rest'));
      assert.ok(from >= 0 && to >= 0, JSON.stringify(original));
      await cells.nth(from).click();
      await button(lane, 'Copy').click();
      await cells.nth(to).click();
      await button(lane, 'Paste').click();
      await button(lane, 'Close').click();
      assert.ok(!(await snapshot())[to].includes(', rest'));
    }
    const recorded = await snapshot();
    assert.ok(recorded.length);
    prints.push({ part, source, recorded });
    if (vp.hasTouch) {
      await click('Undo print · ' + part + 'B');
      // An active variation hands off at the musical boundary. At 60 BPM
      // a complete 16-beat pass can exceed the normal interaction timeout.
      await generator.waitFor({ timeout: 35000 });
      console.log(vp.width, mode, 'generator restored');
    }
  }
  console.log(vp.width + 'px String Waves generator Print and routing passed');
  if (vp.hasTouch) return;

  // Persist both printed variations through the same Save As action as a user.
  // Local presets are isolated to the ephemeral Playwright browser context.
  const name = 'Printed Waves';
  await page.locator('.app-tab-bar button').filter({ hasText: /Global\s*$/ }).first().click();
  const presets = page.locator('select[title="Select preset"]').first();
  const heading = page.getByText('State Presets', { exact: true });
  await heading.waitFor();
  if (!await presets.isVisible()) await heading.click();
  await presets.selectOption('String Waves');
  await page.locator('button[title="Save current state as String Waves"]').click();
  const input = page.getByPlaceholder('New preset name');
  await input.fill(name);
  await button(page, 'Save As').click();
  await input.waitFor({ state: 'hidden' });
  const result = await page.evaluate(async name => {
    const { loadActiveStatePresetStorePresetByName } = await import('/src/presets/statePresetRuntime.ts');
    const { encodeStateToUrl } = await import('/src/ui/state.ts');
    const { CORE_PRODUCT_SOURCE_IDS } = await import('/src/audio/coreProductEvents.ts');
    const state = (await loadActiveStatePresetStorePresetByName(name))?.state;
    if (!state) throw Error('Missing local preset ' + name);
    const routes = [4, 5].map(i => {
      const bank = state.synthSequenceVariationBanks?.[i];
      const notes = bank?.variations.B?.cells.flatMap(c => c.chord?.notes ?? []) ?? [];
      return {
        id: state.synthSequencerFaces.slots[i].partId, mode: state.synthSequencerFaces.slots[i].mode,
        play: bank?.playVariation, destinations: [...new Set(notes.map(note => note.destination))],
        expected: CORE_PRODUCT_SOURCE_IDS[state['synthEuclid' + (i + 1) + 'Source']],
        generator: state['synthEuclid' + (i + 1) + 'RandomMode'],
      };
    });
    return { routes, query: encodeStateToUrl(state) };
  }, name);
  console.log('Saved routes', result.routes);
  assert.notEqual(result.routes[0].id, result.routes[1].id);
  for (const [index, route] of result.routes.entries()) {
    assert.equal(route.mode, 'euclid');
    assert.equal(route.play, 1);
    assert.deepEqual(route.destinations, [route.expected]);
    assert.equal(route.generator, index ? 'notes' : 'chords');
  }
  // Serve the long state URL in the tab so it is independent of the dev
  // server's HTTP header limit. Reload through the normal app startup path.
  await page.evaluate(query => history.replaceState(null, '', '?localPresets=1&engine=core-product&' + query), result.query);
  const html = await (await page.request.get(new URL('/', page.url()).href)).text();
  await page.route(url => url.searchParams.has('synthSequenceVariationBanks'),
    route => route.fulfill({ contentType: 'text/html', body: html }), { times: 1 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('button[title="Advanced Mode"]').click();
  await open();
  for (const { part, source, recorded } of prints) {
    await slot(part);
    await selected('B');
    assert.equal(await synth.getByLabel('Seq ' + part + ' source').inputValue(), source);
    assert.deepEqual(await snapshot(), recorded);
  }
  console.log('Local Save As and share reload retained both B variations, notes and destinations');
}
