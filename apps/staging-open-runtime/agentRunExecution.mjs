/**
 * Staging-local agent run completion (DEF-STG-01 / DEF-B647-01 / DEF-821D-01).
 *
 * Live staging previously left product-tester at status=local_running,
 * current_step=hub while awaiting a Cloud Run hub dispatch that does not exist
 * on the public surface (health JSON only). project-manager sealed quickly
 * because it never entered that hub wait. This module never awaits hub dispatch:
 * every agent workflow seals (or fails validation) within a hard time budget.
 *
 * pt-2 companion (run-692239ce): QA 14s boundary repro #2 timed out on consecutive
 * product-tester samples labeled pt-1 and pt-2 (~15s TimeoutError each). Operators
 * who wait past that hit GATEWAY_UPSTREAM_MS (~30s) as HTTP 504 — a failure mode,
 * never an SLA. Seal budget must stay well under all of those windows.
 */

import { randomUUID } from 'node:crypto';
import { AGENT_HUB_URL, stagingLocalRunSummary } from './agentWorkflows.mjs';

/** QA sync seal ceiling (ms) — 14s boundary from repro #2 / DEF-QA-14S-01. */
export const CLIENT_SYNC_BOUNDARY_MS = 14_000;

/** Typical browser/fetch TimeoutError window observed on pt-1 / pt-2 (ms). */
export const CLIENT_TIMEOUT_MS = 15_000;

/**
 * Portal/gateway upstream cut (~30s) that returns 504 on hung hub waits.
 * Companion observation window only — never market as latency or SLA.
 */
export const GATEWAY_UPSTREAM_MS = 30_000;

/** Wall-clock budget for a single POST /api/runs completion (ms). */
export const AGENT_RUN_BUDGET_MS = 5_000;

/**
 * Optional hub HTTP budget if a future path probes health only.
 * Must stay far below CLIENT_SYNC_BOUNDARY_MS and GATEWAY_UPSTREAM_MS.
 */
export const HUB_PROBE_BUDGET_MS = 3_000;

/**
 * Race a completion promise against AGENT_RUN_BUDGET_MS.
 * Blocks a future async hub wait from drifting into the pt-1/pt-2 ~15s TimeoutError
 * or the companion ~30s gateway 504 window.
 *
 * @template T
 * @param {() => (T | Promise<T>)} work
 * @param {number} [budgetMs]
 * @returns {Promise<{ ok: true, value: T, elapsed_ms: number } | { ok: false, elapsed_ms: number, error: string }>}
 */
export async function withAgentRunBudget(work, budgetMs = AGENT_RUN_BUDGET_MS) {
  const started = Date.now();
  let timer;
  try {
    const value = await Promise.race([
      Promise.resolve().then(work),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Agent run exceeded seal budget of ${budgetMs}ms`));
        }, budgetMs);
      }),
    ]);
    return { ok: true, value, elapsed_ms: Date.now() - started };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : 'Agent run budget exceeded';
    return { ok: false, elapsed_ms: Date.now() - started, error: message };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * @param {object | undefined} definition
 * @param {Record<string, unknown>} inputs
 * @returns {string | null} missing required input name, or null when complete
 */
export function missingRequiredInput(definition, inputs) {
  const fields = Array.isArray(definition?.inputs) ? definition.inputs : [];
  for (const field of fields) {
    if (!field?.required) continue;
    const name = String(field.name || '');
    if (!name) continue;
    const value = inputs[name];
    if (value == null || !String(value).trim()) return name;
  }
  return null;
}

/**
 * Refuse hub dispatch: public hub is health-only; awaiting it hangs product-tester.
 * Returns a sealed-failed payload when a caller still requests dispatch.
 *
 * @param {{ hubAgent?: string, workflowId?: string, reason?: string }} [opts]
 */
export function refuseHubDispatch(opts = {}) {
  const hubAgent = opts.hubAgent || 'unknown';
  const workflowId = opts.workflowId || 'workflow';
  return {
    ok: false,
    status: 'failed',
    current_step: null,
    error:
      `Hub dispatch refused for ${workflowId} (role ${hubAgent}). `
      + `Public hub ${AGENT_HUB_URL} is health-only; awaiting it hung product-tester `
      + `(local_running/hub). Use execution=staging-local.`,
    execution: 'staging-local',
    hub_called: false,
  };
}

/**
 * Bounded health probe — never used for agent work. Fail-fast on hang/timeout.
 *
 * @param {string} [hubUrl]
 * @param {number} [budgetMs]
 * @returns {Promise<{ ok: boolean, status?: number, error?: string, elapsed_ms: number }>}
 */
export async function probeHubHealth(hubUrl = AGENT_HUB_URL, budgetMs = HUB_PROBE_BUDGET_MS) {
  const started = Date.now();
  try {
    const response = await fetch(new URL('/health', hubUrl), {
      method: 'GET',
      signal: AbortSignal.timeout(budgetMs),
    });
    return {
      ok: response.ok,
      status: response.status,
      elapsed_ms: Date.now() - started,
    };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : 'Hub health probe failed';
    return {
      ok: false,
      error: message,
      elapsed_ms: Date.now() - started,
    };
  }
}

/**
 * Complete a published agent workflow run without contacting the Cloud Run hub.
 *
 * @param {{
 *   workflowId: string,
 *   version: number,
 *   definition: object,
 *   inputs: Record<string, unknown>,
 *   now?: string,
 *   runId?: string,
 * }} args
 */
export function completeStagingLocalAgentRun({
  workflowId,
  version,
  definition,
  inputs,
  now = new Date().toISOString(),
  runId = 'stg-run-' + randomUUID().slice(0, 8),
}) {
  const missing = missingRequiredInput(definition, inputs);
  if (missing) {
    return {
      httpStatus: 400,
      body: { error: `Missing required input: ${missing}.` },
    };
  }

  // Hard guard: never enter local_running/hub — that path hung product-tester on staging.
  if (definition?.execution && definition.execution !== 'staging-local') {
    const refused = refuseHubDispatch({
      hubAgent: definition.hub_agent,
      workflowId,
      reason: String(definition.execution),
    });
    const failedRun = {
      run_id: runId,
      workflow_id: workflowId,
      version,
      status: refused.status,
      current_step: refused.current_step,
      inputs,
      outputs: null,
      error: refused.error,
      created_at: now,
      updated_at: now,
    };
    return {
      httpStatus: 200,
      body: {
        run_id: runId,
        status: refused.status,
        outputs: null,
        error: refused.error,
        visited: ['collect'],
        run: failedRun,
      },
      run: failedRun,
    };
  }

  const summary = stagingLocalRunSummary(definition, inputs);
  const outputs = {
    ...inputs,
    agent_hub: AGENT_HUB_URL,
    hub_agent: definition?.hub_agent,
    execution: 'staging-local',
    summary,
  };
  const run = {
    run_id: runId,
    workflow_id: workflowId,
    version,
    // `sealed` is terminal for Runner (isTerminalRun); `succeeded` is not.
    status: 'sealed',
    current_step: 'finish',
    inputs,
    outputs,
    error: null,
    created_at: now,
    updated_at: now,
  };
  return {
    httpStatus: 200,
    body: {
      run_id: runId,
      status: 'sealed',
      outputs,
      error: null,
      visited: ['collect', 'plan', 'finish'],
      run,
    },
    run,
  };
}
