#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import {
  collectReportMetadata,
  writeJsonReport,
  writeMarkdownReport,
} from './product-core/lib/reporting.mjs';
import {
  PAGE_CPU_MAX_MEASUREMENT_OUTLIER_RATIO,
  PAGE_CPU_MAX_RAW_REGRESSION_PERCENT,
  PAGE_CPU_MAX_REGRESSION_PERCENT,
  PAGE_CPU_RUN_COUNT,
  assessPairedPageCpuMeasurementQuality,
  classifyPageCpuRegression,
  describePairedPageCpuQuality,
  normalizedPageCpuRegressionPercent,
  overallPageCpuGateStatus,
  pairedNormalizedPageCpuRegressionPercent,
  pageCpuGateExitCode,
  planPairedPageCpuRetry,
  resolvePageCpuBaselineRef,
} from './lib/kesshoProductPageCpuBeforeAfter.mjs';
import {
  PAGE_CPU_COLLECTION_METHOD,
  PAGE_CPU_PAIRED_REPLICATE_COUNT,
  validatePageCpuReplicateSample,
  collectScenarioLocalPageCpuRuns,
  selectPageCpuScenarioIds,
} from './lib/kesshoProductPageCpuComparison.mjs';

const root = process.cwd();
const pageCpuComparisonScriptPath = resolve(root, 'scripts/check-kessho-product-page-cpu-comparison.mjs');
const RUN_COUNT = PAGE_CPU_RUN_COUNT;
const MAX_REGRESSION_PERCENT = PAGE_CPU_MAX_REGRESSION_PERCENT;
const MAX_MEASUREMENT_OUTLIER_RATIO = PAGE_CPU_MAX_MEASUREMENT_OUTLIER_RATIO;
const BASE_PORT = 4300;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function parseArgs(argv) {
  const args = {
    durationMs: 12000,
    settleMs: 1000,
    // Let async preset bootstrap settle before the measured CPU window.
    warmupMs: 5000,
    port: BASE_PORT,
    reuseReport: false,
    steady: false,
    scenarios: [],
    baselineRef: process.env.KESSHO_PRODUCT_PAGE_CPU_BASELINE_REF ?? null,
  };
  for (const arg of argv) {
    if (arg.startsWith('--duration-ms=')) args.durationMs = Number(arg.slice('--duration-ms='.length));
    else if (arg.startsWith('--settle-ms=')) args.settleMs = Number(arg.slice('--settle-ms='.length));
    else if (arg.startsWith('--warmup-ms=')) args.warmupMs = Number(arg.slice('--warmup-ms='.length));
    else if (arg.startsWith('--port=')) args.port = Number(arg.slice('--port='.length));
    else if (arg.startsWith('--baseline-ref=')) args.baselineRef = arg.slice('--baseline-ref='.length);
    else if (arg === '--steady') args.steady = true;
    else if (arg.startsWith('--scenario=')) args.scenarios.push(arg.slice('--scenario='.length));
    else if (arg === '--reuse-report') args.reuseReport = true;
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/check-kessho-product-page-cpu-before-after.mjs [--duration-ms=12000] [--settle-ms=1000] [--warmup-ms=5000] [--port=4300] [--baseline-ref=REF] [--steady] [--scenario=global]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  assert(Number.isFinite(args.durationMs) && args.durationMs > 0, '--duration-ms must be positive');
  assert(Number.isFinite(args.settleMs) && args.settleMs >= 0, '--settle-ms must be non-negative');
  assert(Number.isFinite(args.warmupMs) && args.warmupMs >= 0, '--warmup-ms must be non-negative');
  assert(Number.isInteger(args.port) && args.port > 0, '--port must be a positive integer');
  return args;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function readGitCommit(cwd) {
  return execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd,
    encoding: 'utf8',
  }).trim();
}

function resolveBaselineRef(args) {
  const dirty = spawnSync('git', ['diff', '--quiet', 'HEAD', '--'], { cwd: root }).status !== 0;
  return resolvePageCpuBaselineRef({
    explicitRef: args.baselineRef,
    githubActions: process.env.GITHUB_ACTIONS === 'true',
    pullRequestBaseRef: process.env.KESSHO_PRODUCT_PAGE_CPU_PULL_REQUEST_BASE_SHA,
    pushBeforeRef: process.env.KESSHO_PRODUCT_PAGE_CPU_PUSH_BEFORE_SHA,
    dirty,
  });
}

