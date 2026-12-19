/**
 * QA 16s long-sync boundary spot-check (run-5facbb46 / run-5d873dca / DEF-QA-16S-01).
 *
 * Infra follow-up: run-b9d94bdb / run-fd6cbfb1 — also seal infra-agent under the
 * same long-sync gate and keep post-deploy smoke docs in
 * docs/staging-qa16s-boundary-deploy.md + scripts/staging-qa16s-boundary-smoke.mjs.
 *
 * Mirrors portal TC-16S-BOUNDARY-REPRO1 against local open-runtime:
 * product-tester samples, infra-agent, project-manager control, and missing-scope
 * fail-fast must complete under CLIENT_LONG_SYNC_BOUNDARY_MS (16s) — and under the
 * tighter seal budget so 15s TimeoutError / 30s upstream 504 cannot recur.
 */

import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import {
  AGENT_RUN_BUDGET_MS,
  CLIENT_LONG_SYNC_BOUNDARY_MS,
  CLIENT_SYNC_BOUNDARY_MS,
  CLIENT_TIMEOUT_MS,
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
async function timedRun(workflowId, inputs, timeoutMs = CLIENT_LONG_SYNC_BOUNDARY_MS) {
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

test('QA 16s boundary constants nest 14s < 15s < 16s above seal budget', () => {
  assert.ok(AGENT_RUN_BUDGET_MS < CLIENT_SYNC_BOUNDARY_MS);
  assert.ok(CLIENT_SYNC_BOUNDARY_MS < CLIENT_TIMEOUT_MS);
  assert.ok(CLIENT_TIMEOUT_MS < CLIENT_LONG_SYNC_BOUNDARY_MS);
  assert.equal(CLIENT_LONG_SYNC_BOUNDARY_MS, 16_000);
});

test('QA 16s boundary: product-tester samples seal under long-sync gate', async () => {
  const samples = [];
  for (let index = 0; index < 3; index += 1) {
    const sample = await timedRun('product-tester', {
      scope: `run-5facbb46 long sync 16s boundary lab sample ${index + 1}`,
      build_ref: 'run-5d873dca',
    });
    samples.push(sample);
    assert.equal(sample.timedOut, false, `sample ${index + 1} timed out after ${sample.elapsed}ms`);
    assert.equal(sample.status, 200, `sample ${index + 1} status=${sample.status} error=${sample.error}`);
    assert.equal(sample.json.status, 'sealed');
    assert.equal(sample.json.run.status, 'sealed');
    assert.equal(sample.json.run.current_step, 'finish');
    assert.notEqual(sample.json.run.current_step, 'hub');
    assert.notEqual(sample.json.run.status, 'local_running');
    assert.equal(sample.json.outputs.execution, 'staging-local');
    assert.ok(
      sample.elapsed < CLIENT_LONG_SYNC_BOUNDARY_MS,
      `sample ${index + 1} took ${sample.elapsed}ms; expected <16s`,
    );
    assert.ok(
      sample.elapsed < CLIENT_SYNC_BOUNDARY_MS,
      `sample ${index + 1} took ${sample.elapsed}ms; expected <14s sync ceiling`,
    );
    assert.ok(
      sample.elapsed < AGENT_RUN_BUDGET_MS,
      `sample ${index + 1} took ${sample.elapsed}ms; expected <seal budget`,
    );
  }
  const maxElapsed = Math.max(...samples.map((sample) => sample.elapsed));
  assert.ok(maxElapsed < CLIENT_LONG_SYNC_BOUNDARY_MS, `maxElapsed ${maxElapsed}ms exceeded 16s`);
});

test('QA 16s boundary: project-manager control seals under budget', async () => {
  const control = await timedRun('project-manager', {
    goal: 'run-5facbb46 16s boundary control',
  });
  assert.equal(control.timedOut, false);
  assert.equal(control.status, 200);
  assert.equal(control.json.status, 'sealed');
  assert.ok(control.elapsed < CLIENT_LONG_SYNC_BOUNDARY_MS);
  assert.ok(control.elapsed < AGENT_RUN_BUDGET_MS);
});

test('QA 16s boundary: infra-agent seals under long-sync gate', async () => {
  // Infra smoke path (run-fd6cbfb1): same 16s gate as product-tester; must never hub-wait.
  const sample = await timedRun('infra-agent', {
    task: 'Confirm staging open-runtime 16s seal path without login',
    environment: 'staging',
  });
  assert.equal(sample.timedOut, false, `infra-agent timed out after ${sample.elapsed}ms`);
  assert.equal(sample.status, 200);
  assert.equal(sample.json.status, 'sealed');
  assert.equal(sample.json.run.status, 'sealed');
  assert.notEqual(sample.json.run.current_step, 'hub');
  assert.notEqual(sample.json.run.status, 'local_running');
  assert.equal(sample.json.outputs.execution, 'staging-local');
  assert.ok(sample.elapsed < CLIENT_LONG_SYNC_BOUNDARY_MS);
  assert.ok(sample.elapsed < CLIENT_SYNC_BOUNDARY_MS);
  assert.ok(sample.elapsed < AGENT_RUN_BUDGET_MS);
});

test('QA 16s boundary: missing infra-agent task fails fast', async () => {
  const missing = await timedRun('infra-agent', {});
  assert.equal(missing.timedOut, false);
  assert.equal(missing.status, 400);
  assert.match(missing.json.error, /Missing required input: task/i);
  assert.ok(missing.elapsed < CLIENT_LONG_SYNC_BOUNDARY_MS);
  assert.ok(missing.elapsed < 1_000, `missing-task took ${missing.elapsed}ms`);
});

test('QA 16s boundary: missing product-tester scope fails fast', async () => {
  const missing = await timedRun('product-tester', {});
  assert.equal(missing.timedOut, false);
  assert.equal(missing.status, 400);
  assert.match(missing.json.error, /Missing required input: scope/i);
  assert.ok(missing.elapsed < CLIENT_LONG_SYNC_BOUNDARY_MS);
  assert.ok(missing.elapsed < 1_000, `missing-scope took ${missing.elapsed}ms`);
});

test('QA 16s boundary: 15s client-abort window still receives a sealed response', async () => {
  // Portal TC-15S-PT aborted at ~15s while the hang was active. Lab must seal
  // fast enough that a 15s AbortSignal never fires.
  const sample = await timedRun(
    'product-tester',
    { scope: 'run-5facbb46 15s client-abort window', build_ref: 'run-5d873dca' },
    CLIENT_TIMEOUT_MS,
  );
  assert.equal(sample.timedOut, false, `15s abort fired after ${sample.elapsed}ms`);
  assert.equal(sample.status, 200);
  assert.equal(sample.json.status, 'sealed');
  assert.ok(sample.elapsed < CLIENT_TIMEOUT_MS);
});
