export const PAGE_CPU_VITE_DISABLE_HMR_ENV = 'KESSHO_VITE_DISABLE_HMR';
export const PAGE_CPU_LEGACY_VITE_DISABLE_HMR_ENV = 'KESSHO_SEQUENCER_UI_PROOF_DISABLE_HMR';
export const PAGE_CPU_VITE_CACHE_DIR_ENV = 'KESSHO_VITE_CACHE_DIR';
export const PAGE_CPU_MAX_TRANSIENT_RETRIES = 1;
export const PAGE_CPU_HARNESS_READY_TIMEOUT_MS = 30_000;
export const PAGE_CPU_HARNESS_READY_POLL_MS = 100;
const HARNESS_READY_TIMEOUT = 'KESSHO_PAGE_CPU_HARNESS_READY_TIMEOUT';
const HARNESS_STARTUP_FAILURE = 'KESSHO_PAGE_CPU_HARNESS_STARTUP_FAILURE';
export const PAGE_CPU_DEFAULT_BROWSER_PROFILE = 'desktop';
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
  const origin = new URL(expectedUrl).origin;
  const failures = [];
  const record = (kind, detail) => {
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
      if (path) record('required-resource-failed', `${path}: ${request.failure()?.errorText ?? 'unknown failure'}`);
    },
    response: (response) => {
      const path = resource(response.request());
      if (path && response.status() >= 400) record('required-resource-http-error', `${path}: HTTP ${response.status()}`);
    },
  };
  for (const [event, handler] of Object.entries(handlers)) page.on(event, handler);
  return {
    failures: () => failures.map((entry) => ({ ...entry })),
    dispose: () => { for (const [event, handler] of Object.entries(handlers)) page.off(event, handler); },
  };
}

/** A bounded readiness wait, outside the capture, warmup and CPU measurement boundaries. */
export async function waitForPageCpuHarnessReady(page, diagnostics, url = null) {
  const startupError = (failures, cause, detail) => {
    const failure = new Error(`Parity capture harness startup failed (${detail})`, { cause });
    failure.code = HARNESS_STARTUP_FAILURE;
    failure.startupFailures = failures;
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
  };
}

export function shouldRetryPageCpuAttempt({ attempt, reason }) {
  return Boolean(reason) && Number.isInteger(attempt) && attempt <= PAGE_CPU_MAX_TRANSIENT_RETRIES;
}
