import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import {
  PAGE_CPU_MAX_REGRESSION_PERCENT,
  PAGE_CPU_RUN_COUNT,
  assertPairedPageCpuMeasurementQuality,
  classifyPageCpuRegression,
  isPageCpuRegressionWithinGate,
  normalizedPageCpuRegressionPercent,
  overallPageCpuGateStatus,
  pairedNormalizedPageCpuRegressionPercent,
  pageCpuGateExitCode,
  planPairedPageCpuRetry,
  planInterleavedPageCpuRuns,
  resolvePageCpuBaselineRef,
} from './lib/kesshoProductPageCpuBeforeAfter.mjs';
import {
  PAGE_CPU_COLLECTION_METHOD,
  PAGE_CPU_BENCHMARK_EPOCH,
  PAGE_CPU_WARMUP_CLOCK_ANCHOR,
  PAGE_CPU_CAPTURE_CLOCK_ANCHOR,
  PAGE_CPU_PAIRED_REPLICATE_COUNT,
  planPageCpuEngineReplicates,
  poolPageCpuReplicates,
  validatePageCpuReplicateSample,
  PAGE_CPU_DEFAULT_SCENARIO_IDS,
  selectPageCpuScenarioIds,
  planScenarioLocalPageCpuRuns,
  collectScenarioLocalPageCpuRuns,
  PAGE_CPU_MAX_TRANSIENT_RETRIES,
  PAGE_CPU_HARNESS_READY_TIMEOUT_MS,
  PAGE_CPU_HARNESS_READY_POLL_MS,
  createPageCpuStartupDiagnostics,
  waitForPageCpuHarnessReady,
  PAGE_CPU_BROWSER_PROFILES,
  PAGE_CPU_DEFAULT_BROWSER_PROFILE,
  PAGE_CPU_LEGACY_VITE_DISABLE_HMR_ENV,
  PAGE_CPU_VITE_CACHE_DIR_ENV,
  PAGE_CPU_VITE_DISABLE_HMR_ENV,
  classifyPageCpuTransientError,
  createPageCpuViteEnv,
  createPageCpuRetryEntry,
  parsePageCpuBrowserProfile,
  shouldRetryPageCpuAttempt,
} from './lib/kesshoProductPageCpuComparison.mjs';

test('page CPU browser profiles keep desktop default and expose focused phone/tablet runs', () => {
  assert.equal(PAGE_CPU_DEFAULT_BROWSER_PROFILE, 'desktop');
  assert.equal(parsePageCpuBrowserProfile(), 'desktop');
  assert.equal(parsePageCpuBrowserProfile('phone'), 'phone');
  assert.equal(parsePageCpuBrowserProfile('tablet'), 'tablet');
  assert.equal(PAGE_CPU_BROWSER_PROFILES.desktop.context, undefined);
  assert.deepEqual(PAGE_CPU_BROWSER_PROFILES.phone.context.viewport, { width: 390, height: 844 });
  assert.equal(PAGE_CPU_BROWSER_PROFILES.phone.context.hasTouch, true);
  assert.deepEqual(PAGE_CPU_BROWSER_PROFILES.tablet.context.viewport, { width: 1024, height: 1366 });
  assert.equal(PAGE_CPU_BROWSER_PROFILES.tablet.context.hasTouch, true);
  assert.throws(() => parsePageCpuBrowserProfile('watch'), /Unknown browser profile/);
  assert.throws(() => parsePageCpuBrowserProfile(''), /Unknown browser profile/);
});

function runs(values, webValues = values) {
  return values.map((productBrowserProcessCpuPercent, index) => ({
    scenarios: [{
      id: 'global',
      productBrowserProcessCpuPercent,
      webBrowserProcessCpuPercent: webValues[index],
    }],
    runIndex: index + 1,
  }));
}

test('valid paired phases do not request a retry', () => {
  const decision = planPairedPageCpuRetry({
    baselineRuns: runs([10, 11, 10]),
    currentRuns: runs([10, 10, 11]),
    basePort: 5306,
  });
  assert.equal(decision.retry, false);
  assert.deepEqual(decision.plan, []);
});

test('single moderate tail sample does not invalidate an otherwise stable phase', () => {
  const decision = planPairedPageCpuRetry({
    baselineRuns: runs([10, 11, 10]),
    currentRuns: runs([10, 11, 13]),
    basePort: 5306,
  });
  assert.equal(decision.retry, false);
});

test('one high or low tail sample is accepted by the two-of-three consensus', () => {
  for (const values of [[10, 10, 13], [10, 13, 13]]) {
    const decision = planPairedPageCpuRetry({
      baselineRuns: runs(values),
      currentRuns: runs([10, 11, 10]),
      basePort: 5306,
    });
    assert.equal(decision.retry, false);
  }
});

