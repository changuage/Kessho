import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { captureEvidence } from './productReleaseEvidence.mjs';

test('provenance rejects a report from an earlier run even when recent', () => {
  const root = mkdtempSync(join(tmpdir(), 'product-evidence-'));
  try {
    const path = 'report.json';
    const receipt = { step: 'test', startedAt: '2026-01-01T00:01:00Z', finishedAt: '2026-01-01T00:02:00Z' };
    writeFileSync(join(root, path), JSON.stringify({ generatedAt: '2026-01-01T00:00:59Z' }));
    assert.throws(() => captureEvidence(root, path, receipt), /not generated/);
    writeFileSync(join(root, path), JSON.stringify({ generatedAt: '2026-01-01T00:01:01Z' }));
    const first = captureEvidence(root, path, receipt);
    writeFileSync(join(root, path), JSON.stringify({ generatedAt: first.generatedAt, different: true }));
    assert.notEqual(captureEvidence(root, path, receipt).sha256, first.sha256);
  } finally { rmSync(root, { force: true, recursive: true }); }
});
