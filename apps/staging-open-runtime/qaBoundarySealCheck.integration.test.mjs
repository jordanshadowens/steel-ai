/**
 * HTTP integration for QA boundary seal check (run-fd415b75 / run-ae6d0612).
 * Boots local open-runtime and requires the seven-agent matrix to PASS.
 */

import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { CLIENT_SEAL_BOUNDARY_MS, SEAL_POLICY } from './agentRunExecution.mjs';
import {
  QA_BOUNDARY_AGENT_INPUTS,
  evaluateHealthSealMarkers,
  evaluateQaBoundarySealMatrix,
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

test('QA boundary seal check PASSes health + seven-agent matrix locally', async () => {
  const healthRes = await fetch(baseUrl + '/api/health');
  const health = await healthRes.json();
  const healthCheck = evaluateHealthSealMarkers(health);
  assert.equal(healthCheck.ok, true, healthCheck.reasons?.join('; '));

  const runs = [];
  for (const [workflowId, inputs] of Object.entries(QA_BOUNDARY_AGENT_INPUTS)) {
    const started = Date.now();
    const response = await fetch(baseUrl + '/api/runs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workflow_id: workflowId, inputs }),
      signal: AbortSignal.timeout(CLIENT_SEAL_BOUNDARY_MS),
    });
    const body = await response.json();
    runs.push({
      workflowId,
      httpStatus: response.status,
      elapsedMs: Date.now() - started,
      body,
    });

    const defRes = await fetch(baseUrl + `/api/workflows/${workflowId}`);
    const defJson = await defRes.json();
    const definition = defJson.versions?.[0]?.definition;
    const defCheck = evaluateWorkflowDefinition(definition, workflowId);
    assert.equal(defCheck.ok, true, defCheck.reasons?.join('; '));
  }

  const matrix = evaluateQaBoundarySealMatrix(runs);
  assert.equal(matrix.summary.ok, true, JSON.stringify(matrix.summary, null, 2));
  const summary = summarizeQaBoundaryResults([healthCheck, ...matrix.results]);
  assert.equal(summary.ok, true, JSON.stringify(summary, null, 2));
  assert.equal(health.seal_policy, SEAL_POLICY);
});
