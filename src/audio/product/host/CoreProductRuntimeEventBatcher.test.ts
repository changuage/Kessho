import assert from 'node:assert/strict';
import test from 'node:test';
import type { CoreProductEvent } from '../../coreProductEvents';
import type { CoreProductRuntime } from '../../coreProductRuntime';
import { CoreProductRuntimeEventBatcher } from './CoreProductRuntimeEventBatcher';

const events = (count: number, base = 0) => Array.from({ length: count }, (_, index) => ({ eventKind: 1, index: base + index } as CoreProductEvent));
function fixture(renderRunning: boolean) {
  const posted: CoreProductEvent[][] = [];
  const runtime = {
    renderRunning,
    audioContext: { state: 'suspended' }, // e.g. native renderer owns actual playback
    postEvents: (group: readonly CoreProductEvent[]) => posted.push([...group]),
  };
  return { runtime, posted, batcher: new CoreProductRuntimeEventBatcher(runtime as unknown as CoreProductRuntime) };
}

test('suspended groups wait whole and later single events cannot overtake', () => {
  const { runtime, posted, batcher } = fixture(false);
  const initial = events(25), following = events(1, 25), last = events(18, 26);
  batcher.postMany(initial);
  batcher.post(following[0]!);
  batcher.postMany(last);
  assert.deepEqual(posted, []);
  runtime.renderRunning = true;
  batcher.flushWhenRuntimeRunning();
  assert.deepEqual(posted, [initial, following, last]);
  batcher.flushWhenRuntimeRunning();
  assert.equal(posted.length, 3);
});

test('a running native renderer accepts one complete nested batch while the decode context is suspended', () => {
  const { posted, batcher } = fixture(true);
  const initial = events(30), nested = events(5, 30), end = events(1, 35);
  batcher.run(() => {
    batcher.postMany(initial);
    batcher.run(() => batcher.postMany(nested));
    batcher.post(end[0]!);
  });
  assert.deepEqual(posted, [[...initial, ...nested, ...end]]);
});

test('oversize or throwing groups never publish a prefix', () => {
  const { posted, batcher } = fixture(true);
  assert.throws(() => batcher.postMany(events(4097)), RangeError);
  assert.throws(() => batcher.run(() => { batcher.postMany(events(4096)); batcher.post(events(1)[0]!); }), RangeError);
  assert.throws(() => batcher.run(() => { batcher.postMany(events(25)); throw new Error('op failed'); }), /op failed/);
  assert.equal(posted.length, 0);
  batcher.postMany(events(4096));
  assert.equal(posted.length, 1);
  assert.equal(posted[0]?.length, 4096);
});


test('many suspended single edits are bounded by actual event capacity, not group count', () => {
  const { runtime, posted, batcher } = fixture(false);
  for (let i = 0; i < 128; i++) batcher.post(events(1, i)[0]!);
  assert.equal(posted.length, 0);
  assert.throws(() => batcher.postMany(events(4096)), RangeError);
  runtime.renderRunning = true;
  batcher.flushWhenRuntimeRunning();
  assert.equal(posted.length, 128);
  assert.equal(posted[127]?.[0]?.index, 127);
});
