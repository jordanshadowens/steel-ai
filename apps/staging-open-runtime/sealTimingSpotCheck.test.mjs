/**
 * Seal timing spot-check (run-0aaf2b34 / run-3357560a).
 *
 * Mirrors QA TC-14S-BOUNDARY-REPRO2 against the local open-runtime:
 * repeated product-tester seals, project-manager control, and missing-scope
 * fail-fast must all complete under CLIENT_SYNC_BOUNDARY_MS (14s).
 */

import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import {
  AGENT_RUN_BUDGET_MS,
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

test('seal timing spot-check: product-tester samples seal under 14s boundary', async () => {
  assert.ok(AGENT_RUN_BUDGET_MS < CLIENT_SYNC_BOUNDARY_MS);
  assert.ok(CLIENT_SYNC_BOUNDARY_MS < CLIENT_TIMEOUT_MS);

  const samples = [];
  for (let index = 0; index < 5; index += 1) {
    const sample = await timedRun('product-tester', {
      scope: `Seal timing spot-check sample ${index + 1}`,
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
      sample.elapsed < CLIENT_SYNC_BOUNDARY_MS,
      `sample ${index + 1} took ${sample.elapsed}ms; expected <${CLIENT_SYNC_BOUNDARY_MS}ms`,
    );
    assert.ok(
      sample.elapsed < AGENT_RUN_BUDGET_MS,
      `sample ${index + 1} took ${sample.elapsed}ms; expected <${AGENT_RUN_BUDGET_MS}ms seal budget`,
    );
  }

  const maxElapsed = Math.max(...samples.map((sample) => sample.elapsed));
  assert.ok(maxElapsed < CLIENT_SYNC_BOUNDARY_MS, `maxElapsed ${maxElapsed}ms exceeded 14s boundary`);
});

test('seal timing spot-check: project-manager control seals under budget', async () => {
  const control = await timedRun('project-manager', { goal: '14s boundary control' });
  assert.equal(control.timedOut, false);
  assert.equal(control.status, 200);
  assert.equal(control.json.status, 'sealed');
  assert.ok(control.elapsed < CLIENT_SYNC_BOUNDARY_MS);
  assert.ok(control.elapsed < AGENT_RUN_BUDGET_MS);
});

test('seal timing spot-check: missing product-tester scope fails fast', async () => {
  const missing = await timedRun('product-tester', {});
  assert.equal(missing.timedOut, false);
  assert.equal(missing.status, 400);
  assert.match(missing.json.error, /Missing required input: scope/i);
  assert.ok(missing.elapsed < CLIENT_SYNC_BOUNDARY_MS);
  assert.ok(missing.elapsed < 1_000, `missing-scope took ${missing.elapsed}ms`);
});
