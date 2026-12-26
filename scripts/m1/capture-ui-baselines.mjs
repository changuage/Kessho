#!/usr/bin/env node
// M1 UI screenshot baselines. Usage: node scripts/m1/capture-ui-baselines.mjs
// Set KESSHO_BASE_URL to use an already running dev server. Playback checks are opt-in.
// KESSHO_MORPH_CONTROLS=1 runs the browser blend and gesture checks with local presets.
// Add KESSHO_MORPH_PLAYBACK=1 to check a held and an automatic blend with audio running.
// KESSHO_INPUT_FLOW=1 checks Harmony, Steps input and cross-page cursor retention.
// KESSHO_TAKE_FLOW=1 exercises Record and Print against the live browser audio clock.
// KESSHO_TAKE_FLOW=retry checks an empty take and re-arm from Overview.
// KESSHO_MIGRATION_FLOW=1 compares a migrated preset on both browser engines.
// KESSHO_LAYOUT_MATRIX=1 checks reflow and the Random inspector at seven widths.
// KESSHO_SCREENSHOT_DIR overrides the output folder (default: the M1 baselines).
// KESSHO_SYNTH_CONTROLS=1 also captures the Synth slot strip and controls separately.
// KESSHO_NOTES_EDITOR=1 also opens the Synth Part view's first Notes cell and captures the editor.
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const root = process.cwd();
const PORT = Number(process.env.KESSHO_PORT || 4198);
const outDir = resolve(root, process.env.KESSHO_SCREENSHOT_DIR || 'docs/ui/harmony-handoff/m1-baselines');
// KESSHO_PROGRESSION_EDITOR=1 also edits a progression event in Global's Harmony drawers (Auto to Chord,
// Save to the Palette) and captures the card, then the Synth Notes cell editor with the Palette row.
const drumsOnly = process.env.KESSHO_DRUMS_ONLY === '1';
const harmonyOnly = process.env.KESSHO_HARMONY_ONLY === '1';
const morphControls = process.env.KESSHO_MORPH_CONTROLS === '1';
const takeFlow = ['1', 'retry'].includes(process.env.KESSHO_TAKE_FLOW);
const migrationFlow = process.env.KESSHO_MIGRATION_FLOW === '1';
const layoutMatrix = process.env.KESSHO_LAYOUT_MATRIX === '1';
const captureProgressionEditor = harmonyOnly || process.env.KESSHO_PROGRESSION_EDITOR === '1';
const captureNotesEditor = process.env.KESSHO_NOTES_EDITOR === '1';
const VIEWPORTS = [
  ...(takeFlow || process.env.KESSHO_INPUT_FLOW === '1' ? [
    { width: 320, height: 720, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  ] : []),
  { width: 380, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  { width: 1280, height: 900, isMobile: false, hasTouch: false, deviceScaleFactor: 1 },
];
const PAGES = [
  { id: 'global', label: 'Global', views: [] },
  { id: 'synth', label: 'Synth', views: ['Part', 'Overview'] },
  { id: 'drums', label: 'Drums', views: ['Overview', 'Part'] },
];

async function waitForHttp(url, timeoutMs, out) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { if ((await fetch(url)).ok) return; } catch { /* retry */ }
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${url}\n${out()}`);
}

async function startServer() {
  if (process.env.KESSHO_BASE_URL) return { url: process.env.KESSHO_BASE_URL, stop: async () => {} };
  const url = `http://127.0.0.1:${PORT}/`;
  const cacheDir = await mkdtemp(join(tmpdir(), 'kessho-m1-vite-cache-'));
  const child = spawn(process.execPath, [resolve(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    cwd: root,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, VITE_CACHE_DIR: cacheDir },
  });
  let output = '';
  const append = (c) => { output = `${output}${c}`.slice(-20000); };
  child.stdout.on('data', append);
  child.stderr.on('data', append);
  const exited = new Promise((r) => child.once('exit', r));
  const kill = (sig) => { try { process.kill(-child.pid, sig); } catch { try { child.kill(sig); } catch { /* gone */ } } };
  try {
    await waitForHttp(url, 120000, () => output);
  } catch (e) {
    kill('SIGKILL');
    await rm(cacheDir, { recursive: true, force: true });
    throw e;
  }
  return {
    url,
    stop: async () => {
      kill('SIGTERM');
      await Promise.race([exited, delay(1500)]);
      kill('SIGKILL');
      await rm(cacheDir, { recursive: true, force: true });
    },
  };
}

async function openPage(browser, baseUrl, vp) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.deviceScaleFactor,
    isMobile: vp.isMobile,
    hasTouch: vp.hasTouch,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const url = new URL(baseUrl);
  if (morphControls || layoutMatrix || takeFlow) url.searchParams.set('localPresets', '1');
  if (morphControls || takeFlow) url.searchParams.set('engine', 'core-product');
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  // The app opens in the snowflake view; Advanced Mode exposes the tab bar. This does not start audio.
  await page.waitForSelector('button[title="Advanced Mode"]', { timeout: 60000 });
  await page.click('button[title="Advanced Mode"]');
  await page.waitForSelector('.app-tab-bar', { timeout: 60000 });
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  return { context, page };
}

