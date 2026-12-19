/**
 * Seal timing spot-check (run-803b8c62 / coding task run-2caf50de).
 *
 * Mirrors QA seal-timing matrix against local open-runtime:
 * - 5× product-tester seals under CLIENT_SYNC_BOUNDARY_MS (14s)
 * - project-manager control seals under budget
 * - control-vs-peer parity (DEF-0646-01): PM and PT both seal under boundary
 * - marketing-agent seals under boundary (GTM gate)
 * - missing-scope fail-fast
 * - health advertises seal_policy / 14s markers
 */

import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import {
  AGENT_RUN_BUDGET_MS,
  CLIENT_SYNC_BOUNDARY_MS,
  CLIENT_TIMEOUT_MS,
  SEAL_POLICY,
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
      ok: true,
      status: response.status,
      elapsed: Date.now() - started,
      json,
      timedOut: false,
      error: null,
    };
  } catch (cause) {
    return {
      ok: false,
      status: null,
      elapsed: Date.now() - started,
      json: null,
      timedOut: cause instanceof Error && /aborted|timeout/i.test(cause.name + cause.message),
      error: cause instanceof Error ? cause.message : String(cause),
    };
  }
}

function assertSealedUnderBoundary(sample, label) {
  assert.equal(sample.timedOut, false, `${label} timed out after ${sample.elapsed}ms`);
  assert.equal(sample.status, 200, `${label} status=${sample.status} error=${sample.error}`);
  assert.equal(sample.json.status, 'sealed', `${label} status=${sample.json.status}`);
  assert.equal(sample.json.seal_policy, SEAL_POLICY);
  assert.equal(sample.json.execution, 'staging-local');
  assert.equal(sample.json.run.status, 'sealed');
  assert.equal(sample.json.run.current_step, 'finish');
  assert.notEqual(sample.json.run.current_step, 'hub');
  assert.notEqual(sample.json.run.status, 'local_running');
  assert.ok(
    sample.elapsed < CLIENT_SYNC_BOUNDARY_MS,
    `${label} took ${sample.elapsed}ms; expected <${CLIENT_SYNC_BOUNDARY_MS}ms`,
  );
  assert.ok(
    sample.elapsed < AGENT_RUN_BUDGET_MS,
    `${label} took ${sample.elapsed}ms; expected <${AGENT_RUN_BUDGET_MS}ms seal budget`,
  );
}

test('seal spot budgets sit under TimeoutError window', () => {
  assert.ok(AGENT_RUN_BUDGET_MS < CLIENT_SYNC_BOUNDARY_MS);
  assert.ok(CLIENT_SYNC_BOUNDARY_MS < CLIENT_TIMEOUT_MS);
  assert.equal(CLIENT_SYNC_BOUNDARY_MS, 14_000);
  assert.equal(SEAL_POLICY, 'sync-staging-local');
});

test('seal spot (run-803b8c62): product-tester samples seal under 14s', async () => {
  const samples = [];
  for (let index = 0; index < 5; index += 1) {
    const sample = await timedRun('product-tester', {
      scope: `run-803b8c62 seal spot sample ${index + 1}`,
    });
    samples.push(sample);
    assertSealedUnderBoundary(sample, `sample ${index + 1}`);
  }
  const maxElapsed = Math.max(...samples.map((sample) => sample.elapsed));
  assert.ok(maxElapsed < CLIENT_SYNC_BOUNDARY_MS, `maxElapsed ${maxElapsed}ms exceeded 14s boundary`);
});

test('seal spot: project-manager control seals under budget', async () => {
  const control = await timedRun('project-manager', {
    goal: 'run-803b8c62 14s boundary control',
  });
  assertSealedUnderBoundary(control, 'project-manager control');
});

test('seal spot: control-vs-peer parity under 14s (DEF-0646-01)', async () => {
  const control = await timedRun('project-manager', {
    goal: 'run-803b8c62 control-vs-peer',
  });
  const peer = await timedRun('product-tester', {
    scope: 'run-803b8c62 control-vs-peer peer',
  });
  assertSealedUnderBoundary(control, 'control');
  assertSealedUnderBoundary(peer, 'peer');
  assert.ok(
    Math.max(control.elapsed, peer.elapsed) < CLIENT_SYNC_BOUNDARY_MS,
    `parity max ${Math.max(control.elapsed, peer.elapsed)}ms`,
  );
});

test('seal spot: marketing-agent seals under 14s (GTM gate)', async () => {
  const sample = await timedRun('marketing-agent', {
    brief: 'run-803b8c62 seal spot',
  });
  assertSealedUnderBoundary(sample, 'marketing-agent');
});

test('seal spot: missing product-tester scope fails fast', async () => {
  const missing = await timedRun('product-tester', {});
  assert.equal(missing.timedOut, false);
  assert.equal(missing.status, 400);
  assert.match(missing.json.error, /Missing required input: scope/i);
  assert.ok(missing.elapsed < CLIENT_SYNC_BOUNDARY_MS);
  assert.ok(missing.elapsed < 1_000, `missing-scope took ${missing.elapsed}ms`);
});

test('seal spot: health advertises sync boundary markers', async () => {
  const response = await fetch(baseUrl + '/api/health');
  const json = await response.json();
  assert.equal(response.status, 200);
  assert.equal(json.seal_policy, SEAL_POLICY);
  assert.equal(json.client_sync_boundary_ms, CLIENT_SYNC_BOUNDARY_MS);
  assert.equal(json.client_seal_boundary_ms, CLIENT_SYNC_BOUNDARY_MS);
  assert.ok(json.agent_run_budget_ms < CLIENT_SYNC_BOUNDARY_MS);
});
