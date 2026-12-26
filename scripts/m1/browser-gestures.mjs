import assert from 'node:assert/strict';

export async function dragNotes(page, from, to, touch, cancel = false, onPreview) {
  await from.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const center = async control => {
    const box = await control.boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const start = await center(from);
  const end = await center(to);
  const session = touch ? await page.context().newCDPSession(page) : null;
  try {
    if (session) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] });
    } else {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 4 });
    }
    await to.locator('xpath=self::*[@data-preview]').waitFor();
    await onPreview?.();
    if (session) await session.send('Input.dispatchTouchEvent', { type: cancel ? 'touchCancel' : 'touchEnd', touchPoints: [] });
    else {
      if (cancel) await page.keyboard.press('Escape');
      await page.mouse.up();
    }
    await page.locator('.notes-cell[data-preview]').first().waitFor({ state: 'hidden' });
  } finally { await session?.detach(); }
}

export async function holdTogether(page, modifier, key) {
  await modifier.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const session = await page.context().newCDPSession(page);
  try {
    const points = [];
    for (const control of [modifier, key]) {
      const box = await control.boundingBox();
      points.push({ id: points.length + 1, x: box.x + box.width / 2, y: box.y + box.height * 0.8 });
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points });
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally { await session.detach(); }
}

// Start with a trusted mouse or touch press so Chromium performs actual
// pointer capture. Inject the final coordinate separately from the last move.
async function press(page, surface, x, y, touch) {
  await surface.evaluate(element => element.addEventListener('pointerdown', e => {
    element.dataset.testPointer = String(e.pointerId);
  }, { once: true, capture: true }));
  let session;
  if (touch) {
    session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
  }
  return async () => {
    if (session) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      await session.detach();
    } else await page.mouse.up();
  };
}

export async function checkBrainCancel(page, harmony, touch) {
  const pad = harmony.locator('.brain-play').first();
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox();
  const up = await press(page, pad, box.x + box.width / 2, box.y + box.height / 2, touch);
  try {
    assert.equal(await pad.getAttribute('aria-pressed'), 'true');
    await pad.evaluate(button => {
      button.dispatchEvent(new PointerEvent('lostpointercapture', {
        bubbles: true, pointerId: Number(button.dataset.testPointer),
      }));
    });
    await harmony.getByRole('button', { name: 'Return', exact: true }).waitFor({ state: 'hidden', timeout: 1500 });
  } finally { await up(); }
  assert.equal(await pad.getAttribute('aria-pressed'), 'false');
}

export async function checkGrooveDrag(page, panel, touch) {
  const map = panel.locator('.groove-pad');
  const dots = map.locator('.groove-dot');
  const positions = () => dots.evaluateAll(nodes => nodes.map(n => [parseFloat(n.style.left), parseFloat(n.style.top)]));
  const moveAll = panel.getByRole('button', { name: 'Move all', exact: true });
  const drag = async (delta, end) => {
    await map.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const rect = await map.boundingBox();
    const [x, y] = (await positions())[0];
    const clientX = rect.x + rect.width * x / 100;
    const clientY = rect.y + rect.height * y / 100;
    const up = await press(page, map, clientX, clientY, touch);
    try {
      await map.evaluate((el, { end, clientX, clientY, dx, touch }) => {
        const send = (type, x) => el.dispatchEvent(new PointerEvent(type, {
          pointerId: Number(el.dataset.testPointer), pointerType: touch ? 'touch' : 'mouse',
          isPrimary: true, bubbles: true, clientX: x, clientY,
        }));
        send('pointermove', clientX + dx * 0.3);
        send(end, clientX + dx);
      }, { end, clientX, clientY, dx: rect.width * delta / 100, touch });
    } finally { await up(); }
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await dots.first().getAttribute('aria-pressed'), 'true');
  };
  const initial = await positions();
  const shifted = (rows, dx, all) => rows.map(([x, y], i) => [!i || all ? x + dx : x, y]);
  await drag(-10, 'pointerup');
  const moved = shifted(initial, -10, false);
  assert.deepEqual(await positions(), moved, 'Direct drag of unselected role must apply release coordinate');
  await moveAll.click();
  await drag(20, 'pointerup');
  const group = shifted(moved, 20, true);
  assert.deepEqual(await positions(), group, 'Move all must preserve relative positions');
  for (const end of ['pointercancel', 'lostpointercapture']) {
    await drag(10, end);
    assert.deepEqual(await positions(), group, 'Cancelled move must discard a pending update');
  }
  await drag(-20, 'pointerup');
  await moveAll.click();
  await drag(10, 'pointerup');
  assert.deepEqual(await positions(), initial);
  console.log('Direct role drag, Move all, release and interruption passed for ' + (touch ? 'touch' : 'mouse'));
}
