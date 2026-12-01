import { useEffect, useState } from 'react';
import { useGetRunQuery } from '../api/steelApi';
import { isTerminalRun, runStatusLabel } from '../api/runStatus';
import { ApprovalsInbox } from './ApprovalsInbox';

const INITIAL_INTERVAL_MS = 2_000;
const ACTIVE_INTERVAL_MS = 15_000;
const INITIAL_WINDOW_MS = 30_000;
const DECISION_WINDOW_MS = 12_000;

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
  const [checkingDecision, setCheckingDecision] = useState(false);
  const query = useGetRunQuery(runId, {
    pollingInterval: done ? 0 : checkingDecision ? INITIAL_INTERVAL_MS : pollInterval,
    skipPollingIfUnfocused: done || !checkingDecision,
    refetchOnFocus: !done,
    refetchOnReconnect: !done,
  });
  const run = query.data?.run;

  useEffect(() => {
    const timer = setTimeout(() => setPollInterval(ACTIVE_INTERVAL_MS), INITIAL_WINDOW_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!checkingDecision || done) return;
    const timer = setTimeout(() => setCheckingDecision(false), DECISION_WINDOW_MS);
    return () => clearTimeout(timer);
  }, [checkingDecision, done]);

  useEffect(() => {
    if (run && isTerminalRun(run.status) && !done) {
      setDone(true);
      onTerminal(runId);
    }
  }, [run, runId, done, onTerminal]);

  if (query.isLoading) {
    return <p className="status-line">Starting run…</p>;
  }
  if (!run && !query.isError) return null;
  const waiting = isAwaitingRunApproval(run?.status);
  return (
    <div>
      {query.isError && <p className="status-line" role="status">
        <span className="status-bad">{run ? 'Could not refresh the run. Its last known status is shown.' : 'Could not load the run.'} </span>
        <button type="button" className="btn" onClick={() => void query.refetch()}>Retry</button>
      </p>}
      {run && <p className="status-line num" role="status">
        {runStatusLabel(run.status)}{run.current_step ? ' · ' + run.current_step : ''}
      </p>}
      {run && waiting && (
        <>
          {checkingDecision ? <p className="status-line" role="status">Decision recorded. Checking run status…</p> :
            <p className="status-line">{run.status === 'pending_approval' ? 'Waiting for execution approval…' : 'The run is waiting for a decision.'}</p>}
          <ApprovalsInbox runId={runId} onDecided={(view) => {
            if (view.run_id === runId) {
              setCheckingDecision(true);
              void query.refetch();
            }
          }} />
        </>
      )}
      {run && !isTerminalRun(run.status) && !waiting && <p className="status-line">Running…</p>}
    </div>
  );
}
