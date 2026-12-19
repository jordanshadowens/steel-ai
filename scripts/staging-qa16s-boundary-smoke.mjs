#!/usr/bin/env node
/**
 * Post-deploy / direct open-runtime smoke for DEF-QA-16S-01 (QA 16s boundary infra).
 *
 * Aborts each POST at CLIENT_LONG_SYNC_BOUNDARY_MS (16s). A healthy revision must
 * seal as status=sealed / execution=staging-local (or 400 fail-fast) without
 * local_running/hub. Does not enable staging login and does not set DATABASE_URL.
 *
 * Usage:
 *   node scripts/staging-qa16s-boundary-smoke.mjs
 *   STAGING_OPEN_RUNTIME_ORIGIN=https://… node scripts/staging-qa16s-boundary-smoke.mjs
 *   STAGING_RUNS_PATH=/cloud-runtime/api/runs STAGING_PORTAL_ORIGIN=https://… \
 *     node scripts/staging-qa16s-boundary-smoke.mjs
 *
 * Task refs: run-b9d94bdb / run-fd6cbfb1 (infra); coding sibling PR #48.
 */

import {
  QA16S_LONG_SYNC_BOUNDARY_MS,
  defaultQa16sSmokeCases,
  evaluateQa16sSealGate,
} from './staging-qa16s-boundary-gate.mjs';

const portalOrigin = (
  process.env.STAGING_PORTAL_ORIGIN ||
  'https://steel-portal-staging-yl3vqnwyta-uc.a.run.app'
).replace(/\/$/, '');

const openRuntimeOrigin = (
  process.env.STAGING_OPEN_RUNTIME_ORIGIN ||
  'https://steel-staging-open-runtime-yl3vqnwyta-uc.a.run.app'
).replace(/\/$/, '');

/** Prefer direct open-runtime unless STAGING_RUNS_BASE is set (portal proxy path). */
const runsBase = (process.env.STAGING_RUNS_BASE || openRuntimeOrigin).replace(/\/$/, '');
const runsPath = process.env.STAGING_RUNS_PATH || '/api/runs';
const buildRef = process.env.STAGING_QA16S_BUILD_REF || 'run-fd6cbfb1';

/**
 * @param {{ workflow_id: string, inputs: Record<string, unknown>, expectHttpStatus: number, id: string }} smokeCase
 */
async function runCase(smokeCase) {
  const started = Date.now();
  let timedOut = false;
  let status = null;
  /** @type {object | null} */
  let body = null;
  /** @type {string | null} */
  let error = null;

  try {
    const response = await fetch(`${runsBase}${runsPath}`, {
      method: 'POST',
      redirect: 'manual',
      cache: 'no-store',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        workflow_id: smokeCase.workflow_id,
        inputs: smokeCase.inputs,
      }),
      signal: AbortSignal.timeout(QA16S_LONG_SYNC_BOUNDARY_MS),
    });
    status = response.status;
    const text = await response.text();
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { error: text.slice(0, 200) };
    }
  } catch (cause) {
    timedOut = cause instanceof Error && /aborted|timeout/i.test(cause.name + ' ' + cause.message);
    error = cause instanceof Error ? cause.message : String(cause);
  }

  const elapsed_ms = Date.now() - started;
  const gate = evaluateQa16sSealGate({
    status,
    elapsed_ms,
    timedOut,
    body,
    expectHttpStatus: smokeCase.expectHttpStatus,
  });

  return {
    id: smokeCase.id,
    workflow_id: smokeCase.workflow_id,
    ...gate,
    error,
  };
}

const cases = defaultQa16sSmokeCases(buildRef);
const results = [];
for (const smokeCase of cases) {
  results.push(await runCase(smokeCase));
}

const failed = results.filter((row) => !row.ok);
const report = {
  task: 'run-b9d94bdb QA 16s boundary infra',
  task_id: 'run-fd6cbfb1',
  defect: 'DEF-QA-16S-01',
  capturedAt: new Date().toISOString(),
  runsBase,
  runsPath,
  portalOrigin,
  openRuntimeOrigin,
  boundary_ms: QA16S_LONG_SYNC_BOUNDARY_MS,
  ok: failed.length === 0,
  results,
  constraints: {
    staging_login: 'mode=local (do not enable)',
    database_url: 'unavailable in cloud — leave unset',
    production_release: 'not recommended from this smoke',
    hub: 'https://steel-cursor-agents-yl3vqnwyta-uc.a.run.app reference/health only',
  },
  next_action: failed.length
    ? 'Redeploy apps/staging-open-runtime with AGENT_RUN_BUDGET_MS + hub-less seal (see docs/staging-qa16s-boundary-deploy.md). Do not enable login or set DATABASE_URL.'
    : '16s long-sync seal gate PASS on this origin.',
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
process.exitCode = report.ok ? 0 : 1;