class PageCpuInconclusiveError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PageCpuInconclusiveError';
  }
}

function median(values) {
  const finite = values.filter((value) => Number.isFinite(value)).sort((left, right) => left - right);
  assert(finite.length > 0, 'median requires at least one finite measurement');
  return finite[Math.floor(finite.length / 2)];
}

function medianRunValues(values) {
  const finite = values.filter((value) => Number.isFinite(value));
  assert(finite.length === RUN_COUNT, `expected ${RUN_COUNT} finite measurements, received ${finite.length}`);
  return median(finite);
}

function medianOrNull(values) {
  const finite = values.filter((value) => Number.isFinite(value));
  return finite.length === RUN_COUNT ? median(finite) : null;
}

function round(value, digits = 6) {
  return Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
}

function percentChange(from, to) {
  if (!Number.isFinite(from) || from <= 0 || !Number.isFinite(to)) return null;
  return ((to - from) / from) * 100;
}

function summarizeRun(report) {
  assert(report?.status === 'pass', `page CPU run did not pass: ${report?.status ?? 'missing status'}`);
  const scenarios = report.scenarios ?? [];
  assert(scenarios.length > 0, 'page CPU run did not produce scenarios');
  return {
    generatedAt: report.generatedAt,
    metadata: report.metadata,
    defaults: report.defaults,
    scenarios: scenarios.map((scenario) => {
      const product = scenario.engines?.['core-product'];
      const web = scenario.engines?.['web-ts'];
      assert(product && web, `${scenario.id}: both Product and Web TS measurements are required`);
      return {
        id: scenario.id,
        label: scenario.label,
        productBrowserProcessCpuPercent: product.browserProcessCpuPercent,
        productProcessCpuSeconds: product.processCpuSeconds,
        ...(args.steady ? {
          audioMs: product.audioMs, benchmarkEpoch: product.benchmarkEpoch,
          frames: product.capture.frames, activeVoices: product.capture.activeVoices,
          missedQuantumCount: product.capture.missedQuantumCount,
        } : {}),
        webBrowserProcessCpuPercent: web.browserProcessCpuPercent,
        webProcessCpuSeconds: web.processCpuSeconds,
        ...(product.capture.walk ? { productWalk: product.capture.walk, webWalk: web.capture.walk } : {}),
        productInternalOverlayCpu: product.internalOverlayCpu?.avgPercent ?? null,
        webInternalOverlayCpu: web.internalOverlayCpu?.avgPercent ?? null,
        // Preserve the actual workload and CPU roster for every accepted pair.
        // These diagnostics never replace or alter a gate metric.
        productDiagnostics: {
          benchmarkEpoch: product.benchmarkEpoch, wallSeconds: product.wallSeconds,
          processCpuSeconds: product.processCpuSeconds, browserProcessCpuPercent: product.browserProcessCpuPercent,
          replicates: product.replicates,
          cpuSecondsByType: product.browserProcessCpuSecondsByType, processRoster: product.processRoster,
          capture: product.capture,
        },
        webDiagnostics: {
          benchmarkEpoch: web.benchmarkEpoch, wallSeconds: web.wallSeconds,
          processCpuSeconds: web.processCpuSeconds, browserProcessCpuPercent: web.browserProcessCpuPercent,
          replicates: web.replicates,
          cpuSecondsByType: web.browserProcessCpuSecondsByType, processRoster: web.processRoster,
          capture: web.capture,
        },
      };
    }),
  };
}

function removeReportIfPresent(cwd) {
  const path = join(cwd, pageCpuReportPath);
  if (existsSync(path)) unlinkSync(path);
}

