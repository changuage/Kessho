export const PAGE_CPU_VITE_DISABLE_HMR_ENV = 'KESSHO_VITE_DISABLE_HMR';
export const PAGE_CPU_LEGACY_VITE_DISABLE_HMR_ENV = 'KESSHO_SEQUENCER_UI_PROOF_DISABLE_HMR';
export const PAGE_CPU_VITE_CACHE_DIR_ENV = 'KESSHO_VITE_CACHE_DIR';
export const PAGE_CPU_MAX_TRANSIENT_RETRIES = 1;
export const PAGE_CPU_HARNESS_READY_TIMEOUT_MS = 30_000;
export const PAGE_CPU_HARNESS_READY_POLL_MS = 100;
const HARNESS_READY_TIMEOUT = 'KESSHO_PAGE_CPU_HARNESS_READY_TIMEOUT';
const HARNESS_STARTUP_FAILURE = 'KESSHO_PAGE_CPU_HARNESS_STARTUP_FAILURE';
const HARNESS_LOOPBACK_NETWORK_CHANGE = 'KESSHO_PAGE_CPU_HARNESS_LOOPBACK_NETWORK_CHANGE';
export const PAGE_CPU_DEFAULT_BROWSER_PROFILE = 'desktop';
export const PAGE_CPU_COLLECTION_METHOD = 'scenario-local-two-replicates-capture-anchors-v2';
export const PAGE_CPU_BENCHMARK_EPOCH = Date.UTC(2026, 11, 18, 12, 0, 0);
// Both offsets are integer multiples of the fixtures' 16-second phrase. They
// leave bounded startup/warmup room, remain in the same hourly harmony seed,
// and move only the test Date clock forward before each new capture.
export const PAGE_CPU_WARMUP_CLOCK_ANCHOR = PAGE_CPU_BENCHMARK_EPOCH + 128_000;
export const PAGE_CPU_CAPTURE_CLOCK_ANCHOR = PAGE_CPU_BENCHMARK_EPOCH + 256_000;
export const PAGE_CPU_PAIRED_REPLICATE_COUNT = 2;

export function planPageCpuEngineReplicates(paired) {
  return paired
    ? [['core-product', 'web-ts'], ['web-ts', 'core-product']]
    : [['core-product', 'web-ts']];
}

/** Pool elapsed CPU seconds over elapsed wall seconds from the two fixed,
 * independently valid captures. Keep every raw capture, no selection/retry
 * based on its metric and no changes to any original capture boundaries. */
export function poolPageCpuReplicates(mode, rows) {
  if (!Array.isArray(rows) || rows.length !== PAGE_CPU_PAIRED_REPLICATE_COUNT ||
      rows.some(row => row?.mode !== mode || row.benchmarkEpoch !== PAGE_CPU_BENCHMARK_EPOCH ||
        row.captureClockAnchor !== PAGE_CPU_CAPTURE_CLOCK_ANCHOR ||
        !Number.isFinite(row.processCpuSeconds) || row.processCpuSeconds <= 0 ||
        !Number.isFinite(row.wallSeconds) || row.wallSeconds <= 0 ||
        !Number.isFinite(row.browserProcessCpuPercent) || row.browserProcessCpuPercent <= 0 ||
        row.browserProcessCpuPercent !== row.processCpuSeconds / row.wallSeconds * 100 ||
        row.capture?.engine !== mode || !Number.isFinite(row.capture.rms) || row.capture.rms <= 0 ||
        !Number.isFinite(row.capture.peak) || row.capture.peak <= 0 ||
        !Number.isSafeInteger(row.capture.frames) || row.capture.frames <= 0)) {
    throw new Error('Incomplete or invalid paired Page CPU replicate set');
  }
  const cpuSeconds = rows.reduce((sum, row) => sum + row.processCpuSeconds, 0);
  const wallSeconds = rows.reduce((sum, row) => sum + row.wallSeconds, 0);
  if (!Number.isFinite(cpuSeconds) || !Number.isFinite(wallSeconds) || !Number.isFinite(cpuSeconds / wallSeconds * 100)) throw new Error('Invalid replicate pooled totals');
  const byType = {};
  for (const row of rows) {
    for (const [type, value] of Object.entries(row.browserProcessCpuSecondsByType ?? {})) {
      if (!Number.isFinite(value) || value < 0) throw new Error('Invalid replicate process CPU evidence');
      byType[type] = (byType[type] ?? 0) + value;
    }
  }
  return {
    ...rows[0], // representative first capture/overlay/roster; all actuals below
    wallSeconds, processCpuSeconds: cpuSeconds,
    browserProcessCpuPercent: cpuSeconds / wallSeconds * 100,
    browserProcessCpuSecondsByType: byType,
    replicateCount: rows.length, replicates: rows,
  };
}

