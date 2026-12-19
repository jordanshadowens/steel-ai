#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
/**
 * Infra self-check for staging-open-runtime seal timing
 * (run-c2bef23c / coding task run-4727984f / DEF-STG-01).
 *
 * Evaluates health markers and POST /api/runs outcomes against the QA sync
 * seal boundary (14s). Exit 0 only when every probe PASSes.
 *
 * Usage:
 *   node scripts/seal-timing-self-check.mjs
 *   OPEN_RUNTIME_ORIGIN=http://127.0.0.1:8080 node scripts/seal-timing-self-check.mjs
 *   STAGING_PORTAL_ORIGIN=https://steel-portal-staging-….run.app node scripts/seal-timing-self-check.mjs
 *
 * When STAGING_PORTAL_ORIGIN is set (and OPEN_RUNTIME_ORIGIN is not), probes use
 * /cloud-runtime/api/* on the portal. Local open-runtime uses /api/*.
 */

export const CLIENT_SYNC_BOUNDARY_MS = 14_000;
export const CLIENT_TIMEOUT_MS = 15_000;
export const SEAL_POLICY = 'sync-staging-local';

/** @typedef {{ ok: boolean, name: string, detail: string, ms?: number, status?: number|null, json?: unknown }} ProbeResult */

/**
 * Health must advertise sync seal policy so infra can confirm the DEF-STG-01 image.
 * @param {{ status: number, json: Record<string, unknown> | null }} input
 * @returns {ProbeResult}
 */
export function evaluateSealTimingHealth(input) {
  const { status, json } = input;
  if (status !== 200 || !json || typeof json !== 'object') {
    return {
      ok: false,
      name: 'health',
      detail: `expected HTTP 200 JSON health, got status=${status}`,
      status,
      json,
    };
  }
  if (json.seal_policy !== SEAL_POLICY) {
    return {
      ok: false,
      name: 'health',
      detail:
        `missing seal_policy=${SEAL_POLICY} (got ${JSON.stringify(json.seal_policy)}). ` +
        'Redeploy staging-open-runtime with DEF-STG-01 / sync-staging-local markers.',
      status,
      json,
    };
  }
  const boundary = json.client_sync_boundary_ms;
  if (boundary !== CLIENT_SYNC_BOUNDARY_MS) {
    return {
      ok: false,
      name: 'health',
      detail: `client_sync_boundary_ms must be ${CLIENT_SYNC_BOUNDARY_MS}, got ${JSON.stringify(boundary)}`,
      status,
      json,
    };
  }
  return {
    ok: true,
    name: 'health',
    detail: `seal_policy=${SEAL_POLICY}; client_sync_boundary_ms=${CLIENT_SYNC_BOUNDARY_MS}`,
    status,
    json,
  };
}

/**
 * A run probe PASSes only when sealed under the 14s boundary with staging-local execution.
 * Finishing under 14s with hub/local_running/failed still FAILs.
 *
 * @param {{
 *   workflowId: string,
 *   status: number | null,
 *   elapsedMs: number,
 *   timedOut?: boolean,
 *   json: Record<string, unknown> | null,
 *   error?: string | null,
 * }} input
 * @returns {ProbeResult}
 */
export function evaluateSealTimingRun(input) {
  const name = `run:${input.workflowId}`;
  if (input.timedOut) {
    return {
      ok: false,
      name,
      detail: `TIMEOUT_AT_${CLIENT_SYNC_BOUNDARY_MS}ms (${input.error || 'aborted'})`,
      ms: input.elapsedMs,
      status: input.status,
      json: input.json,
    };
  }
  if (input.elapsedMs >= CLIENT_SYNC_BOUNDARY_MS) {
    return {
      ok: false,
      name,
      detail: `elapsed ${input.elapsedMs}ms exceeds CLIENT_SYNC_BOUNDARY_MS (${CLIENT_SYNC_BOUNDARY_MS})`,
      ms: input.elapsedMs,
      status: input.status,
      json: input.json,
    };
  }
  if (input.status !== 200 || !input.json || typeof input.json !== 'object') {
    return {
      ok: false,
      name,
      detail: `expected HTTP 200 sealed JSON, got status=${input.status} error=${input.error || ''}`,
      ms: input.elapsedMs,
      status: input.status,
      json: input.json,
    };
  }
  const body = input.json;
  const run = body.run && typeof body.run === 'object' ? /** @type {Record<string, unknown>} */ (body.run) : null;
  const status = body.status ?? run?.status;
  if (status !== 'sealed') {
    return {
      ok: false,
      name,
      detail: `status=${JSON.stringify(status)} (need sealed); current_step=${JSON.stringify(run?.current_step ?? body.current_step)}`,
      ms: input.elapsedMs,
      status: input.status,
      json: body,
    };
  }
  const execution =
    body.execution ??
    (run?.outputs && typeof run.outputs === 'object'
      ? /** @type {Record<string, unknown>} */ (run.outputs).execution
      : undefined);
  if (execution !== 'staging-local') {
    return {
      ok: false,
      name,
      detail: `execution=${JSON.stringify(execution)} (need staging-local)`,
      ms: input.elapsedMs,
      status: input.status,
      json: body,
    };
  }
  if (body.seal_policy != null && body.seal_policy !== SEAL_POLICY) {
    return {
      ok: false,
      name,
      detail: `seal_policy=${JSON.stringify(body.seal_policy)} (need ${SEAL_POLICY})`,
      ms: input.elapsedMs,
      status: input.status,
      json: body,
    };
  }
  const step = run?.current_step ?? body.current_step;
  if (step === 'hub' || status === 'local_running') {
    return {
      ok: false,
      name,
      detail: `hang signature current_step=${JSON.stringify(step)} status=${JSON.stringify(status)}`,
      ms: input.elapsedMs,
      status: input.status,
      json: body,
    };
  }
  return {
    ok: true,
    name,
    detail: `sealed execution=staging-local in ${input.elapsedMs}ms`,
    ms: input.elapsedMs,
    status: input.status,
    json: body,
  };
}

