import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CLIENT_SEAL_BOUNDARY_MS,
  SEAL_POLICY,
} from './agentRunExecution.mjs';
import {
  ADJACENT_BELOW_BOUNDARY_MS,
  CLIENT_OBSERVE_MS,
  CLIENT_TIMEOUT_ERROR_MS,
  QA_BOUNDARY_AGENT_INPUTS,
  evaluateAdjacentBelowSeal,
  evaluateObserveWindowFailure,
  evaluateHealthSealMarkers,
  evaluateQaBoundarySealMatrix,
  evaluateRunSealBoundary,
  evaluateWorkflowDefinition,
  summarizeQaBoundaryResults,
} from './qaBoundarySealCheck.mjs';

test('QA boundary constants sit below client TimeoutError', () => {
  assert.equal(CLIENT_SEAL_BOUNDARY_MS, 14_000);
  assert.equal(ADJACENT_BELOW_BOUNDARY_MS, 13_000);
  assert.equal(CLIENT_TIMEOUT_ERROR_MS, 15_000);
  assert.equal(CLIENT_OBSERVE_MS, 16_000);
  assert.ok(ADJACENT_BELOW_BOUNDARY_MS < CLIENT_SEAL_BOUNDARY_MS);
  assert.ok(CLIENT_SEAL_BOUNDARY_MS < CLIENT_TIMEOUT_ERROR_MS);
  assert.ok(CLIENT_TIMEOUT_ERROR_MS < CLIENT_OBSERVE_MS);
  assert.equal(Object.keys(QA_BOUNDARY_AGENT_INPUTS).length, 7);
});

test('evaluateHealthSealMarkers passes deployed sync-seal health', () => {
  const result = evaluateHealthSealMarkers({
    ok: true,
    mode: 'local',
    service: 'steel-staging-open-runtime',
    seal_policy: SEAL_POLICY,
    client_seal_boundary_ms: CLIENT_SEAL_BOUNDARY_MS,
    agent_run_budget_ms: 5_000,
  });
  assert.equal(result.ok, true);
});

test('evaluateHealthSealMarkers fails undeployed health without seal_policy (DEF-37BB-01)', () => {
  const result = evaluateHealthSealMarkers({
    ok: true,
    mode: 'local',
    service: 'steel-staging-open-runtime',
  });
  assert.equal(result.ok, false);
  assert.match(result.reasons.join(' '), /seal_policy/);
});

test('evaluateWorkflowDefinition requires staging-local execution', () => {
  const pass = evaluateWorkflowDefinition({
    workflow_id: 'product-tester',
    execution: 'staging-local',
    description: 'Staging-local walkthrough workflow. Does not dispatch to Cloud Run.',
    hub_agent: 'tester',
  }, 'product-tester');
  assert.equal(pass.ok, true);

  const fail = evaluateWorkflowDefinition({
    workflow_id: 'product-tester',
    description: 'Routes through Cloud Run agent hub https://example.run.app (agent=tester).',
    hub_agent: 'tester',
  }, 'product-tester');
  assert.equal(fail.ok, false);
  assert.match(fail.reasons.join(' '), /staging-local|hub routing/i);
});

test('evaluateRunSealBoundary passes sealed product-tester under 14s', () => {
  const result = evaluateRunSealBoundary({
    workflowId: 'product-tester',
    httpStatus: 200,
    elapsedMs: 12,
    body: {
      run_id: 'stg-run-qa01',
      status: 'sealed',
      execution: 'staging-local',
      seal_policy: SEAL_POLICY,
      seal_elapsed_ms: 0,
      error: null,
      run: {
        status: 'sealed',
        current_step: 'finish',
        outputs: { execution: 'staging-local' },
      },
    },
  });
  assert.equal(result.ok, true);
});

test('evaluateRunSealBoundary fails sealed run missing execution=staging-local', () => {
  // Staging project-manager returned sealed without execution (DEF / run-f539cb44).
  const result = evaluateRunSealBoundary({
    workflowId: 'project-manager',
    httpStatus: 200,
    elapsedMs: 62,
    body: {
      run_id: 'run-26bbaf47',
      status: 'sealed',
      outputs: {
        summary: 'Project manager accepted the task.',
        agent_hub: 'https://steel-cursor-agents-yl3vqnwyta-uc.a.run.app',
        hub_agent: 'project_manager',
      },
      error: null,
      run: {
        status: 'sealed',
        current_step: null,
        outputs: {
          summary: 'Project manager accepted the task.',
          hub_agent: 'project_manager',
        },
      },
    },
  });
  assert.equal(result.ok, false);
  assert.match(result.reasons.join(' '), /execution=null|staging-local|seal_policy/i);
});

test('evaluateRunSealBoundary fails hub Rate exceeded inside 14s (not sealed)', () => {
  // Staging returned failed/hub + Rate exceeded in ~11s — under 14s elapsed but not sealed.
  const result = evaluateRunSealBoundary({
    workflowId: 'product-tester',
    httpStatus: 200,
    elapsedMs: 10_994,
    body: {
      run_id: 'run-ef604fca',
      status: 'failed',
      outputs: null,
      error: 'Rate exceeded.',
      run: {
        run_id: 'run-ef604fca',
        workflow_id: 'product-tester',
        status: 'failed',
        current_step: 'hub',
        error: 'Rate exceeded.',
      },
    },
  });
  assert.equal(result.ok, false);
  assert.match(result.reasons.join(' '), /sealed|hub|Rate exceeded/i);
});