export function validatePageCpuReplicateSample(defaults, scenario) {
  if (defaults?.pairedReplicateCount !== PAGE_CPU_PAIRED_REPLICATE_COUNT ||
      defaults?.captureClockAnchor !== PAGE_CPU_CAPTURE_CLOCK_ANCHOR) {
    throw new Error('Paired Page CPU replicate count or capture clock anchor mismatch');
  }
  for (const [key, mode] of [['productDiagnostics', 'core-product'], ['webDiagnostics', 'web-ts']]) {
    const details = scenario[key];
    const pool = poolPageCpuReplicates(mode, details.replicates);
    if (pool.processCpuSeconds !== details.processCpuSeconds || pool.wallSeconds !== details.wallSeconds ||
        pool.browserProcessCpuPercent !== details.browserProcessCpuPercent ||
        pool.browserProcessCpuPercent !== scenario[mode === 'core-product' ? 'productBrowserProcessCpuPercent' : 'webBrowserProcessCpuPercent']) {
      throw new Error('Paired Page CPU aggregate does not match all raw replicate measurements');
    }
  }
}

export const PAGE_CPU_DEFAULT_SCENARIO_IDS = Object.freeze([
  'global', 'synth', 'drums', 'earth', 'granular', 'delay', 'reverb', 'texture', 'routing',
]);
const PAGE_CPU_AUXILIARY_SCENARIO_IDS = Object.freeze(['synth-walk']);

export function selectPageCpuScenarioIds(requested = []) {
  if (!Array.isArray(requested)) throw new Error('Page CPU scenarios must be an array');
  if (requested.length === 0) return [...PAGE_CPU_DEFAULT_SCENARIO_IDS];
  const known = [...PAGE_CPU_DEFAULT_SCENARIO_IDS, ...PAGE_CPU_AUXILIARY_SCENARIO_IDS];
  const unknown = [...new Set(requested)].filter(id => !known.includes(id));
  if (unknown.length > 0) {
    throw new Error(`Unknown scenario(s): ${unknown.join(', ')}. Known: ${known.join(', ')}`);
  }
  const selected = new Set(requested);
  return known.filter(id => selected.has(id));
}

/** Each corresponding baseline/current scenario is measured consecutively,
 * not after an entire nine-page suite. Both phases use fresh browser captures
 * and the same fixed scenario order; phase order alternates by pair. */
export function planScenarioLocalPageCpuRuns({ basePort, runCount, scenarioIds }) {
  if (!Number.isInteger(basePort) || basePort <= 0 ||
      !Number.isInteger(runCount) || runCount <= 0 ||
      !Array.isArray(scenarioIds) || scenarioIds.length === 0 ||
      new Set(scenarioIds).size !== scenarioIds.length ||
      scenarioIds.some(id => ![...PAGE_CPU_DEFAULT_SCENARIO_IDS, ...PAGE_CPU_AUXILIARY_SCENARIO_IDS].includes(id)) ||
      basePort + runCount * scenarioIds.length * 2 - 1 > 65535) {
    throw new Error('Invalid scenario-local Page CPU collection plan');
  }
  const plan = [];
  for (let pairIndex = 0; pairIndex < runCount; pairIndex += 1) {
    const phases = pairIndex % 2 === 0 ? ['baseline', 'current'] : ['current', 'baseline'];
    for (const scenarioId of scenarioIds) {
      for (const phase of phases) {
        plan.push({ phase, runIndex: pairIndex + 1, scenarioId, port: basePort + plan.length });
      }
    }
  }
  return plan;
}

