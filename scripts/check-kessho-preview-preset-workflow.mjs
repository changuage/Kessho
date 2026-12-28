#!/usr/bin/env node
// A real UI acceptance gate for the separately built creative-FX Preview.
// This deliberately exercises the bare Preview URL, not ?localPresets=1,
// and never writes to a real browser profile, cloud store, or user preset.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).map(arg => {
  const match = /^--(url|browser|executable|report)=(.+)$/.exec(arg);
  if (!match) throw new Error('Use --url=http://127.0.0.1:4173/ [--browser=chromium|webkit] [--executable=path] [--report=path]');
  return [match[1], match[2]];
}));
assert.ok(args.url, 'Pass the already-built Preview URL served locally.');
const target = new URL(args.url);
assert.ok(target.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) && !target.username && !target.password && !target.search && !target.hash,
  'Use a bare loopback HTTP Preview URL, never production or a signed-in browser.');
const browserName = args.browser ?? 'chromium';
assert.ok(['chromium', 'webkit'].includes(browserName));
const engine = browserName === 'webkit' ? webkit : chromium;
const browser = await engine.launch({ headless: true, ...(args.executable ? { executablePath: args.executable } : {}),
  ...(browserName === 'chromium' ? { args: ['--no-sandbox', '--disable-dev-shm-usage', '--mute-audio'] } : {}) });
