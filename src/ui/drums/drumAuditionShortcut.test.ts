import assert from 'node:assert/strict';
import test from 'node:test';
import { allowsArmedDrumAuditionShortcut } from './drumAuditionShortcut';

test('armed shortcut overrides only actual drum audition focus; disarmed and unrelated controls stay protected', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'Element');
  const actual = '.drum-root button.vc-trigger-sm[data-voice]:not(:disabled)';
  const excluded = 'input, textarea, select, [contenteditable="true"], [role="slider"], dialog, [role="dialog"]';
  class MockElement {
    constructor(private readonly matches: readonly string[]) {}
    closest(selector: string) { return this.matches.includes(selector) ? this : null; }
  }
  Object.defineProperty(globalThis, 'Element', { configurable: true, value: MockElement });
  const evt = (target: unknown, mods: Partial<Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>> = {}) => ({
    target: target as EventTarget | null, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods,
  });
  const noise = new MockElement([actual]);
  try {
    assert.equal(allowsArmedDrumAuditionShortcut(evt(noise), true, true), true);
    assert.equal(allowsArmedDrumAuditionShortcut(evt(noise), false, true), false);
    assert.equal(allowsArmedDrumAuditionShortcut(evt(noise), true, false), false);
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey'] as const) {
      assert.equal(allowsArmedDrumAuditionShortcut(evt(noise, { [modifier]: true }), true, true), false);
    }
    for (const control of [new MockElement([]), new MockElement([excluded]), new MockElement([actual, excluded]), null, {}]) {
      assert.equal(allowsArmedDrumAuditionShortcut(evt(control), true, true), false);
    }
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'Element', descriptor);
    else Reflect.deleteProperty(globalThis, 'Element');
  }
});
