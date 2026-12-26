import assert from 'node:assert/strict';
import { checkBrainCancel, dragNotes, holdTogether } from './browser-gestures.mjs';

export async function checkBrowserInput(page, vp, capture) {
  page.setDefaultTimeout(9000);
  const button = (parent, name) => parent.getByRole('button', { name, exact: true });
  const bar = page.getByRole('navigation', { name: 'Harmony and sequencers' });
  const move = async label => {
    await button(bar, label).click();
    await bar.locator('button[aria-current][aria-label="' + label + '"]').waitFor();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const box = await bar.boundingBox();
    assert.ok(box && box.y > -2 && box.y < vp.height - 30, label + ' switch stranded at ' + box?.y);
  };
  await page.locator('.app-tab-bar button').filter({ hasText: /Global\s*$/ }).first().click();
  const harmony = page.locator('.harmony-workspace');
  const enabled = harmony.getByRole('switch', { name: 'Progression' });
  const original = await enabled.isChecked();
  await enabled.click();
  assert.equal(await enabled.isChecked(), !original);
  await harmony.locator('.harmony-strip button').nth(2).click();
  await checkBrainCancel(page, harmony, vp.hasTouch);
  await harmony.locator('.brain-play').first().click();
  await button(harmony, 'Return').waitFor();
  assert.equal(await harmony.locator('.brain-place-synth').count(), 0, 'No placement without a selected Notes cell');
  await capture('harmony-switch', harmony);

  await move('Synth');
  const synth = page.locator('.synth-root');
  const slots = synth.locator('.seq-slot-strip .seq-tab');
  await slots.nth(2).locator(':scope > span').click();
  const lane = synth.getByTestId('notes-lane');
  const cells = lane.locator('.notes-cell');
  const cell = i => cells.nth(i - 1);
  const cellName = i => cell(i).getAttribute('aria-label');
  const keys = lane.getByRole('group', { name: 'Chord keyboard' });
  const press = async key => button(keys, key).click();
  await cell(2).click();
  const place = lane.getByRole('button', { name: /^Place / }).first();
  await place.click();
  await button(lane, 'Return to Engine').click();
  await place.waitFor({ state: 'hidden' });
  const captureLane = async label => {
    await lane.evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    for (const element of [bar, lane, keys, button(lane, 'Close')]) {
      const box = await element.boundingBox();
      assert.ok(box && box.x >= -1 && box.x + box.width <= vp.width + 1,
        label + ' clipped at ' + vp.width + 'px: ' + JSON.stringify(box));
    }
    await capture(label, lane);
  };
  await captureLane('synth-placed');
  await button(lane.getByRole('group', { name: 'Cell kind' }), 'Rest').click();
  await button(lane, 'Close').click();
  await cell(2).click();
  await press('C4');
  assert.match(await cellName(2), /C4/);
  const priorCell4 = await cellName(4);
  await dragNotes(page, cell(2), cell(4), vp.hasTouch, true);
  assert.equal(await cellName(4), priorCell4);
  assert.equal(await cell(2).getAttribute('aria-pressed'), 'true');
  await dragNotes(page, cell(2), cell(4), vp.hasTouch, false,
    () => capture('synth-copy', lane.locator('.notes-lane-cells')));
  assert.match(await cellName(4), /C4/);
  assert.equal(await cell(4).getAttribute('aria-pressed'), 'true');
  await press('G4');
  assert.match(await cellName(4), /2 note chord/);
  assert.match(await cellName(2), /C4/);
  await button(lane, 'Undo').click();
  await button(lane, 'Undo').click();
  assert.equal(await cellName(4), priorCell4);
  await cell(2).click();
  await button(lane, 'Copy').click();
  await button(lane, 'Multi').click();
  await dragNotes(page, cell(2), cell(4), vp.hasTouch);
  for (const i of [2, 3, 4]) assert.equal(await cell(i).getAttribute('aria-pressed'), 'true');
  await cell(4).click();
  console.log('Direct drag copy, cancel, independent edit, Undo and range selection passed at ' + vp.width);
  await press('E4');
  for (const i of [2, 3]) assert.match(await cellName(i), /E4/);
  await press('G4');
  for (const i of [2, 3]) assert.match(await cellName(i), /2 note chord/);
  await captureLane('synth-multiple');
  await button(lane, 'Multi').click();
  const bounds = await bar.boundingBox();
  if (bounds.y < -2 || bounds.y > vp.height - 30) {
    const ancestors = await bar.evaluate(el => {
      const result = [];
      while ((el = el.parentElement)) {
        const { overflowY } = getComputedStyle(el);
        if (!['visible', 'clip'].includes(overflowY)) result.push([el.className, overflowY]);
      }
      return result;
    });
    throw Error('Switch hidden during Notes edit at ' + bounds.y + ': ' + JSON.stringify(ancestors));
  }
  await move('Drums');
  const drumSlots = page.locator('.drum-root .seq-tab-bar .seq-tab');
  await drumSlots.nth(3).locator(':scope > span').click();
  await move('Harmony');
  assert.equal(await harmony.locator('.harmony-strip button').nth(2).getAttribute('aria-pressed'), 'true');
  await harmony.locator('.brain-play').first().click();
  const placeSelection = button(harmony, 'Place in Synth 3 · A · 2 cells');
  await placeSelection.waitFor();
  await capture('brain-to-synth', harmony);
  const liveName = await harmony.locator('.brain-actions strong').textContent();
  await placeSelection.click();
  await lane.waitFor();
  assert.match(await slots.nth(2).getAttribute('class'), /active/);
  assert.equal(await lane.locator('.notes-cell[aria-pressed=true]').count(), 2);
  for (const i of [2, 3]) assert.equal(await cell(i).locator('.notes-cell-mark').textContent(), liveName);
  await button(lane, 'Return to Engine').click();
  await button(lane, 'Undo').click();
  for (const i of [2, 3]) assert.match(await cellName(i), /2 note chord/);
  console.log('One-tap Brain placement to two selected cells and single Undo passed at ' + vp.width);
  await button(lane, 'Undo').click();
  for (const i of [2, 3]) assert.match(await cellName(i), /E4/);
  await button(lane, 'Undo').click();
  assert.match(await cellName(2), /C4/);
  await cell(3).click();
  await button(lane, 'Paste').click();
  assert.match(await cellName(3), /C4/);
  await press('G4');
  assert.match(await cellName(3), /2 note chord/);
  assert.match(await cellName(2), /C4/);
  await cell(3).press('ArrowLeft');
  assert.equal(await cell(2).getAttribute('aria-pressed'), 'true');
  await cell(2).press('Escape');
  await lane.locator('.notes-editor').waitFor({ state: 'hidden' });
  await cell(4).click();
  for (const [direction, endKey] of [['up', 'G9'], ['down', 'C-1']]) {
    const octave = button(lane, 'Octave ' + direction);
    for (let i = 0; i < 10 && await octave.isEnabled(); i++) await octave.click();
    assert.ok(await octave.isDisabled());
    await press(endKey);
    assert.ok((await cellName(4)).includes(endKey));
    await button(lane, 'Undo').click();
  }
  await cell(5).click();
  const shape = lane.getByRole('group', { name: 'Shape', exact: true });
  const behavior = lane.getByRole('group', { name: 'Chord behaviour' });
  const minor = button(shape, 'Minor');
  await minor.click();
  await press('E4');
  assert.equal(await button(behavior, 'Follow').getAttribute('aria-pressed'), 'true');
  assert.equal(await minor.getAttribute('aria-pressed'), 'true');
  const shaped = await cellName(5);
  await button(behavior, 'Fixed').click();
  await button(behavior, 'Follow').click();
  assert.equal(await cellName(5), shaped);
  assert.equal(await minor.getAttribute('aria-pressed'), 'true');
  await captureLane('synth-shape');
  await cell(6).click();
  const major = button(shape, 'Major');
  await major.scrollIntoViewIfNeeded();
  const from = await major.boundingBox();
  const to = await button(keys, 'E4').boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height * 0.8, { steps: 4 });
  await page.mouse.up();
  assert.equal(await major.getAttribute('aria-pressed'), 'true');
  assert.equal(await button(behavior, 'Follow').getAttribute('aria-pressed'), 'true');
  await button(lane, 'Undo').click();
  assert.equal(await lane.getByRole('group', { name: 'Cell kind' }).getByRole('button', { name: 'Rest' }).getAttribute('aria-pressed'), 'true');
  assert.equal(await cellName(5), shaped);
  if (vp.hasTouch) {
    await holdTogether(page, major, button(keys, 'E4'));
    assert.equal(await major.getAttribute('aria-pressed'), 'true');
    assert.equal(await button(behavior, 'Follow').getAttribute('aria-pressed'), 'true');
    await button(lane, 'Undo').click();
    await holdTogether(page, button(keys, 'C4'), button(keys, 'G4'));
    assert.match(await cellName(6), /2 note chord/);
    assert.equal(await button(behavior, 'Fixed').getAttribute('aria-pressed'), 'true');
    console.log('Two-finger shape and literal key input passed');
  }
  console.log('Tap and drag shape entry, Follow round trip and Undo passed at ' + vp.width);
  await cell(2).click();
  await button(lane, 'Multi').click();
  await cell(3).click();
  const triggers = synth.locator('.seq-trigger-always .seq-step-cell');
  const before = await Promise.all([cellName(2), cellName(3)]);
  assert.ok(before.every(name => name.includes(' off')));
  await button(lane, 'Enable 2 steps').click();
  for (const i of [2, 3]) {
    assert.match(await triggers.nth(i - 1).getAttribute('class'), /\bactive\b/);
    assert.equal(await cellName(i), before[i - 2].replace(/, step \d+ off$/, ''));
  }
  await button(lane, 'Close').click();
  await cell(5).click();
  const transport = synth.locator('[data-sequencer-transport="synth"]');
  const part = synth.locator('.seq-trigger-always .trigger-toggle');
  if (!(await part.evaluate(el => el.classList.contains('on')))) await part.click();
  if (!(await transport.evaluate(el => el.classList.contains('playing')))) await transport.click();
  const marker = lane.locator('.notes-cell[aria-current="step"]');
  await marker.waitFor({ timeout: 15000 });
  const visited = await lane.evaluate(async root => {
    const seen = new Set();
    const end = performance.now() + 12000;
    while (performance.now() < end) {
      const current = root.querySelector('[aria-current="step"] small');
      if (current) seen.add(Number(current.textContent));
      if (seen.has(2) && seen.has(3)) break;
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    return [...seen];
  });
  assert.ok(visited.includes(2) && visited.includes(3), 'Playback skipped enabled notes: ' + visited);
  assert.equal(await cell(5).getAttribute('aria-pressed'), 'true');
  await captureLane('synth-playing');
  await part.click();
  await marker.waitFor({ state: 'hidden' });
  assert.equal(await synth.locator('.seq-trigger-always .seq-step-cell.playing').count(), 0);
  await part.click();
  await marker.waitFor({ timeout: 15000 });
  await transport.click();
  await marker.waitFor({ state: 'hidden' });
  assert.equal(await synth.locator('.seq-trigger-always .seq-step-cell.playing').count(), 0);
  assert.equal(await cell(5).getAttribute('aria-pressed'), 'true');
  console.log('Enabled two written steps in one tap, followed playback independently of editing and stopped at ' + vp.width);
  await move('Drums');
  assert.match(await drumSlots.nth(3).getAttribute('class'), /active/);
  await move('Harmony');
  await harmony.locator('.brain-play').first().click();
  await button(harmony, 'Place in Synth 3 · A · Cell 5').waitFor();
  await move('Synth');
  assert.equal(await cellName(5), shaped, 'ordinary switching must leave the chord untouched');
  await move('Harmony');
  const singleName = await harmony.locator('.brain-actions strong').textContent();
  await button(harmony, 'Place in Synth 3 · A · Cell 5').click();
  await lane.waitFor();
  assert.equal(await cell(5).locator('.notes-cell-mark').textContent(), singleName);
  await button(lane, 'Return to Engine').click();
  await button(lane, 'Undo').click();
  assert.equal(await cellName(5), shaped);
  await button(lane, 'Close').click();
  await move('Harmony');
  await harmony.locator('.brain-play').first().click();
  await button(harmony, 'Return').waitFor();
  assert.equal(await harmony.locator('.brain-place-synth').count(), 0, 'Closed selection cannot receive a chord');
  await button(harmony, 'Return').click();
  console.log('One-click switching, Brain placement, two-tap note, batch edit, Undo and independent Paste passed at ' + vp.width);
}
