import assert from 'node:assert/strict';
import test from 'node:test';

import { CoreProductStatePatchQueue } from './CoreProductStatePatchQueue';

test('accumulates queued patches with last-write-wins semantics', async () => {
  const applied: Array<{ state: Record<string, unknown>; reason: string }> = [];
  const queue = new CoreProductStatePatchQueue({
    latestSliderState: () => ({ base: true, shared: 0 }),
    applyProductState: async (state, reason) => {
      applied.push({ state, reason });
      return { applied: true, mode: 'dirty-diff' };
    },
  });

  const first = queue.apply({ first: true, shared: 1 }, 'product-patch');
  const second = queue.apply({ second: true, shared: 2 }, 'product-patch');

  assert.deepEqual(await Promise.all([first, second]), [
    { applied: true, mode: 'dirty-diff' },
    { applied: true, mode: 'dirty-diff' },
  ]);
  assert.deepEqual(applied, [{
    state: { base: true, shared: 2, first: true, second: true },
    reason: 'product-patch',
  }]);
});

test('critical commits consume older RAF patches without losing disjoint fields', async () => {
  let latest: Record<string, unknown> = {};
  const applications: Record<string, unknown>[] = [];
  const queue = new CoreProductStatePatchQueue({
    latestSliderState: () => latest,
    applyProductState: async (state) => {
      latest = state;
      applications.push(state);
      return { applied: true, mode: 'dirty-diff' };
    },
  });
  const ordinary = queue.apply({ shared: 1, unrelated: true }, 'product-patch');
  const critical = queue.apply({ shared: 2 }, 'product-patch', { revision: 1, triggerCritical: true });
  const subsequent = queue.apply({ shared: 3 }, 'product-patch');
  await Promise.all([ordinary, critical, subsequent]);
  assert.deepEqual(applications, [{ shared: 2, unrelated: true }, { shared: 3, unrelated: true }]);
});

test('awaited operations cannot publish ahead of earlier revisions, even after rejection', async () => {
  let latest: Record<string, unknown> = {};
  const calls: number[] = [];
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  const queue = new CoreProductStatePatchQueue({
    latestSliderState: () => latest,
    applyProductState: async (state, _reason, options) => {
      calls.push(options?.revision ?? 0);
      if (options?.revision === 1) { await waiting; throw new Error('asset rejected'); }
      latest = state;
      return { applied: true, mode: 'dirty-diff' };
    },
  });
  const first = queue.apply({ stale: true }, 'product-patch', { revision: 1 });
  const rejected = assert.rejects(first, /asset rejected/);
  const second = queue.apply({ valid: true }, 'product-patch', { revision: 2 });
  await Promise.resolve();
  assert.deepEqual(calls, [1]);
  release();
  await Promise.all([rejected, second]);
  assert.deepEqual(calls, [1, 2]);
  assert.deepEqual(latest, { valid: true });
});

test('lifecycle invalidation fences both awaited and pending control edits', async () => {
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  const calls: Record<string, unknown>[] = [];
  const queue = new CoreProductStatePatchQueue({
    latestSliderState: () => ({}),
    applyProductState: async (state, _reason, options) => {
      if (options?.revision === 1) {
        await waiting;
        if (!options.isCurrent?.()) throw Object.assign(new Error('cancelled'), { name: 'AbortError' });
      }
      calls.push(state);
      return { applied: true, mode: 'dirty-diff' };
    },
  });
  const inFlight = queue.apply({ stale: true }, 'product-patch', { revision: 1 });
  const rejected = assert.rejects(inFlight, { name: 'AbortError' });
  await Promise.resolve();
  const ordinary = queue.apply({ stalePending: true }, 'product-patch');
  queue.invalidate();
  const next = queue.apply({ fresh: true }, 'product-patch', { revision: 2 });
  release();
  assert.deepEqual(await ordinary, { applied: false, mode: 'deferred' });
  await Promise.all([rejected, next]);
  assert.deepEqual(calls, [{ fresh: true }]);
});