test('evaluateRunSealBoundary fails 504 hang past boundary', () => {
  const result = evaluateRunSealBoundary({
    workflowId: 'product-tester',
    httpStatus: 504,
    elapsedMs: 30_035,
    body: 'upstream request timeout',
  });
  assert.equal(result.ok, false);
  assert.match(result.reasons.join(' '), /504|exceeds boundary/i);
});

test('evaluateAdjacentBelowSeal enforces 13s adjacent gate', () => {
  const pass = evaluateAdjacentBelowSeal({
    workflowId: 'product-tester',
    elapsedMs: 20,
    body: {
      status: 'sealed',
      execution: 'staging-local',
      seal_policy: SEAL_POLICY,
      run: { status: 'sealed', current_step: 'finish', outputs: { execution: 'staging-local' } },
    },
  });
  assert.equal(pass.ok, true);

  const fail = evaluateAdjacentBelowSeal({
    workflowId: 'product-tester',
    elapsedMs: 13_500,
    body: {
      status: 'sealed',
      execution: 'staging-local',
      seal_policy: SEAL_POLICY,
      run: { status: 'sealed', current_step: 'finish', outputs: { execution: 'staging-local' } },
    },
  });
  assert.equal(fail.ok, false);
  assert.match(fail.reasons.join(' '), /13500/);
});


test('evaluateObserveWindowFailure fails 16s AbortError hang (run-f68cc9ca)', () => {
  // Staging product-tester aborted at ~18s observe window — never sealed.
  const result = evaluateObserveWindowFailure({
    workflowId: 'product-tester',
    httpStatus: 0,
    elapsedMs: 18_007,
    body: '',
  });
  assert.equal(result.ok, false);
  assert.match(result.reasons.join(' '), /observe window|exceeds boundary|sealed/i);
  assert.equal(result.details.exceeded_observe, true);
});

test('evaluateObserveWindowFailure still fails sealed-missing hang inside 16s', () => {
  // Abort at exactly 16s observe — under observe? elapsed < 16000 is inside;
  // 16000 is exceeded. At 15999 without sealed still fails acceptance.
  const inside = evaluateObserveWindowFailure({
    workflowId: 'product-tester',
    httpStatus: 0,
    elapsedMs: 15_999,
    body: '',
  });
  assert.equal(inside.ok, false);
  assert.equal(inside.details.exceeded_observe, false);
  assert.match(inside.reasons.join(' '), /sealed|httpStatus/i);
});

test('evaluateQaBoundarySealMatrix requires seven sealed agents', () => {
  const sealed = {
    status: 'sealed',
    execution: 'staging-local',
    seal_policy: SEAL_POLICY,
    run: { status: 'sealed', current_step: 'finish', outputs: { execution: 'staging-local' } },
  };
  const runs = Object.keys(QA_BOUNDARY_AGENT_INPUTS).map((workflowId) => ({
    workflowId,
    httpStatus: 200,
    body: sealed,
    elapsedMs: 12,
  }));
  const { summary } = evaluateQaBoundarySealMatrix(runs);
  assert.equal(summary.ok, true);
  assert.equal(summary.passed, 7);
  assert.equal(summary.client_observe_ms, CLIENT_OBSERVE_MS);
});

test('evaluateRunSealBoundary fails DEF-9C66-01 sealed-without-markers (project-manager)', () => {
  // Live staging returned sealed project-manager in ~51ms without execution/seal_policy.
  const result = evaluateRunSealBoundary({
    workflowId: 'project-manager',
    httpStatus: 200,
    elapsedMs: 51,
    body: {
      run_id: 'run-9c66-pm',
      status: 'sealed',
      outputs: { summary: 'Project manager accepted the task.' },
      error: null,
      run: { status: 'sealed', current_step: null, outputs: { summary: 'ok' } },
    },
  });
  assert.equal(result.ok, false);
  assert.match(result.reasons.join(' '), /execution=null|seal_policy=null|staging-local/i);
});

test('evaluateObserveWindowFailure fails DEF-9C66-01 product-tester timeout>16s', () => {
  // Staging product-tester aborted at ~16005ms (httpStatus=0) — observe hang, not sealed.
  const result = evaluateObserveWindowFailure({
    workflowId: 'product-tester',
    httpStatus: 0,
    elapsedMs: 16_005,
    body: '',
  });
  assert.equal(result.ok, false);
  assert.equal(result.details.exceeded_observe, true);
  assert.match(result.reasons.join(' '), /observe window|exceeds boundary|sealed|httpStatus/i);
});

test('summarizeQaBoundaryResults aggregates pass/fail ids', () => {
  const summary = summarizeQaBoundaryResults([
    { ok: true, id: 'a' },
    { ok: false, id: 'b', reasons: ['x'] },
  ]);
  assert.equal(summary.ok, false);
  assert.equal(summary.passed, 1);
  assert.equal(summary.failed, 1);
  assert.deepEqual(summary.failedIds, ['b']);
  assert.equal(summary.client_seal_boundary_ms, CLIENT_SEAL_BOUNDARY_MS);
  assert.equal(summary.client_observe_ms, CLIENT_OBSERVE_MS);
});
