import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { productReleaseIdentity, productEvidenceReports, captureEvidence } from './lib/productReleaseEvidence.mjs';

const root = process.cwd();
const now = new Date();
const reportJsonPath = resolve(root, 'docs/reports/kessho-product-default-gate-v3-latest.json');
const reportMarkdownPath = resolve(root, 'docs/reports/kessho-product-default-gate-v3-latest.md');

function readJson(path) {
  return JSON.parse(readFileSync(resolve(root, path), 'utf8'));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function stepByName(report, name) {
  return report.steps?.find((step) => step.step === name);
}

const packageJson = readJson('package.json');
const productCiReport = readJson('docs/reports/kessho-product-ci-latest.json');
const browserRuntimeReport = readJson('docs/reports/kessho-product-browser-runtime-latest.json');
const cpuReport = readJson('docs/reports/kessho-product-cpu-budget-latest.json');
const pageCpuReport = readJson('docs/reports/kessho-product-page-cpu-comparison-latest.json');
const pageCpuBeforeAfterReport = readJson('docs/reports/kessho-product-page-cpu-before-after-latest.json');
const sequencerReport = readJson('docs/reports/kessho-product-sequencer-ui-parity-latest.json');
const runtimeFallbackReport = readJson('docs/reports/kessho-product-runtime-fallbacks-latest.json');

const requiredPrerequisiteSteps = [
  'core:build:wasm',
  'build',
  'test:product-state-ordering',
  'test:mac-native-product-runtime',
  'core:product:native-render-path',
  'architecture:web-tsx-reachability',
  'test:live-note-input',
  'core:product:live-note-contract',
  'test:generated-sequencer-capture',
  'test:document-visibility',
  'core:product:background-audio',
  'core:product:background-audio-docs',
  'core:product:no-temporary-runtime-compat',
  'core:product:page-cpu-comparison',
  'core:product:page-cpu-before-after',
];
const configuredSteps = new Set(productCiReport.expectedSteps ?? productCiReport.prerequisiteSteps ?? []);
for (const step of requiredPrerequisiteSteps) {
  assert(configuredSteps.has(step), `Product Core CI report is missing required step ${step}`);
}
assert(productCiReport.finalGateStep === 'core:product:default-gate-v3', 'Product Core CI final gate contract is missing');

assert(productCiReport.summary?.status === 'pass', 'Product Core CI prerequisite report must pass');
assert(productCiReport.steps?.every((step) => step.status === 'pass'), 'Product Core CI contains a failed step');
for (const stepName of productCiReport.prerequisiteSteps ?? []) {
  assert(stepByName(productCiReport, stepName)?.status === 'pass', `Product Core CI prerequisite ${stepName} did not pass`);
}
assert(browserRuntimeReport.status === 'pass', 'Product browser-runtime report must pass');
assert(browserRuntimeReport.defaultRuntime === 'core-product', 'Product browser-runtime report must prove the production default');
assert(cpuReport.status === 'pass' && cpuReport.cpu?.status === 'pass' && cpuReport.heap?.status === 'pass', 'Product CPU/heap report must pass');
assert(pageCpuReport.status === 'pass', 'Product page CPU comparison must pass');
assert(
  pageCpuBeforeAfterReport.status === 'pass' || pageCpuBeforeAfterReport.status === 'inconclusive',
  `Product page CPU before/after report must pass or be inconclusive (got ${pageCpuBeforeAfterReport.status ?? 'missing'})`,
);
assert(pageCpuBeforeAfterReport.thresholds?.runCount === 3, 'Product page CPU before/after report must contain three runs per phase');
if (pageCpuBeforeAfterReport.status === 'pass') {
  assert(Array.isArray(pageCpuBeforeAfterReport.scenarios) && pageCpuBeforeAfterReport.scenarios.length > 0, 'Product page CPU before/after report must contain scenarios');
  assert(pageCpuBeforeAfterReport.scenarios.every((scenario) => scenario.status === 'pass'), 'Product page CPU before/after contains a median regression');
}
assert(
  !(pageCpuBeforeAfterReport.status === 'inconclusive' && pageCpuBeforeAfterReport.summary?.failedScenarioCount > 0),
  'Product page CPU before/after contains a valid regression alongside inconclusive evidence',
);
assert(runtimeFallbackReport.status === 'pass', 'Product runtime fallback behavior report must pass');
assert(sequencerReport.status === 'pass' && sequencerReport.fullRun === true, 'sequencer behavioral evidence must be the full passing run');

const updatedMs = Date.parse(productCiReport.updatedAt ?? productCiReport.generatedAt);
assert(Number.isFinite(updatedMs) && updatedMs <= now.getTime() &&
  now.getTime() - updatedMs < 24 * 60 * 60 * 1000, 'Product CI report is stale');
const releaseIdentity = productReleaseIdentity(root);
assert(JSON.stringify(releaseIdentity) === JSON.stringify(productCiReport.releaseIdentity),
  'Product CI report does not certify the current commit and built runtime');
for (const [step, path] of Object.entries(productEvidenceReports)) {
  const receipt = stepByName(productCiReport, step);
  assert(receipt?.status === 'pass', `Missing passing evidence step ${step}`);
  const actual = captureEvidence(root, path, receipt);
  assert(JSON.stringify(actual) === JSON.stringify(productCiReport.evidence?.[path]),
    `Stale or changed Product report ${path}`);
}
assert(pageCpuBeforeAfterReport.current?.commit === releaseIdentity.commit,
  'Paired CPU evidence belongs to a different candidate commit');

const report = {
  schemaVersion: 3,
  releaseIdentity,
  generatedAt: now.toISOString(),
  status: 'pass',
  // An inconclusive hosted-runner measurement is not a regression and keeps
  // the required CI check green, but it must not be mistaken for fresh CPU
  // promotion evidence.
  defaultPromotionReady: pageCpuBeforeAfterReport.status === 'pass',
  cpuEvidence: {
    pageBeforeAfterStatus: pageCpuBeforeAfterReport.status,
    inconclusive: pageCpuBeforeAfterReport.status === 'inconclusive',
  },
  webDefaultRuntime: 'core-product',
  localCi: {
    report: 'docs/reports/kessho-product-ci-latest.json',
    mode: productCiReport.mode,
    prerequisiteCount: productCiReport.prerequisiteSteps?.length ?? 0,
  },
  browserRuntime: {
    report: 'docs/reports/kessho-product-browser-runtime-latest.json',
    cases: browserRuntimeReport.cases ?? [],
  },
  cpu: {
    report: 'docs/reports/kessho-product-cpu-budget-latest.json',
    scenarios: cpuReport.cpu?.scenarios,
    pageComparison: pageCpuReport.summary,
    pageBeforeAfter: pageCpuBeforeAfterReport.summary,
  },
  sequencerBehavior: {
    report: 'docs/reports/kessho-product-sequencer-ui-parity-latest.json',
    caseCount: sequencerReport.selection?.caseCount,
  },
  packageScriptCount: Object.keys(packageJson.scripts ?? {}).length,
};

mkdirSync(resolve(root, 'docs/reports'), { recursive: true });
writeFileSync(reportJsonPath, `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(reportMarkdownPath, [
  '# Kessho Product Default Gate v3',
  '',
  `Generated: ${report.generatedAt}`,
  '',
  'Status: **PASS**',
  '',
  'Product Core is the production Web runtime default.',
  '',
  `Default promotion ready: **${report.defaultPromotionReady ? 'YES' : 'NO'}**`,
  '',
  `Prerequisite gates: ${report.localCi.prerequisiteCount}`,
  `Browser cases: ${report.browserRuntime.cases.length}`,
  `Page CPU scenarios: ${report.cpu.pageBeforeAfter?.scenarioCount ?? 0}`,
  `Page CPU before/after evidence: ${pageCpuBeforeAfterReport.status}`,
  '',
].join('\n'));
console.log('Kessho Product Default Gate v3 passed: core-product is the web default runtime');
