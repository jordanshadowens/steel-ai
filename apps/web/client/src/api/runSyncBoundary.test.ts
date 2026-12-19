import { expect, it } from 'vitest';
import {
  CLIENT_SYNC_BOUNDARY_MS,
  CLIENT_TIMEOUT_MS,
  describeRunStartFailure,
  isRunStartTimeoutError,
  isUnexpectedHubWait,
  runStartTimeoutMessage,
} from './runSyncBoundary';

it('keeps the client sync boundary under the observed TimeoutError window', () => {
  expect(CLIENT_SYNC_BOUNDARY_MS).toBe(14_000);
  expect(CLIENT_SYNC_BOUNDARY_MS).toBeLessThan(CLIENT_TIMEOUT_MS);
});

it('detects RTK timeout, abort, and 504 seal-budget failures', () => {
  expect(isRunStartTimeoutError({ status: 'TIMEOUT_ERROR' })).toBe(true);
  expect(isRunStartTimeoutError({ status: 504, data: { error: 'Agent run exceeded seal budget of 5000ms' } })).toBe(true);
  expect(isRunStartTimeoutError({ name: 'AbortError', message: 'aborted' })).toBe(true);
  expect(isRunStartTimeoutError({ data: { error: 'Missing required input: scope.' } })).toBe(false);
});

it('maps timeout failures to the 14s boundary operator message', () => {
  const message = describeRunStartFailure({ status: 'TIMEOUT_ERROR' });
  expect(message).toBe(runStartTimeoutMessage());
  expect(message).toMatch(/14 seconds/i);
  expect(message).toMatch(/seal_policy=sync-staging-local/i);
});

it('preserves non-timeout API error detail', () => {
  expect(describeRunStartFailure({ data: { error: 'Missing required input: scope.' } })).toBe(
    'Missing required input: scope.',
  );
});

it('flags non-terminal hub waits as the hang signature', () => {
  expect(isUnexpectedHubWait('local_running', 'hub')).toBe(true);
  expect(isUnexpectedHubWait('sealed', 'hub')).toBe(false);
  expect(isUnexpectedHubWait('local_running', 'finish')).toBe(false);
});
