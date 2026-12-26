import assert from 'node:assert/strict';
import test from 'node:test';
import { HARMONY_PERFORMANCE_BANK_CODES, harmonyPerformanceBankIndex, harmonyPerformanceBankTrigger } from './harmonyPerformanceBank';

test('Z through M form one stable seven-key performance bank', () => {
  assert.deepEqual(HARMONY_PERFORMANCE_BANK_CODES, ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM']);
  assert.equal(harmonyPerformanceBankIndex('KeyZ', 'Z'), 0);
  assert.equal(harmonyPerformanceBankIndex('KeyM', 'm'), 6);
  assert.equal(harmonyPerformanceBankTrigger(6), 'M');
});