async function shoot(page, vp, name, locator) {
  const file = `${name}-${vp.width}.jpg`;
  const options = { path: join(outDir, file), type: 'jpeg', quality: 80 };
  if (locator) await locator.screenshot(options); else await page.screenshot({ ...options, fullPage: true });
  const { size } = await stat(options.path);
  const [pageName, ...details] = name.split('-');
  captured.push({ file, page: pageName, view: details.join(' ') || 'panel', width: vp.width, size });
  console.log('captured ' + file);
  return file;
}

// Select the first Notes cell and capture the inline editor: a Follow chord, the same
// chord pinned to Fixed, the lane settings and the trigger lane's cell labels.
async function captureNotesEditorStates(page, vp) {
  const lane = page.locator('[data-testid="notes-lane"]').first();
  await lane.scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: /^Notes cell 1,/ }).click();
  await page.getByRole('group', { name: 'Cell kind' }).getByRole('button', { name: 'Chord', exact: true }).click();
  await delay(300);
  await shoot(page, vp, 'synth-detail-notes-editor-follow');
  await shoot(page, vp, 'synth-notes-lane-follow', lane);
  await page.getByRole('group', { name: 'Chord behaviour' }).getByRole('button', { name: 'Fixed', exact: true }).click();
  await delay(300);
  await shoot(page, vp, 'synth-notes-lane-fixed', lane);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await delay(300);
  await shoot(page, vp, 'synth-notes-lane-settings', lane);
  await shoot(page, vp, 'synth-trigger-lane-labels', page.locator('.seq-trigger-always').first());
}

