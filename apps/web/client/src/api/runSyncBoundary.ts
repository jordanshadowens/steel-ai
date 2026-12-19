/**
 * Client-side sync seal boundary for Workflow Runner start (POST /api/runs).
 *
 * Aligns with staging open-runtime CLIENT_SYNC_BOUNDARY_MS (14s). QA 14s
 * boundary #2 (run-30440ae0 / DEF-QA-14S-01): live hub hangs previously
 * surfaced as browser TimeoutError (~15s) or upstream 504 (~30s) with opaque
 * errors — fail closed here with operator-readable copy.
 */

/** QA sync seal ceiling for staging POST /api/runs (ms). */
export const CLIENT_SYNC_BOUNDARY_MS = 14_000;

/** Observed browser/fetch TimeoutError window in live staging repros (ms). */
export const CLIENT_TIMEOUT_MS = 15_000;

export function isRunStartTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as {
    status?: unknown;
    error?: unknown;
    message?: unknown;
    name?: unknown;
    data?: { error?: unknown; message?: unknown };
  };
  if (err.status === 'TIMEOUT_ERROR' || err.status === 504) return true;
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return true;
  const text = [err.error, err.message, err.data?.error, err.data?.message]
    .filter((value) => typeof value === 'string')
    .join(' ')
    .toLowerCase();
  return (
    text.includes('timeout') ||
    text.includes('timed out') ||
    text.includes('aborted') ||
    text.includes('504') ||
    text.includes('seal budget')
  );
}

/** Operator-facing message when start exceeds the sync seal boundary. */
export function runStartTimeoutMessage(): string {
  return (
    `This run did not finish within ${CLIENT_SYNC_BOUNDARY_MS / 1000} seconds. ` +
    'Staging walkthrough runs should seal locally without waiting on the agent hub. ' +
    'Retry after open-runtime is redeployed with seal_policy=sync-staging-local, ' +
    'or open Observability / history if an earlier attempt stayed Running.'
  );
}

export function describeRunStartFailure(error: unknown): string {
  if (isRunStartTimeoutError(error)) return runStartTimeoutMessage();
  if (error && typeof error === 'object' && 'data' in error) {
    const data = (error as { data?: { error?: string; message?: string } }).data;
    const detail = data?.error ?? data?.message;
    if (detail) return String(detail);
  }
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === 'object' && 'error' in error) {
    const detail = (error as { error?: unknown }).error;
    if (typeof detail === 'string' && detail.trim()) return detail;
  }
  return 'Run failed to start.';
}

/** Hub step while still running is the DEF-STG-01 / DEF-QA-14S-01 hang signature. */
export function isUnexpectedHubWait(
  status?: string | null,
  currentStep?: string | null,
): boolean {
  if (!status) return false;
  if (['sealed', 'failed', 'cancelled', 'local_completed', 'local_failed'].includes(status)) {
    return false;
  }
  return (currentStep ?? '').toLowerCase() === 'hub';
}
