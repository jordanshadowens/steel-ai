import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import {
  CLIENT_SEAL_BOUNDARY_MS,
  SEAL_POLICY,
} from './agentRunExecution.mjs';
import {
  QA_BOUNDARY_AGENT_INPUTS,
  evaluateHealthSealMarkers,
  evaluateQaBoundarySealMatrix,
  evaluateRunSealBoundary,
  evaluateWorkflowDefinition,
  summarizeQaBoundaryResults,
} from './qaBoundarySealCheck.mjs';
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

async function hit(method, path, body) {
  const response = await fetch(baseUrl + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return {
    status: response.status,
    json: await response.json(),
  };
}

test('lists empty designer types for staging walkthrough', async () => {
  const result = await hit('GET', '/api/designer/types');
  assert.equal(result.status, 200);
  assert.deepEqual(result.json.types, []);
});

test('creates and fetches a designer type in memory', async () => {
  const created = await hit('POST', '/api/designer/types', { name: 'Orders' });
  assert.equal(created.status, 200);
  assert.equal(created.json.ok, true);
  assert.equal(created.json.type.name, 'Orders');

  const listed = await hit('GET', '/api/designer/types');
  assert.equal(listed.json.types.length, 1);
  assert.equal(listed.json.types[0].type_id, created.json.type.type_id);

  const detail = await hit('GET', `/api/designer/types/${created.json.type.type_id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.json.type.name, 'Orders');
  assert.deepEqual(detail.json.type.fields, []);
});

test('returns an empty approvals inbox', async () => {
  const result = await hit('GET', '/api/approvals?pending=1');
  assert.equal(result.status, 200);
  assert.deepEqual(result.json, { approvals: [] });
});

test('keeps local runtime-config for login-off staging', async () => {
  const result = await hit('GET', '/api/runtime-config');
  assert.equal(result.status, 200);
  assert.equal(result.json.mode, 'local');
});

test('seeds seven published staging-local agent workflows', async () => {
  const listed = await hit('GET', '/api/workflows?status=published');
  assert.equal(listed.status, 200);
  const ids = listed.json.workflows.map((row) => row.workflow_id).sort();
  assert.deepEqual(ids, [
    'coding-agent',
    'evaluator',
    'frontend-agent',
    'infra-agent',
    'marketing-agent',
    'product-tester',
    'project-manager',
  ]);
  const detail = await hit('GET', '/api/workflows/evaluator');
  assert.equal(detail.status, 200);
  assert.equal(detail.json.versions[0].status, 'published');
  assert.equal(detail.json.versions[0].definition.execution, 'staging-local');
  assert.match(detail.json.versions[0].definition.description, /Does not dispatch to Cloud Run/i);
  assert.doesNotMatch(
    detail.json.versions[0].definition.description,
    /Routes through Cloud Run agent hub/i,
  );
  assert.ok(
    detail.json.versions[0].definition.inputs.some((input) => input.name === 'prUrl' && input.required),
  );
  assert.match(detail.json.versions[0].definition.agent_hub_url, /steel-cursor-agents/);
});

test('starts a staging-local agent workflow run without calling the Cloud Run hub', async () => {
  const created = await hit('POST', '/api/runs', {
    workflow_id: 'coding-agent',
    inputs: { task: 'Document staging-local execution' },
  });
  assert.equal(created.status, 200);
  assert.match(created.json.run_id, /^stg-run-/);
  assert.equal(created.json.status, 'sealed');
  assert.equal(created.json.error, null);
  assert.equal(created.json.outputs.execution, 'staging-local');
  assert.match(created.json.outputs.summary, /Hub .* was not called/i);
  assert.deepEqual(created.json.visited, ['collect', 'plan', 'finish']);

  const listed = await hit('GET', '/api/runs');
  assert.equal(listed.status, 200);
  assert.equal(listed.json.runs.length, 1);
  assert.equal(listed.json.runs[0].run_id, created.json.run_id);
  assert.equal(listed.json.runs[0].status, 'sealed');

  const detail = await hit('GET', `/api/runs/${created.json.run_id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.json.run.outputs.hub_agent, 'coding');
  assert.equal(detail.json.run.outputs.execution, 'staging-local');
  assert.notEqual(detail.json.run.current_step, 'hub');
  assert.notEqual(detail.json.run.status, 'local_running');
});

test('product-tester seals quickly without local_running/hub hang (DEF-STG-01)', async () => {
  const started = Date.now();
  const created = await hit('POST', '/api/runs', {
    workflow_id: 'product-tester',
    inputs: { scope: 'Validate hang fix for product-tester' },
  });
  const elapsed = Date.now() - started;
  assert.equal(created.status, 200);
  assert.ok(elapsed < CLIENT_SEAL_BOUNDARY_MS, `product-tester took ${elapsed}ms; expected <${CLIENT_SEAL_BOUNDARY_MS}ms`);
  assert.ok(elapsed < 2_000, `product-tester took ${elapsed}ms; expected <2000ms seal`);
  assert.equal(created.json.status, 'sealed');
  assert.equal(created.json.error, null);
  assert.equal(created.json.outputs.execution, 'staging-local');
  assert.equal(created.json.outputs.hub_agent, 'tester');
  assert.match(created.json.outputs.summary, /Hub .* was not called/i);
  assert.equal(created.json.run.status, 'sealed');
  assert.equal(created.json.run.current_step, 'finish');
  assert.notEqual(created.json.run.current_step, 'hub');

  const controlStarted = Date.now();
  const control = await hit('POST', '/api/runs', {
    workflow_id: 'project-manager',
    inputs: { goal: 'Control seal timing' },
  });
  const controlElapsed = Date.now() - controlStarted;
  assert.equal(control.status, 200);
  assert.equal(control.json.status, 'sealed');
  assert.ok(controlElapsed < 2_000, `project-manager took ${controlElapsed}ms`);
});

test('rejects missing required product-tester scope without hanging', async () => {
  const started = Date.now();
  const created = await hit('POST', '/api/runs', {
    workflow_id: 'product-tester',
    inputs: {},
  });
  assert.ok(Date.now() - started < 1_000);
  assert.equal(created.status, 400);
  assert.match(created.json.error, /Missing required input: scope/i);
});

test('serves connections, keys, billing, observability, and eval without auth', async () => {
  const connections = await hit('GET', '/api/connections');
  assert.equal(connections.status, 200);
  assert.equal(connections.json.ai, null);

  await hit('PUT', '/api/connections/ai', {
    baseUrl: 'https://provider.example/v1',
    model: 'gpt-test',
    apiKey: 'sk-test',
  });
  const saved = await hit('GET', '/api/connections');
  assert.equal(saved.json.ai.model, 'gpt-test');

  const keys = await hit('GET', '/api/account/keys');
  assert.equal(keys.status, 200);
  assert.deepEqual(keys.json.keys, []);

  const created = await hit('POST', '/api/account/keys', { name: 'Walkthrough', expiresInDays: 7 });
  assert.equal(created.status, 200);
  assert.match(created.json.key, /^steel_stg_/);

  const checkout = await hit('POST', '/api/billing/checkout', {});
  assert.equal(checkout.status, 200);
  assert.match(checkout.json.notice, /no Stripe charge/i);

  const traffic = await hit('GET', '/api/observability/traffic');
  assert.equal(traffic.status, 200);
  assert.deepEqual(traffic.json.exchanges, []);

  const agents = await hit('GET', '/api/observability/agent-runs');
  assert.equal(agents.status, 200);
  assert.deepEqual(agents.json.agents, []);

  const evalTx = await hit('GET', '/api/agent/v1/transactions');
  assert.equal(evalTx.status, 200);
  assert.ok(Array.isArray(evalTx.json.transactions));
  assert.ok(evalTx.json.transactions.length > 0);
});

test('health exposes sync seal policy for deploy spot-checks', async () => {
  const result = await hit('GET', '/api/health');
  assert.equal(result.status, 200);
  assert.equal(result.json.ok, true);
  assert.equal(result.json.service, 'steel-staging-open-runtime');
  assert.equal(result.json.seal_policy, SEAL_POLICY);
  assert.equal(result.json.client_seal_boundary_ms, CLIENT_SEAL_BOUNDARY_MS);
  assert.equal(result.json.client_sync_boundary_ms, CLIENT_SEAL_BOUNDARY_MS);
  assert.ok(result.json.agent_run_budget_ms < CLIENT_SEAL_BOUNDARY_MS);
});

test('spot-check: product-tester seals under 14s boundary (run-4308d972)', async () => {
  const started = Date.now();
  const created = await hit('POST', '/api/runs', {
    workflow_id: 'product-tester',
    inputs: { scope: 'run-4308d972 spot-check seal timing' },
  });
  const elapsed = Date.now() - started;
  assert.equal(created.status, 200);
  assert.equal(created.json.status, 'sealed');
  assert.equal(created.json.execution, 'staging-local');
  assert.equal(created.json.seal_policy, SEAL_POLICY);
  assert.ok(
    typeof created.json.seal_elapsed_ms === 'number',
    'seal_elapsed_ms missing from response',
  );
  assert.ok(
    created.json.seal_elapsed_ms < CLIENT_SEAL_BOUNDARY_MS,
    `seal_elapsed_ms=${created.json.seal_elapsed_ms} exceeded ${CLIENT_SEAL_BOUNDARY_MS}ms`,
  );
  assert.ok(
    elapsed < CLIENT_SEAL_BOUNDARY_MS,
    `product-tester HTTP took ${elapsed}ms; acceptance is sealed under ${CLIENT_SEAL_BOUNDARY_MS}ms`,
  );
  assert.ok(elapsed < 2_000, `product-tester took ${elapsed}ms; expected <2000ms local seal`);
  assert.notEqual(created.json.run.status, 'local_running');
  assert.notEqual(created.json.run.current_step, 'hub');
});

test('spot-check: all published agent workflows seal under 14s', async () => {
  const listed = await hit('GET', '/api/workflows?status=published');
  const workflows = listed.json.workflows;
  assert.equal(workflows.length, 7);

  const sampleInputs = {
    'project-manager': { goal: 'Coordinate seal timing spot-check' },
    'coding-agent': { task: 'Document seal timing spot-check' },
    'frontend-agent': { task: 'Document seal timing UI note' },
    'marketing-agent': { brief: 'Seal timing messaging' },
    'infra-agent': { task: 'Redeploy open-runtime after seal spot-check' },
    'product-tester': { scope: 'run-4308d972 all-workflows seal under 14s' },
    'evaluator': { prUrl: 'https://example.com/pr/4308' },
  };

  for (const row of workflows) {
    const started = Date.now();
    const created = await hit('POST', '/api/runs', {
      workflow_id: row.workflow_id,
      inputs: sampleInputs[row.workflow_id] || {},
    });
    const elapsed = Date.now() - started;
    assert.equal(created.status, 200, `${row.workflow_id} HTTP ${created.status}`);
    assert.equal(created.json.status, 'sealed', `${row.workflow_id} status=${created.json.status}`);
    assert.ok(
      elapsed < CLIENT_SEAL_BOUNDARY_MS,
      `${row.workflow_id} took ${elapsed}ms; expected <${CLIENT_SEAL_BOUNDARY_MS}ms`,
    );
    assert.notEqual(created.json.run?.current_step, 'hub');
    assert.notEqual(created.json.run?.status, 'local_running');
  }
});

test('QA boundary seal check: health, defs, and product-tester (run-fd415b75)', async () => {
  const health = await hit('GET', '/api/health');
  const healthCheck = evaluateHealthSealMarkers(health.json);
  assert.equal(healthCheck.ok, true, healthCheck.reasons?.join('; '));

  const detail = await hit('GET', '/api/workflows/product-tester');
  const defCheck = evaluateWorkflowDefinition(detail.json.versions[0].definition, 'product-tester');
  assert.equal(defCheck.ok, true, defCheck.reasons?.join('; '));

  const started = Date.now();
  const created = await hit('POST', '/api/runs', {
    workflow_id: 'product-tester',
    inputs: { scope: 'run-fd415b75 QA boundary seal check' },
  });
  const sealCheck = evaluateRunSealBoundary({
    workflowId: 'product-tester',
    httpStatus: created.status,
    body: created.json,
    elapsedMs: Date.now() - started,
  });
  assert.equal(sealCheck.ok, true, sealCheck.reasons?.join('; '));

  const summary = summarizeQaBoundaryResults([healthCheck, defCheck, sealCheck]);
  assert.equal(summary.ok, true);
  assert.equal(summary.failed, 0);
});

test('QA boundary seal check: all seven agents sealed under 14s (run-fd415b75 / run-4686f653)', async () => {
  const health = await hit('GET', '/api/health');
  assert.equal(evaluateHealthSealMarkers(health.json).ok, true);

  const listed = await hit('GET', '/api/workflows?status=published');
  assert.equal(listed.json.workflows.length, 7);

  const timed = [];
  for (const row of listed.json.workflows) {
    const inputs = QA_BOUNDARY_AGENT_INPUTS[row.workflow_id];
    assert.ok(inputs, `missing QA inputs for ${row.workflow_id}`);

    const def = await hit('GET', `/api/workflows/${row.workflow_id}`);
    const defCheck = evaluateWorkflowDefinition(def.json.versions[0].definition, row.workflow_id);
    assert.equal(defCheck.ok, true, defCheck.reasons?.join('; '));

    const started = Date.now();
    const created = await hit('POST', '/api/runs', {
      workflow_id: row.workflow_id,
      inputs,
    });
    timed.push({
      workflowId: row.workflow_id,
      httpStatus: created.status,
      body: created.json,
      elapsedMs: Date.now() - started,
    });
  }

  const { summary } = evaluateQaBoundarySealMatrix(timed);
  assert.equal(summary.ok, true, `failed: ${summary.failedIds.join(', ')}`);
  assert.equal(summary.passed, 7);
  assert.equal(summary.failed, 0);
});