async function checkMorphControls(page, vp) {
  // The preceding Palette audition can still be latched on this page.
  const reset = page.locator('.harmony-workspace').getByRole('button', { name: 'Return', exact: true });
  if (await reset.isVisible()) await reset.click();
  const section = page.locator('.global-root .harmony-section').filter({ hasText: 'Preset Morph' }).first();
  const slider = name => section.getByRole('slider', { name, exact: true });
  const position = slider('Morph Position');
  const expectValue = async (control, value) => {
    const name = await control.getAttribute('aria-label');
    await page.waitForFunction(([name, value]) => {
      const el = document.querySelector('.morph-position [aria-label="' + name + '"], .morph-auto-box [aria-label="' + name + '"]');
      return el?.getAttribute('aria-valuetext') === value;
    }, [name, value], { timeout: 5000 }).catch(async () => {
      throw Error(name + ' expected ' + value + ', got ' + await control.getAttribute('aria-valuetext'));
    });
  };
  if (!await position.isVisible()) await section.getByText('Preset Morph', { exact: true }).click();
  const slot = section.locator('.morph-slot select').first();
  await slot.locator('option[value="String Waves"]').waitFor({ state: 'attached', timeout: 10000 }).catch(async () => {
    throw Error('String Waves missing from local picker, options ' + (await slot.locator('option').allTextContents()).join(', '));
  });
  await slot.selectOption('String Waves');
  await section.locator('.morph-clear-btn').first().waitFor({ timeout: 10000 });
  await position.press('Home');
  await expectValue(position, '0%');
  await position.press('ArrowRight');
  await expectValue(position, '0.1%');
  await position.press('Shift+ArrowRight');
  await expectValue(position, '1.1%');
  await position.scrollIntoViewIfNeeded();
  const rail = await position.boundingBox();
  const y = rail.y + rail.height / 2;
  const x = t => rail.x + t * rail.width;
  // Release can be the only event at the final coordinate. A cancelled
  // pointer must never map the browser's synthetic (0,0) to preset A.
  const event = (type, fraction) => position.dispatchEvent(type, {
    pointerId: 55, pointerType: 'mouse', isPrimary: true, clientX: x(fraction), clientY: y, bubbles: true,
  });
  await event('pointerdown', .2);
  await event('pointerup', .5);
  await expectValue(position, '50%');
  const bank = page.locator('.harmony-workspace');
  await bank.locator('.brain-play').first().click();
  const keep = bank.getByRole('button', { name: 'Keep', exact: true });
  if (!await keep.isDisabled({ timeout: 3000 })) throw Error('Keep must be unavailable at a held blend');
  await bank.getByRole('button', { name: 'Return', exact: true }).click();
  await event('pointerdown', .75);
  await event('pointercancel', 0);
  await expectValue(position, '75%');
  if (vp.hasTouch) {
    await position.tap({ position: { x: rail.width / 2, y: rail.height / 2 } });
  } else {
    await position.scrollIntoViewIfNeeded();
    const rect = await position.boundingBox();
    await page.mouse.move(rect.x + 5, rect.y + rect.height / 2);
    await page.mouse.down();
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2, { steps: 4 });
    await page.mouse.up();
  }
  const midpoint = parseFloat(await position.getAttribute('aria-valuetext'));
  if (!(Math.abs(midpoint - 50) < 1)) throw Error('Manual blend missed the midpoint, got ' + midpoint);
  await position.press('End');
  await expectValue(position, '100%');
  await section.getByRole('button', { name: 'Auto-Cycle' }).click();
  for (const [label, low, high] of [['Play Phrases', 4, 64], ['Morph Phrases', 2, 32]]) {
    const control = slider(label);
    await control.press('End');
    await expectValue(control, String(high));
    await control.press('Home');
    await expectValue(control, String(low));
    await control.press('ArrowRight');
    await expectValue(control, String(low * 2));
  }
  await shoot(page, vp, 'global-morph', section);
  await section.getByRole('button', { name: 'Manual', exact: true }).click();
  console.log('Morph gestures, midpoint ownership and phrase steps passed at ' + vp.width);
  if (process.env.KESSHO_MORPH_PLAYBACK !== '1') return;

  const transport = page.locator('.app-controls');
  const diagnostics = [];
  page.on('console', message => {
    if (message.type() === 'error' || /auto.?cycle|morph.*(error|fail)|failed.*morph|enqueue failed/i.test(message.text()))
      diagnostics.push(message.text().slice(0, 250));
  });
  await section.getByRole('button', { name: 'Auto-Cycle' }).click();
  await slider('Play Phrases').press('Home');
  await slider('Morph Phrases').press('Home');
  await section.getByRole('button', { name: 'Manual', exact: true }).click();
  await position.press('Home');
  await transport.locator('button[title=Start]').click();
  const stop = transport.locator('button[title=Stop]');
  await stop.waitFor({ timeout: 30000 });
  try {
    const release = bank.getByRole('button', { name: 'Return', exact: true });
    for (const weight of [0, 0.25, 0.75, 1, 0.5]) {
      await position.scrollIntoViewIfNeeded();
      const bounds = await position.boundingBox();
      for (const type of ['pointerdown', 'pointerup']) {
        await position.dispatchEvent(type, { pointerId: 55, pointerType: 'mouse', isPrimary: true,
          clientX: bounds.x + weight * bounds.width, clientY: bounds.y + bounds.height / 2, bubbles: true });
      }
      const expected = weight * 100 + '%';
      await expectValue(position, expected);
      await bank.locator('.brain-play').first().click();
      await release.waitFor();
      await delay(weight === 0.5 ? 1200 : 300);
      if (await keep.isDisabled({ timeout: 3000 }) !== (weight > 0 && weight < 1))
        throw Error('Wrong Keep availability while playing at ' + expected);
      await expectValue(position, expected);
      await release.click();
      await release.waitFor({ state: 'hidden' });
    }
    console.log('Playing Brain and Return passed at all five held blends for ' + vp.width);
    await section.getByRole('button', { name: 'Auto-Cycle' }).click();
    const readCycle = () => page.evaluate(async () => {
      const { productEngine } = await import('/src/audio/product/ProductEngineProxy.ts');
      const t = productEngine.getTelemetry();
      if (!t) return 'no telemetry';
      return { enabled: t.autoCycleEnabled, revision: t.sceneProgramRevision, error: t.lastErrorCode,
        phase: t.autoCyclePhase, position: t.scenePosition, sample: t.absoluteSampleTime,
        end: t.autoCyclePhaseEndFrame, rate: t.sampleRate, seconds: t.transportPhraseSeconds };
    });
    await delay(1500);
    console.log('Auto-Cycle start', JSON.stringify(await readCycle()), diagnostics.slice(-2));
    const changed = await page.waitForFunction(() => {
      const position = document.querySelector('.morph-position [role=slider]');
      const value = Number(position?.getAttribute('aria-valuenow'));
      return value > 0 && value < 100 && Math.abs(value - 50) > 0.4 && value;
    }, null, { timeout: 30000 }).catch(async error => {
      console.log('Auto-Cycle timeout', JSON.stringify(await readCycle()), diagnostics.slice(-2));
      throw Error(error.message + ' ' + (await section.innerText()).replace(/\s+/g, ' ').slice(-300) +
        ' ' + diagnostics.slice(-3).join(' '));
    });
    await section.getByRole('button', { name: 'Manual', exact: true }).click();
    await delay(600);
    const paused = await position.getAttribute('aria-valuetext');
    await delay(1000);
    await expectValue(position, paused);
    console.log('Playing blend held 50%, moved to ' + await changed.jsonValue() + ', paused at ' + paused);
  } finally {
    await stop.click();
  }
}

