// Run against a local Vite server or a deployed branch preview.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
const url = new URL(process.argv[2] ?? 'http://127.0.0.1:5187/');
url.searchParams.set('advanced', '1');
url.searchParams.set('fx', 'texture');
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const p = await browser.newPage({ viewport: { width: 1390, height: 910 }, hasTouch: true });
    const errors = [];
    p.setDefaultTimeout(9000);
    p.on('pageerror', (e) => errors.push(e.message));
    if (engine === chromium)
      await p.addInitScript(() => {
        window.waveformRequests = 0;
        const send = MessagePort.prototype.postMessage;
        MessagePort.prototype.postMessage = function (...args) {
          if (args[0]?.type === 'request-visual-telemetry' && args[0].includeGranularWaveform)
            window.waveformRequests++;
          return send.apply(this, args);
        };
      });
    await p.goto(url.href, { waitUntil: 'domcontentloaded' });
    const button = (name) => p.getByRole('button', { name, exact: true });
    const layout = (name) => p.locator('.cp-fx-tabs').getByRole('button', { name, exact: true }).click();
    const page = (name) => p.locator('.app-tab-bar button').filter({ hasText: name }).click();
    const columns = p.locator('.cp-fx-columns article');
    const handle = (name) => p.locator('.cp-fx-handle[aria-label="' + name + '"]').first();
    const drag = async (n, x, y) => {
      await n.scrollIntoViewIfNeeded();
      const r = await n.boundingBox();
      const a = r.x + r.width / 2,
        b = r.y + r.height / 2;
      await p.mouse.move(a, b);
      await p.mouse.down();
      await p.mouse.move(a + x, b + y, { steps: 5 });
      await p.mouse.up();
    };
    await columns.first().waitFor({ timeout: 20000 });
    assert.equal(await columns.count(), 5);
    await button('Drift').click();
    await button('Fold Drift').click();
    assert.equal(await button('Drift').getAttribute('aria-pressed'), 'true');
    assert.ok(await columns.first().locator('.cp-fx-rails').first().isHidden());
    await button('Expand Drift').click();
    const graph = columns.first().locator('.cp-fx-curve svg');
    const depth = columns.first().locator('.sl-slider-value').first();
    const original = await depth.innerText();
    await drag(graph, 32, -23);
    await p.waitForFunction(
      (v) => document.querySelector('.cp-fx-columns .sl-slider-value').textContent !== v,
      original,
    );
    await button('Edit rack').click();
    await button('Hide EQ 1').click();
    await button('Hide Erosion').click();
    assert.equal(await columns.count(), 3);
    await button('Add EQ 2').click();
    await button('Move EQ 2 left').click();
    assert.ok((await columns.nth(2).innerText()).includes('EQ 2'));
    await button('Add Erosion').click();
    await p.keyboard.press('Escape');
    await layout('Original');
    await p.locator('.dynamics-root').waitFor();
    await layout('Studio');
    assert.equal(await columns.count(), 5);
    assert.equal(await button('Drift').getAttribute('aria-pressed'), 'true');
    await page('Reverb');
    await handle('Size').waitFor();
    const before = await handle('Size').getAttribute('aria-valuenow');
    await drag(handle('Size'), 0, -46);
    assert.ok(Number(await handle('Size').getAttribute('aria-valuenow')) > Number(before));
    const size = await handle('Size').getAttribute('aria-valuetext');
    await p.locator('.cp-fx-rails .sl-slider-mode').first().click();
    const limits = () =>
      p
        .locator('.cp-fx-rails .sl-slider')
        .first()
        .locator('.sl-slider-edge')
        .evaluateAll((nodes) => nodes.map((el) => Number(el.getAttribute('aria-valuenow'))));
    const bounds = await limits();
    assert.equal(bounds.length, 2);
    await handle('Pre-delay').press('ArrowRight');
    const moved = await limits();
    assert.equal(moved[1] - moved[0], bounds[1] - bounds[0]);
    assert.ok(moved[0] > bounds[0]);
    await layout('Original');
    await p.locator('.reverb-root').waitFor();
    await layout('Studio');
    assert.equal(await handle('Size').getAttribute('aria-valuetext'), size);
    await page('Granular');
    await drag(handle('Voice 2 anchor'), 56, 0);
    assert.ok(await button('Voice 2').isVisible());
    const look = handle('Voice 2 lookback');
    const old = Number(await look.getAttribute('aria-valuenow'));
    await drag(look, -35, 0);
    assert.ok(Number(await look.getAttribute('aria-valuenow')) < old);
    await button('Reverse').click();
    assert.equal(await button('Reverse').getAttribute('aria-pressed'), 'true');
    await layout('Original');
    await p.locator('.granular-root').waitFor();
    await layout('Studio');
    if (engine === chromium) {
      const on = p.locator('.cp-fx-global .cp-fx-switch');
      if ((await on.getAttribute('aria-pressed')) === 'false') await on.click();
      const monitor = button('Live buffer');
      if ((await monitor.getAttribute('aria-pressed')) === 'false') await monitor.click();
      await p.locator('button[title=Start]').click();
      await p.locator('button[title=Stop]').waitFor();
      await p.locator('.cp-fx-diagram small').filter({ hasText: 'Live buffer' }).waitFor({ timeout: 15000 });
      await page('Texture');
      await button('Meters').click();
      await p.locator('.cp-fx-meters meter').first().waitFor();
      const requests = await p.evaluate(() => window.waveformRequests);
      assert.ok(requests > 0);
      await page('Reverb');
      await layout('Original');
      await layout('Studio');
      assert.equal(await p.evaluate(() => window.waveformRequests), requests);
      await p.locator('button[title=Stop]').click();
      await button('Character').click();
      await p.locator('.cp-fx-character').waitFor();
      await handle('Size').press('ArrowRight');
      await button('Legacy').click();
      await p.locator('.cp-fx-split').waitFor();
      await page('Granular');
      await button('Form').click();
      await p.locator('.cp-fx-form').waitFor();
      await handle('Voice 3 anchor').press('ArrowRight');
      await button('Legacy').click();
      await p.locator('.cp-fx-split').waitFor();
    }
    await p.locator('.cp-theme-toggle').click();
    for (const width of [1280, 1024, 768, 390, 320]) {
      await p.setViewportSize({ width, height: 830 });
      for (const name of ['Reverb', 'Granular', 'Texture']) {
        await page(name);
        await p.locator('.cp-fx').first().waitFor();
        await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        assert.ok(
          await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          name + ' overflow at ' + width,
        );
        if (name === 'Texture' && width === 390) {
          await button('Next column').tap();
          await p.waitForFunction(
            () =>
              Math.abs(
                document.querySelector('.cp-fx-columns article:nth-child(2)').getBoundingClientRect().left -
                  document.querySelector('.cp-fx-columns').getBoundingClientRect().left,
              ) < 2,
          );
        }
      }
    }
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'passed');
  } finally {
    await browser.close();
  }
}
