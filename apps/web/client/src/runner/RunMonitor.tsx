import { useEffect, useState } from 'react';
import { useGetRunQuery } from '../api/steelApi';
import { isTerminalRun, runStatusLabel } from '../api/runStatus';
import { ApprovalsInbox } from './ApprovalsInbox';

const INITIAL_INTERVAL_MS = 2_000;
const ACTIVE_INTERVAL_MS = 15_000;
const INITIAL_WINDOW_MS = 30_000;

export function isAwaitingRunApproval(status?: string) {
  return status === 'pending_approval' || status === 'waiting_approval' || status === 'waiting_skill_approval';
}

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
  const [pollInterval, setPollInterval] = useState(INITIAL_INTERVAL_MS);
  const query = useGetRunQuery(runId, {
    pollingInterval: done ? 0 : pollInterval,
    skipPollingIfUnfocused: true,
  });
  const run = query.data?.run;

  useEffect(() => {
    const timer = setTimeout(() => setPollInterval(ACTIVE_INTERVAL_MS), INITIAL_WINDOW_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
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
  const waiting = isAwaitingRunApproval(run.status);
  return (
    <div>
      <p className="status-line num" role="status">
        {runStatusLabel(run.status)}{run.current_step ? ' · ' + run.current_step : ''}
      </p>
      {waiting && (
        <>
          <p className="status-line">
            {run.status === 'pending_approval' ? 'Waiting for execution approval…' : 'The run is waiting for a decision:'}
          </p>
          <ApprovalsInbox runId={runId} onDecided={(view) => {
            if (view.run_id === runId) void query.refetch();
          }} />
        </>
      )}
      {!isTerminalRun(run.status) && !waiting && <p className="status-line">Running…</p>}
    </div>
  );
}