test('a catastrophic one-sided tail requests a paired retry', () => {
  const decision = planPairedPageCpuRetry({
    baselineRuns: runs([10, 10, 16]),
    currentRuns: runs([10, 11, 10]),
    basePort: 5306,
  });
  assert.equal(decision.retry, true);
  assert.deepEqual(decision.quality.invalidPhases, ['baseline']);
});

test('known low browser-process samples from texture and routing remain valid', () => {
  for (const values of [
    [73.711, 73.251, 59.427],
    [72.559, 73.674, 60.057],
  ]) {
    const decision = planPairedPageCpuRetry({
      baselineRuns: runs(values),
      currentRuns: runs([10, 11, 10]),
      basePort: 5306,
    });
    assert.equal(decision.retry, false);
  }
});

test('one invalid phase requests a fresh paired replacement with alternating unique ports', () => {
  const decision = planPairedPageCpuRetry({
    baselineRuns: runs([10, 11, 10]),
    currentRuns: runs([10, 13, 17]),
    basePort: 5306,
  });
  assert.equal(decision.retry, true);
  assert.deepEqual(decision.quality.invalidPhases, ['current']);
  assert.deepEqual(decision.plan.map(({ phase }) => phase), [
    'baseline', 'current', 'current', 'baseline', 'baseline', 'current',
  ]);
  assert.deepEqual(decision.plan.map(({ port }) => port), [5306, 5307, 5308, 5309, 5310, 5311]);
  assert.equal(new Set(decision.plan.map(({ port }) => port)).size, PAGE_CPU_RUN_COUNT * 2);
  assert.deepEqual(
    [...new Set(decision.plan.map(({ phase }) => phase))],
    ['baseline', 'current'],
  );
  assert.equal(decision.plan.filter(({ phase }) => phase === 'baseline').length, PAGE_CPU_RUN_COUNT);
  assert.equal(decision.plan.filter(({ phase }) => phase === 'current').length, PAGE_CPU_RUN_COUNT);
});

test('persistent invalidity fails paired quality validation', () => {
  assert.throws(
    () => assertPairedPageCpuMeasurementQuality(
      runs([10, 13, 17]),
      runs([10, 13, 17]),
      { runCount: PAGE_CPU_RUN_COUNT },
    ),
    /baseline: global(?:, global:web)?; current: global/,
  );
});

test('nonpositive CPU samples remain invalid', () => {
  assert.throws(
    () => assertPairedPageCpuMeasurementQuality(
      runs([0, 10, 13]),
      runs([10, 13, 17]),
      { runCount: PAGE_CPU_RUN_COUNT },
    ),
    /baseline: global/,
  );
});

test('Web CPU outliers are included in paired quality validation', () => {
  assert.throws(
    () => assertPairedPageCpuMeasurementQuality(
      runs([10, 10, 10], [10, 13, 17]),
      runs([10, 10, 10]),
      { runCount: PAGE_CPU_RUN_COUNT },
    ),
    /baseline: global:web/,
  );
});

test('the Product regression gate remains exactly three percent', () => {
  assert.equal(PAGE_CPU_MAX_REGRESSION_PERCENT, 3);
});

test('paired Product/Web difference-in-differences cancels shared load', () => {
  assert.equal(
    pairedNormalizedPageCpuRegressionPercent({
      baselineProduct: 40,
      currentProduct: 44,
      baselineWeb: 60,
      currentWeb: 66,
    }),
    0,
  );
  assert.equal(
    normalizedPageCpuRegressionPercent({
      baselineProduct: 40,
      currentProduct: 44,
      baselineWeb: 60,
      currentWeb: 66,
    }),
    0,
  );
});

test('paired Product/Web regression tracks Product-only work', () => {
  const sharedLoad = pairedNormalizedPageCpuRegressionPercent({
    baselineProduct: 42.444,
    currentProduct: 44.738,
    baselineWeb: 59.36,
    currentWeb: 63.511,
  });
  assert.ok(sharedLoad > -3 && sharedLoad < 3);
  const productOnly = pairedNormalizedPageCpuRegressionPercent({
    baselineProduct: 100,
    currentProduct: 105,
    baselineWeb: 100,
    currentWeb: 100,
  });
  assert.ok(Math.abs(productOnly - 5) < 1e-9);
});

