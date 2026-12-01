import { useEffect, useState } from 'react';
import { useGetRunQuery } from '../api/steelApi';
import { isTerminalRun, runStatusLabel } from '../api/runStatus';
import { ApprovalsInbox } from './ApprovalsInbox';

const INITIAL_INTERVAL_MS = 2_000;
const ACTIVE_INTERVAL_MS = 15_000;
const INITIAL_WINDOW_MS = 30_000;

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
  const waiting =
    run.status === 'waiting_approval' ||
    run.status === 'waiting_skill_approval';
  return (
    <div>
      <p className="status-line num" role="status">
        {runStatusLabel(run.status)}{run.current_step ? ' · ' + run.current_step : ''}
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
      {!isTerminalRun(run.status) &&
        !waiting &&
        run.status !== 'pending_approval' && (
          <p className="status-line">Running…</p>
        )}
    </div>
  );
}