function runPageCpuComparison(cwd, phase, runIndex, args, port, scenarioId) {
  removeReportIfPresent(cwd);
  console.log(`\n[${phase} ${runIndex}/${RUN_COUNT} · ${scenarioId}] page CPU comparison on ${readGitCommit(cwd)} (port ${port})`);
  const result = spawnSync(process.execPath, [
    pageCpuComparisonScriptPath,
    '--paired-run',
    ...(args.steady ? ['--steady'] : []),
    '--scenario=' + scenarioId,
    `--duration-ms=${args.durationMs}`,
    `--settle-ms=${args.settleMs}`,
    `--warmup-ms=${args.warmupMs}`,
    `--port=${port}`,
  ], {
    cwd,
    env: { ...process.env, BROWSER: 'none' },
    stdio: 'inherit',
  });
  const reportPath = join(cwd, pageCpuReportPath);
  if (result.status !== 0) {
    const error = new Error(`${phase} page CPU run ${runIndex} exited with ${result.status ?? result.signal}`);
    // The failed baseline checkout is temporary. Preserve its actual failure
    // report (including successful subcaptures) before the checkout is retired.
    if (existsSync(reportPath)) {
      try { error.failedChildMeasurement = readJson(reportPath); }
      catch (readError) { error.failedChildMeasurement = {status:'unreadable',error:String(readError)}; }
    }
    throw error;
  }
  assert(existsSync(reportPath), `${phase} page CPU run ${runIndex} did not write ${pageCpuReportPath}`);
  return summarizeRun(readJson(reportPath));
}

function collectPairedPageCpuRuns({ baselineCwd, currentCwd, args, basePort, label = '' }) {
  const scenarioIds = selectPageCpuScenarioIds(args.scenarios);
  return collectScenarioLocalPageCpuRuns({ basePort, runCount: RUN_COUNT, scenarioIds }, planned => {
    const cwd = planned.phase === 'baseline' ? baselineCwd : currentCwd;
    const phaseLabel = label ? `${planned.phase} ${label}` : planned.phase;
    // The comparator remains the same absolute current harness path for both
    // phases; only its product checkout (cwd) and fresh port differ.
    return runPageCpuComparison(cwd, phaseLabel, planned.runIndex, args, planned.port, planned.scenarioId);
  });
}

// Earlier revisions have the same capture loop but no timing callbacks.
// Insert only the measurement boundaries into the disposable baseline copy.
function addPlaybackBoundaries(directory) {
  const path = join(directory, 'src/audio/sonicParityHarness.ts');
  const source = readFileSync(path, 'utf8');
  if (source.includes("options.onPlaybackBoundary('start'")) return;
  const start = "        scheduleStateEvents();";
  const wait = "        await delay(durationMs);";
  const marker = start + '\n' + wait;
  assert(source.split(marker).length === 2, 'Baseline capture loop is incompatible with --steady');
  const instrumented = [
    start,
    "        if (options.onPlaybackBoundary) await options.onPlaybackBoundary('start', ctx.currentTime);",
    wait,
    "        if (options.onPlaybackBoundary) await options.onPlaybackBoundary('end', ctx.currentTime);",
  ].join('\n');
  writeFileSync(path, source.replace(marker, instrumented));
}

// Supply the same optional measurement hooks to older checkouts without
// replacing their engines, clocks, modulation paths or capture logic.
function addWalkProbe(directory) {
  const insert = (file, marker, extra) => {
    const path = join(directory, 'src/audio', file);
    const source = readFileSync(path, 'utf8');
    if (source.includes(extra)) return;
    assert(source.split(marker).length === 2, 'Incompatible walk probe in ' + file);
    writeFileSync(path, source.replace(marker, marker + '\n' + extra));
  };
  insert('reference/webTs/engine.ts', "      engineMode: 'web-ts',", '      runtimeWalkPositions: this.runtimeWalkPositions,');
  insert('sonicParityHarness.ts', '      await engine.start(state);',
    '      if (options.runtimeWalkRanges) engine.setRuntimeWalkRanges?.(options.runtimeWalkRanges);');
  insert('sonicParityHarness.ts', '        latestDebugState = getDebugState();',
    '        options.onTelemetry?.(latestDebugState);');
  insert('sonicParityHarness.ts', '        if (options.captureStems) engine.setVisualTelemetryActive?.(false);',
    '        if (options.runtimeWalkRanges) engine.setRuntimeWalkRanges?.({});');
}