test('regression gate requires corroborated raw and normalized evidence', () => {
  assert.equal(isPageCpuRegressionWithinGate({ rawRegressionPercent: 5.31, normalizedRegressionPercent: 0.2 }), true);
  assert.equal(isPageCpuRegressionWithinGate({ rawRegressionPercent: 2.73, normalizedRegressionPercent: 4.91 }), true);
  assert.equal(isPageCpuRegressionWithinGate({ rawRegressionPercent: 5.0, normalizedRegressionPercent: 5.0 }), false);
  assert.equal(isPageCpuRegressionWithinGate({ rawRegressionPercent: 21.0, normalizedRegressionPercent: 0.0 }), false);
});

test('regression policy distinguishes valid regressions from inconclusive metrics', () => {
  assert.deepEqual(
    classifyPageCpuRegression({
      rawRegressionPercent: 5.1,
      normalizedRegressionPercent: 4.2,
      pairedNormalizedRegressionPercents: [4.1, 5.2, 4.8],
    }),
    { status: 'regression', reason: 'corroborated-raw-and-normalized-regression' },
  );
  assert.deepEqual(
    classifyPageCpuRegression({
      rawRegressionPercent: 5.1,
      normalizedRegressionPercent: 4.2,
      pairedNormalizedRegressionPercents: [4.1, 2.2, 5.8],
    }),
    { status: 'inconclusive', reason: 'inconsistent-paired-normalized-regression' },
  );
  assert.deepEqual(
    classifyPageCpuRegression({
      rawRegressionPercent: 5.1,
      normalizedRegressionPercent: 4.2,
      pairedNormalizedRegressionPercents: [4.1],
    }),
    { status: 'inconclusive', reason: 'inconsistent-paired-normalized-regression' },
  );
  assert.deepEqual(
    classifyPageCpuRegression({ rawRegressionPercent: 21, normalizedRegressionPercent: 0 }),
    { status: 'regression', reason: 'catastrophic-raw-regression' },
  );
  assert.deepEqual(
    classifyPageCpuRegression({ rawRegressionPercent: 21, normalizedRegressionPercent: null }),
    { status: 'regression', reason: 'catastrophic-raw-regression' },
  );
  assert.deepEqual(
    classifyPageCpuRegression({ rawRegressionPercent: null, normalizedRegressionPercent: 4 }),
    { status: 'inconclusive', reason: 'missing-or-invalid-regression-metric' },
  );
  assert.equal(isPageCpuRegressionWithinGate({ rawRegressionPercent: null, normalizedRegressionPercent: 0 }), false);
});

test('baseline resolution is explicit and stable across GitHub event types', () => {
  assert.equal(resolvePageCpuBaselineRef({ explicitRef: 'release-baseline' }), 'release-baseline');
  assert.equal(resolvePageCpuBaselineRef({
    githubActions: true,
    pullRequestBaseRef: 'abc123',
    pushBeforeRef: 'def456',
  }), 'abc123');
  assert.equal(resolvePageCpuBaselineRef({
    githubActions: true,
    pushBeforeRef: 'def456',
  }), 'def456');
  assert.equal(resolvePageCpuBaselineRef({
    githubActions: true,
    pullRequestBaseRef: '0000000000000000000000000000000000000000',
    pushBeforeRef: '0000000000000000000000000000000000000000',
    dirty: false,
  }), 'HEAD^');
  assert.equal(resolvePageCpuBaselineRef({ dirty: true }), 'HEAD');
});

test('inconclusive measurements do not fail the required process gate', () => {
  assert.equal(pageCpuGateExitCode('pass'), 0);
  assert.equal(pageCpuGateExitCode('inconclusive'), 0);
  assert.equal(pageCpuGateExitCode('regression'), 1);
  assert.equal(pageCpuGateExitCode('error'), 1);
});

test('inconclusive scenario evidence takes overall precedence over pass', () => {
  assert.equal(overallPageCpuGateStatus(['pass', 'pass']), 'pass');
  assert.equal(overallPageCpuGateStatus(['pass', 'inconclusive']), 'inconclusive');
  assert.equal(overallPageCpuGateStatus(['regression', 'inconclusive']), 'inconclusive');
  assert.equal(overallPageCpuGateStatus(['pass', 'regression']), 'regression');
});

test('each planned collection yields exactly three accepted runs per phase', () => {
  const accepted = { baseline: [], current: [] };
  for (const planned of planInterleavedPageCpuRuns({ basePort: 5400 })) accepted[planned.phase].push(planned);
  assert.equal(accepted.baseline.length, PAGE_CPU_RUN_COUNT);
  assert.equal(accepted.current.length, PAGE_CPU_RUN_COUNT);
});

