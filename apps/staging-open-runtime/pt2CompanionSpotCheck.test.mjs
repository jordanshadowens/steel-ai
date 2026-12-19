/**
 * pt-2 companion spot-check (run-692239ce).
 *
 * Mirrors QA 14s boundary repro #2 dual product-tester samples (labels pt-1 / pt-2)
 * that both hit ~15s TimeoutError on live portal while hub-waiting. Lab must seal
 * both consecutive samples under CLIENT_SYNC_BOUNDARY_MS (14s), never enter
 * local_running/hub, and stay far below GATEWAY_UPSTREAM_MS (~30s 504 failure mode).
 *
 * Companion to marketing 30s claim gate: 30s is a gateway failure observation window,
 * not an SLA. This suite asserts the seal budget cannot drift into that window.
 */

import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import {
  AGENT_RUN_BUDGET_MS,
  CLIENT_SYNC_BOUNDARY_MS,
  CLIENT_TIMEOUT_MS,
  GATEWAY_UPSTREAM_MS,
} from './agentRunExecution.mjs';
import { createOpenRuntimeServer, resetOpenRuntimeState } from './server.mjs';

let server;
let baseUrl;

before(async () => {
  server = createOpenRuntimeServer();
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

beforeEach(() => {
  resetOpenRuntimeState();
});

/**
 * @param {string} workflowId
 * @param {Record<string, unknown>} inputs
 * @param {number} [timeoutMs]
 */
async function timedRun(workflowId, inputs, timeoutMs = CLIENT_TIMEOUT_MS) {
  const started = Date.now();
  try {
    const response = await fetch(baseUrl + '/api/runs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workflow_id: workflowId, inputs }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = await response.json();
    return {
      status: response.status,
      elapsed: Date.now() - started,
      json,
      timedOut: false,
      error: null,
    };
  } catch (cause) {
    return {
      status: null,
      elapsed: Date.now() - started,
      json: null,
      timedOut: cause instanceof Error && /aborted|timeout/i.test(cause.name + cause.message),
      error: cause instanceof Error ? cause.message : String(cause),
    };
  }
}

/**
 * @param {{ status: number | null, elapsed: number, json: object | null, timedOut: boolean, error: string | null }} sample
 * @param {string} label
 */
function assertSealedUnderSyncBoundary(sample, label) {
  assert.equal(sample.timedOut, false, `${label} timed out after ${sample.elapsed}ms: ${sample.error}`);
  assert.equal(sample.status, 200, `${label} status=${sample.status} error=${sample.error}`);
  assert.equal(sample.json.status, 'sealed', `${label} body status`);
  assert.equal(sample.json.run.status, 'sealed', `${label} run status`);
  assert.equal(sample.json.run.current_step, 'finish', `${label} step`);
  assert.notEqual(sample.json.run.current_step, 'hub');
  assert.notEqual(sample.json.run.status, 'local_running');
  assert.equal(sample.json.outputs.execution, 'staging-local');
  assert.ok(
    sample.elapsed < CLIENT_SYNC_BOUNDARY_MS,
    `${label} took ${sample.elapsed}ms; expected <14s sync ceiling`,
  );
  assert.ok(
    sample.elapsed < AGENT_RUN_BUDGET_MS,
    `${label} took ${sample.elapsed}ms; expected <seal budget`,
  );
  assert.ok(
    sample.elapsed < GATEWAY_UPSTREAM_MS,
    `${label} drifted into gateway upstream window (${sample.elapsed}ms)`,
  );
}

test('pt-2 companion timing ladder: budget << 14s < 15s < 30s gateway', () => {
  assert.ok(AGENT_RUN_BUDGET_MS < CLIENT_SYNC_BOUNDARY_MS);
  assert.ok(CLIENT_SYNC_BOUNDARY_MS < CLIENT_TIMEOUT_MS);
  assert.ok(CLIENT_TIMEOUT_MS < GATEWAY_UPSTREAM_MS);
  assert.equal(CLIENT_SYNC_BOUNDARY_MS, 14_000);
  assert.equal(CLIENT_TIMEOUT_MS, 15_000);
  assert.equal(GATEWAY_UPSTREAM_MS, 30_000);
});

test('pt-2 companion: consecutive pt-1 and pt-2 product-tester samples both seal', async () => {
  // Live repro labeled these pt-1 / pt-2; both timed out ~15s on portal hub hang.
  const samples = [
    {
      label: 'pt-1',
      inputs: {
        scope: 'run-3917233a long sync 14s boundary repro #2 pt-1 companion',
        build_ref: 'run-692239ce',
      },
    },
    {
      label: 'pt-2',
      inputs: {
        scope: 'run-3917233a long sync 14s boundary repro #2 pt-2 companion',
        build_ref: 'run-692239ce',
      },
    },
  ];

  const results = [];
  for (const sample of samples) {
    const result = await timedRun('product-tester', sample.inputs, CLIENT_TIMEOUT_MS);
    results.push({ label: sample.label, ...result });
    assertSealedUnderSyncBoundary(result, sample.label);
  }

  const maxElapsed = Math.max(...results.map((row) => row.elapsed));
  assert.ok(maxElapsed < CLIENT_SYNC_BOUNDARY_MS, `maxElapsed ${maxElapsed}ms exceeded 14s`);
  assert.ok(maxElapsed < GATEWAY_UPSTREAM_MS);
});

test('pt-2 companion: project-manager control seals under budget', async () => {
  const control = await timedRun('project-manager', {
    goal: 'pt-2 companion 14s control',
  });
  assertSealedUnderSyncBoundary(control, 'pm-control');
});

test('pt-2 companion: missing product-tester scope fails fast', async () => {
  const missing = await timedRun('product-tester', {});
  assert.equal(missing.timedOut, false);
  assert.equal(missing.status, 400);
  assert.match(missing.json.error, /Missing required input: scope/i);
  assert.ok(missing.elapsed < CLIENT_SYNC_BOUNDARY_MS);
  assert.ok(missing.elapsed < 1_000, `missing-scope took ${missing.elapsed}ms`);
});

test('pt-2 companion: 15s client-abort window still receives sealed pt-2 response', async () => {
  // Live pt-2 aborted at ~15002ms. Lab must seal before that AbortSignal fires.
  const sample = await timedRun(
    'product-tester',
    {
      scope: 'run-3917233a pt-2 companion 15s client-abort window',
      build_ref: 'run-692239ce',
    },
    CLIENT_TIMEOUT_MS,
  );
  assert.equal(sample.timedOut, false, `15s abort fired after ${sample.elapsed}ms`);
  assert.equal(sample.status, 200);
  assert.equal(sample.json.status, 'sealed');
  assert.ok(sample.elapsed < CLIENT_TIMEOUT_MS);
  assert.ok(sample.elapsed < GATEWAY_UPSTREAM_MS);
});
