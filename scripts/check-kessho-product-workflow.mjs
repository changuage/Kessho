import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const workflowPath = '.github/workflows/product-core-ci.yml';
const workflow = readFileSync(resolve(root, workflowPath), 'utf8');
const browserRuntime = readFileSync(resolve(root, 'scripts/check-kessho-product-browser-runtime.mjs'), 'utf8');
const browserRuntimeHelperPath = 'scripts/lib/browserProductRuntime.mjs';
const browserRuntimeHelper = readFileSync(resolve(root, browserRuntimeHelperPath), 'utf8');

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function sectionBetween(source, startToken, endToken) {
  const start = source.indexOf(startToken);
  assert(start >= 0, `Workflow is missing ${startToken}`);
  const end = source.indexOf(endToken, start + startToken.length);
  assert(end > start, `Workflow is missing ${endToken} after ${startToken}`);
  return source.slice(start, end);
}

const pullRequestSection = sectionBetween(workflow, 'pull_request:', '  push:');
const pushSection = sectionBetween(workflow, 'push:', '\njobs:');

assert(!/\bpaths(?:-ignore)?:/.test(pullRequestSection), 'Product PR CI must not exclude source paths');
assert(!/\bpaths(?:-ignore)?:/.test(pushSection), 'Product main CI must not exclude source paths');
assert(/branches:\s*\[main\]/.test(pushSection), 'Product CI must run on every main push');
const requiredCommands = [
  'npx playwright install chromium',
  'npm run core:product:ci:prereqs',
  'npm run core:product:default-gate-v3',
];

for (const command of requiredCommands) {
  assert(workflow.includes(command), `Product Core workflow is missing command: ${command}`);
}

const runCommands = workflow
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line.startsWith('- run: '))
  .map((line) => line.slice('- run: '.length).trim());
assert(
  runCommands.filter((command) => command.startsWith('npm run ')).at(-1) === 'npm run core:product:default-gate-v3',
  'Product Default Gate v3 must be the final Product Core workflow command',
);
assert(
  !runCommands.includes('npm run core:product:default-gate-v2'),
  'Product Core workflow must not run Product Default Gate v2',
);

for (const token of [
  "from './lib/browserProductRuntime.mjs'",
  'await startPreview(',
  'await vite.stop();',
  'default-pad-note',
  'default-lead-note',
  'default-sample-and-synth',
  "capture?.engine === 'core-product'",
  'kessho-product-browser-runtime-latest.json',
]) {
  assert(browserRuntime.includes(token), `Product browser runtime proof is missing token: ${token}`);
}

for (const token of [
  'export async function startPreview(',
  "spawn('npm', ['run', 'preview', '--', '--host', '127.0.0.1'",
  '--strictPort',
  'Timed out waiting for',
]) {
  assert(browserRuntimeHelper.includes(token), `Product browser runtime preview helper is missing token: ${token}`);
}

assert(
  /runs-on:\s+macos-15/.test(workflow),
  'Product Core workflow must run on macOS 15 for the pinned Apple build and performance environment',
);
assert(
  /actions\/checkout@v[56]/.test(workflow) &&
    /actions\/setup-node@v[56]/.test(workflow) &&
    workflow.includes('node-version: 24'),
  'Product Core workflow must use Node 24-backed actions and pin the Node version used by local Product Core scripts',
);
const pinnedEmsdk = readFileSync(resolve(root, '.github/workflows/wasm-ci.yml'), 'utf8').match(/EMSDK_VERSION:\s*([0-9.]+)/)?.[1];
assert(
  pinnedEmsdk && workflow.includes(`EMSDK_VERSION: ${pinnedEmsdk}`) &&
    workflow.includes('./emsdk/emsdk install "$EMSDK_VERSION"') && workflow.includes('./emsdk/emsdk activate "$EMSDK_VERSION"'),
  'Product CI must install the same pinned Emscripten release as WASM CI',
);

console.log('Kessho Product workflow contract checks passed');