async function captureProgressionEditorStates(page, vp) {
  const surface = page.locator('.harmony-workspace');
  const button = name => surface.getByRole('button', { name, exact: true });
  const capture = async name => {
    await settle(page);
    const overflow = await surface.evaluate(el => {
      const bounds = el.getBoundingClientRect();
      if (bounds.left < -1 || bounds.right > window.innerWidth + 1) return 'card';
      for (const control of el.querySelectorAll('button, input, select, [role=slider]')) {
        const box = control.getBoundingClientRect();
        if (!box.width || !control.checkVisibility() || control.closest('.harmony-strip, .palette-row-chips')) continue;
        if (box.left < bounds.left - 1 || box.right > bounds.right + 1) {
          return `${control.outerHTML.slice(0, 130)} at ${box.left}–${box.right} in ${bounds.left}–${bounds.right}`;
        }
      }
    });
    if (overflow) throw Error(`${name} overflow: ${overflow}`);
    await shoot(page, vp, 'global-harmony-' + name, surface);
  };
  await surface.waitFor({ timeout: 10000 });
  await capture('rest');
  const pads = surface.locator('.brain-play');
  if (await pads.count() !== 3) throw Error('Brain needs three resting destinations');
  const shortcuts = await pads.locator('kbd').allTextContents();
  if (new Set(shortcuts).size !== 3) throw Error('Resting pads must have distinct shortcuts');
  await pads.first().click({ delay: 500 });
  await button('Return').waitFor({ state: 'hidden' });
  await pads.first().click();
  await button('Return').waitFor();
  await surface.getByRole('button', { name: 'Shape root to G', exact: true }).click();
  await button('All moves').click();
  const keys = await pads.locator('kbd').allTextContents();
  if (keys.slice(0, 7).join('') !== 'ZXCVBNM'.slice(0, keys.length)) throw Error('Degree shortcuts changed order');
  if (await pads.count() < 5) throw Error('Expected all in-scale destinations');
  if (await surface.locator('.brain-play[aria-pressed=true]').count() !== 1) throw Error('Key tap lost destination');
  const now = pads.filter({ hasText: 'Now' });
  if (await now.count() !== 1 || await now.getAttribute('aria-pressed') !== 'true')
    throw Error('The current chord must follow the live pad after a root change');
  await capture('brain');
  await button('Return').click();
  await button('Return').waitFor({ state: 'hidden' });
  await page.keyboard.down('Shift');
  await page.keyboard.down('z');
  await button('Return').waitFor();
  await page.keyboard.up('z');
  await page.keyboard.up('Shift');
  await button('Return').waitFor({ state: 'hidden' });
  const focusedPad = pads.nth(1);
  await focusedPad.focus();
  for (const [key, shift] of [['Enter', true], ['Space', false]]) {
    if (shift) await page.keyboard.down('Shift');
    await page.keyboard.down(key);
    await button('Return').waitFor({ timeout: 2000 });
    if (!shift) await delay(500);
    await page.keyboard.up(key);
    if (shift) await page.keyboard.up('Shift');
    await button('Return').waitFor({ state: 'hidden', timeout: 2000 });
  }
  await focusedPad.press('Space');
  await button('Return').waitFor({ timeout: 2000 });
  await focusedPad.press('Enter');
  await button('Return').waitFor({ state: 'hidden', timeout: 2000 });
  await pads.nth(1).dispatchEvent('click', { detail: 0 });
  await button('Return').waitFor();
  await button('Return').click();
  await surface.getByRole('button', { name: 'Shape root to G', exact: true }).click();
  await button('Keep').click();
  await button('Keep').waitFor({ state: 'hidden' });
  await surface.getByText(/Home G /).first().waitFor({ state: 'attached' });
  await button('Undo').click();
  await button('Suggestions').click();
  await surface.locator('.harmony-key-motion summary').click();
  await capture('drift');
  await surface.locator('.harmony-key-motion summary').click();
  await button('Arrange').click();
  await button('Add').click();
  await surface.getByRole('combobox', { name: 'E2 chord source' }).selectOption('chord');
  await surface.getByRole('combobox', { name: 'E2 duration' }).selectOption('2:bar');
  await button('Duplicate').click();
  await button('Move up').click();
  await button('Move down').click();
  await button('Delete').click();
  await surface.getByRole('button', { name: /^Select E2,/ }).click();
  await capture('arrange');
  if (morphControls && process.env.KESSHO_MORPH_PLAYBACK === '1') {
    const active = surface.getByRole('switch', { name: 'Progression' });
    if (!await active.isChecked()) await active.click();
    await surface.locator('.progression-toggle[aria-checked=true]').waitFor();
    console.log('Enabled edited progression for morph playback at ' + vp.width);
  }
  await button('Voicing').click();
  await surface.getByRole('group', { name: 'Degree' }).getByRole('button').nth(4).click();
  await button('Save').click();
  await surface.getByRole('button', { name: /^Palette chord/ }).first().click();
  await capture('voicing');
  await button('Generate').click();
  await capture('generate');
  await button('Generate').click();

}

