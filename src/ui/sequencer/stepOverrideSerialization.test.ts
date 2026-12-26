import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmptyStepOverrides, deserializeStepOverrides, serializeStepOverrides } from './stepOverrideSerialization';

test('canonical raw step signatures distinguish map-only edits and are stable across insertion order', () => {
  const part = createEmptyStepOverrides();
  part.triggerToggles[0] = new Map([[3, true], [8, false]]);
  part.triggerToggles[1] = new Map([[2, true]]);
  const first = JSON.stringify(serializeStepOverrides(part));
  part.triggerToggles[0] = new Map([[8, false], [3, true]]);
  assert.equal(JSON.stringify(serializeStepOverrides(part)), first);
  part.triggerToggles[0] = new Map([[4, true], [8, false]]);
  const updated = serializeStepOverrides(part);
  assert.notEqual(JSON.stringify(updated), first);
  const recalled = deserializeStepOverrides(updated)!;
  assert.deepEqual(recalled.triggerToggles[0], new Map([[4, true], [8, false]]));
  assert.deepEqual(recalled.triggerToggles[1], new Map([[2, true]]));
});
