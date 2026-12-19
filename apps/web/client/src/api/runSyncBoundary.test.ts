import { describe, expect, it } from 'vitest';
import {
  CLIENT_OBSERVE_MS,
  CLIENT_SYNC_BOUNDARY_MS,
  CLIENT_TIMEOUT_MS,
  describeRunStartFailure,
  isPastObserveWindow,
  isRunStartTimeoutError,
  isUnexpectedHubWait,
  runStartTimeoutMessage,
} from './runSyncBoundary';

describe('runSyncBoundary', () => {
  it('keeps the QA 14s sync ceiling below TimeoutError and the 16s observe window', () => {
    expect(CLIENT_SYNC_BOUNDARY_MS).toBe(14_000);
    expect(CLIENT_TIMEOUT_MS).toBe(15_000);
    expect(CLIENT_OBSERVE_MS).toBe(16_000);
    expect(CLIENT_SYNC_BOUNDARY_MS).toBeLessThan(CLIENT_TIMEOUT_MS);
    expect(CLIENT_TIMEOUT_MS).toBeLessThan(CLIENT_OBSERVE_MS);
  });

  it('detects RTK timeout, gateway 504, and abort-style errors', () => {
    expect(isRunStartTimeoutError({ status: 'TIMEOUT_ERROR' })).toBe(true);
    expect(isRunStartTimeoutError({ status: 504 })).toBe(true);
    expect(isRunStartTimeoutError({ name: 'TimeoutError', message: 'aborted' })).toBe(true);
    expect(isRunStartTimeoutError({ name: 'AbortError' })).toBe(true);
    expect(isRunStartTimeoutError({ data: { error: 'upstream request timeout' } })).toBe(true);
    expect(isRunStartTimeoutError({ data: { error: 'Missing required input: scope.' } })).toBe(
      false,
    );
  });

  it('maps timeout failures to the operator sync-boundary message', () => {
    const message = describeRunStartFailure({ status: 'TIMEOUT_ERROR' });
    expect(message).toBe(runStartTimeoutMessage());
    expect(message).toMatch(/14 seconds/i);
    expect(message).toMatch(/seal locally/i);
    expect(message).toMatch(/16s QA observe|16 seconds/i);
  });

  it('preserves server validation errors for non-timeout failures', () => {
    expect(
      describeRunStartFailure({ data: { error: 'Missing required input: scope.' } }),
    ).toBe('Missing required input: scope.');
    expect(describeRunStartFailure(new Error('network down'))).toBe('network down');
    expect(describeRunStartFailure({})).toBe('Run failed to start.');
  });

  it('flags the DEF-STG-01 hub hang while the run is still active', () => {
    expect(isUnexpectedHubWait('local_running', 'hub')).toBe(true);
    expect(isUnexpectedHubWait('running', 'hub')).toBe(true);
    expect(isUnexpectedHubWait('sealed', 'hub')).toBe(false);
    expect(isUnexpectedHubWait('failed', 'hub')).toBe(false);
    expect(isUnexpectedHubWait('local_running', 'finish')).toBe(false);
    expect(isUnexpectedHubWait('local_running', null)).toBe(false);
  });

  it('marks elapsed at or past the 16s observe window', () => {
    expect(isPastObserveWindow(15_999)).toBe(false);
    expect(isPastObserveWindow(16_000)).toBe(true);
    expect(isPastObserveWindow(18_007)).toBe(true);
  });
});