/** Assemble exactly the same runCount complete phase samples required by the
 * existing gate, from bounded adjacent one-scenario captures. Never retain a
 * partial, duplicate, or wrong-scenario capture as an accepted run. */
export function collectScenarioLocalPageCpuRuns(options, measure) {
  const { runCount, scenarioIds } = options;
  const runs = { baseline: Array(runCount).fill(null), current: Array(runCount).fill(null) };
  for (const planned of planScenarioLocalPageCpuRuns(options)) {
    try {
      const sample = measure(planned);
      if (!sample || !Array.isArray(sample.scenarios) || sample.scenarios.length !== 1 ||
          sample.scenarios[0]?.id !== planned.scenarioId) {
        throw new Error(`${planned.phase} pair ${planned.runIndex}: wrong scenario capture (${planned.scenarioId})`);
      }
      const scenario = sample.scenarios[0];
      if (sample.defaults?.benchmarkEpoch !== PAGE_CPU_BENCHMARK_EPOCH ||
          scenario.productDiagnostics?.benchmarkEpoch !== PAGE_CPU_BENCHMARK_EPOCH ||
          scenario.webDiagnostics?.benchmarkEpoch !== PAGE_CPU_BENCHMARK_EPOCH) {
        throw new Error(`${planned.phase} pair ${planned.runIndex}: missing or mismatched benchmark epoch (${planned.scenarioId})`);
      }
      validatePageCpuReplicateSample(sample.defaults, scenario);
      const index = planned.runIndex - 1;
      const run = runs[planned.phase][index] ?? {
        generatedAt: sample.generatedAt, metadata: sample.metadata, defaults: sample.defaults,
        scenarios: [], scenarioRuns: [],
      };
      run.scenarios.push(sample.scenarios[0]);
      run.scenarioRuns.push({
        scenarioId: planned.scenarioId, port: planned.port, generatedAt: sample.generatedAt,
        metadata: sample.metadata, defaults: sample.defaults,
      });
      runs[planned.phase][index] = run;
    } catch (error) {
      // These partial diagnostics can never be returned as accepted runs.
      const failure = error && typeof error === 'object' ? error : new Error(String(error));
      failure.incompleteCollection = { failedPlan: planned, completedBeforeFailure: runs };
      throw failure;
    }
  }
  for (const phase of ['baseline', 'current']) {
    if (runs[phase].length !== runCount || runs[phase].some(run =>
      !run || run.scenarios.length !== scenarioIds.length ||
      run.scenarios.some((scenario, i) => scenario.id !== scenarioIds[i]))) {
      throw new Error(`${phase}: incomplete scenario-local Page CPU collection`);
    }
  }
  return runs;
}
export const PAGE_CPU_BROWSER_PROFILES = Object.freeze({
  // An omitted Playwright context uses the same desktop defaults as before.
  desktop: Object.freeze({ id: 'desktop', label: 'Desktop', context: undefined }),
  phone: Object.freeze({
    id: 'phone',
    label: 'Phone',
    context: Object.freeze({
      viewport: Object.freeze({ width: 390, height: 844 }),
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
    }),
  }),
  tablet: Object.freeze({
    id: 'tablet',
    label: 'Tablet (coarse pointer)',
    context: Object.freeze({
      viewport: Object.freeze({ width: 1024, height: 1366 }),
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    }),
  }),
});

