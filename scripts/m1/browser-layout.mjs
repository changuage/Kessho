import assert from 'node:assert/strict';

// Dispatch moves and cancellation in one frame, before the queued change
// reaches React. The rendered edges and accessibility values must agree.
async function checkRange(density, touch) {
  const edges = density.locator('.sl-slider-edge');
  const read = () => edges.evaluateAll(nodes => nodes.map(el => Number(el.getAttribute('aria-valuenow'))));
  const settle = () => density.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const drag = async (side, delta, end) => {
    await density.locator('.sl-slider-rail').evaluate((rail, { side, delta, end, touch }) => {
      const rect = rail.getBoundingClientRect();
      const start = Number(rail.querySelectorAll('.sl-slider-edge')[side].getAttribute('aria-valuenow'));
      const send = (type, pct) => rail.dispatchEvent(new PointerEvent(type, {
        pointerId: 71, pointerType: touch ? 'touch' : 'mouse', isPrimary: true,
        bubbles: true, cancelable: true, clientX: rect.left + rect.width * pct / 100, clientY: rect.top + 10,
      }));
      send('pointerdown', start);
      send('pointermove', start + delta / 2);
      send(end, end === 'pointerup' ? start + delta : 0);
    }, { side, delta, end, touch });
    await settle();
  };
  await edges.last().press('End');
  await edges.first().press('Home');
  await drag(0, 20, 'pointerup');
  await drag(1, -20, 'pointerup');
  const saved = await read();
  assert.ok(Math.abs(saved[0] - 20) < 2 && Math.abs(saved[1] - 80) < 2, 'Wrong final range ' + saved);
  for (const [side, end] of [[0, 'pointercancel'], [1, 'lostpointercapture']]) {
    await drag(side, side ? -30 : 30, end);
    assert.deepEqual(await read(), saved, 'Cancelled range was saved');
    const visual = await edges.evaluateAll(nodes => nodes.map(el => parseFloat(el.style.left)));
    assert.ok(visual.every((v, i) => Math.abs(v - saved[i]) < 0.1), 'Stale preview ' + visual + ' vs ' + saved);
  }
  console.log('Dual slider final release, cancellation and lost capture passed', touch ? 'touch' : 'mouse', saved);
}

