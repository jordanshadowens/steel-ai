/**
 * QA boundary seal check (run-5955d9fb / DEF-STG-01 follow-up).
 *
 * Formalizes the boundary-value analysis QA runs against staging-open-runtime:
 * - Acceptance: sealed under CLIENT_SEAL_BOUNDARY_MS (14s)
 * - Adjacent-below: also under ADJACENT_BELOW_BOUNDARY_MS (13s) in lab
 * - Adjacent-above: CLIENT_TIMEOUT_ERROR_MS (~15s) must never be the success window
 *
 * Live staging defects this check encodes:
 * - missing health seal_policy (undeployed revision)
 * - workflow defs still advertising hub routing
 * - product-tester returned failed/hub with "Rate exceeded" inside 14s (not sealed)
 * - 504 / hang past the boundary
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
  if (payload && payload.seal_policy != null && payload.seal_policy !== SEAL_POLICY) {
    reasons.push(`seal_policy=${payload.seal_policy}; expected ${SEAL_POLICY}`);
  }
  if (payload && payload.execution != null && payload.execution !== 'staging-local') {
    reasons.push(`execution=${payload.execution}; expected staging-local`);
  }
  if (run?.outputs?.execution != null && run.outputs.execution !== 'staging-local') {
    reasons.push(`run.outputs.execution=${run.outputs.execution}`);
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
    seal_policy: SEAL_POLICY,
  };
}
