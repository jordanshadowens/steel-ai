/**
 * run-6cac3972-code-01 — all seven staging-local agent workflows.
 *
 * Confirms every cursor agent role seals as status=sealed with
 * execution=staging-local (no hub wait), and fails fast when required
 * inputs are missing — aligned with apps/staging-open-runtime/README.md.
 */

import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import {
  AGENT_RUN_BUDGET_MS,
  CLIENT_SYNC_BOUNDARY_MS,
} from './agentRunExecution.mjs';
import {
  AGENT_WORKFLOW_DEFINITIONS,
  PUBLISHED_AGENT_WORKFLOW_IDS,
} from './agentWorkflows.mjs';
import { createOpenRuntimeServer, resetOpenRuntimeState } from './server.mjs';

/** Required sample inputs for each published agent workflow. */
const SEAL_INPUTS = {
  'project-manager': { goal: 'Coordinate staging walkthrough agents' },
  'coding-agent': { task: 'Integrate remaining agent workflow into staging' },
  'frontend-agent': { task: 'Keep landing AccountGate messaging accurate' },
  'marketing-agent': { brief: 'Position prove-runs for operators' },
  'infra-agent': { task: 'Confirm staging open-runtime path without login' },
  'product-tester': { scope: 'Launch surfaces under login-off' },
  evaluator: { prUrl: 'https://github.com/jordanshadowens/steel-ai/pull/30' },
};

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

async function postRun(workflowId, inputs) {
  const started = Date.now();
  const response = await fetch(baseUrl + '/api/runs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ workflow_id: workflowId, inputs }),
  });
  return {
    status: response.status,
    json: await response.json(),
    elapsed: Date.now() - started,
  };
}

test('publishes exactly the seven cursor agent workflow ids', () => {
  assert.deepEqual([...PUBLISHED_AGENT_WORKFLOW_IDS].sort(), [
    'coding-agent',
    'evaluator',
    'frontend-agent',
    'infra-agent',
    'marketing-agent',
    'product-tester',
    'project-manager',
  ]);
  assert.equal(AGENT_WORKFLOW_DEFINITIONS.length, 7);
  for (const definition of AGENT_WORKFLOW_DEFINITIONS) {
    assert.equal(definition.execution, 'staging-local');
    assert.match(String(definition.description), /Does not dispatch to Cloud Run/i);
  }
});

test('all seven agent workflows seal locally without hub dispatch', async () => {
  for (const workflowId of PUBLISHED_AGENT_WORKFLOW_IDS) {
    const inputs = SEAL_INPUTS[workflowId];
    assert.ok(inputs, `missing seal fixture for ${workflowId}`);
    const created = await postRun(workflowId, inputs);
    assert.equal(created.status, 200, `${workflowId} status=${created.status}`);
    assert.ok(
      created.elapsed < CLIENT_SYNC_BOUNDARY_MS,
      `${workflowId} took ${created.elapsed}ms (>14s)`,
    );
    assert.ok(
      created.elapsed < AGENT_RUN_BUDGET_MS,
      `${workflowId} took ${created.elapsed}ms (>seal budget)`,
    );
    assert.equal(created.json.status, 'sealed', workflowId);
    assert.equal(created.json.error, null, workflowId);
    assert.equal(created.json.outputs.execution, 'staging-local', workflowId);
    assert.match(created.json.outputs.summary, /Hub .* was not called/i);
    assert.equal(created.json.run.status, 'sealed', workflowId);
    assert.equal(created.json.run.current_step, 'finish', workflowId);
    assert.notEqual(created.json.run.current_step, 'hub', workflowId);
    assert.notEqual(created.json.run.status, 'local_running', workflowId);
    assert.match(created.json.run_id, /^stg-run-/);
  }
});

test('all seven agent workflows fail fast on missing required inputs', async () => {
  for (const definition of AGENT_WORKFLOW_DEFINITIONS) {
    const required = (definition.inputs || [])
      .filter((field) => field.required)
      .map((field) => field.name);
    assert.ok(required.length >= 1, definition.workflow_id);
    const started = Date.now();
    const created = await postRun(definition.workflow_id, {});
    assert.ok(Date.now() - started < 1_000, definition.workflow_id);
    assert.equal(created.status, 400, definition.workflow_id);
    assert.match(
      created.json.error,
      new RegExp(`Missing required input: ${required[0]}`, 'i'),
      definition.workflow_id,
    );
  }
});

test('login-off launch surfaces stay usable without auth', async () => {
  const connections = await fetch(baseUrl + '/api/connections');
  assert.equal(connections.status, 200);

  const keys = await fetch(baseUrl + '/api/account/keys');
  assert.equal(keys.status, 200);

  const checkout = await fetch(baseUrl + '/api/billing/checkout', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(checkout.status, 200);
  const checkoutJson = await checkout.json();
  assert.match(checkoutJson.notice, /no Stripe charge/i);

  const traffic = await fetch(baseUrl + '/api/observability/traffic');
  assert.equal(traffic.status, 200);

  const evalTx = await fetch(baseUrl + '/api/agent/v1/transactions');
  assert.equal(evalTx.status, 200);
  const evalJson = await evalTx.json();
  assert.ok(Array.isArray(evalJson.transactions));
  assert.ok(evalJson.transactions.length > 0);

  const runtime = await fetch(baseUrl + '/api/runtime-config');
  assert.equal(runtime.status, 200);
  assert.equal((await runtime.json()).mode, 'local');
});
