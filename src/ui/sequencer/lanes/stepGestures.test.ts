import test from 'node:test';
import assert from 'node:assert/strict';
import type { KeyboardEvent, PointerEvent } from 'react';
import { probabilityKey, stepBarProps, trackStepPointer } from './stepGestures';

function pointerFixture() {
  const target = Object.assign(new EventTarget(), {
    setPointerCapture() {},
    getBoundingClientRect: () => ({ height: 40 }),
  });
  const start = { currentTarget: target, pointerId: 7, isPrimary: true, clientX: 2, clientY: 100,
    button: 0, preventDefault() {} } as unknown as PointerEvent<HTMLDivElement>;
  const send = (type: string, clientY: number, pointerId = 7) =>
    target.dispatchEvent(Object.assign(new Event(type), { clientX: 2, clientY, pointerId }));
  return { start, send };
}

test('lane capture keeps its owner, flushes a final movement once and cancels without a tap', () => {
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    const { start, send } = pointerFixture();
    const moves: number[] = [], results: boolean[] = [];
    trackStepPointer(start, e => moves.push(e.clientY), done => results.push(done));
    send('pointermove', 60, 9);
    send('pointerup', 90, 9);
    send('pointermove', 80);
    send(end, 50);
    send('lostpointercapture', 50);
    send('pointermove', 10);
    assert.deepEqual(moves, end === 'pointerup' ? [80, 50] : [80]);
    assert.deepEqual(results, [end === 'pointerup']);
  }
});

test('step bars read bounds once, skip repeated writes, support keys and reset to the lane default', () => {
  const { start, send } = pointerFixture();
  const values: number[] = [];
  const props = stepBarProps({ label: 'Expression', step: 4, inRange: true, min: 0, max: 1, value: .5,
    increment: .05, reset: 1, change: (_, value) => values.push(value), format: String, popup() {} });
  props.onPointerDown!(start);
  send('pointermove', 28);
  send('pointermove', 27);
  send('pointerup', 172);
  const key = (key: string) => ({ key, preventDefault() {}, stopPropagation() {} }) as KeyboardEvent<HTMLDivElement>;
  props.onKeyDown!(key('ArrowDown'));
  props.onKeyDown!(key('Backspace'));
  probabilityKey({ ...key('ArrowUp'), shiftKey: true }, .5, next => values.push(next));
  assert.deepEqual(values, [1, 0, .45, 1, .51]);
});
