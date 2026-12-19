/**
 * QA boundary seal check (run-fd415b75 / run-4686f653 / run-efc07d24 / run-5955d9fb / DEF-9C66-01 / DEF-STG-01).
 *
 * Formalizes the boundary-value analysis QA runs against staging-open-runtime:
 * - Acceptance: http200 + status=sealed + execution=staging-local + elapsed<14s
 *   + not hub/local_running (and seal_policy=sync-staging-local on deployed image)
 * - Adjacent-below: also under ADJACENT_BELOW_BOUNDARY_MS (13s) in lab
 * - Adjacent-above: CLIENT_TIMEOUT_ERROR_MS (~15s) must never be the success window
 * - Observe window: CLIENT_OBSERVE_MS (16s) used by QA repros — still a FAIL if not sealed
 *
 * Live staging defects this check encodes:
 * - missing health seal_policy (undeployed revision)
 * - workflow defs still advertising hub routing
 * - sealed project-manager without execution=staging-local (old response shape)
 * - product-tester returned failed/hub with "Rate exceeded" inside 14s (not sealed)
 * - 504 / hang past the boundary / observe window
 * - httpStatus=0 AbortError / timeout>16000ms on product-tester peers (DEF-9C66-01)
 * - sealed project-manager / evaluator missing execution + seal_policy (DEF-9C66-01)
 */


import {
  AGENT_RUN_BUDGET_MS,
  CLIENT_SEAL_BOUNDARY_MS,
  SEAL_POLICY,
} from './agentRunExecution.mjs';

/** BVA adjacent gate just below the 14s acceptance boundary (ms). */
export const ADJACENT_BELOW_BOUNDARY_MS = 13_000;

/** Typical client TimeoutError window (ms) — success must not rely on this. */
export const CLIENT_TIMEOUT_ERROR_MS = 15_000;

/**
 * QA observe/abort window (ms) used in long-sync repros (e.g. 16s boundary).
 * Completing inside this window without sealed+staging-local is still a FAIL.
 */
export const CLIENT_OBSERVE_MS = 16_000;

/**
 * @typedef {{
 *   ok: boolean,
 *   id: string,
 *   reasons?: string[],
 *   elapsed_ms?: number,
 *   details?: Record<string, unknown>,
 * }} QaCheckResult
 */

/**
 * Evaluate GET /api/health (or /cloud-runtime/api/health) for deploy markers.
 * @param {object | null | undefined} health
 * @returns {QaCheckResult}
 */
export function evaluateHealthSealMarkers(health) {
  const id = 'QA-HEALTH seal_policy deploy marker';
  const reasons = [];
  if (!health || typeof health !== 'object') {
    return { ok: false, id, reasons: ['health body missing'] };
  }
  if (health.service !== 'steel-staging-open-runtime') {
    reasons.push(`service=${health.service ?? 'missing'}`);
  }
  if (health.seal_policy !== SEAL_POLICY) {
    reasons.push(`seal_policy=${health.seal_policy ?? 'missing'}; expected ${SEAL_POLICY}`);
  }
  if (health.client_seal_boundary_ms !== CLIENT_SEAL_BOUNDARY_MS) {
    reasons.push(
      `client_seal_boundary_ms=${health.client_seal_boundary_ms ?? 'missing'}; expected ${CLIENT_SEAL_BOUNDARY_MS}`,
    );
  }
  if (!(Number(health.agent_run_budget_ms) > 0)
    || Number(health.agent_run_budget_ms) >= CLIENT_SEAL_BOUNDARY_MS) {
    reasons.push(`agent_run_budget_ms=${health.agent_run_budget_ms ?? 'missing'} must be < ${CLIENT_SEAL_BOUNDARY_MS}`);
  }
  return {
    ok: reasons.length === 0,
    id,
    reasons: reasons.length ? reasons : undefined,
    details: {
      seal_policy: health.seal_policy ?? null,
      client_seal_boundary_ms: health.client_seal_boundary_ms ?? null,
    },
  };
}

/**
 * Evaluate a published workflow definition for staging-local contract.
 * @param {object | null | undefined} definition
 * @param {string} [workflowId]
 * @returns {QaCheckResult}
 */