export function parsePageCpuBrowserProfile(value) {
  const profile = value == null
    ? PAGE_CPU_DEFAULT_BROWSER_PROFILE
    : String(value).trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(PAGE_CPU_BROWSER_PROFILES, profile)) {
    throw new Error(`Unknown browser profile: ${profile}. Known: ${Object.keys(PAGE_CPU_BROWSER_PROFILES).join(', ')}`);
  }
  return profile;
}

export function createPageCpuViteEnv(baseEnv, cacheDir) {
  return {
    ...baseEnv,
    BROWSER: 'none',
    [PAGE_CPU_VITE_DISABLE_HMR_ENV]: '1',
    [PAGE_CPU_LEGACY_VITE_DISABLE_HMR_ENV]: '1',
    [PAGE_CPU_VITE_CACHE_DIR_ENV]: cacheDir,
  };
}

/** Observe only startup failures of the app shell and parity harness, before any measurement. */
export function createPageCpuStartupDiagnostics(page, expectedUrl) {
  const expected = new URL(expectedUrl);
  const origin = expected.origin;
  const isLoopback = ['127.0.0.1', 'localhost', '[::1]'].includes(expected.hostname);
  const failures = [];
  let networkChangeFailures = 0, hardFailures = 0;
  const record = (kind, detail, isExactNetworkChange = false) => {
    // All observations count toward classification even after the bounded
    // diagnostic list fills. A later actual app/module error must stay hard.
    if (isLoopback && isExactNetworkChange) networkChangeFailures += 1;
    else hardFailures += 1;
    if (failures.length >= 8) return;
    failures.push({ kind, detail: String(detail ?? '').slice(0, 360) });
  };
  const resource = (request) => {
    if (!['document', 'script'].includes(request.resourceType())) return null;
    try {
      const url = new URL(request.url());
      // Record only app-owned required resources, without query strings.
      return url.origin === origin ? url.pathname : null;
    } catch { return null; }
  };
  const handlers = {
    pageerror: (error) => record('uncaught-page-error', error?.message),
    crash: () => record('page-crash', 'Chromium page crashed before parity readiness'),
    console: (message) => {
      if (message.type() === 'error' && /Failed to install sonic parity harness/i.test(message.text())) {
        record('harness-install-error', message.text());
      }
    },
    requestfailed: (request) => {
      const path = resource(request);
      const errorText = request.failure()?.errorText ?? 'unknown failure';
      if (path) record('required-resource-failed', `${path}: ${errorText}`, errorText === 'net::ERR_NETWORK_CHANGED');
    },
    response: (response) => {
      const path = resource(response.request());
      if (path && response.status() >= 400) record('required-resource-http-error', `${path}: HTTP ${response.status()}`);
    },
  };
  for (const [event, handler] of Object.entries(handlers)) page.on(event, handler);
  return {
    failures: () => failures.map((entry) => ({ ...entry })),
    failureCounts: () => ({ networkChangeFailures, hardFailures }),
    dispose: () => { for (const [event, handler] of Object.entries(handlers)) page.off(event, handler); },
  };
}