test('page CPU retry policy only accepts the explicitly transient failures', () => {
  assert.equal(PAGE_CPU_MAX_TRANSIENT_RETRIES, 1);
  assert.equal(shouldRetryPageCpuAttempt({ attempt: 1, reason: 'silent-capture' }), true);
  assert.equal(shouldRetryPageCpuAttempt({ attempt: 2, reason: 'silent-capture' }), false);
  assert.equal(shouldRetryPageCpuAttempt({ attempt: 1, reason: null }), false);
  assert.equal(classifyPageCpuTransientError(new Error('Execution context was destroyed, most likely because of a navigation.')), 'execution-context-destroyed');
  assert.equal(classifyPageCpuTransientError(new Error('No execution context available')), 'execution-context-destroyed');
  assert.equal(classifyPageCpuTransientError(new Error('Cannot find context with specified id')), 'execution-context-destroyed');
  assert.equal(classifyPageCpuTransientError(new Error('Timed out waiting for Product snapshot revision -1 (hash) to be applied by the audio thread')), 'initial-product-snapshot-revision-minus-one-timeout');
  assert.equal(classifyPageCpuTransientError(new Error('AudioContext was destroyed while stopping')), null);
  assert.equal(classifyPageCpuTransientError(new Error('routing/core-product: capture RMS stayed silent (0)')), 'silent-capture');
  assert.equal(classifyPageCpuTransientError(new Error('capture failed because the route is invalid')), null);
  assert.deepEqual(createPageCpuRetryEntry({
    attempt: 1,
    status: 'fail',
    reason: 'silent-capture',
    error: new Error('capture RMS stayed silent (0)'),
  }), {
    attempt: 1,
    status: 'fail',
    transient: true,
    reason: 'silent-capture',
    error: 'capture RMS stayed silent (0)',
  });
});

test('only a clean named pre-capture readiness timeout gets the existing bounded retry', async () => {
  const page = new EventEmitter();
  const diagnostics = createPageCpuStartupDiagnostics(page, 'http://127.0.0.1:4197/?parity=1');
  const timeout = Object.assign(new Error('page.waitForFunction: Timeout 30000ms exceeded.'), { name: 'TimeoutError' });
  page.waitForFunction = async (_predicate, _arg, options) => {
    assert.deepEqual(options, { timeout: PAGE_CPU_HARNESS_READY_TIMEOUT_MS, polling: PAGE_CPU_HARNESS_READY_POLL_MS });
    throw timeout;
  };
  let failure;
  await assert.rejects(() => waitForPageCpuHarnessReady(page, diagnostics), (error) => { failure = error; return true; });
  assert.equal(classifyPageCpuTransientError(failure), 'parity-harness-readiness-timeout');
  assert.equal(shouldRetryPageCpuAttempt({ attempt: 1, reason: classifyPageCpuTransientError(failure) }), true);
  assert.equal(shouldRetryPageCpuAttempt({ attempt: 2, reason: classifyPageCpuTransientError(failure) }), false);
  assert.deepEqual(createPageCpuRetryEntry({ attempt: 1, status: 'fail', error: failure, reason: classifyPageCpuTransientError(failure) }).startupFailures, []);
  assert.equal(classifyPageCpuTransientError(timeout), null);
  assert.equal(classifyPageCpuTransientError(new Error('page.waitForFunction: Timeout 15000ms exceeded.')), null);
  diagnostics.dispose();
  assert.equal(page.eventNames().length, 0);
});

test('readiness failure with app exceptions or required module errors is not transient', async () => {
  for (const kind of ['pageerror', 'console', 'requestfailed', 'response', 'crash']) {
    const page = new EventEmitter();
    const diagnostics = createPageCpuStartupDiagnostics(page, 'http://127.0.0.1:4197/');
    const request = {
      resourceType: () => 'script', url: () => 'http://127.0.0.1:4197/src/main.tsx?ignored=private',
      failure: () => ({ errorText: 'net::ERR_CONNECTION_RESET' }),
    };
    const cases = {
      pageerror: [new Error('actual application failure')],
      console: [{ type: () => 'error', text: () => 'Failed to install sonic parity harness: actual import failure' }],
      requestfailed: [request],
      response: [{ request: () => request, status: () => 500 }],
      crash: [],
    };
    // Unrelated external responses and non-script requests are not app startup evidence.
    page.emit('response', { request: () => ({ resourceType: () => 'image', url: request.url }), status: () => 404 });
    page.emit('response', { request: () => ({ resourceType: () => 'script', url: () => 'https://example.test/x.js' }), status: () => 500 });
    page.emit(kind, ...cases[kind]);
    page.waitForFunction = async () => { throw Object.assign(new Error('wait timed out'), { name: 'TimeoutError' }); };
    await assert.rejects(() => waitForPageCpuHarnessReady(page, diagnostics), (error) => {
      assert.equal(classifyPageCpuTransientError(error), null);
      assert.equal(error.startupFailures.length, 1);
      assert.equal(JSON.stringify(error.startupFailures).includes('ignored=private'), false);
      return true;
    });
    diagnostics.dispose();
    assert.equal(page.eventNames().length, 0);
  }
});