/** Default workflows infra must verify after open-runtime deploy. */
export const INFRA_SELF_CHECK_RUNS = [
  {
    workflow_id: 'infra-agent',
    inputs: { task: 'run-c2bef23c infra self-check seal timing' },
  },
  {
    workflow_id: 'product-tester',
    inputs: { scope: 'run-c2bef23c seal timing self-check' },
  },
  {
    workflow_id: 'project-manager',
    inputs: { goal: 'run-c2bef23c control seal timing' },
  },
];

/**
 * @param {string} origin
 * @param {{ useCloudRuntime?: boolean }} [opts]
 * @returns {{ healthPath: string, runsPath: string }}
 */
export function resolveProbePaths(origin, opts = {}) {
  // Portal hosts open-runtime under /cloud-runtime; direct open-runtime uses /api.
  const useCloudRuntime =
    opts.useCloudRuntime === true ||
    process.env.SEAL_TIMING_USE_CLOUD_RUNTIME === '1' ||
    /steel-portal/i.test(origin);
  if (useCloudRuntime) {
    return {
      healthPath: '/cloud-runtime/api/health',
      runsPath: '/cloud-runtime/api/runs',
    };
  }
  return { healthPath: '/api/health', runsPath: '/api/runs' };
}

/**
 * @param {string} baseOrigin
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number }} [opts]
 * @returns {Promise<{ ok: boolean, origin: string, results: ProbeResult[] }>}
 */
export async function runSealTimingSelfCheck(baseOrigin, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.timeoutMs ?? CLIENT_TIMEOUT_MS;
  const origin = baseOrigin.replace(/\/$/, '');
  const paths = resolveProbePaths(origin);
  /** @type {ProbeResult[]} */
  const results = [];

  const healthStarted = Date.now();
  try {
    const healthResponse = await fetchImpl(`${origin}${paths.healthPath}`, {
      method: 'GET',
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const healthJson = await healthResponse.json().catch(() => null);
    const health = evaluateSealTimingHealth({
      status: healthResponse.status,
      json: healthJson,
    });
    health.ms = Date.now() - healthStarted;
    results.push(health);
  } catch (cause) {
    results.push({
      ok: false,
      name: 'health',
      detail: cause instanceof Error ? cause.message : String(cause),
      ms: Date.now() - healthStarted,
      status: null,
    });
  }

  for (const row of INFRA_SELF_CHECK_RUNS) {
    const started = Date.now();
    try {
      const response = await fetchImpl(`${origin}${paths.runsPath}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ workflow_id: row.workflow_id, inputs: row.inputs }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const json = await response.json().catch(() => null);
      results.push(
        evaluateSealTimingRun({
          workflowId: row.workflow_id,
          status: response.status,
          elapsedMs: Date.now() - started,
          timedOut: false,
          json,
        }),
      );
    } catch (cause) {
      const timedOut =
        cause instanceof Error && /aborted|timeout/i.test(cause.name + cause.message);
      results.push(
        evaluateSealTimingRun({
          workflowId: row.workflow_id,
          status: null,
          elapsedMs: Date.now() - started,
          timedOut,
          json: null,
          error: cause instanceof Error ? cause.message : String(cause),
        }),
      );
    }
  }

  return {
    ok: results.every((row) => row.ok),
    origin,
    results,
  };
}

function defaultOrigin() {
  if (process.env.OPEN_RUNTIME_ORIGIN) return process.env.OPEN_RUNTIME_ORIGIN;
  if (process.env.STAGING_PORTAL_ORIGIN) return process.env.STAGING_PORTAL_ORIGIN;
  return 'https://steel-portal-staging-yl3vqnwyta-uc.a.run.app';
}

async function main() {
  const report = await runSealTimingSelfCheck(defaultOrigin());
  for (const row of report.results) {
    const mark = row.ok ? 'PASS' : 'FAIL';
    const ms = row.ms != null ? ` ${row.ms}ms` : '';
    console.log(`${mark} ${row.name}${ms} — ${row.detail}`);
  }
  console.log(report.ok ? 'seal-timing self-check: PASS' : 'seal-timing self-check: FAIL');
  process.exitCode = report.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
