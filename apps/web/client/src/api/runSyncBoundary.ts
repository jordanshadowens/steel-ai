/**
 * Client-side sync seal boundary for Workflow Runner start (POST /api/runs).
 *
 * Aligns with staging open-runtime CLIENT_SEAL_BOUNDARY_MS (14s). QA treats
 * product-tester / agent walkthrough seals under this wall-clock limit. Live
 * hub hangs previously surfaced as browser TimeoutError (~15s) or QA observe
 * aborts (~16s) / upstream 504 (~30s) with opaque errors — fail closed here
 * with operator-readable copy before those windows.
 *
 * BVA ladder (ms): adjacent-below 13s < accept 14s < TimeoutError ~15s < CLIENT_OBSERVE_MS 16s.
 * Completing or aborting inside the 16s observe window without sealed is still
 * a FAIL for QA boundary seal check (run-5955d9fb / task run-ea0247ea).
 */

/** QA sync seal ceiling for staging POST /api/runs (ms). Alias of CLIENT_SEAL_BOUNDARY_MS. */
export const CLIENT_SYNC_BOUNDARY_MS = 14_000;

/** BVA adjacent-below gate from qaBoundarySealCheck (run-5955d9fb) (ms). */
export const ADJACENT_BELOW_BOUNDARY_MS = 13_000;

/** Observed browser/fetch TimeoutError window in live staging repros (ms). */
export const CLIENT_TIMEOUT_MS = 15_000;

/**
 * QA observe/abort window (ms) used in long-sync 16s boundary repros.
 * Still not a success window — sealed under 14s remains required.
 */
export const CLIENT_OBSERVE_MS = 16_000;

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
    `Waiting toward the ${CLIENT_TIMEOUT_MS / 1000}s browser timeout or ${CLIENT_OBSERVE_MS / 1000}s QA observe window is a runtime defect — retry after open-runtime is redeployed, or open Observability / history if an earlier attempt stayed Running.`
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

/** Hub step while still running is the DEF-STG-01 hang signature. */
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

/** True when wall-clock elapsed has reached the QA 16s observe/abort window. */
export function isPastObserveWindow(elapsedMs: number): boolean {
  return !(elapsedMs < CLIENT_OBSERVE_MS);
}