test('successful readiness and non-timeout errors retain their existing semantics', async () => {
  const page = new EventEmitter();
  const diagnostics = createPageCpuStartupDiagnostics(page, 'http://127.0.0.1:4197/');
  page.waitForFunction = async () => undefined;
  await waitForPageCpuHarnessReady(page, diagnostics);
  const other = new Error('specific application failure during evaluation');
  page.waitForFunction = async () => { throw other; };
  await assert.rejects(() => waitForPageCpuHarnessReady(page, diagnostics), (error) => error === other);
  diagnostics.dispose();
});

test('real startup errors are hard even if the hook appears or an otherwise transient context error follows', async () => {
  for (const stage of ['ready', 'context-error', 'navigation-error']) {
    const page = new EventEmitter();
    const diagnostics = createPageCpuStartupDiagnostics(page, 'http://127.0.0.1:4197/');
    page.goto = async () => {
      if (stage === 'navigation-error') {
        page.emit('pageerror', new Error('actual application startup error'));
        throw new Error('Execution context was destroyed');
      }
    };
    page.waitForFunction = async () => {
      page.emit('pageerror', new Error('actual application startup error'));
      if (stage === 'context-error') throw new Error('Execution context was destroyed');
    };
    await assert.rejects(() => waitForPageCpuHarnessReady(page, diagnostics, 'http://127.0.0.1:4197/'), (error) => {
      assert.equal(classifyPageCpuTransientError(error), null);
      assert.equal(error.startupFailures.length, 1);
      return true;
    });
    diagnostics.dispose();
  }
});

test('a navigation timeout is not misclassified as a parity harness readiness timeout', async () => {
  const page = new EventEmitter();
  const diagnostics = createPageCpuStartupDiagnostics(page, 'http://127.0.0.1:4197/');
  const error = Object.assign(new Error('page.goto: Timeout 30000ms exceeded.'), { name: 'TimeoutError' });
  page.goto = async () => { throw error; };
  page.waitForFunction = async () => assert.fail('must not evaluate the hook before navigation');
  await assert.rejects(() => waitForPageCpuHarnessReady(page, diagnostics, 'http://127.0.0.1:4197/'), (actual) => actual === error);
  assert.equal(classifyPageCpuTransientError(error), null);
  diagnostics.dispose();
});

test('Vite phase env construction is isolated and browser-proof', () => {
  assert.equal(PAGE_CPU_VITE_DISABLE_HMR_ENV, 'KESSHO_VITE_DISABLE_HMR');
  assert.equal(PAGE_CPU_VITE_CACHE_DIR_ENV, 'KESSHO_VITE_CACHE_DIR');
  assert.deepEqual(createPageCpuViteEnv({ PATH: '/bin', BROWSER: 'chrome' }, '/tmp/page-cpu-cache'), {
    PATH: '/bin',
    BROWSER: 'none',
    KESSHO_VITE_DISABLE_HMR: '1',
    KESSHO_SEQUENCER_UI_PROOF_DISABLE_HMR: '1',
    KESSHO_VITE_CACHE_DIR: '/tmp/page-cpu-cache',
  });
  assert.equal(PAGE_CPU_LEGACY_VITE_DISABLE_HMR_ENV, 'KESSHO_SEQUENCER_UI_PROOF_DISABLE_HMR');
});


test('scenario-local page pairs retain all nine cases, exactly three runs per phase and non-overlapping ports', () => {
  const ids = selectPageCpuScenarioIds();
  assert.deepEqual(ids, [...PAGE_CPU_DEFAULT_SCENARIO_IDS]);
  assert.equal(ids.length, 9);
  assert.deepEqual(selectPageCpuScenarioIds(['synth-walk', 'texture', 'synth', 'synth']), ['synth', 'texture', 'synth-walk']);
  assert.throws(() => selectPageCpuScenarioIds(['imaginary']), /Unknown scenario/);
  const options = { basePort: 4300, runCount: PAGE_CPU_RUN_COUNT, scenarioIds: ids };
  const plan = planScenarioLocalPageCpuRuns(options);
  assert.equal(plan.length, 54);
  assert.deepEqual(plan.map(row => row.port), Array.from({ length: 54 }, (_, i) => 4300 + i));
  for (let i = 0; i < plan.length; i += 2) {
    const [a, b] = [plan[i], plan[i + 1]];
    assert.equal(a.scenarioId, b.scenarioId);
    assert.equal(a.runIndex, b.runIndex);
    assert.deepEqual([a.phase, b.phase], a.runIndex % 2 === 1 ? ['baseline','current'] : ['current','baseline']);
  }
  assert.equal(planScenarioLocalPageCpuRuns({ ...options, basePort: 4354 })[0].port, 4354);
  assert.throws(() => planScenarioLocalPageCpuRuns({ ...options, basePort: 65500 }), /Invalid scenario-local/);
  assert.throws(() => planScenarioLocalPageCpuRuns({ ...options, scenarioIds: ['synth','synth'] }), /Invalid scenario-local/);
  assert.equal(PAGE_CPU_COLLECTION_METHOD, 'scenario-local-two-replicates-capture-anchors-v2');
});

