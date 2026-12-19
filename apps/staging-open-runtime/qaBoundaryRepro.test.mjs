/**
 * QA boundary repro #2 (run-bd9a3d26 / DEF-QA-BD9A-01 / coding task run-08c30f36).
 *
 * Live staging evidence (stg-14s-boundary.json) timed out coding-agent,
 * frontend-agent, and infra-agent at 14s with valid inputs, and the final
 * matrix failed PT-14s-boundary for product-tester. This spot-check asserts
 * the local open-runtime seals those workflows under CLIENT_SYNC_BOUNDARY_MS.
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
 * @param {string} method
 * @param {string} path
 * @param {unknown} [body]
 * @param {number} [timeoutMs]
 */
async function hit(method, path, body, timeoutMs = CLIENT_TIMEOUT_MS) {
  const started = Date.now();
  try {
    const response = await fetch(baseUrl + path, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = await response.json();
    return {
      timedOut: false,
      status: response.status,
      elapsed: Date.now() - started,
      json,
      error: null,
    };
  } catch (cause) {
    return {
      timedOut: cause instanceof Error && /aborted|timeout/i.test(cause.name + cause.message),
      status: null,
      elapsed: Date.now() - started,
      json: null,
      error: cause instanceof Error ? cause.message : String(cause),
    };
  }
}

test('health exposes sync seal policy for deploy verification (DEF-QA-BD9A-01)', async () => {
  const health = await hit('GET', '/api/health');
  assert.equal(health.timedOut, false);
  assert.equal(health.status, 200);
  assert.equal(health.json.seal_policy, SEAL_POLICY);
  assert.equal(health.json.client_sync_boundary_ms, CLIENT_SYNC_BOUNDARY_MS);
  assert.ok(health.json.agent_run_budget_ms < CLIENT_SYNC_BOUNDARY_MS);
  assert.ok(AGENT_RUN_BUDGET_MS < CLIENT_SYNC_BOUNDARY_MS);
  assert.ok(CLIENT_SYNC_BOUNDARY_MS < CLIENT_TIMEOUT_MS);
});

test('QA boundary: product-tester seals under 14s (PT-14s-boundary)', async () => {
  const samples = [];
  for (let index = 0; index < 5; index += 1) {
    const sample = await hit('POST', '/api/runs', {
      workflow_id: 'product-tester',
      inputs: { scope: `run-bd9a3d26 PT-14s-boundary sample ${index + 1}` },
    });
    samples.push(sample);
    assert.equal(sample.timedOut, false, `sample ${index + 1} timed out after ${sample.elapsed}ms`);
    assert.equal(sample.status, 200);
    assert.equal(sample.json.status, 'sealed');
    assert.equal(sample.json.execution, 'staging-local');
    assert.equal(sample.json.seal_policy, SEAL_POLICY);
    assert.ok(typeof sample.json.seal_elapsed_ms === 'number');
    assert.ok(sample.json.seal_elapsed_ms < CLIENT_SYNC_BOUNDARY_MS);
    assert.equal(sample.json.run.status, 'sealed');
    assert.equal(sample.json.run.current_step, 'finish');
    assert.notEqual(sample.json.run.current_step, 'hub');
    assert.notEqual(sample.json.run.status, 'local_running');
    assert.ok(
      sample.elapsed < CLIENT_SYNC_BOUNDARY_MS,
      `sample ${index + 1} took ${sample.elapsed}ms; expected <${CLIENT_SYNC_BOUNDARY_MS}ms`,
    );
    assert.ok(sample.elapsed < AGENT_RUN_BUDGET_MS);
  }
  const maxElapsed = Math.max(...samples.map((sample) => sample.elapsed));
  assert.ok(maxElapsed < CLIENT_SYNC_BOUNDARY_MS);
});

test('QA boundary: agents that timed out live now seal under 14s', async () => {
  // From stg-14s-boundary.json: coding-agent, frontend-agent, infra-agent TIMEOUT_AT_14S.
  const cases = [
    { workflow_id: 'coding-agent', inputs: { task: 'run-bd9a3d26 coding seal under 14s' } },
    { workflow_id: 'frontend-agent', inputs: { task: 'run-bd9a3d26 frontend seal under 14s' } },
    { workflow_id: 'infra-agent', inputs: { task: 'run-bd9a3d26 infra seal under 14s' } },
    { workflow_id: 'product-tester', inputs: { scope: 'run-bd9a3d26 product-tester seal under 14s' } },
  ];

  for (const row of cases) {
    const created = await hit('POST', '/api/runs', row);
    assert.equal(created.timedOut, false, `${row.workflow_id} timed out after ${created.elapsed}ms`);
    assert.equal(created.status, 200, `${row.workflow_id} HTTP ${created.status}`);
    assert.equal(created.json.status, 'sealed', `${row.workflow_id} status=${created.json.status}`);
    assert.equal(created.json.execution, 'staging-local');
    assert.notEqual(created.json.run.current_step, 'hub');
    assert.notEqual(created.json.run.status, 'local_running');
    assert.ok(
      created.elapsed < CLIENT_SYNC_BOUNDARY_MS,
      `${row.workflow_id} took ${created.elapsed}ms; expected <${CLIENT_SYNC_BOUNDARY_MS}ms`,
    );
  }
});

test('QA boundary: project-manager control and missing-scope fail-fast', async () => {
  const control = await hit('POST', '/api/runs', {
    workflow_id: 'project-manager',
    inputs: { goal: 'run-bd9a3d26 control seal' },
  });
  assert.equal(control.timedOut, false);
  assert.equal(control.status, 200);
  assert.equal(control.json.status, 'sealed');
  assert.ok(control.elapsed < CLIENT_SYNC_BOUNDARY_MS);

  const missing = await hit('POST', '/api/runs', {
    workflow_id: 'product-tester',
    inputs: {},
  });
  assert.equal(missing.timedOut, false);
  assert.equal(missing.status, 400);
  assert.match(missing.json.error, /Missing required input: scope/i);
  assert.ok(missing.elapsed < 1_000);
});

test('QA boundary: all seven published agent workflows seal under 14s', async () => {
  const listed = await hit('GET', '/api/workflows?status=published');
  assert.equal(listed.status, 200);
  assert.equal(listed.json.workflows.length, 7);

  const sampleInputs = {
    'project-manager': { goal: 'Coordinate run-bd9a3d26 seal timing' },
    'coding-agent': { task: 'Document run-bd9a3d26 seal timing' },
    'frontend-agent': { task: 'Document run-bd9a3d26 UI note' },
    'marketing-agent': { brief: 'run-bd9a3d26 seal timing messaging' },
    'infra-agent': { task: 'Redeploy open-runtime after run-bd9a3d26' },
    'product-tester': { scope: 'run-bd9a3d26 all-workflows seal under 14s' },
    'evaluator': { prUrl: 'https://example.com/pr/bd9a' },
  };

  for (const row of listed.json.workflows) {
    const created = await hit('POST', '/api/runs', {
      workflow_id: row.workflow_id,
      inputs: sampleInputs[row.workflow_id] || {},
    });
    assert.equal(created.timedOut, false, `${row.workflow_id} timed out`);
    assert.equal(created.status, 200, `${row.workflow_id} HTTP ${created.status}`);
    assert.equal(created.json.status, 'sealed');
    assert.ok(created.elapsed < CLIENT_SYNC_BOUNDARY_MS, `${row.workflow_id} ${created.elapsed}ms`);
    assert.notEqual(created.json.run?.current_step, 'hub');
    assert.notEqual(created.json.run?.status, 'local_running');
  }
});
