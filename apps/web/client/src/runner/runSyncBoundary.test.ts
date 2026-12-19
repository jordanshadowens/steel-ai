import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { RUN_CREATE_SYNC_BUDGET_MS } from '../api/runSyncBoundary';
import {
  HUB_STUCK_MESSAGE,
  RUN_CREATE_TIMEOUT_MESSAGE,
  createRunErrorMessage,
  isHubStuckRun,
} from './runSyncBoundary';

const here = dirname(fileURLToPath(import.meta.url));

it('keeps the create-run budget on the QA 14s sync gate', () => {
  expect(RUN_CREATE_SYNC_BUDGET_MS).toBe(14_000);
  const steelApi = readFileSync(join(here, '../api/steelApi.ts'), 'utf8');
  expect(steelApi).toContain('timeout: RUN_CREATE_SYNC_BUDGET_MS');
});

it('recognizes the product-tester hub hang signature', () => {
  expect(isHubStuckRun({ status: 'local_running', current_step: 'hub' })).toBe(true);
  expect(isHubStuckRun({ status: 'local_running', current_step: 'seal' })).toBe(false);
  expect(isHubStuckRun({ status: 'sealed', current_step: null })).toBe(false);
  expect(isHubStuckRun(null)).toBe(false);
});

it('maps create-run timeouts to the operator-facing boundary message', () => {
  expect(createRunErrorMessage({ status: 'TIMEOUT_ERROR' })).toBe(RUN_CREATE_TIMEOUT_MESSAGE);
  expect(createRunErrorMessage({ error: 'AbortError: This operation was aborted' })).toBe(
    RUN_CREATE_TIMEOUT_MESSAGE,
  );
  expect(createRunErrorMessage(new Error('TimeoutError'))).toBe(RUN_CREATE_TIMEOUT_MESSAGE);
  expect(createRunErrorMessage({ data: { error: 'Missing required input: scope.' } })).toBe(
    'Missing required input: scope.',
  );
  expect(HUB_STUCK_MESSAGE).toMatch(/staging-local/);
});

it('wires Runner create-run errors and RunMonitor hub-stuck alerts', () => {
  const runnerPage = readFileSync(join(here, 'RunnerPage.tsx'), 'utf8');
  const runMonitor = readFileSync(join(here, 'RunMonitor.tsx'), 'utf8');
  expect(runnerPage).toContain("from './runSyncBoundary'");
  expect(runnerPage).toContain('createRunErrorMessage(err)');
  expect(runMonitor).toContain('isHubStuckRun');
  expect(runMonitor).toContain('HUB_STUCK_MESSAGE');
  expect(runMonitor).toContain('role="alert"');
});
