import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  QA16S_CLIENT_TIMEOUT_MS,
  QA16S_LONG_SYNC_BOUNDARY_MS,
  QA16S_SYNC_BOUNDARY_MS,
  defaultQa16sSmokeCases,
  evaluateQa16sSealGate,
} from './staging-qa16s-boundary-gate.mjs';

test('QA 16s constants nest 14s < 15s < 16s', () => {
  assert.ok(QA16S_SYNC_BOUNDARY_MS < QA16S_CLIENT_TIMEOUT_MS);
  assert.ok(QA16S_CLIENT_TIMEOUT_MS < QA16S_LONG_SYNC_BOUNDARY_MS);
  assert.equal(QA16S_LONG_SYNC_BOUNDARY_MS, 16_000);
});

test('evaluateQa16sSealGate passes sealed staging-local under 16s', () => {
  const result = evaluateQa16sSealGate({
    status: 200,
    elapsed_ms: 120,
    timedOut: false,
    body: {
      status: 'sealed',
      outputs: { execution: 'staging-local' },
      run: {
        status: 'sealed',
        current_step: 'finish',
        outputs: { execution: 'staging-local' },
      },
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.under16s, true);
  assert.equal(result.under14s, true);
  assert.deepEqual(result.reasons, []);
});

test('evaluateQa16sSealGate fails hub hang past 16s', () => {
  const result = evaluateQa16sSealGate({
    status: null,
    elapsed_ms: 16_002,
    timedOut: true,
    body: null,
  });
  assert.equal(result.ok, false);
  assert.equal(result.under16s, false);
  assert.ok(result.reasons.some((reason) => /timed out/i.test(reason)));
  assert.ok(result.reasons.some((reason) => /16000ms/i.test(reason)));
});

test('evaluateQa16sSealGate fails local_running/hub even when under 16s', () => {
  const result = evaluateQa16sSealGate({
    status: 200,
    elapsed_ms: 800,
    body: {
      status: 'local_running',
      run: { status: 'local_running', current_step: 'hub' },
    },
  });
  assert.equal(result.ok, false);
  assert.ok(result.reasons.some((reason) => /hub hang/i.test(reason)));
  assert.ok(result.reasons.some((reason) => /sealed/i.test(reason)));
});

test('evaluateQa16sSealGate accepts missing-input 400 fail-fast', () => {
  const result = evaluateQa16sSealGate({
    status: 400,
    elapsed_ms: 40,
    expectHttpStatus: 400,
    body: { error: 'Missing required input: scope.' },
  });
  assert.equal(result.ok, true);
  assert.equal(result.under16s, true);
});

test('defaultQa16sSmokeCases includes infra-agent and product-tester', () => {
  const cases = defaultQa16sSmokeCases('run-fd6cbfb1');
  assert.ok(cases.some((row) => row.workflow_id === 'product-tester' && row.expectHttpStatus === 200));
  assert.ok(cases.some((row) => row.workflow_id === 'infra-agent'));
  assert.ok(cases.some((row) => row.workflow_id === 'project-manager'));
  assert.ok(cases.some((row) => row.expectHttpStatus === 400));
});
