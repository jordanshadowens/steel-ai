import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CLIENT_SYNC_BOUNDARY_MS,
  SEAL_POLICY,
  evaluateSealTimingHealth,
  evaluateSealTimingRun,
  resolveProbePaths,
} from './seal-timing-self-check.mjs';

test('health PASS requires seal_policy and 14s boundary marker', () => {
  const pass = evaluateSealTimingHealth({
    status: 200,
    json: {
      ok: true,
      seal_policy: SEAL_POLICY,
      client_sync_boundary_ms: CLIENT_SYNC_BOUNDARY_MS,
    },
  });
  assert.equal(pass.ok, true);

  const missing = evaluateSealTimingHealth({
    status: 200,
    json: { ok: true, mode: 'local', service: 'steel-staging-open-runtime' },
  });
  assert.equal(missing.ok, false);
  assert.match(missing.detail, /seal_policy/);
});

test('run PASS requires sealed + staging-local under 14s', () => {
  const pass = evaluateSealTimingRun({
    workflowId: 'infra-agent',
    status: 200,
    elapsedMs: 42,
    json: {
      status: 'sealed',
      execution: 'staging-local',
      seal_policy: SEAL_POLICY,
      run: { status: 'sealed', current_step: 'finish', outputs: { execution: 'staging-local' } },
    },
  });
  assert.equal(pass.ok, true);

  const sealedWithoutExecution = evaluateSealTimingRun({
    workflowId: 'project-manager',
    status: 200,
    elapsedMs: 50,
    json: { status: 'sealed', run: { status: 'sealed', current_step: null } },
  });
  assert.equal(sealedWithoutExecution.ok, false);
  assert.match(sealedWithoutExecution.detail, /execution/);

  const hubHang = evaluateSealTimingRun({
    workflowId: 'product-tester',
    status: 200,
    elapsedMs: 11000,
    json: { status: 'local_running', run: { status: 'local_running', current_step: 'hub' } },
  });
  assert.equal(hubHang.ok, false);

  const timedOut = evaluateSealTimingRun({
    workflowId: 'infra-agent',
    status: null,
    elapsedMs: CLIENT_SYNC_BOUNDARY_MS + 3,
    timedOut: true,
    json: null,
    error: 'AbortError',
  });
  assert.equal(timedOut.ok, false);
  assert.match(timedOut.detail, /TIMEOUT/);
});

test('resolveProbePaths uses cloud-runtime on portal origin', () => {
  const prev = process.env.STAGING_PORTAL_ORIGIN;
  const prevOpen = process.env.OPEN_RUNTIME_ORIGIN;
  delete process.env.OPEN_RUNTIME_ORIGIN;
  process.env.STAGING_PORTAL_ORIGIN = 'https://steel-portal-staging-yl3vqnwyta-uc.a.run.app';
  try {
    const paths = resolveProbePaths(process.env.STAGING_PORTAL_ORIGIN);
    assert.equal(paths.healthPath, '/cloud-runtime/api/health');
    assert.equal(paths.runsPath, '/cloud-runtime/api/runs');
  } finally {
    if (prev === undefined) delete process.env.STAGING_PORTAL_ORIGIN;
    else process.env.STAGING_PORTAL_ORIGIN = prev;
    if (prevOpen === undefined) delete process.env.OPEN_RUNTIME_ORIGIN;
    else process.env.OPEN_RUNTIME_ORIGIN = prevOpen;
  }

  const local = resolveProbePaths('http://127.0.0.1:8080');
  assert.equal(local.healthPath, '/api/health');
});