/** A bounded readiness wait, outside the capture, warmup and CPU measurement boundaries. */
export async function waitForPageCpuHarnessReady(page, diagnostics, url = null) {
  const startupError = (failures, cause, detail) => {
    const failure = new Error(`Parity capture harness startup failed (${detail})`, { cause });
    const counts = diagnostics.failureCounts();
    // Only the exact browser network-change error on the loopback Vite
    // document/script before capture qualifies. Never forgive an app exception,
    // a missing module, other network/error codes or a mixed startup failure.
    const exactBrowserNetworkCause = /^(?:page\.goto: )?net::ERR_NETWORK_CHANGED(?: at [^\r\n]+)?(?:\r?\n|$)/.test(cause?.message ?? '');
    const expectedReadinessTimeout = waitingForHarness && cause?.name === 'TimeoutError';
    const compatibleCause = cause == null || exactBrowserNetworkCause || expectedReadinessTimeout;
    failure.code = compatibleCause && counts.networkChangeFailures > 0 && counts.hardFailures === 0
      ? HARNESS_LOOPBACK_NETWORK_CHANGE : HARNESS_STARTUP_FAILURE;
    failure.startupFailures = failures;
    failure.startupFailureCounts = counts;
    return failure;
  };
  let waitingForHarness = false;
  try {
    if (url !== null) await page.goto(url, { waitUntil: 'domcontentloaded' });
    waitingForHarness = true;
    await page.waitForFunction(() => typeof window.__kesshoSonicParity?.capture === 'function', null, {
      timeout: PAGE_CPU_HARNESS_READY_TIMEOUT_MS,
      polling: PAGE_CPU_HARNESS_READY_POLL_MS,
    });
  } catch (error) {
    const startupFailures = diagnostics.failures();
    if (startupFailures.length) throw startupError(startupFailures, error, JSON.stringify(startupFailures));
    if (!waitingForHarness || error?.name !== 'TimeoutError') throw error;
    const failure = new Error(`Parity capture harness not ready after ${PAGE_CPU_HARNESS_READY_TIMEOUT_MS}ms (no captured app startup errors)`, { cause: error });
    failure.code = HARNESS_READY_TIMEOUT;
    failure.startupFailures = [];
    throw failure;
  }
  const startupFailures = diagnostics.failures();
  if (startupFailures.length) throw startupError(startupFailures, undefined, JSON.stringify(startupFailures));
}

/**
 * Only classify failures which are known to be caused by a page/context race
 * or an audio startup race. Everything else remains a hard measurement error.
 */
export function classifyPageCpuTransientError(error) {
  // Retry only the named pre-capture readiness timeout with no observed app/module failure.
  // A generic timeout, including one in a measured capture, remains a hard failure.
  if (error?.code === HARNESS_STARTUP_FAILURE) return null;
  if (error?.code === HARNESS_LOOPBACK_NETWORK_CHANGE) {
    return error.startupFailureCounts?.networkChangeFailures > 0 &&
      error.startupFailureCounts.hardFailures === 0 &&
      Array.isArray(error.startupFailures) && error.startupFailures.length > 0 &&
      error.startupFailures.every(item => item.kind === 'required-resource-failed')
      ? 'loopback-pre-capture-network-changed' : null;
  }
  if (error?.code === HARNESS_READY_TIMEOUT) {
    return Array.isArray(error.startupFailures) && error.startupFailures.length === 0
      ? 'parity-harness-readiness-timeout' : null;
  }
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (/execution context was destroyed|no execution context available|cannot find context with specified id/i.test(message)) {
    return 'execution-context-destroyed';
  }
  if (
    /timed out waiting for product snapshot revision\s*-1\b[^\n]*to be applied/i.test(message) ||
    /product snapshot.*revision\s*-1.*tim(?:e|ed) out/i.test(message)
  ) {
    return 'initial-product-snapshot-revision-minus-one-timeout';
  }
  if (/capture\s+(?:rms|peak) stayed silent/i.test(message)) {
    return 'silent-capture';
  }
  return null;
}

export function createPageCpuRetryEntry({ attempt, status, error, reason = null }) {
  return {
    attempt,
    status,
    transient: Boolean(reason),
    reason,
    error: error instanceof Error ? error.message : error == null ? null : String(error),
    ...(Array.isArray(error?.startupFailures) ? { startupFailures: error.startupFailures } : {}),
    ...(error?.startupFailureCounts ? { startupFailureCounts: error.startupFailureCounts } : {}),
  };
}

export function shouldRetryPageCpuAttempt({ attempt, reason }) {
  return Boolean(reason) && Number.isInteger(attempt) && attempt <= PAGE_CPU_MAX_TRANSIENT_RETRIES;
}