const results = [];
async function run(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: width < 1000, isMobile: width < 1000 });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const errors = [], external = [];
  await page.route('**/*', route => {
    const requestUrl = route.request().url();
    if (requestUrl.startsWith('blob:') || requestUrl.startsWith('data:') || new URL(requestUrl).origin === target.origin) return route.continue();
    external.push(requestUrl); return route.abort();
  });
  page.on('pageerror', error => errors.push(String(error)));
  const temporary = 'QA Disposable Preview Workflow';
  const record = { browser: browserName, width, height, errors, external, passed: false };
  results.push(record);
  const choosePreset = async name => {
    await page.getByRole('button', { name: 'Presets', exact: true }).click({ timeout: 40000 });
    const picker = page.getByRole('dialog', { name: 'Snowflake preset loader' });
    await picker.getByTitle(`Load ${name}`, { exact: true }).click({ timeout: 30000 });
    await picker.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Advanced Mode' }).click();
  };
  const nav = async label => {
    const button = page.locator('.app-tab-bar').getByRole('button', { name: label, exact: true });
    await button.scrollIntoViewIfNeeded(); await button.click();
  };
  const synth = async () => { await nav('Synth'); const root = page.locator('.synth-root'); await root.waitFor(); return root; };
  const selectPart = async (root, i) => { await root.getByRole('button', { name: `Seq ${i}`, exact: true }).click(); };
  const selection = root => root.locator('.seq-slot-select[aria-pressed=true]').getAttribute('aria-label');
  const lane = async (root, i) => {
    await selectPart(root, i);
    const group = root.getByRole('group', { name: `Seq ${i} random mode` });
    return [await root.getByRole('combobox', { name: 'Sequencer type' }).inputValue(),
      await root.getByRole('combobox', { name: `Seq ${i} source` }).inputValue(),
      await root.getByRole('button', { name: `Mute Seq ${i}`, exact: true }).getAttribute('aria-pressed'),
      await group.count() ? await group.locator('button[aria-pressed=true]').innerText() : null];
  };
  const density = root => root.locator('.random-slot-surface').getByRole('slider', { name: 'Note Density maximum', exact: true });
  const chordVoices = root => root.getByRole('combobox', { name: 'Slot 2 chord voices', exact: true });
  const trigger = root => root.getByRole('button', { name: 'Trigger step 1', exact: true });
  const snapshot = async root => {
    const slots = [];
    for (let i = 1; i <= 6; i++) slots.push(await lane(root, i));
    await selectPart(root, 1); const densityMax = await density(root).getAttribute('aria-valuenow');
    await selectPart(root, 2); const voices = await chordVoices(root).inputValue();
    await selectPart(root, 3); const firstTrigger = await trigger(root).getAttribute('aria-pressed');
    return { slots, densityMax, voices, firstTrigger };
  };
  const expected = [['random', 'lead1', 'false', 'Notes'], ['random', 'pad1', 'false', 'Chords'],
    ...Array.from({ length: 4 }, () => ['euclid', 'lead1', 'true', null])];
  try {
    await page.goto(target.href, { waitUntil: 'domcontentloaded' });
    await choosePreset('String Waves');
    let root = await synth(); assert.equal(await selection(root), 'Seq 1');
    record.original = await snapshot(root); assert.deepEqual(record.original.slots, expected);
    await selectPart(root, 3); await nav('Global'); root = await synth(); assert.equal(await selection(root), 'Seq 3');
    await selectPart(root, 1); await density(root).scrollIntoViewIfNeeded(); await density(root).press('End');
    await selectPart(root, 2); await chordVoices(root).selectOption('3');
    await selectPart(root, 3); await trigger(root).click();
    record.edited = await snapshot(root); assert.deepEqual(record.edited.slots, expected);
    assert.notEqual(record.edited.densityMax, record.original.densityMax); assert.equal(record.edited.voices, '3');
    assert.notEqual(record.edited.firstTrigger, record.original.firstTrigger);
    await nav('Global'); const global = page.locator('.global-root'); await global.waitFor();
    if (!(await global.locator('.cp-state-presets').count())) await global.getByText('State Presets', { exact: true }).click();
    const library = global.locator('.cp-state-presets'); await library.waitFor();
    await library.getByTitle('Save current state as String Waves', { exact: true }).click();
    const name = page.getByPlaceholder('New preset name', { exact: true }); await name.fill(temporary);
    await page.getByRole('button', { name: 'Save As', exact: true }).click(); await name.waitFor({ state: 'hidden', timeout: 30000 });
    await library.locator('select').locator('option', { hasText: temporary }).waitFor({ state: 'attached' });
    // Real browser reload, using only this disposable context's own local storage.
    await page.reload({ waitUntil: 'domcontentloaded' }); await choosePreset(temporary);
    root = await synth(); assert.equal(await selection(root), 'Seq 1');
    record.restored = await snapshot(root); assert.deepEqual(record.restored, record.edited);
    await page.getByTitle('Simple Mode', { exact: true }).click(); await choosePreset('String Waves');
    root = await synth(); assert.equal(await selection(root), 'Seq 1');
    record.factoryAfter = await snapshot(root); assert.deepEqual(record.factoryAfter, record.original);
    record.horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(record.horizontalOverflow <= 1);
    // String Waves has a real modulated Pad 1 level. The authored dual range
    // must advance on each ordinary arrow, not repeatedly target a stale scalar.
    await page.getByTitle('Simple Mode', { exact: true }).click();
    const level = page.locator('[data-snow-level=pad1]');
    await level.waitFor({ state: 'attached' });
    await page.waitForFunction(() => document.querySelector('[data-paper-handle][data-engine=pad1] line') !== null);
    await level.focus();
    const readLevel = () => level.evaluate(e => ({ value: Number(e.getAttribute('aria-valuenow')),
      text: e.getAttribute('aria-valuetext'), range: ['x1','y1','x2','y2'].map(k => e.parentElement.querySelector('line')?.getAttribute(k)) }));
    record.snowflakeDualKeys = [await readLevel()];
    assert.match(record.snowflakeDualKeys[0].text, /midpoint, range/);
    for (let i=0; i<5; i++) {
      const previous = record.snowflakeDualKeys.at(-1);
      await level.press('ArrowUp');
      await page.waitForFunction(old => Number(document.querySelector('[data-snow-level=pad1]')?.getAttribute('aria-valuenow')) > old, previous.value);
      const next = await readLevel(); assert.notDeepEqual(next.range, previous.range);
      assert.ok(Math.abs(next.value - previous.value - 1) <= .11, `Unexpected authored midpoint step ${previous.value} to ${next.value}`);
      record.snowflakeDualKeys.push(next);
    }
    assert.deepEqual(errors, []); assert.deepEqual(external, []);
    record.passed = true;
  } catch (error) { record.failure = String(error); throw error; }
  finally { await context.close(); }
}
try {
  await run(1440, 1000);
  await run(390, 844);
} finally {
  await browser.close();
  const report = JSON.stringify({ scope: 'bare Preview real preset save-as/reload, factory preservation and dual Snowflake keyboard feedback', results }, null, 2) + '\n';
  if (args.report) writeFileSync(args.report, report); else process.stdout.write(report);
}
