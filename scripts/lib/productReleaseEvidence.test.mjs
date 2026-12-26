import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { captureEvidence, productReleaseIdentity } from './productReleaseEvidence.mjs';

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

test('hosted release provenance compares committed bytes, not generated file modes', () => {
  const root = mkdtempSync(join(tmpdir(), 'product-release-'));
  const originalActions = process.env.GITHUB_ACTIONS;
  const originalSha = process.env.GITHUB_SHA;
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const write = (path, bytes) => {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  };
  const runtime = ['worklets/kessho-core-product.worklet.js', 'worklets/kessho_core.wasm'];
  const paths = [...runtime.map((path) => 'public/' + path),
    'src/audio/generated/coreProductRuntimeAssetVersion.ts',
    'point-clouds/shared/embedded/kessho-product-core-assets.js'];
  const originalBytes = Buffer.from([0, 1, 2, 255, 13, 10]);
  const changedBytes = Buffer.from([0, 1, 2, 254, 13, 10]);
  try {
    git('init', '-q');
    git('config', 'user.name', 'Product Evidence Test');
    git('config', 'user.email', 'product-evidence@example.invalid');
    git('config', 'core.filemode', 'true');
    git('config', 'core.autocrlf', 'false');
    for (const path of paths) write(path, originalBytes);
    for (const path of runtime) write('dist/' + path, originalBytes);
    write('dist/index.html', '<html>test</html>');
    write('dist/assets/app.js', 'export {};');
    git('add', '.');
    git('commit', '-qm', 'Fixture');
    process.env.GITHUB_ACTIONS = 'true';
    process.env.GITHUB_SHA = git('rev-parse', 'HEAD');
    const before = productReleaseIdentity(root);

    chmodSync(join(root, paths[1]), 0o755);
    assert.notEqual(git('status', '--porcelain', '--', paths[1]), '');
    assert.deepEqual(productReleaseIdentity(root), before);
    chmodSync(join(root, paths[1]), 0o644);

    for (const path of paths) {
      write(path, changedBytes);
      if (path.startsWith('public/')) write('dist/' + path.slice(7), changedBytes);
      assert.throws(() => productReleaseIdentity(root), (error) =>
        error.message.includes(`Regenerated Product artifact differs from HEAD: ${path}`) &&
        error.message.includes('committed ') && error.message.includes('generated '));
      write(path, originalBytes);
      if (path.startsWith('public/')) write('dist/' + path.slice(7), originalBytes);
    }
    write('dist/' + runtime[0], changedBytes);
    assert.throws(() => productReleaseIdentity(root), /Built Product runtime differs from public/);
    write('dist/' + runtime[0], originalBytes);
    assert.deepEqual(productReleaseIdentity(root), before);
  } finally {
    if (originalActions === undefined) delete process.env.GITHUB_ACTIONS;
    else process.env.GITHUB_ACTIONS = originalActions;
    if (originalSha === undefined) delete process.env.GITHUB_SHA;
    else process.env.GITHUB_SHA = originalSha;
    rmSync(root, { force: true, recursive: true });
  }
});
