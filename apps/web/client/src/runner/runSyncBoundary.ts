/**
 * Runner UX helpers for the QA long-sync boundary (run-bd9a3d26 / DEF-STG-01).
 */

import { RUN_CREATE_SYNC_BUDGET_MS } from '../api/runSyncBoundary';

export { RUN_CREATE_SYNC_BUDGET_MS };

/** Polls before RunMonitor treats local_running + hub as a stuck boundary. */
export const HUB_STUCK_POLL_THRESHOLD = 3;

export const RUN_CREATE_TIMEOUT_MESSAGE =
  'The run did not start within 14 seconds. Staging agent workflows should seal locally without waiting on the Cloud Run hub — retry after open-runtime is redeployed, or open Observability if a run id already exists.';

export const HUB_STUCK_MESSAGE =
  'This run is stuck at the hub step. Staging open-runtime must seal with execution=staging-local and must not await the health-only Cloud Run hub.';

export function isHubStuckRun(run: {
  status?: string | null;
  current_step?: string | null;
} | null | undefined): boolean {
  if (!run) return false;
  return run.status === 'local_running' && run.current_step === 'hub';
}

/** Map RTK / fetch failures for create-run into an operator-facing message. */
export function createRunErrorMessage(err: unknown): string {
  if (err && typeof err === 'object') {
    const record = err as {
      status?: string | number;
      error?: string;
      data?: { error?: string };
      message?: string;
    };
    if (
      record.status === 'TIMEOUT_ERROR' ||
      /aborted|timeout|TimeoutError/i.test(String(record.error ?? record.message ?? ''))
    ) {
      return RUN_CREATE_TIMEOUT_MESSAGE;
    }
    if (record.data?.error) return String(record.data.error);
    if (typeof record.error === 'string' && record.error.trim()) return record.error;
  }
  if (err instanceof Error && err.message) {
    if (/aborted|timeout|TimeoutError/i.test(err.message)) {
      return RUN_CREATE_TIMEOUT_MESSAGE;
    }
    return err.message;
  }
  return 'Run failed to start.';
}
