import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import {
  CLIENT_SYNC_BOUNDARY_MS,
  CLIENT_TIMEOUT_MS,
  HUB_STUCK_MESSAGE,
  describeRunStartFailure,
  isHubStuckRun,
  isRunStartTimeoutError,
  runStartTimeoutMessage,
} from './runSyncBoundary';

const here = dirname(fileURLToPath(import.meta.url));

it('keeps the create-run budget on the QA 16s sync gate', () => {
  expect(CLIENT_SYNC_BOUNDARY_MS).toBe(16_000);
  expect(CLIENT_SYNC_BOUNDARY_MS).toBeGreaterThan(CLIENT_TIMEOUT_MS);
  const steelApi = readFileSync(join(here, 'steelApi.ts'), 'utf8');
  expect(steelApi).toContain('timeout: CLIENT_SYNC_BOUNDARY_MS');
  expect(runStartTimeoutMessage()).toMatch(/16 seconds/);
});

it('recognizes the product-tester hub hang signature', () => {
  expect(isHubStuckRun({ status: 'local_running', current_step: 'hub' })).toBe(true);
  expect(isHubStuckRun({ status: 'local_running', current_step: 'seal' })).toBe(false);
  expect(isHubStuckRun({ status: 'sealed', current_step: null })).toBe(false);
  expect(isHubStuckRun(null)).toBe(false);
  expect(HUB_STUCK_MESSAGE).toMatch(/staging-local/);
});

it('maps create-run timeouts and 504s to the operator-facing boundary message', () => {
  expect(isRunStartTimeoutError({ status: 'TIMEOUT_ERROR' })).toBe(true);
  expect(isRunStartTimeoutError({ status: 504 })).toBe(true);
  expect(isRunStartTimeoutError({ error: 'AbortError: This operation was aborted' })).toBe(true);
  expect(describeRunStartFailure({ status: 'TIMEOUT_ERROR' })).toBe(runStartTimeoutMessage());
  expect(describeRunStartFailure({ data: { error: 'Missing required input: scope.' } })).toBe(
    'Missing required input: scope.',
  );
});

it('wires Runner create-run errors and RunMonitor hub-stuck alerts', () => {
  const runnerPage = readFileSync(join(here, '../runner/RunnerPage.tsx'), 'utf8');
  const runMonitor = readFileSync(join(here, '../runner/RunMonitor.tsx'), 'utf8');
  expect(runnerPage).toContain('describeRunStartFailure');
  expect(runnerPage).toContain("from '../api/runSyncBoundary'");
  expect(runMonitor).toContain('isHubStuckRun');
  expect(runMonitor).toContain('HUB_STUCK_MESSAGE');
  expect(runMonitor).toContain('role="alert"');
});