test('scenario-local aggregation accepts only complete exact captures and preserves evidence', () => {
  const options = { basePort: 4300, runCount: 3, scenarioIds: ['synth','texture'] };
  const calls = [];
  const measured = collectScenarioLocalPageCpuRuns(options, planned => {
    calls.push(planned);
    return {
      generatedAt: 'test', metadata: { phase: planned.phase, port: planned.port },
      defaults: { benchmarkEpoch: PAGE_CPU_BENCHMARK_EPOCH, pairedReplicateCount: PAGE_CPU_PAIRED_REPLICATE_COUNT, captureClockAnchor: PAGE_CPU_CAPTURE_CLOCK_ANCHOR },
      scenarios: [validReplicateScenario(planned.scenarioId)],
    };
  });
  assert.equal(calls.length, 12);
  for (const phase of ['baseline','current']) {
    assert.equal(measured[phase].length, 3);
    for (const run of measured[phase]) {
      assert.deepEqual(run.scenarios.map(s => s.id), ['synth','texture']);
      assert.deepEqual(run.scenarioRuns.map(s => s.scenarioId), ['synth','texture']);
      assert.equal(run.scenarios[1].productDiagnostics.replicates[1].capture.frames, 12345);
      assert.equal(run.scenarioRuns[1].defaults.benchmarkEpoch, PAGE_CPU_BENCHMARK_EPOCH);
    }
  }
  assert.throws(() => collectScenarioLocalPageCpuRuns(options, () => ({ scenarios: [] })), /wrong scenario capture/);
  assert.throws(() => collectScenarioLocalPageCpuRuns(options, () => ({ scenarios: [{ id: 'wrong' }] })), /wrong scenario capture/);
  assert.throws(() => collectScenarioLocalPageCpuRuns(options, p => ({ scenarios: [{ id: p.scenarioId },{ id: p.scenarioId }] })), /wrong scenario capture/);
  assert.throws(() => collectScenarioLocalPageCpuRuns(options, p => ({ scenarios: [{ id: p.scenarioId }] })), /missing or mismatched benchmark epoch/);
  assert.throws(() => collectScenarioLocalPageCpuRuns(options, p => ({
    defaults: { benchmarkEpoch: PAGE_CPU_BENCHMARK_EPOCH },
    scenarios: [{ id: p.scenarioId, productDiagnostics: { benchmarkEpoch: PAGE_CPU_BENCHMARK_EPOCH }, webDiagnostics: { benchmarkEpoch: PAGE_CPU_BENCHMARK_EPOCH + 1 } }],
  })), /missing or mismatched benchmark epoch/);
});

function makeReplicate(mode, cpu, wall) {
  return {
    mode, processCpuSeconds: cpu, wallSeconds: wall,
    browserProcessCpuPercent: cpu / wall * 100,
    benchmarkEpoch: PAGE_CPU_BENCHMARK_EPOCH,
    captureClockAnchor: PAGE_CPU_CAPTURE_CLOCK_ANCHOR,
    browserProcessCpuSecondsByType: { renderer: cpu },
    processRoster: { beforeCount: 5, afterCount: 5 },
    capture: { engine: mode, frames: 12345, rms: 0.1, peak: 0.2 },
  };
}

function validReplicateScenario(id) {
  const product = poolPageCpuReplicates('core-product', [makeReplicate('core-product', 2, 4), makeReplicate('core-product', 9, 12)]);
  const web = poolPageCpuReplicates('web-ts', [makeReplicate('web-ts', 3, 4), makeReplicate('web-ts', 12, 12)]);
  return {
    id, productBrowserProcessCpuPercent: product.browserProcessCpuPercent,
    webBrowserProcessCpuPercent: web.browserProcessCpuPercent,
    productDiagnostics: product, webDiagnostics: web,
  };
}

