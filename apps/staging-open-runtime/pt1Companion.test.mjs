/**
 * Coding companion for QA pt-1 14s boundary repro #2
 * (QA task run-2fc3bd95 / scope run-3917233a / coding task run-a486dd84).
 *
 * Closes DEF-QA-2FC3-01 (product-tester past 14s) and DEF-QA-2FC3-02
 * (whitespace-only scope must fail fast) against local open-runtime.
 *
 * Matrix mirrors QA companions: 3× product-tester, project-manager,
 * coding-agent, evaluator; empty + whitespace scope negatives.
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

function assertSealedStagingLocal(sample, label) {
  assert.equal(sample.timedOut, false, `${label} timed out after ${sample.elapsed}ms`);
  assert.equal(sample.status, 200, `${label} http=${sample.status} error=${sample.error}`);
  assert.equal(sample.json.status, 'sealed', `${label} status=${sample.json.status}`);
  assert.equal(sample.json.execution, 'staging-local');
  assert.equal(sample.json.seal_policy, SEAL_POLICY);
  assert.equal(sample.json.run.status, 'sealed');
  assert.equal(sample.json.run.current_step, 'finish');
  assert.notEqual(sample.json.run.current_step, 'hub');
  assert.notEqual(sample.json.run.status, 'local_running');
  assert.ok(
    sample.elapsed < CLIENT_SYNC_BOUNDARY_MS,
    `${label} took ${sample.elapsed}ms; need <${CLIENT_SYNC_BOUNDARY_MS}ms (DEF-QA-2FC3-01)`,
  );
  assert.ok(
    sample.elapsed < AGENT_RUN_BUDGET_MS,
    `${label} took ${sample.elapsed}ms; need <${AGENT_RUN_BUDGET_MS}ms seal budget`,
  );
}

test('pt-1 companion budgets sit under TimeoutError window', () => {
  assert.ok(AGENT_RUN_BUDGET_MS < CLIENT_SYNC_BOUNDARY_MS);
  assert.ok(CLIENT_SYNC_BOUNDARY_MS < CLIENT_TIMEOUT_MS);
  assert.equal(CLIENT_SYNC_BOUNDARY_MS, 14_000);
  assert.equal(SEAL_POLICY, 'sync-staging-local');
});

test('pt-1 companion (DEF-QA-2FC3-01): product-tester seals 3× under 14s', async () => {
  const samples = [];
  for (let index = 0; index < 3; index += 1) {
    const sample = await timedRun('product-tester', {
      scope: 'run-3917233a long sync 14s boundary repro #2 pt-1',
      build_ref: `run-a486dd84-sample-${index + 1}`,
    });
    samples.push(sample);
    assertSealedStagingLocal(sample, `pt-1 sample ${index + 1}`);
  }
  const maxElapsed = Math.max(...samples.map((row) => row.elapsed));
  assert.ok(maxElapsed < CLIENT_SYNC_BOUNDARY_MS, `maxElapsed ${maxElapsed}ms`);
});

test('pt-1 companion: project-manager / coding-agent / evaluator seal under 14s', async () => {
  const control = await timedRun('project-manager', {
    goal: 'pt-1 companion run-a486dd84',
  });
  const coding = await timedRun('coding-agent', {
    task: 'pt-1 companion',
  });
  const evaluator = await timedRun('evaluator', {
    prUrl: 'https://github.com/jordanshadowens/steel-ai/pull/27',
  });
  assertSealedStagingLocal(control, 'project-manager');
  assertSealedStagingLocal(coding, 'coding-agent');
  assertSealedStagingLocal(evaluator, 'evaluator');
});

test('pt-1 companion (DEF-QA-2FC3-02): whitespace-only scope fails fast', async () => {
  const whitespace = await timedRun('product-tester', { scope: '   ' }, 5_000);
  assert.equal(whitespace.timedOut, false, 'whitespace scope must not hang (DEF-QA-2FC3-02)');
  assert.equal(whitespace.status, 400);
  assert.match(whitespace.json.error, /Missing required input: scope/i);
  assert.ok(whitespace.elapsed < 1_000, `whitespace took ${whitespace.elapsed}ms`);
});

test('pt-1 companion: empty scope fails fast', async () => {
  const empty = await timedRun('product-tester', {}, 5_000);
  assert.equal(empty.timedOut, false);
  assert.equal(empty.status, 400);
  assert.match(empty.json.error, /Missing required input: scope/i);
  assert.ok(empty.elapsed < 1_000, `empty took ${empty.elapsed}ms`);
});

test('pt-1 companion: health advertises seal markers for redeploy gate', async () => {
  const response = await fetch(baseUrl + '/api/health');
  const json = await response.json();
  assert.equal(response.status, 200);
  assert.equal(json.seal_policy, SEAL_POLICY);
  assert.equal(json.client_sync_boundary_ms, CLIENT_SYNC_BOUNDARY_MS);
  assert.ok(json.agent_run_budget_ms < CLIENT_SYNC_BOUNDARY_MS);
});