function createBaselineCheckout(ref) {
  const resolvedRef = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], {
    cwd: root, encoding: 'utf8',
  }).trim();
  const nodeModules = join(root, 'node_modules');
  assert(existsSync(nodeModules), 'current node_modules is required for baseline measurement');
  const path = mkdtempSync(join(tmpdir(), 'kessho-page-cpu-'));
  const dispose = () => rmSync(path, { recursive: true, force: true });
  try {
    execFileSync('git', ['clone', '--local', '--no-checkout', '--quiet', root, path]);
    execFileSync('git', ['checkout', '--quiet', '--detach', resolvedRef], { cwd: path });
    symlinkSync(nodeModules, join(path, 'node_modules'), 'dir');
    if (args.steady) addPlaybackBoundaries(path);
    if (args.scenarios.includes('synth-walk')) addWalkProbe(path);
    return { path, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

function aggregatePhase(runs) {
  const scenarioIds = runs[0].scenarios.map((scenario) => scenario.id);
  return scenarioIds.map((id) => {
    const rows = runs.map((run) => run.scenarios.find((scenario) => scenario.id === id));
    assert(rows.every(Boolean), `${id}: scenario missing from one of the ${RUN_COUNT} runs`);
    const first = rows[0];
    return {
      id,
      label: first.label,
      productBrowserProcessCpuPercentMedian: medianRunValues(rows.map((row) => row.productBrowserProcessCpuPercent)),
      productProcessCpuSecondsMedian: medianRunValues(rows.map((row) => row.productProcessCpuSeconds)),
      webBrowserProcessCpuPercentMedian: medianRunValues(rows.map((row) => row.webBrowserProcessCpuPercent)),
      webProcessCpuSecondsMedian: medianRunValues(rows.map((row) => row.webProcessCpuSeconds)),
      productInternalOverlayCpuMedian: medianOrNull(rows.map((row) => row.productInternalOverlayCpu)),
      webInternalOverlayCpuMedian: medianOrNull(rows.map((row) => row.webInternalOverlayCpu)),
      runValues: rows.map((row) => ({
        productBrowserProcessCpuPercent: row.productBrowserProcessCpuPercent,
        webBrowserProcessCpuPercent: row.webBrowserProcessCpuPercent,
      })),
      replicateProductCpuMedians: Array.from({ length: PAGE_CPU_PAIRED_REPLICATE_COUNT }, (_, index) =>
        medianRunValues(rows.map(row => row.productDiagnostics.replicates[index].browserProcessCpuPercent))),
    };
  });
}

function comparePhases(baseline, current) {
  const currentById = new Map(current.map((scenario) => [scenario.id, scenario]));
  return baseline.map((before) => {
    const after = currentById.get(before.id);
    assert(after, `${before.id}: current median is missing`);
    const productRegressionPercent = percentChange(
      before.productBrowserProcessCpuPercentMedian,
      after.productBrowserProcessCpuPercentMedian,
    );
    const webRegressionPercent = percentChange(
      before.webBrowserProcessCpuPercentMedian,
      after.webBrowserProcessCpuPercentMedian,
    );
    const productVsWebSavedPercent = percentChange(
      after.webBrowserProcessCpuPercentMedian,
      after.productBrowserProcessCpuPercentMedian,
    );
    const phaseMedianProductVsWebRegressionPercent = normalizedPageCpuRegressionPercent({
      baselineProduct: before.productBrowserProcessCpuPercentMedian,
      baselineWeb: before.webBrowserProcessCpuPercentMedian,
      currentProduct: after.productBrowserProcessCpuPercentMedian,
      currentWeb: after.webBrowserProcessCpuPercentMedian,
    });
    const pairedProductVsWebRegressionValues = before.runValues.map((run, index) =>
      pairedNormalizedPageCpuRegressionPercent({
        baselineProduct: run.productBrowserProcessCpuPercent,
        currentProduct: after.runValues[index]?.productBrowserProcessCpuPercent,
        baselineWeb: run.webBrowserProcessCpuPercent,
        currentWeb: after.runValues[index]?.webBrowserProcessCpuPercent,
      }));
    const productVsWebRegressionPercent = medianOrNull(pairedProductVsWebRegressionValues);
    const replicateRawRegressionPercents = before.replicateProductCpuMedians.map((value, index) =>
      percentChange(value, after.replicateProductCpuMedians[index]));
    assert(replicateRawRegressionPercents.every(Number.isFinite) && Number.isFinite(productRegressionPercent), 'Invalid raw replicate ordinal regression evidence');
    const strongestRaw = Math.max(productRegressionPercent, ...replicateRawRegressionPercents);
    // Pooling must never conceal the unchanged catastrophic guard on a
    // complete predeclared replicate ordinal. The normal 3% comparison
    // still uses the pooled Product/Web samples and original classifier.
    const rawForGate = strongestRaw > PAGE_CPU_MAX_RAW_REGRESSION_PERCENT ? strongestRaw : productRegressionPercent;
    return {
      id: before.id,
      label: before.label,
      baseline: before,
      current: after,
      productRegressionPercent,
      replicateRawRegressionPercents,
      webRegressionPercent,
      phaseMedianProductVsWebRegressionPercent,
      productVsWebRegressionPercent,
      productVsWebSavedPercent: productVsWebSavedPercent === null ? null : -productVsWebSavedPercent,
      ...classifyPageCpuRegression({
        rawRegressionPercent: rawForGate,
        normalizedRegressionPercent: productVsWebRegressionPercent,
        pairedNormalizedRegressionPercents: pairedProductVsWebRegressionValues,
      }),
    };
  });
}

function writeReport(report) {
  writeJsonReport(reportJsonPath, report);
  const lines = [
    '# Kessho Product Page CPU Before/After',
    '',
    `Generated: ${report.generatedAt}`,
    '',
    `Baseline ref: ${report.baseline.ref ?? 'n/a'}`,
    `Baseline commit: ${report.baseline.commit}`,
    `Current worktree commit: ${report.current.commit}`,
    '',
    `Status: **${report.status.toUpperCase()}**`,
    '',
    `Runs per phase: ${report.thresholds.runCount}; aggregation: ${report.thresholds.aggregation}`,
    `Raw Product median delta (diagnostic; ${report.thresholds.maxRawProductRegressionPercent}% catastrophic guard): ${Number.isFinite(report.summary.maxProductRegressionPercent) ? `${report.summary.maxProductRegressionPercent.toFixed(2)}%` : 'n/a'}`,
    `Normalized Product/Web threshold: ${report.thresholds.maxNormalizedRegressionPercent}%; raw Product catastrophic guard: ${report.thresholds.maxRawProductRegressionPercent}%`,
    `Maximum raw replicate-ordinal median delta (${report.thresholds.maxRawProductRegressionPercent}% guard): ${Number.isFinite(report.summary.maxReplicateRawRegressionPercent) ? report.summary.maxReplicateRawRegressionPercent.toFixed(2) + '%' : 'n/a'}`,
    `Measurement validity: retry both phases once when a Product/Web CPU sample is more than ${((MAX_MEASUREMENT_OUTLIER_RATIO - 1) * 100).toFixed(0)}% away from the phase's other samples; a second invalid set is INCONCLUSIVE`,
    '',
    `Passing scenarios: ${report.summary.passingScenarioCount ?? '-'}/${report.summary.scenarioCount ?? '-'}`,
    `Maximum normalized Product CPU regression: ${Number.isFinite(report.summary.maxNormalizedProductRegressionPercent) ? `${report.summary.maxNormalizedProductRegressionPercent.toFixed(2)}%` : 'n/a'}`,
    '',
    '| Page | Baseline Product median % | Current Product median % | Product change % | Normalized Product/Web change % | Current Product saved vs Web TS % | Status |',
    '| --- | ---: | ---: | ---: | ---: | ---: | --- |',
  ];
  for (const scenario of report.scenarios) {
    lines.push(`| ${scenario.label} | ${scenario.baseline.productBrowserProcessCpuPercentMedian.toFixed(3)} | ${scenario.current.productBrowserProcessCpuPercentMedian.toFixed(3)} | ${scenario.productRegressionPercent?.toFixed(2) ?? '-'} | ${scenario.productVsWebRegressionPercent?.toFixed(2) ?? '-'} | ${scenario.productVsWebSavedPercent?.toFixed(2) ?? '-'} | ${scenario.status.toUpperCase()} |`);
  }
  lines.push(
    '',
    '## Method',
    '',
    '- Both revisions run the selected scenarios three times with matching duration, warmup, settle and browser settings.',
    '- Baseline and current are paired consecutively for each scenario, with the phase order alternating per pair. They use the identical current harness, with the same fixed UTC harmony seed, explicit capture-start phase anchors and unchanged capture windows.',
    '- Each accepted phase/scenario sample contains two predeclared original full captures per mode (Product/Web/Web/Product), pooled by CPU seconds divided by wall seconds. All raw workload, process roster and per-type evidence is retained; no selective trials. Thresholds, audio assertions and three accepted phase groups remain unchanged. The 20% hard raw guard also applies independently to each complete replicate ordinal.',
    '- A process-info outlier causes one paired retry of both phases; rejected runs are never used as accepted samples. Their separate diagnostics are retained for diagnosis, while the gate still aggregates exactly three valid complete runs per phase.',
    '- Browser-process CPU percent is measured around the same Product/Web TS page capture used by the focused comparison.',
    '- The baseline is a detached worktree at the explicit `--baseline-ref` (or `KESSHO_PRODUCT_PAGE_CPU_BASELINE_REF`); otherwise it uses `HEAD` for tracked-dirty local changes and `HEAD^` for a clean commit.',
    '- Acceptance uses paired Product/Web difference-in-differences: a scenario is a regression only when both raw Product and normalized Product/Web deltas exceed 3%; any raw Product increase above the 20% catastrophic guard fails independently. Raw and normalized medians remain in the report for diagnosis.',
    '- If the raw and normalized medians exceed 3% but every accepted paired normalized sample is not finite and above 3%, the scenario is inconclusive rather than a regression.',
    '- An invalid paired sample set after the bounded retry is reported as inconclusive and exits successfully so hosted-runner instability cannot masquerade as an application regression. The aggregate/default gate preserves the inconclusive outcome for follow-up.',
  );
  if (report.error) lines.push('', '## Error', '', `- ${report.error}`);
  writeMarkdownReport(reportMarkdownPath, lines);
}

const args = parseArgs(process.argv.slice(2));
const scope = args.scenarios.length ? '-' + args.scenarios.join('-') : '';
assert(/^[a-z0-9-]*$/i.test(scope), 'Invalid scenario name');
const reportStem = 'kessho-product-page-cpu-before-after' + (args.steady ? '-steady' : '') + scope;
const reportJsonPath = resolve(root, 'docs/reports/' + reportStem + '-latest.json');
const reportMarkdownPath = resolve(root, 'docs/reports/' + reportStem + '-latest.md');
const pageCpuReportPath = 'build/page-cpu-paired-run.json';
const generatedAt = new Date().toISOString();
const report = {
  schemaVersion: 1,
  collectionMethod: PAGE_CPU_COLLECTION_METHOD,
  generatedAt,
  status: 'running',
  metadata: collectReportMetadata({
    root,
    generatedAt,
    command: process.argv.map(String).join(' '),
    scenarioName: 'before-after-page-cpu',
    thresholds: {
      runCount: RUN_COUNT,
      maxProductRegressionPercent: MAX_REGRESSION_PERCENT,
      maxNormalizedRegressionPercent: MAX_REGRESSION_PERCENT,
      maxRawProductRegressionPercent: PAGE_CPU_MAX_RAW_REGRESSION_PERCENT,
      aggregation: 'median',
    },
    topSuspectedModules: ['visual-telemetry', 'ui-telemetry', 'worklet-messaging', 'sources', 'fx'],
  }),
  thresholds: {
    runCount: RUN_COUNT,
    maxProductRegressionPercent: MAX_REGRESSION_PERCENT,
    maxNormalizedRegressionPercent: MAX_REGRESSION_PERCENT,
    maxRawProductRegressionPercent: PAGE_CPU_MAX_RAW_REGRESSION_PERCENT,
    aggregation: 'median',
    metric: 'browserProcessCpuPercent',
  },
  args,
  baseline: { ref: null, commit: null, runs: [] },
  current: { commit: null, runs: [] },
  scenarios: [],
  summary: {},
  measurementQuality: {
    status: 'pending',
    outlierRatio: MAX_MEASUREMENT_OUTLIER_RATIO,
    retries: [],
  },
};

let baselineCheckout = null;
try {
  if (args.reuseReport) {
    const savedReport = readJson(reportJsonPath);
    assert(savedReport.collectionMethod === PAGE_CPU_COLLECTION_METHOD, 'saved report uses a different collection method');
    assert(Boolean(savedReport.args?.steady) === args.steady, 'saved report uses a different measurement window');
    assert(savedReport.baseline?.runs?.length === RUN_COUNT, `saved baseline report must contain ${RUN_COUNT} runs`);
    assert(savedReport.current?.runs?.length === RUN_COUNT, `saved current report must contain ${RUN_COUNT} runs`);
    report.baseline = savedReport.baseline;
    report.current = savedReport.current;
    const savedQuality = assessPairedPageCpuMeasurementQuality(
      report.baseline.runs,
      report.current.runs,
      { runCount: RUN_COUNT, outlierRatio: MAX_MEASUREMENT_OUTLIER_RATIO },
    );
    if (!savedQuality.valid) {
      report.measurementQuality.status = 'inconclusive';
      throw new PageCpuInconclusiveError(
        `Saved page CPU phases are statistically invalid: ${describePairedPageCpuQuality(savedQuality)}`,
      );
    }
    for (const phase of ['baseline','current']) for (const run of report[phase].runs) for (const scenario of run.scenarios) validatePageCpuReplicateSample(run.defaults, scenario);
    report.measurementQuality.status = 'valid-reused';
  } else {
    const baselineRef = resolveBaselineRef(args);
    baselineCheckout = createBaselineCheckout(baselineRef);
    report.baseline.ref = baselineRef;
    report.baseline.commit = readGitCommit(baselineCheckout.path);
    report.current.commit = readGitCommit(root);
    const initialRuns = collectPairedPageCpuRuns({
      baselineCwd: baselineCheckout.path,
      currentCwd: root,
      args,
      basePort: args.port,
    });
    report.baseline.runs = initialRuns.baseline;
    report.current.runs = initialRuns.current;

    const retryBasePort = args.port + RUN_COUNT * 2 * selectPageCpuScenarioIds(args.scenarios).length;
    const retryPlan = planPairedPageCpuRetry({
      baselineRuns: report.baseline.runs,
      currentRuns: report.current.runs,
      basePort: retryBasePort,
      runCount: RUN_COUNT,
      outlierRatio: MAX_MEASUREMENT_OUTLIER_RATIO,
    });
    const initialQuality = retryPlan.quality;
    if (retryPlan.retry) {
      const retryPort = retryPlan.plan[0]?.port ?? retryBasePort;
      console.warn(`Retrying both page CPU phases because of outlier scenario(s): ${describePairedPageCpuQuality(initialQuality)}`);
      const retryRecord = {
        type: 'paired',
        phases: ['baseline', 'current'],
        originalInvalidPhases: initialQuality.invalidPhases,
        originalInvalidScenarios: {
          baseline: initialQuality.baseline,
          current: initialQuality.current,
        },
        replacementBasePort: retryPort,
        replacementRunCount: RUN_COUNT,
      };
      // Keep rejected samples strictly outside the accepted-phase arrays.
      // Their original evidence is retained only for causal diagnosis.
      retryRecord.rejectedDiagnostics = {
        baseline: report.baseline.runs,
        current: report.current.runs,
      };
      report.measurementQuality.retries.push(retryRecord);
      report.baseline.runs = [];
      report.current.runs = [];
      const replacementRuns = collectPairedPageCpuRuns({
        baselineCwd: baselineCheckout.path,
        currentCwd: root,
        args,
        basePort: retryPort,
        label: 'paired retry',
      });
      const retryQuality = assessPairedPageCpuMeasurementQuality(
        replacementRuns.baseline,
        replacementRuns.current,
        { runCount: RUN_COUNT, outlierRatio: MAX_MEASUREMENT_OUTLIER_RATIO },
      );
      retryRecord.replacementInvalidPhases = retryQuality.invalidPhases;
      retryRecord.replacementInvalidScenarios = {
        baseline: retryQuality.baseline,
        current: retryQuality.current,
      };
      if (!retryQuality.valid) {
        retryRecord.replacementDiagnostics = replacementRuns;
        report.measurementQuality.status = 'inconclusive';
        throw new PageCpuInconclusiveError(
          `Paired page CPU phases remained statistically invalid after retry: ${describePairedPageCpuQuality(retryQuality)}`,
        );
      }
      report.measurementQuality.status = 'valid-after-retry';
      report.baseline.runs = replacementRuns.baseline;
      report.current.runs = replacementRuns.current;
      retryRecord.acceptedRunCount = {
        baseline: report.baseline.runs.length,
        current: report.current.runs.length,
      };
    }
  }

  const baselineMedians = aggregatePhase(report.baseline.runs);
  const currentMedians = aggregatePhase(report.current.runs);
  report.scenarios = comparePhases(baselineMedians, currentMedians);
  const rawRegressions = report.scenarios
    .map((scenario) => scenario.productRegressionPercent)
    .filter((value) => Number.isFinite(value));
  const normalizedRegressions = report.scenarios
    .map((scenario) => scenario.productVsWebRegressionPercent)
    .filter((value) => Number.isFinite(value));
  report.summary = {
    scenarioCount: report.scenarios.length,
    passingScenarioCount: report.scenarios.filter((scenario) => scenario.status === 'pass').length,
    failedScenarioCount: report.scenarios.filter((scenario) => scenario.status === 'regression').length,
    inconclusiveScenarioCount: report.scenarios.filter((scenario) => scenario.status === 'inconclusive').length,
    maxProductRegressionPercent: rawRegressions.length > 0 ? Math.max(...rawRegressions) : null,
    maxReplicateRawRegressionPercent: Math.max(...report.scenarios.flatMap(scenario => scenario.replicateRawRegressionPercents)),
    medianProductRegressionPercent: rawRegressions.length > 0 ? median(rawRegressions) : null,
    maxNormalizedProductRegressionPercent: normalizedRegressions.length > 0 ? Math.max(...normalizedRegressions) : null,
  };
  report.measurementQuality.status = report.measurementQuality.status === 'pending'
    ? 'valid'
    : report.measurementQuality.status;
  report.status = overallPageCpuGateStatus(report.scenarios.map((scenario) => scenario.status));
  report.metadata = collectReportMetadata({
    root,
    generatedAt: report.generatedAt,
    command: process.argv.map(String).join(' '),
    scenarioName: report.scenarios.map((scenario) => scenario.id).join(','),
    sampleRate: report.current.runs[0]?.metadata?.sampleRate ?? null,
    blockSize: report.current.runs[0]?.metadata?.blockSize ?? null,
    durationMs: args.durationMs,
    thresholds: report.thresholds,
    topSuspectedModules: ['visual-telemetry', 'ui-telemetry', 'worklet-messaging', 'sources', 'fx'],
  });
  writeReport(report);
  console.log(`Kessho Product page CPU before/after ${report.status}: report ${reportJsonPath}`);
  if (report.summary.failedScenarioCount > 0) {
    throw new Error(
      `Page CPU corroborated regression exceeded ${MAX_REGRESSION_PERCENT}% normalized and raw thresholds in one or more scenarios`,
    );
  }
} catch (error) {
  if (error?.incompleteCollection) report.measurementQuality.incompleteDiagnostics = error.incompleteCollection;
  if (error?.failedChildMeasurement) report.measurementQuality.failedChildMeasurement = error.failedChildMeasurement;
  if (error instanceof PageCpuInconclusiveError) {
    report.status = 'inconclusive';
    report.summary = { ...(report.summary ?? {}), inconclusive: true };
    report.error = error.message;
    writeReport(report);
    console.warn(`Kessho Product page CPU before/after inconclusive: ${error.message}`);
    process.exitCode = pageCpuGateExitCode(report.status);
  } else {
    if (report.status === 'running') report.status = 'error';
    report.error = error instanceof Error ? error.message : String(error);
    report.summary = report.summary ?? {};
    writeReport(report);
    throw error;
  }
} finally {
  if (baselineCheckout) baselineCheckout.dispose();
}
