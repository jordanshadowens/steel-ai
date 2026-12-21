import { useEffect, useState } from 'react';
import type { RunRow } from '../api/contracts';
import { isTerminalRun, runStatusLabel } from '../api/runStatus';
import { useGetRunQuery, useListRunsQuery } from '../api/steelApi';
import { useAppSelector } from '../store/hooks';
import { fmtValue } from '../runner/ResultsView';
import { runtime } from '../observability/cloud';
import {
  fetchEvaluationTransactions,
  type EvaluationTransaction,
} from '../observability/evaluationTransactionsApi';
import {
  findMatchingTransaction,
  recordedCost,
  recordedLatencyMs,
  recordedNumber,
} from '../observability/productionEvidence';
import { END_NODE_ID } from './adapter';
import { latestRun, useWorkflowRun } from './workflowRun';

type LogEntry = {
  id?: string | number;
  step_id?: string | null;
  status?: string;
  level?: string;
  message?: string;
  completion?: string;
  result_excerpt?: string;
  duration_ms?: number;
  usage?: { tokens?: number; input_tokens?: number; output_tokens?: number };
  evidence?: { result?: string; reason?: string; outputs?: unknown };
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function formatJson(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function tokenCount(source: Record<string, unknown> | undefined): number | null {
  if (!source) return null;
  const total = recordedNumber(source, ['total_tokens', 'tokens', 'token_count', 'tokenCount']);
  if (total !== null) return total;
  const input = recordedNumber(source, ['input_tokens', 'inputTokens', 'prompt_tokens']);
  const output = recordedNumber(source, ['output_tokens', 'outputTokens', 'completion_tokens']);
  if (input === null && output === null) return null;
  return (input ?? 0) + (output ?? 0);
}

export function useRunDetails(workflowId: string, preferredRunId: string | null) {
  const runs = useListRunsQuery(
    workflowId ? { workflow_id: workflowId } : undefined,
    { skip: !workflowId, pollingInterval: 5000 },
  );
  const listed = latestRun(
    (runs.data?.runs ?? []).filter((run) => !workflowId || run.workflow_id === workflowId),
    preferredRunId,
  );
  const runId = preferredRunId || listed?.run_id || '';
  const detail = useGetRunQuery(runId, {
    skip: !runId,
    pollingInterval: listed && isTerminalRun(listed.status) ? 0 : runId ? 2500 : 0,
  });
  const run = detail.data?.run ?? listed;
  return {
    runId,
    run,
    loading: Boolean(workflowId) && (runs.isLoading || (Boolean(runId) && detail.isLoading && !run)),
    error: runs.isError || detail.isError,
    retry: () => {
      void runs.refetch();
      if (runId) void detail.refetch();
    },
  };
}

function useRunLogs(runId: string, active: boolean) {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setLogs([]);
    setFailed(false);
    if (!runId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      let done = true;
      try {
        const result = await runtime<{ run: RunRow; logs?: LogEntry[] }>(
          '/runs/' + encodeURIComponent(runId) + '?logs=1',
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setLogs(Array.isArray(result.logs) ? result.logs : []);
        setFailed(false);
        done = isTerminalRun(result.run.status);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
      if (!done && !controller.signal.aborted) timer = setTimeout(load, 3000);
    }
    void load();
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [runId, active]);
  return { logs, failed };
}

function useLinkedTransaction(runId: string) {
  const [transaction, setTransaction] = useState<EvaluationTransaction | undefined>();
  useEffect(() => {
    setTransaction(undefined);
    if (!runId) return;
    const controller = new AbortController();
    fetchEvaluationTransactions(controller.signal)
      .then((transactions) => {
        if (!controller.signal.aborted) setTransaction(findMatchingTransaction(transactions, [runId]));
      })
      .catch(() => {
        // Evaluation data is optional. Run details still come from the run record.
      });
    return () => controller.abort();
  }, [runId]);
  return transaction;
}

function elapsedMs(run: RunRow): number | null {
  if (!run.created_at || !run.updated_at || !isTerminalRun(run.status)) return null;
  const start = Date.parse(run.created_at);
  const end = Date.parse(run.updated_at);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return end - start;
}

export function runUsage(
  run: RunRow,
  logs: LogEntry[],
  transaction?: EvaluationTransaction,
): { tokens: number | null; cost: number | null; latency: number | null; latencyLabel: string } {
  const row = run as Record<string, unknown>;
  const snapshot = asRecord(run.snapshot);
  const usage = asRecord(row.usage) ?? asRecord(snapshot?.usage);
  let tokens = tokenCount(row) ?? tokenCount(snapshot) ?? tokenCount(usage);
  if (tokens === null) {
    const logged = logs.flatMap((entry) => {
      const count = entry.usage?.tokens ?? (
        entry.usage && (entry.usage.input_tokens !== undefined || entry.usage.output_tokens !== undefined)
          ? (entry.usage.input_tokens ?? 0) + (entry.usage.output_tokens ?? 0)
          : undefined
      );
      return typeof count === 'number' && Number.isFinite(count) ? [count] : [];
    });
    if (logged.length) tokens = logged.reduce((sum, value) => sum + value, 0);
  }
  if (tokens === null && transaction) {
    const input = transaction.input_tokens;
    const output = transaction.output_tokens;
    if (typeof input === 'number' || typeof output === 'number') {
      tokens = (typeof input === 'number' ? input : 0) + (typeof output === 'number' ? output : 0);
    }
  }

  const cost = recordedCost(row)
    ?? recordedCost(snapshot)
    ?? recordedCost(usage)
    ?? (typeof transaction?.cost_usd === 'number' ? transaction.cost_usd : null);

  const recorded = recordedLatencyMs(row) ?? recordedLatencyMs(snapshot);
  const linkedLatency = transaction
    ? (Number.isFinite(transaction.first_answer_ms) ? transaction.first_answer_ms : transaction.time_ms)
    : null;
  const elapsed = elapsedMs(run);
  const latency = recorded ?? (typeof linkedLatency === 'number' && Number.isFinite(linkedLatency) ? linkedLatency : null) ?? elapsed;
  const latencyLabel = recorded !== null || (linkedLatency !== null && linkedLatency !== undefined)
    ? 'Latency'
    : 'Latency (elapsed time)';

  return { tokens, cost, latency, latencyLabel };
}

export function RunMetrics({ runId, run }: { runId: string; run: RunRow }) {
  const { logs } = useRunLogs(runId, isTerminalRun(run.status));
  const transaction = useLinkedTransaction(runId);
  const usage = runUsage(run, logs, transaction);
  return (
    <dl className="run-metrics" aria-label="Token use, estimated cost, and latency">
      <div>
        <dt>Token use</dt>
        <dd className="num">{usage.tokens === null ? 'Not recorded' : usage.tokens.toLocaleString('en-US')}</dd>
      </div>
      <div>
        <dt>Estimated cost</dt>
        <dd className="num">
          {usage.cost === null
            ? 'Not recorded'
            : '$' + usage.cost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 })}
        </dd>
      </div>
      <div>
        <dt>{usage.latencyLabel}</dt>
        <dd className="num">{usage.latency === null ? 'Not recorded' : `${Math.round(usage.latency).toLocaleString('en-US')} ms`}</dd>
      </div>
    </dl>
  );
}

function ValueTable({ values, empty }: { values: Record<string, unknown>; empty: string }) {
  const entries = Object.entries(values);
  if (entries.length === 0) return <p className="status-line">{empty}</p>;
  return (
    <table className="grid">
      <thead><tr><th>Name</th><th>Value</th></tr></thead>
      <tbody>
        {entries.map(([key, value]) => (
          <tr key={key}>
            <td>{key}</td>
            <td className="num last-run-value">{fmtValue(value)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Latest run details for the selected node, shown in the LAST RUN tab. */
export function LastRunPanel({ stepId, stepName }: { stepId: string | null; stepName: string }) {
  const { sessionRunId, setTestRunOpen } = useWorkflowRun();
  const editor = useAppSelector((s) => s.workflowEditor);
  const workflowId = editor.draft?.workflow_id.trim() || editor.openWorkflowId || '';
  const details = useRunDetails(workflowId, sessionRunId);
  const run = details.run;
  const runId = run?.run_id ?? '';
  const { logs, failed: logsFailed } = useRunLogs(runId, run ? isTerminalRun(run.status) : true);
  const transaction = useLinkedTransaction(runId);

  if (!workflowId) {
    return <p className="studio-guide">Save this workflow to see its runs. Then use Test Run in the header.</p>;
  }
  if (details.loading) return <p role="status">Loading the latest run…</p>;
  if (details.error && !run) {
    return (
      <p role="alert" className="status-bad">
        Could not load the latest run.{' '}
        <button type="button" className="btn" onClick={details.retry}>Retry</button>
      </p>
    );
  }
  if (!run) {
    return (
      <div className="studio-guide">
        <strong>No runs yet.</strong>
        <p>Use Test Run in the header to try this workflow. Inputs, responses, failures, token use, estimated cost, and latency will appear here.</p>
        <button type="button" className="btn btn-primary" onClick={() => setTestRunOpen(true)}>Open Test Run</button>
      </div>
    );
  }

  const snapshot = asRecord(run.snapshot) ?? {};
  const inputs = asRecord(snapshot.inputs) ?? asRecord(run.inputs) ?? {};
  const outputs = asRecord(snapshot.outputs) ?? asRecord(run.outputs) ?? {};
  const stepOutputs = asRecord(snapshot.stepOutputs) ?? {};
  const error = (typeof snapshot.error === 'string' ? snapshot.error : null) ?? run.error ?? null;
  const failed = run.status === 'failed' || run.status === 'local_failed' || Boolean(error);
  const nodeKey = stepId === END_NODE_ID ? null : stepId;
  const nodeOutput = nodeKey && Object.prototype.hasOwnProperty.call(stepOutputs, nodeKey)
    ? stepOutputs[nodeKey]
    : undefined;
  const nodeLogs = nodeKey
    ? logs.filter((entry) => entry.step_id === nodeKey)
    : logs.filter((entry) => entry.level === 'error' || entry.status === 'step_failed');
  const usage = runUsage(run, logs, transaction);

  return (
    <div className="last-run">
      <div className="last-run-status">
        <span className="runner-status" data-status={run.status}>{runStatusLabel(run.status)}</span>
        <span className="status-line num">v{run.version} · {run.run_id}</span>
      </div>
      {run.created_at && <p className="status-line">Started {new Date(run.created_at).toLocaleString()}</p>}
      {!isTerminalRun(run.status) && <p role="status">This run is still in progress. Details update as it finishes.</p>}

      <dl className="run-metrics" aria-label="Token use, estimated cost, and latency">
        <div>
          <dt>Token use</dt>
          <dd className="num">{usage.tokens === null ? 'Not recorded' : usage.tokens.toLocaleString('en-US')}</dd>
        </div>
        <div>
          <dt>Estimated cost</dt>
          <dd className="num">
            {usage.cost === null
              ? 'Not recorded'
              : '$' + usage.cost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 })}
          </dd>
        </div>
        <div>
          <dt>{usage.latencyLabel}</dt>
          <dd className="num">{usage.latency === null ? 'Not recorded' : `${Math.round(usage.latency).toLocaleString('en-US')} ms`}</dd>
        </div>
      </dl>

      <section aria-label="Run inputs">
        <h3>Inputs</h3>
        <ValueTable values={inputs} empty="No inputs were recorded for this run." />
      </section>

      <section aria-label="Run response">
        <h3>Response</h3>
        <ValueTable values={outputs} empty="No workflow outputs were recorded for this run." />
      </section>

      <section aria-label={`Last run for ${stepName}`}>
        <h3>This step: {stepName}</h3>
        {stepId === END_NODE_ID ? (
          <p className="status-line">Finish shows the workflow response above.</p>
        ) : nodeOutput !== undefined ? (
          <pre className="dump num">{formatJson(nodeOutput)}</pre>
        ) : (
          <p className="status-line">No separate output was recorded for this step.</p>
        )}
        {nodeLogs.length > 0 && (
          <ul className="last-run-events">
            {nodeLogs.slice(-8).map((entry, index) => (
              <li key={String(entry.id ?? index)} data-level={entry.level}>
                <strong>{entry.status ? entry.status.replaceAll('_', ' ') : entry.level ?? 'Event'}</strong>
                {entry.message ? ` · ${entry.message}` : ''}
                {entry.result_excerpt ? ` · ${entry.result_excerpt}` : ''}
                {typeof entry.duration_ms === 'number' ? ` · ${Math.round(entry.duration_ms)} ms` : ''}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Run failures">
        <h3>Failures</h3>
        {failed ? (
          <p className="status-bad" role="alert">{error || `The run ended with status ${runStatusLabel(run.status)}.`}</p>
        ) : (
          <p className="status-line">{isTerminalRun(run.status) ? 'No failure was recorded for this run.' : 'No failure has been recorded yet.'}</p>
        )}
        {nodeKey && nodeLogs.some((entry) => entry.level === 'error' || entry.status === 'step_failed') && (
          <p className="status-bad">This step recorded an error. See its events above.</p>
        )}
      </section>

      {logsFailed && <p className="status-line">Step logs could not be loaded. The run record above is still shown.</p>}
      {transaction?.response && (
        <section aria-label="Linked evaluation response">
          <h3>Linked evaluation response</h3>
          <pre className="dump">{transaction.response}</pre>
        </section>
      )}
    </div>
  );
}