async function captureNotesPalette(page, vp) {
  const lane = page.locator('[data-testid="notes-lane"]').first();
  await lane.scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: /^Notes cell 2,/ }).click();
  await page.getByRole('group', { name: 'Cell kind' }).getByRole('button', { name: 'Chord', exact: true }).click();
  await page.getByRole('button', { name: /^Palette chord/ }).first().click();
  await delay(300);
  await shoot(page, vp, 'synth-notes-editor-palette', lane);
}

async function settle(page) {
  await page.waitForFunction(() => !document.body.innerText.includes('Loading'), null, { timeout: 15000 }).catch(() => {});
  await delay(1200);
}

const { chromium } = await import('playwright');
const server = await startServer();
const browser = await chromium.launch();
const captured = [];
const failures = [];
try {
  await mkdir(outDir, { recursive: true });
  if (migrationFlow) {
    const { compareMigratedPreset } = await import('./browser-migration.mjs');
    await compareMigratedPreset(browser, server.url);
  }
  for (const vp of migrationFlow ? [] : VIEWPORTS) {
    if (takeFlow && process.env.KESSHO_TAKE_WIDTH && vp.width !== Number(process.env.KESSHO_TAKE_WIDTH)) continue;
    const { context, page } = await openPage(browser, server.url, vp);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    if (takeFlow || layoutMatrix || process.env.KESSHO_INPUT_FLOW === '1') {
      try {
        const check = takeFlow ? (await import('./browser-takes.mjs')).checkBrowserTakes
          : layoutMatrix ? (await import('./browser-layout.mjs')).checkBrowserLayout
          : (await import('./browser-input.mjs')).checkBrowserInput;
        await check(page, vp, (name, panel) => shoot(page, vp, name, panel));
        failures.push(...errors);
      } catch (error) {
        console.error(vp.width, error.message, ...errors);
        failures.push(vp.width + 'px ' + error.stack, ...errors);
        await page.screenshot({ path: join(outDir, 'failed-' + vp.width + '.jpg') });
      } finally {
        await context.close();
      }
      continue;
    }
    for (const def of PAGES) {
      if ((harmonyOnly || morphControls) && def.id !== 'global') continue;
      if (drumsOnly && def.id !== 'drums') continue;
      try {
        const tab = page.locator('.app-tab-bar button', { hasText: new RegExp(`^\\s*\\S*\\s*${def.label}\\s*$`) }).first();
        if (!(await tab.count())) throw new Error(`nav button "${def.label}" not found`);
        await tab.click();
        await settle(page);
        if (harmonyOnly && def.id === 'global') {
          const label = page.getByText('Transport & Sync', { exact: true }).first();
          const transport = label.locator('../..');
          const summary = page.getByRole('region', { name: 'Part timing' });
          const expanded = await summary.isVisible();
          if (!expanded) await label.click();
          await summary.waitFor();
          await shoot(page, vp, 'global-part-timing', transport);
          if (!expanded) await label.click();
        }
        if (def.id === 'synth') {
          await page.locator('.seq-view-btn:visible', { hasText: /^Part$/ }).click();
          const strip = page.locator('.synth-root .seq-slot-strip:visible');
          const slots = strip.locator('.seq-tab:visible > span');
          for (const [slot, plays] of [[6, 'Notes'], [5, 'Chords']]) {
            await slots.nth(slot - 1).click();
            const type = page.getByRole('group', { name: `Seq ${slot} type`, exact: true });
            const mode = page.getByRole('group', { name: `Seq ${slot} random mode`, exact: true });
            await type.getByRole('button', { name: 'Random', exact: true }).click();
            await mode.getByRole('button', { name: plays, exact: true }).click();
            await type.locator('button.active', { hasText: /^Random$/ }).waitFor();
            await mode.getByRole('button', { name: plays, exact: true, pressed: true }).waitFor();
          }
          await slots.first().click();
          await page.getByRole('combobox', { name: 'Seq 1 source', exact: true }).waitFor();
          await settle(page);
          if (process.env.KESSHO_SYNTH_CONTROLS === '1') {
            await shoot(page, vp, 'synth-slot-strip', strip);
            await shoot(page, vp, 'synth-controls', page.locator('.synth-root .seq-per-controls:visible'));
          }
        }
        const views = def.views.length ? def.views : [null];
        for (const view of views) {
          let viewName = 'default';
          if (view) {
            const btn = page.locator('.seq-view-btn', { hasText: new RegExp(`^${view}$`) }).first();
            if (!(await btn.count())) { console.warn(`skip ${def.id}/${view}: button missing`); continue; }
            await btn.scrollIntoViewIfNeeded().catch(() => {});
            await btn.click();
            await settle(page);
            viewName = view.toLowerCase();
          }
          await page.evaluate(() => window.scrollTo(0, 0));
          const file = `${def.id}-${viewName}-${vp.width}.jpg`;
          await page.screenshot({ path: join(outDir, file), type: 'jpeg', quality: 70, fullPage: true });
          const { size } = await stat(join(outDir, file));
          captured.push({ file, page: def.label, view: viewName, width: vp.width, size });
          console.log(`captured ${file} (${(size / 1024).toFixed(0)} KB)`);
          if (drumsOnly && view === 'Overview') {
            const rows = page.locator('.drum-root .sov-row');
            if (await rows.count() !== 6) throw Error('Expected six drum kits');
            await shoot(page, vp, 'kits-overview', page.locator('.drum-root .sov'));
            const playback = process.env.KESSHO_GROOVE_PLAYBACK === '1' && !vp.hasTouch;
            if (playback) {
              const enabled = rows.last().getByRole('button', { name: 'Kit 6 on' });
              if (await enabled.getAttribute('aria-pressed') !== 'true') await enabled.click();
            }
            await rows.last().getByRole('button', { name: 'Open Kit 6 in Part' }).click();
            const kit = page.locator('.drum-kit-rows');
            await kit.waitFor();
            if (await kit.locator('.drum-kit-voice').count() !== 7) throw Error('Expected seven drum voices');
            const kick = kit.getByRole('button', { name: 'Kick step 1', exact: true });
            const initial = await kick.getAttribute('aria-pressed');
            await kit.getByRole('tab', { name: 'Variation B', exact: true }).click();
            await kick.click();
            if (await kick.getAttribute('aria-pressed') === initial) throw Error('B edit failed');
            await kit.getByRole('tab', { name: 'Variation A', exact: true }).click();
            if (await kick.getAttribute('aria-pressed') !== initial) throw Error('B edit changed A');
            await kit.getByRole('tab', { name: 'Variation B', exact: true }).click();
            if (await kick.getAttribute('aria-pressed') === initial) throw Error('B lost after selecting A');
            const box = await kit.boundingBox();
            if (!box || box.x < -1 || box.x + box.width > vp.width + 1) throw Error('Kit crosses viewport');
            const hit = await kick.boundingBox();
            if (vp.hasTouch && (!hit || hit.width < 44 || hit.height < 44)) throw Error('Voice pad too small');
            await shoot(page, vp, 'kit-6-steps', kit);
            const panel = page.locator('.drum-root .groove');
            await page.getByRole('button', { name: 'Groove', exact: true }).click();
            await panel.waitFor();
            if (await panel.locator('.groove-cell').count() !== 64) throw Error('Expected four role tracks');
            const { checkGrooveDrag } = await import('./browser-gestures.mjs');
            await checkGrooveDrag(page, panel, vp.hasTouch);
            await panel.getByRole('button', { name: 'Pulse step 2', exact: true }).click();
            await panel.getByRole('button', { name: 'Reroll' }).click();
            if (await panel.getByRole('button', { name: 'Pulse step 2', exact: true }).getAttribute('aria-pressed') !== 'true')
              throw Error('Reroll lost a lock');
            const pad = await panel.locator('.groove-cell').first().boundingBox();
            if (vp.hasTouch && (!pad || pad.width < 44 || pad.height < 44)) throw Error('Groove cell too small');
            if (await panel.evaluate(el => el.scrollWidth > el.clientWidth + 1)) throw Error('Groove overflow');
            await shoot(page, vp, 'groove', panel);
            await panel.getByRole('button', { name: 'Timing', exact: true }).click();
            await panel.getByLabel('Rate', { exact: true }).selectOption('12');
            if (await panel.locator('.groove-cell').count() !== 48) throw Error('Triplet rate did not resample');
            await panel.getByLabel('Print mode').selectOption('pattern');
            await panel.getByRole('button', { name: 'Write', exact: true }).click();
            await page.getByRole('button', { name: 'Keep take', exact: true }).click();
            if (await kit.locator('.drum-kit-voice button').count() !== 84) throw Error('Printed triplet grid changed length');
            await kit.getByRole('button', { name: 'Edit hits' }).click();
            const editor = kit.getByLabel('Printed hit');
            await editor.getByLabel('Ratchet').selectOption('2');
            await editor.getByLabel('Condition').selectOption('4');
            if (await editor.getByLabel('Ratchet').inputValue() !== '2') throw Error('Ratchet edit lost');
            await shoot(page, vp, 'kit-6-pattern', kit);
            await kit.getByRole('button', { name: 'Done', exact: true }).click();
            // The edit makes the prior Undo stale. Leave C intact and make a second print.
            await page.getByRole('button', { name: 'Return to Groove', exact: true }).click();
            await panel.getByLabel('Print mode').selectOption('pattern');
            await panel.getByRole('button', { name: 'Write', exact: true }).click();
            await page.getByRole('button', { name: 'Keep take', exact: true }).click();
            await page.getByRole('button', { name: /Undo print · 6/ }).click();
            await panel.waitFor();
            console.log('Pattern Keep and Undo passed at ' + vp.width);
            if (await panel.getByRole('button', { name: 'Pulse step 2', exact: true }).getAttribute('aria-pressed') !== 'true')
              throw Error('Undo lost a lock');
            if (playback) {
              const control = name => panel.getByRole('button', { name, exact: true });
              const switchPages = async (awayMs = 0) => {
                await page.locator('.app-tab-bar button', { hasText: /Global\s*$/ }).first().click();
                await panel.waitFor({ state: 'detached' });
                if (awayMs) await delay(awayMs);
                await tab.click();
                const tabs = page.locator('.drum-root .seq-tab-bar .seq-tab');
                await tabs.nth(5).waitFor();
                await settle(page);
                await tabs.nth(5).locator(':scope > span').click();
                await panel.waitFor({ timeout: 5000 }).catch(async error => {
                  const active = await page.locator('.drum-root .seq-tab.active').innerText();
                  const view = await page.locator('.drum-root .sequencer-panel').innerText();
                  throw Error('Returning to Drums after ' + awayMs + ' ms, selected ' + active +
                    ', panel ' + view.slice(0, 340) + ': ' + error.message);
                });
                console.log('Restored Kit 6 after ' + awayMs + ' ms off page');
              };
              const transport = page.locator('[data-sequencer-transport="drums"]');
              if (await transport.evaluate(el => el.classList.contains('playing'))) await transport.click();
              await transport.click();
              await control('Loop').click({ timeout: 20000 });
              await control('Release').waitFor({ timeout: 20000 }).catch(async error => {
                const state = await transport.getAttribute('class');
                const notices = await page.locator('.drum-root [role=status], .drum-root [role=alert]').allTextContents();
                const view = await panel.allInnerTexts();
                throw Error('Loop failed, transport ' + state + ', notices ' + notices.join(', ') +
                  ', panel ' + view.join(' ').slice(-300) + ' ' + error.message);
              });
              await switchPages();
              await control('Release').waitFor();
              await control('Reroll').click();
              await control('Print loop').click();
              const review = page.locator('.drum-root .recorded-note-capture-toolbar strong');
              if (!/12 steps · [1-9]/.test(await review.innerText())) throw Error('Loop review is empty');
              await page.getByRole('button', { name: 'Discard', exact: true }).click();
              await control('Release').click();
              await control('Loop').waitFor({ timeout: 20000 });
              await panel.getByLabel('Print mode').selectOption('performance');
              await panel.getByLabel('Take length').selectOption('1');
              // Returning to Drums remounts the kit with the Timing drawer closed.
              await control('Timing').click();
              await control('Capture').click();
              if (await panel.getByLabel('Rate', { exact: true }).isEnabled()) throw Error('Capture rate can change while armed');
              // Let a full take finish while the Drums component is unmounted.
              await switchPages(6000);
              await review.waitFor({ timeout: 20000 });
              if (!/12 steps · [1-9]/.test(await review.innerText())) throw Error('Performance review is empty');
              await page.getByRole('button', { name: 'Keep take', exact: true }).click();
              await kit.waitFor();
              if (await kit.locator('.drum-kit-voice button').count() !== 84) throw Error('Performance grid changed');
              await page.getByRole('button', { name: /Undo print · 6/ }).click();
              await panel.waitFor();
              await transport.click();
              console.log('Groove playback passed cross-page Loop, Reroll, Print loop, Release, off-page Capture, Keep and Undo');
            }
            await page.getByRole('button', { name: 'Steps', exact: true }).click();
          }
          if (captureProgressionEditor && def.id === 'global') {
            try { await captureProgressionEditorStates(page, vp); } catch (e) { failures.push(`Progression editor @ ${vp.width}: ${e.message}`); }
          }
          if (morphControls && def.id === 'global') await checkMorphControls(page, vp);
          if (captureProgressionEditor && def.id === 'synth' && view === 'Part') {
            try { await captureNotesPalette(page, vp); } catch (e) { failures.push(`Notes Palette @ ${vp.width}: ${e.message}`); }
          }
          if (captureNotesEditor && def.id === 'synth' && view === 'Part') {
            try { await captureNotesEditorStates(page, vp); } catch (e) { failures.push(`Notes editor @ ${vp.width}: ${e.message}`); }
          }
        }
      } catch (e) {
        failures.push(`${def.label} @ ${vp.width}: ${e.message}`);
      }
    }
    if (errors.length) console.warn(`page errors @ ${vp.width}: ${errors.slice(0, 3).join(' | ')}`);
    await context.close();
  }
} finally {
  await browser.close();
  await server.stop();
}

if (failures.length) {
  console.error(`Could not reach pages:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}

if (migrationFlow) process.exit(0);
const date = new Date().toISOString().slice(0, 10);
const lines = [
  '# M1 UI baselines',
  '',
  `Captured ${date}. Regenerate with \`node scripts/m1/capture-ui-baselines.mjs\` (set KESSHO_BASE_URL to reuse a running dev server).`,
  '',
];
for (const c of captured) {
  lines.push(`### ${c.page}, ${c.view} view, ${c.width}px`, '', `![${c.page} ${c.view} ${c.width}](${c.file})`, '', `${c.page} page, ${c.view} view, ${c.width}px wide.`, '');
}
await writeFile(join(outDir, 'index.md'), lines.join('\n'));
const total = captured.reduce((n, c) => n + c.size, 0);
console.log(`Wrote ${captured.length} images, total ${(total / 1024).toFixed(0)} KB`);
