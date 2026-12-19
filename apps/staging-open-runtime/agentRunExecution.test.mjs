import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AGENT_RUN_BUDGET_MS,
  CLIENT_SEAL_BOUNDARY_MS,
  CLIENT_SYNC_BOUNDARY_MS,
  CLIENT_TIMEOUT_MS,
  HUB_PROBE_BUDGET_MS,
  SEAL_POLICY,
  completeStagingLocalAgentRun,
  missingRequiredInput,
  probeHubHealth,
  refuseHubDispatch,
  withAgentRunBudget,
} from './agentRunExecution.mjs';
import { AGENT_WORKFLOW_DEFINITIONS } from './agentWorkflows.mjs';

const productTester = AGENT_WORKFLOW_DEFINITIONS.find((row) => row.workflow_id === 'product-tester');
const projectManager = AGENT_WORKFLOW_DEFINITIONS.find((row) => row.workflow_id === 'project-manager');

test('AGENT_RUN_BUDGET_MS stays under 14s client seal boundary', () => {
  assert.equal(CLIENT_SEAL_BOUNDARY_MS, 14_000);
  assert.equal(CLIENT_SYNC_BOUNDARY_MS, CLIENT_SEAL_BOUNDARY_MS);
  assert.equal(CLIENT_TIMEOUT_MS, 15_000);
  assert.equal(SEAL_POLICY, 'sync-staging-local');
  assert.ok(AGENT_RUN_BUDGET_MS <= 5_000);
  assert.ok(AGENT_RUN_BUDGET_MS < CLIENT_SEAL_BOUNDARY_MS);
  assert.ok(CLIENT_SYNC_BOUNDARY_MS < CLIENT_TIMEOUT_MS);
  assert.ok(HUB_PROBE_BUDGET_MS < AGENT_RUN_BUDGET_MS);
  assert.ok(HUB_PROBE_BUDGET_MS < CLIENT_SEAL_BOUNDARY_MS);
});

test('withAgentRunBudget resolves fast work under budget', async () => {
  const result = await withAgentRunBudget(() => ({ ok: true }), 200);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { ok: true });
  assert.ok(result.elapsed_ms < 200);
});

test('withAgentRunBudget fails closed when work exceeds budget', async () => {
  const result = await withAgentRunBudget(
    () => new Promise((resolve) => setTimeout(() => resolve('late'), 150)),
    40,
  );
  assert.equal(result.ok, false);
  assert.match(result.error, /exceeded seal budget/i);
  assert.ok(result.elapsed_ms < 150);
});

test('missingRequiredInput detects product-tester scope', () => {
  assert.equal(missingRequiredInput(productTester, {}), 'scope');
  assert.equal(missingRequiredInput(productTester, { scope: '   ' }), 'scope');
  assert.equal(missingRequiredInput(productTester, { scope: 'Launch surfaces' }), null);
});

test('refuseHubDispatch returns failed without hub_called', () => {
  const refused = refuseHubDispatch({ workflowId: 'product-tester', hubAgent: 'tester' });
  assert.equal(refused.ok, false);
  assert.equal(refused.status, 'failed');
  assert.equal(refused.hub_called, false);
  assert.equal(refused.current_step, null);
  assert.match(refused.error, /health-only/i);
  assert.match(refused.error, /product-tester/i);
});

test('completeStagingLocalAgentRun seals product-tester without hub step', () => {
  const started = Date.now();
  const result = completeStagingLocalAgentRun({
    workflowId: 'product-tester',
    version: 1,
    definition: productTester,
    inputs: { scope: 'DEF-STG-01 regression' },
    runId: 'stg-run-test01',
  });
  const elapsed = Date.now() - started;
  // Spot-check acceptance: sealed under 14s (and well under the 5s internal budget).
  assert.ok(elapsed < CLIENT_SEAL_BOUNDARY_MS, `product-tester took ${elapsed}ms; expected <${CLIENT_SEAL_BOUNDARY_MS}ms`);
  assert.ok(elapsed < AGENT_RUN_BUDGET_MS, `product-tester took ${elapsed}ms; expected <${AGENT_RUN_BUDGET_MS}ms`);
  assert.equal(result.httpStatus, 200);
  assert.equal(result.body.status, 'sealed');
  assert.equal(result.body.error, null);
  assert.equal(result.body.execution, 'staging-local');
  assert.equal(result.body.seal_policy, SEAL_POLICY);
  assert.equal(result.run.status, 'sealed');
  assert.equal(result.run.current_step, 'finish');
  assert.notEqual(result.run.current_step, 'hub');
  assert.notEqual(result.run.status, 'local_running');
  assert.equal(result.run.outputs.execution, 'staging-local');
});

test('completeStagingLocalAgentRun seals project-manager control path', () => {
  const result = completeStagingLocalAgentRun({
    workflowId: 'project-manager',
    version: 1,
    definition: projectManager,
    inputs: { goal: 'Coordinate hang-fix validation' },
  });
  assert.equal(result.body.status, 'sealed');
  assert.equal(result.run.outputs.hub_agent, 'project_manager');
});

test('completeStagingLocalAgentRun fails fast on missing required input', () => {
  const result = completeStagingLocalAgentRun({
    workflowId: 'product-tester',
    version: 1,
    definition: productTester,
    inputs: {},
  });
  assert.equal(result.httpStatus, 400);
  assert.match(result.body.error, /scope/i);
  assert.equal(result.run, undefined);
});

test('completeStagingLocalAgentRun fails closed when execution is not staging-local', () => {
  const result = completeStagingLocalAgentRun({
    workflowId: 'product-tester',
    version: 1,
    definition: { ...productTester, execution: 'hub' },
    inputs: { scope: 'should not dispatch' },
    runId: 'stg-run-refuse',
  });
  assert.equal(result.httpStatus, 200);
  assert.equal(result.body.status, 'failed');
  assert.match(result.body.error, /Hub dispatch refused/i);
  assert.equal(result.run.status, 'failed');
  assert.equal(result.run.current_step, null);
});

test('probeHubHealth respects AbortSignal timeout budget', async () => {
  const result = await probeHubHealth('http://127.0.0.1:1', 50);
  assert.equal(result.ok, false);
  assert.ok(result.elapsed_ms < 1_000, `probe hung for ${result.elapsed_ms}ms`);
  assert.ok(result.error);
});