// Check the actual panels in both input modes. Resize the same live app so an
// inspector cannot appear to survive a resize by silently starting a new page.
export async function checkBrowserLayout(page, vp, capture) {
  const widths = vp.hasTouch ? [320, 380, 600] : [900, 1024, 1280, 1500];
  const errors = [];
  page.setDefaultTimeout(10000);
  const tab = async name => {
    await page.locator('.app-tab-bar button', { hasText: new RegExp(name + '\\s*$') }).first().click();
  };
  const button = (root, name) => root.getByRole('button', { name, exact: true });
  const inspect = async (label, surface) => {
    await surface.waitFor();
    for (const width of widths) {
      await page.setViewportSize({ width, height: vp.height });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      const problems = await surface.evaluate((root, touch) => {
        const issues = new Set();
        const bounds = root.getBoundingClientRect();
        const viewport = document.documentElement.clientWidth;
        if (document.documentElement.scrollWidth > viewport + 1) issues.add('page scrolls horizontally');
        if (bounds.left < -1 || bounds.right > viewport + 1) issues.add('panel outside viewport');
        for (const el of root.querySelectorAll('button, select, [role=slider], [role=dialog]')) {
          if (!el.checkVisibility()) continue;
          const box = el.getBoundingClientRect();
          if (!box.width || !box.height) continue;
          const name = el.getAttribute('aria-label') || el.title || el.innerText?.trim().slice(0, 32) || el.className;
          if (!el.closest('.harmony-strip,.palette-row-chips') && (box.left < -1 || box.right > viewport + 1))
            issues.add(name + ' outside viewport');
          if (touch && el.matches('.brain-play,.brain-head button,.brain-actions button,.fifths-key,.sov-step,.sov-name,.sov-btn,.sov-select,.sl-slider-context-panel select,.sl-slider-context-close') &&
            (box.height < 43.9 || box.width < 43.9))
            issues.add(el.className + ' touch area ' + Math.round(box.width) + '×' + Math.round(box.height));
        }
        return [...issues];
      }, vp.hasTouch);
      if (problems.length) errors.push(label + ' ' + width + 'px ' + problems.slice(0, 5).join(', '));
      if (width === vp.width) {
        await surface.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await capture(label, surface);
      }
    }
    await page.setViewportSize({ width: vp.width, height: vp.height });
  };

  await tab('Global');
  const harmony = page.locator('.harmony-workspace');
  await button(harmony, 'All moves').click();
  await button(harmony, 'Arrange').click();
  await inspect('harmony-arrange', harmony);

  await tab('Synth');
  const synth = page.locator('.synth-root:visible');
  await button(synth, 'Part').first().click();
  const slots = synth.locator('.seq-slot-strip:visible .seq-tab:visible > span');
  await slots.nth(5).click();
  const type = synth.getByRole('group', { name: 'Seq 6 type', exact: true });
  await button(type, 'Random').click();
  await button(synth.getByRole('group', { name: 'Seq 6 random mode' }), 'Notes').click();
  const random = synth.locator('.random-slot-surface:visible');
  const density = random.locator('.sl-slider').filter({ hasText: 'Note Density' }).first();
  const rail = density.getByRole('slider', { name: 'Note Density', exact: true });
  await rail.press('Home');
  const min = await rail.getAttribute('aria-valuenow');
  await rail.press('ArrowRight');
  assert.ok(Number(await rail.getAttribute('aria-valuenow')) > Number(min), 'Density key did not move');
  await density.locator('.sl-slider-mode').click();
  await checkRange(density, vp.hasTouch);
  const config = density.locator('.sl-slider-context-button');
  const dialog = density.getByRole('dialog');
  await config.click();
  await dialog.waitFor();
  const sharedSource = dialog.locator('.modulation-source');
  await sharedSource.waitFor();
  const source = sharedSource.getByRole('combobox').first();
  const originalMode = await source.inputValue();
  assert.ok(originalMode, 'Missing shared source controls');
  const selectedMode = originalMode === 'shape' ? 'walk' : 'shape';
  await source.selectOption(selectedMode);
  await inspect('random-mod', dialog);
  const settings = () => density.locator('.sl-slider-edge').evaluateAll(nodes =>
    nodes.map(el => [el.getAttribute('aria-label'), el.getAttribute('aria-valuenow')]));
  const before = await settings();
  assert.ok(before.length >= 2, 'Expected a modulation range');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.ok(await config.evaluate(el => el === document.activeElement), 'Lost focus after closing Mod');
  await slots.nth(0).click();
  await slots.nth(5).click();
  const modes = synth.getByRole('group', { name: 'Seq 6 random mode' });
  await button(modes, 'Chords').click();
  await button(modes, 'Notes').click();
  await config.click();
  await dialog.waitFor();
  assert.equal(await source.inputValue(), selectedMode, 'Source changed after switching parts');
  assert.deepEqual(await settings(), before, 'Reopening another part changed the saved range');
  await source.selectOption(originalMode);
  await button(dialog, 'Done').click();
  await button(synth, 'Overview').first().click();
  const overview = synth.locator('.sov:visible');
  await overview.waitFor();
  const rows = overview.locator('.sov-row');
  assert.equal(await rows.count(), 6);
  for (const [index, player] of [[0, 'euclid'], [1, 'anchorWalker'], [2, 'orbit'], [3, 'random']]) {
    const row = rows.nth(index);
    const settings = row.locator('.sov-summary');
    const compact = await settings.isVisible();
    if (compact) await settings.click();
    await row.locator('select[aria-label$=" type"]').selectOption(player);
    if (player === 'random') await row.locator('select[aria-label$=" random mode"]').selectOption('chords');
    if (compact) await settings.click();
  }
  const first = rows.first();
  const picker = first.locator('select[aria-label$=" visible triggers"]');
  if (await picker.isVisible()) {
    await picker.selectOption({ index: 1 });
    const target = first.locator('.sov-step').first();
    const label = await target.getAttribute('aria-label');
    const value = await target.getAttribute('aria-pressed');
    await target.click();
    await picker.selectOption({ index: 0 });
    await first.locator('[aria-label$=" trigger 1"]').waitFor();
    await picker.selectOption({ index: 1 });
    assert.equal(await target.getAttribute('aria-label'), label);
    assert.notEqual(await target.getAttribute('aria-pressed'), value);
    await target.click();
    await picker.selectOption({ index: 0 });
  }
  for (const [index, kind] of ['euclid', 'anchorWalker', 'orbit', 'random', null, 'random'].entries()) {
    if (!kind) continue;
    const row = rows.nth(index);
    assert.equal(await row.locator('.sov-variation').count(), Number(kind === 'euclid'));
    assert.equal(await row.locator('.sov-macro').count(), Number(kind !== 'euclid'));
    assert.equal(await row.locator('.sov-recent, .sov-steps').count(), 1);
    if (kind !== 'anchorWalker') assert.equal(await row.locator('.sov-steps').count(), Number(kind === 'euclid'));
  }
  await inspect('synth-overview', overview);
  const height = (await overview.boundingBox()).height;
  console.log('Mixed Overview height at ' + vp.width, height);
  if (height > vp.height) errors.push('Six synth parts need ' + height + 'px at ' + vp.width);
  await tab('Drums');
  const drums = page.locator('.drum-root:visible');
  await button(drums, 'Overview').first().click();
  const kits = drums.locator('.sov:visible');
  await kits.waitFor();
  assert.equal(await kits.locator('.sov-row').count(), 6);
  await inspect('drums-overview', kits);
  await tab('Patch');
  const midi = page.locator('.midi-page-header');
  const learn = button(midi, 'Learn Off');
  await learn.click();
  await page.locator('.midi-learn-bar[role="status"]').getByText('No MIDI input connected').waitFor();
  assert.equal(await learn.getAttribute('aria-pressed'), 'false', 'Unavailable MIDI input must not arm Learn');
  assert.equal(await page.locator('.midi-slider-chip.mapped').count(), 0);
  await learn.click();
  assert.deepEqual(errors, [], 'Layout errors at ' + widths.join(', ') + 'px\n' + errors.join('\n'));
  console.log('Panel fit and Random inspector passed at ' + widths.join(', ') + 'px');
}