export function evaluateWorkflowDefinition(definition, workflowId = 'workflow') {
  const id = `QA-WF-DEF ${workflowId} staging-local`;
  const reasons = [];
  if (!definition || typeof definition !== 'object') {
    return { ok: false, id, reasons: ['definition missing'] };
  }
  if (definition.execution !== 'staging-local') {
    reasons.push(`execution=${definition.execution ?? 'missing'}; expected staging-local`);
  }
  const description = String(definition.description || '');
  if (/Routes through Cloud Run agent hub/i.test(description)) {
    reasons.push('description still claims Cloud Run hub routing');
  }
  if (!/Does not dispatch to Cloud Run/i.test(description)
    && !/staging-local walkthrough/i.test(description)) {
    reasons.push('description missing staging-local / no-dispatch wording');
  }
  return {
    ok: reasons.length === 0,
    id,
    reasons: reasons.length ? reasons : undefined,
    details: {
      execution: definition.execution ?? null,
      hub_agent: definition.hub_agent ?? null,
    },
  };
}

/**
 * Core seal boundary check for a POST /api/runs response.
 *
 * Pass requires terminal sealed status under the acceptance boundary — elapsed
 * alone is not enough (staging returned failed/hub + "Rate exceeded" in ~11s).
 *
 * @param {{
 *   workflowId?: string,
 *   httpStatus?: number,
 *   body?: object | string | null,
 *   elapsedMs: number,
 *   boundaryMs?: number,
 * }} args
 * @returns {QaCheckResult}
 */
export function evaluateRunSealBoundary({
  workflowId = 'workflow',
  httpStatus = 200,
  body,
  elapsedMs,
  boundaryMs = CLIENT_SEAL_BOUNDARY_MS,
}) {
  const id = `QA-SEAL ${workflowId} under ${boundaryMs}ms`;
  const reasons = [];
  const payload = body && typeof body === 'object' ? body : null;
  const run = payload?.run && typeof payload.run === 'object' ? payload.run : null;
  const status = payload?.status ?? run?.status ?? null;
  const step = run?.current_step ?? null;
  const errorText = String(payload?.error ?? run?.error ?? (typeof body === 'string' ? body : '') ?? '');

  if (httpStatus === 504 || /upstream request timeout/i.test(errorText)) {
    reasons.push(`gateway timeout/504 after ${elapsedMs}ms`);
  }
  if (httpStatus !== 200 && httpStatus !== 400) {
    reasons.push(`httpStatus=${httpStatus}`);
  }
  if (!(elapsedMs < boundaryMs)) {
    reasons.push(`elapsed_ms=${elapsedMs} exceeds boundary ${boundaryMs}ms`);
  }
  if (status !== 'sealed') {
    reasons.push(`status=${status ?? 'missing'}; expected sealed`);
  }
  if (status === 'local_running' || step === 'hub') {
    reasons.push(`hub hang path status=${status} current_step=${step}`);
  }
  if (/Rate exceeded/i.test(errorText)) {
    reasons.push('hub rate-limit error (Rate exceeded)');
  }
  // QA acceptance requires explicit staging-local execution (missing counts as FAIL).
  // Live staging previously returned sealed project-manager without execution.
  const execution = payload?.execution ?? run?.outputs?.execution ?? null;
  if (execution !== 'staging-local') {
    reasons.push(`execution=${execution ?? 'null'}; expected staging-local`);
  }

  // Deployed sync-seal image must advertise seal_policy (missing = undeployed revision).
  const sealPolicy = payload?.seal_policy ?? null;
  if (status === 'sealed' && sealPolicy !== SEAL_POLICY) {
    reasons.push(`seal_policy=${sealPolicy ?? 'null'}; expected ${SEAL_POLICY}`);
  }

  return {
    ok: reasons.length === 0,
    id,
    elapsed_ms: elapsedMs,
    reasons: reasons.length ? reasons : undefined,
    details: {
      status,
      current_step: step,
      seal_policy: payload?.seal_policy ?? null,
      execution: payload?.execution ?? run?.outputs?.execution ?? null,
      boundary_ms: boundaryMs,
      agent_run_budget_ms: AGENT_RUN_BUDGET_MS,
    },
  };
}

