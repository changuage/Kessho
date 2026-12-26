import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const productEvidenceReports = {
  'core:product:browser-runtime': 'docs/reports/kessho-product-browser-runtime-latest.json',
  'core:product:cpu': 'docs/reports/kessho-product-cpu-budget-latest.json',
  'core:product:page-cpu-comparison': 'docs/reports/kessho-product-page-cpu-comparison-latest.json',
  'core:product:page-cpu-before-after': 'docs/reports/kessho-product-page-cpu-before-after-latest.json',
  'core:product:sequencer-ui': 'docs/reports/kessho-product-sequencer-ui-parity-latest.json',
  'core:product:runtime-fallbacks': 'docs/reports/kessho-product-runtime-fallbacks-latest.json',
};

export function captureEvidence(root, path, step) {
  const bytes = readFileSync(resolve(root, path));
  const generatedAt = JSON.parse(bytes).generatedAt;
  const stamp = Date.parse(generatedAt);
  if (!Number.isFinite(stamp) || stamp < Date.parse(step.startedAt) || stamp > Date.parse(step.finishedAt)) {
    throw new Error(`${path} was not generated during ${step.step}`);
  }
  return { generatedAt, sha256: sha256(bytes) };
}

/** Bind final approval to both the checked-out revision and actual built bytes. */
export function productReleaseIdentity(root) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const commit = git('rev-parse', 'HEAD');
  if (process.env.GITHUB_ACTIONS === 'true' && commit !== process.env.GITHUB_SHA) {
    throw new Error('Product CI is not running on its expected GitHub commit');
  }
  const runtimePaths = ['worklets/kessho-core-product.worklet.js', 'worklets/kessho_core.wasm'];
  const runtime = {};
  for (const path of runtimePaths) {
    const source = readFileSync(resolve(root, 'public', path));
    const built = readFileSync(resolve(root, 'dist', path));
    if (!source.equals(built)) throw new Error(`Built Product runtime differs from public/${path}`);
    runtime[path] = sha256(built);
  }
  // The actual published app must embed the exact runtime proven by the
  // hosted job. Do not silently bless a privately regenerated WASM blob.
  if (process.env.GITHUB_ACTIONS === 'true') {
    const paths = [...runtimePaths.map((p) => 'public/' + p),
      'src/audio/generated/coreProductRuntimeAssetVersion.ts',
      'point-clouds/shared/embedded/kessho-product-core-assets.js'];
    for (const path of paths) {
      const committed = execFileSync('git', ['cat-file', 'blob', `HEAD:${path}`], {
        cwd: root, maxBuffer: 16 * 1024 * 1024,
      });
      const generated = readFileSync(resolve(root, path));
      if (!committed.equals(generated)) {
        throw new Error(`Regenerated Product artifact differs from HEAD: ${path} (committed ${sha256(committed)}, generated ${sha256(generated)})`);
      }
    }
    const worktreeStatus = git('status', '--porcelain', '--', ...paths);
    if (worktreeStatus) {
      console.log(`Regenerated Product bytes match HEAD despite worktree status: ${worktreeStatus}
${git('diff', '--summary', 'HEAD', '--', ...paths)}`);
    }
  }
  const assets = ['index.html', ...readdirSync(resolve(root, 'dist/assets'))
    .filter((name) => /\.(?:js|css)$/.test(name)).map((name) => 'assets/' + name)].sort();
  if (assets.length < 2) throw new Error('Built Product app assets are missing');
  const appFiles = assets.map((path) => [path, sha256(readFileSync(resolve(root, 'dist', path)))]);
  return { commit, runtime, appSha256: sha256(JSON.stringify(appFiles)) };
}