test('paired replicate plan is fixed ABBA; standalone keeps the original order and sample count', () => {
  assert.deepEqual(planPageCpuEngineReplicates(true), [['core-product','web-ts'],['web-ts','core-product']]);
  assert.deepEqual(planPageCpuEngineReplicates(false), [['core-product','web-ts']]);
  assert.equal(PAGE_CPU_PAIRED_REPLICATE_COUNT, 2);
  assert.equal((PAGE_CPU_WARMUP_CLOCK_ANCHOR - PAGE_CPU_BENCHMARK_EPOCH) % 16000, 0);
  assert.equal((PAGE_CPU_CAPTURE_CLOCK_ANCHOR - PAGE_CPU_BENCHMARK_EPOCH) % 16000, 0);
  assert.ok(PAGE_CPU_CAPTURE_CLOCK_ANCHOR > PAGE_CPU_WARMUP_CLOCK_ANCHOR);
  assert.equal(Math.floor(PAGE_CPU_BENCHMARK_EPOCH / 3600000), Math.floor(PAGE_CPU_CAPTURE_CLOCK_ANCHOR / 3600000));
});

test('both fixed original captures are retained and pooled by actual CPU and wall seconds', () => {
  const rows = [makeReplicate('core-product', 2, 4), makeReplicate('core-product', 9, 12)];
  const p = poolPageCpuReplicates('core-product', rows);
  assert.equal(p.processCpuSeconds, 11);
  assert.equal(p.wallSeconds, 16);
  assert.equal(p.browserProcessCpuPercent, 68.75);
  assert.deepEqual(p.browserProcessCpuSecondsByType, { renderer: 11 });
  assert.deepEqual(p.replicates, rows);
  for (const invalid of [rows.slice(0,1), [...rows, ...rows], [rows[0], {...rows[1], captureClockAnchor: PAGE_CPU_CAPTURE_CLOCK_ANCHOR+1}], [rows[0], {...rows[1], browserProcessCpuPercent: 1}], [rows[0], {...rows[1], mode:'web-ts'}]]) {
    assert.throws(() => poolPageCpuReplicates('core-product', invalid), /Incomplete or invalid/);
  }
  assert.throws(() => poolPageCpuReplicates('core-product', [rows[0], {...rows[1], browserProcessCpuSecondsByType:{ renderer: -1 }}]), /Invalid replicate process CPU/);
  assert.throws(() => poolPageCpuReplicates('core-product', [rows[0], makeReplicate('core-product', 0, 4)]), /Incomplete or invalid/);
  assert.throws(() => poolPageCpuReplicates('core-product', [rows[0], {...rows[1],capture:{...rows[1].capture,rms:0}}]), /Incomplete or invalid/);
});

test('both newly collected and reused samples require exact clock, raw replicate and pooled metric evidence', () => {
  const defaults = { pairedReplicateCount: 2, captureClockAnchor: PAGE_CPU_CAPTURE_CLOCK_ANCHOR };
  const s = validReplicateScenario('delay');
  assert.doesNotThrow(() => validatePageCpuReplicateSample(defaults, s));
  assert.throws(() => validatePageCpuReplicateSample({...defaults, pairedReplicateCount:1}, s), /replicate count/);
  assert.throws(() => validatePageCpuReplicateSample(defaults, {...s, productBrowserProcessCpuPercent:1}), /aggregate does not match/);
  assert.throws(() => validatePageCpuReplicateSample(defaults, {...s, productDiagnostics:{...s.productDiagnostics, replicates:s.productDiagnostics.replicates.slice(0,1)}}), /Incomplete or invalid/);
});


test('exact loopback Chromium ERR_NETWORK_CHANGED startup failures get only the existing bounded pre-capture retry', async () => {
  for (const outcome of ['navigation','readiness','ready']) {
    const page = new EventEmitter();
    const d = createPageCpuStartupDiagnostics(page,'http://127.0.0.1:4197/');
    const failRequest = () => page.emit('requestfailed', {
      resourceType: () => 'script', url: () => 'http://127.0.0.1:4197/src/module.ts',
      failure: () => ({errorText:'net::ERR_NETWORK_CHANGED'}),
    });
    page.goto = async () => {
      if (outcome === 'navigation') { failRequest(); throw new Error('page.goto: net::ERR_NETWORK_CHANGED at http://127.0.0.1:4197/'); }
    };
    page.waitForFunction = async () => {
      for (let i=0;i<10;i++) failRequest();
      if (outcome === 'readiness') throw Object.assign(new Error('readiness timed out'),{name:'TimeoutError'});
    };
    await assert.rejects(() => waitForPageCpuHarnessReady(page,d,'http://127.0.0.1:4197/'), error=>{
      assert.equal(classifyPageCpuTransientError(error),'loopback-pre-capture-network-changed');
      assert.equal(error.startupFailureCounts.networkChangeFailures,outcome==='navigation'?1:10);
      assert.equal(error.startupFailureCounts.hardFailures,0);
      const retry=createPageCpuRetryEntry({attempt:1,status:'fail',error,reason:classifyPageCpuTransientError(error)});
      assert.deepEqual(retry.startupFailureCounts,error.startupFailureCounts);
      assert.ok(shouldRetryPageCpuAttempt({attempt:1,reason:classifyPageCpuTransientError(error)}));
      assert.equal(shouldRetryPageCpuAttempt({attempt:2,reason:classifyPageCpuTransientError(error)}),false);
      return true;
    });
    d.dispose();
  }
});

