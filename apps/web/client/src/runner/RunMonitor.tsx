import { useEffect, useRef, useState } from 'react';
import { useGetRunQuery } from '../api/steelApi';
import { isTerminalRun, runStatusLabel } from '../api/runStatus';
import {
  CLIENT_OBSERVE_MS,
  CLIENT_SYNC_BOUNDARY_MS,
  isPastObserveWindow,
  isUnexpectedHubWait,
} from '../api/runSyncBoundary';
import { ApprovalsInbox } from './ApprovalsInbox';

const POLL_CAP = 120;

// Live execution view. Polls only while the run is active, stops on terminal
// states and unmount, and never invents progress for unknown branches.
export function RunMonitor({
  runId,
  onTerminal,
}: {
  runId: string;
  onTerminal: (runId: string) => void;
}) {
  const [done, setDone] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [pastSyncBoundary, setPastSyncBoundary] = useState(false);
  const [pastObserveWindow, setPastObserveWindow] = useState(false);
  const polls = useRef(0);
  const startedAt = useRef(Date.now());
  const query = useGetRunQuery(runId, {
    pollingInterval: done || timedOut ? 0 : 2000,
    skipPollingIfUnfocused: true,
  });
  const run = query.data?.run;

  useEffect(() => {
    polls.current += 1;
    if (polls.current > POLL_CAP) {
      setTimedOut(true);
      return;
    }
    const elapsed = Date.now() - startedAt.current;
    if (elapsed >= CLIENT_SYNC_BOUNDARY_MS) {
      setPastSyncBoundary(true);
    }
    if (isPastObserveWindow(elapsed)) {
      setPastObserveWindow(true);
    }
    if (run && isTerminalRun(run.status) && !done) {
      setDone(true);
      onTerminal(runId);
    }
  }, [run, runId, done, onTerminal]);

  if (query.isLoading) {
    return <p className="status-line">Starting run…</p>;
  }
  if (query.isError) {
    return (
      <p className="status-line">
        <span className="status-bad">Could not load the run. </span>
        <button type="button" className="btn" onClick={() => query.refetch()}>
          Retry
        </button>
      </p>
    );
  }
  if (!run) {
    return null;
  }
  if (timedOut) {
    return (
      <p className="status-line status-warn">
        Monitoring timed out; the run continues on the server — open it from
        history.
      </p>
    );
  }
  const waiting =
    run.status === 'waiting_approval' ||
    run.status === 'waiting_skill_approval';
  const hubWait = isUnexpectedHubWait(run.status, run.current_step);
  const showBoundaryWarn =
    hubWait ||
    (pastSyncBoundary &&
      !isTerminalRun(run.status) &&
      !waiting &&
      run.status !== 'pending_approval');
  return (
    <div>
      <p className="status-line num" role="status">
        {runStatusLabel(run.status)}
        {run.current_step ? ' · ' + run.current_step : ''}
      </p>
      {waiting && (
        <>
          <p className="status-line">The run is waiting for a decision:</p>
          <ApprovalsInbox runId={runId} />
        </>
      )}
      {run.status === 'pending_approval' && (
        <p className="status-line">Waiting for execution approval…</p>
      )}
      {showBoundaryWarn && (
        <p className="status-line status-warn" role="status">
          {hubWait
            ? 'This run is waiting on step “hub”. Staging walkthrough runs should seal locally without a hub dispatch — the request may hang past the 14s sync boundary toward the 16s QA observe window.'
            : pastObserveWindow
              ? `This run is still active past the ${CLIENT_OBSERVE_MS / 1000}s QA observe window. Staging walkthrough runs must seal under 14s — check history or Observability; do not wait for a browser timeout.`
              : 'This run is still active past the 14s sync seal boundary. Check history or Observability if it does not finish shortly.'}
        </p>
      )}
      {!isTerminalRun(run.status) &&
        !waiting &&
        run.status !== 'pending_approval' &&
        !hubWait && <p className="status-line">Running…</p>}
    </div>
  );
}