/**
 * Adjacent-below BVA: lab seals must also clear the 13s adjacent gate.
 * @param {Omit<Parameters<typeof evaluateRunSealBoundary>[0], 'boundaryMs'>} args
 */
export function evaluateAdjacentBelowSeal(args) {
  return evaluateRunSealBoundary({ ...args, boundaryMs: ADJACENT_BELOW_BOUNDARY_MS });
}

/**
 * QA 16s observe/abort window (run-b9d94bdb / run-f68cc9ca).
 * Elapsed under CLIENT_OBSERVE_MS is still a FAIL unless sealed under the 14s
 * acceptance boundary — the observe window is not a success ceiling.
 * @param {Omit<Parameters<typeof evaluateRunSealBoundary>[0], 'boundaryMs'>} args
 */
export function evaluateObserveWindowFailure(args) {
  const base = evaluateRunSealBoundary(args);
  const elapsed = Number(args.elapsedMs);
  const exceededObserve = !(elapsed < CLIENT_OBSERVE_MS);
  if (exceededObserve) {
    const reasons = [...(base.reasons ?? []), `elapsed_ms=${elapsed} exceeds observe window ${CLIENT_OBSERVE_MS}ms`];
    return {
      ...base,
      ok: false,
      id: `QA-OBSERVE ${args.workflowId ?? 'workflow'} under ${CLIENT_OBSERVE_MS}ms`,
      reasons,
      details: { ...base.details, observe_ms: CLIENT_OBSERVE_MS, exceeded_observe: true },
    };
  }
  // Inside observe window but not sealed under 14s acceptance → still FAIL via base.
  return {
    ...base,
    id: `QA-OBSERVE ${args.workflowId ?? 'workflow'} under ${CLIENT_OBSERVE_MS}ms`,
    details: { ...base.details, observe_ms: CLIENT_OBSERVE_MS, exceeded_observe: false },
  };
}

/**
 * Summarize a list of QA check results.
 * @param {QaCheckResult[]} results
 */
export function summarizeQaBoundaryResults(results) {
  const failed = results.filter((row) => !row.ok);
  return {
    passed: results.length - failed.length,
    failed: failed.length,
    failedIds: failed.map((row) => row.id),
    ok: failed.length === 0,
    client_seal_boundary_ms: CLIENT_SEAL_BOUNDARY_MS,
    adjacent_below_boundary_ms: ADJACENT_BELOW_BOUNDARY_MS,
    client_timeout_error_ms: CLIENT_TIMEOUT_ERROR_MS,
    client_observe_ms: CLIENT_OBSERVE_MS,
    seal_policy: SEAL_POLICY,
  };
}

/** Canonical inputs for the seven seeded agent workflows (QA matrix). */
export const QA_BOUNDARY_AGENT_INPUTS = Object.freeze({
  'project-manager': { goal: 'run-fd415b75 QA boundary seal check' },
  'coding-agent': { task: 'run-fd415b75 QA boundary seal check' },
  'frontend-agent': { task: 'run-fd415b75 QA boundary seal check' },
  'marketing-agent': { brief: 'run-fd415b75 QA boundary seal check' },
  'infra-agent': { task: 'run-fd415b75 QA boundary seal check', environment: 'staging' },
  'product-tester': { scope: 'run-fd415b75 QA boundary seal check', build_ref: 'run-4686f653' },
  'evaluator': { prUrl: 'https://github.com/jordanshadowens/steel-ai/pull/46', focus: 'run-fd415b75 QA boundary seal' },
});

/**
 * Evaluate a full QA boundary matrix of timed run results.
 * @param {Array<{ workflowId: string, httpStatus?: number, body?: object|string|null, elapsedMs: number }>} runs
 * @returns {{ results: import('./qaBoundarySealCheck.mjs').QaCheckResult[], summary: ReturnType<typeof summarizeQaBoundaryResults> }}
 */
export function evaluateQaBoundarySealMatrix(runs) {
  const results = runs.map((row) => evaluateRunSealBoundary({
    workflowId: row.workflowId,
    httpStatus: row.httpStatus,
    body: row.body,
    elapsedMs: row.elapsedMs,
  }));
  return { results, summary: summarizeQaBoundaryResults(results) };
}
