/**
 * Client-side sync seal boundary for Workflow Runner start (POST /api/runs).
 *
 * Aligns with the QA portal long-sync gate at 16s (run-8f38a0e1 /
 * run-5facbb46 / task run-b6c56ea9). Live hub hangs previously surfaced as
 * browser TimeoutError (~15s) or upstream 504 (~30s) with opaque errors —
 * fail closed here with operator-readable copy before the portal hang window.
 */

/** QA sync seal ceiling for staging POST /api/runs (ms). */
export const CLIENT_SYNC_BOUNDARY_MS = 16_000;

/** Observed browser/fetch TimeoutError window in related staging repros (ms). */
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
    text.includes('504')
  );
}

/** Operator-facing message when start exceeds the sync seal boundary. */
export function runStartTimeoutMessage(): string {
  return (
    `This run did not finish within ${CLIENT_SYNC_BOUNDARY_MS / 1000} seconds. ` +
    'Staging walkthrough runs should seal locally without waiting on the agent hub. ' +
    'Retry after open-runtime is redeployed, or open Observability / history if an earlier attempt stayed Running.'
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

/** Hub step while still running is the DEF-STG-01 / product-tester hang signature. */
export function isHubStuckRun(run: {
  status?: string | null;
  current_step?: string | null;
} | null | undefined): boolean {
  if (!run) return false;
  return run.status === 'local_running' && run.current_step === 'hub';
}

/** Polls before RunMonitor treats local_running + hub as stuck. */
export const HUB_STUCK_POLL_THRESHOLD = 3;

export const HUB_STUCK_MESSAGE =
  'This run is stuck at the hub step. Staging open-runtime must seal with execution=staging-local and must not await the health-only Cloud Run hub.';