test('mixed or late hard startup errors remain hard even beyond bounded diagnostic storage; no external-host or generic network retry', async () => {
  for (const kind of ['late-app-error','late-http-missing','other-network','nonloopback','generic-capture-error']) {
    const origin=kind==='nonloopback'?'https://example.test/':'http://127.0.0.1:4197/';
    const page=new EventEmitter();
    const d=createPageCpuStartupDiagnostics(page,origin);
    const req={resourceType:()=> 'script',url:()=>origin+'src/module.ts',failure:()=>({errorText:kind==='other-network'?'net::ERR_CONNECTION_RESET':'net::ERR_NETWORK_CHANGED'})};
    if (kind==='generic-capture-error') {
      assert.equal(classifyPageCpuTransientError(new Error('net::ERR_NETWORK_CHANGED')),null);
      d.dispose();continue;
    }
    page.waitForFunction=async()=>{
      for(let i=0;i<10;i++)page.emit('requestfailed',req);
      if (kind==='late-app-error')page.emit('pageerror',new Error('actual application failure after bounded list'));
      if (kind==='late-http-missing')page.emit('response',{request:()=>req,status:()=>404});
    };
    await assert.rejects(()=>waitForPageCpuHarnessReady(page,d),error=>{
      assert.equal(classifyPageCpuTransientError(error),null);
      assert.equal(error.startupFailures.length,8);
      assert.ok(error.startupFailureCounts.hardFailures>0);
      return true;
    });
    d.dispose();
  }
});

test('a failed upcoming capture preserves completed pairs as incomplete diagnostics, never an accepted partial return', () => {
  const options={basePort:4300,runCount:3,scenarioIds:['global','delay']};
  const err=new Error('network failure after existing bounded retry');
  err.failedChildMeasurement={status:'fail',scenarios:[{id:'delay'}]};
  let count=0;
  assert.throws(()=>collectScenarioLocalPageCpuRuns(options,planned=>{
    if(++count===3)throw err;
    return {
      generatedAt:'test',metadata:{phase:planned.phase},defaults:{benchmarkEpoch:PAGE_CPU_BENCHMARK_EPOCH,
        pairedReplicateCount:2,captureClockAnchor:PAGE_CPU_CAPTURE_CLOCK_ANCHOR},
      scenarios:[validReplicateScenario(planned.scenarioId)],
    };
  }), actual=>{
    assert.equal(actual,err);
    assert.deepEqual(actual.incompleteCollection.failedPlan,{phase:'baseline',runIndex:1,scenarioId:'delay',port:4302});
    const {baseline,current}=actual.incompleteCollection.completedBeforeFailure;
    assert.equal(baseline[0].scenarios.length,1);assert.equal(current[0].scenarios.length,1);
    assert.equal(baseline[1],null);assert.equal(current[1],null);
    assert.equal(actual.failedChildMeasurement.status,'fail');
    return true;
  });
});


test('an unrelated thrown navigation or readiness error overrides a network-change event even without a separate hard event', async () => {
  for (const stage of ['navigation','readiness']) {
    const page=new EventEmitter();
    const d=createPageCpuStartupDiagnostics(page,'http://127.0.0.1:4197/');
    const req={resourceType:()=> 'script',url:()=> 'http://127.0.0.1:4197/src/module.ts',failure:()=>({errorText:'net::ERR_NETWORK_CHANGED'})};
    const cause=stage==='navigation'
      ? Object.assign(new Error('page.goto: Timeout 30000ms exceeded.'),{name:'TimeoutError'})
      : new Error('Target page, context or browser has been closed');
    page.goto=async()=>{if(stage==='navigation'){page.emit('requestfailed',req);throw cause;}};
    page.waitForFunction=async()=>{page.emit('requestfailed',req);throw cause;};
    await assert.rejects(()=>waitForPageCpuHarnessReady(page,d,'http://127.0.0.1:4197/'),error=>{
      assert.equal(error.cause,cause);
      assert.equal(error.startupFailureCounts.networkChangeFailures,1);
      assert.equal(error.startupFailureCounts.hardFailures,0);
      assert.equal(classifyPageCpuTransientError(error),null);
      return true;
    });
    d.dispose();
  }
});
