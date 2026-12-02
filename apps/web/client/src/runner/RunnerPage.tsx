import { navigate, routeHref, routeSearch } from '../app/router';
import { useEffect, useRef, useState } from 'react';
import type { RunRow } from '../api/contracts';
import { isLocalRun, isTerminalRun, runStatusLabel } from '../api/runStatus';
import { authenticatedFetch, getSession, sessionIsCurrent } from '../auth/session';
import {
  useCreateRunMutation,
  useGetRunQuery,
  useGetWorkflowVersionsQuery,
  useListWorkflowsQuery,
} from '../api/steelApi';
import { InputForm } from './InputForm';
import { validateInputs } from './inputPresentation';
import { isAwaitingRunApproval, RunMonitor } from './RunMonitor';
import { RunnerLogs } from './RunnerLogs';
import { ResultsView, fmtValue } from './ResultsView';
import { DocumentsPanel } from './DocumentsPanel';
import { ApprovalsInbox } from './ApprovalsInbox';
import { HistoryPanel } from './HistoryPanel';
import { WorkspaceAgentSchedule } from './WorkspaceAgentSchedule';
import { forgetPendingStart, manualStartScope, readPendingStart, rememberPendingStart, type PendingManualStart } from './pendingManualStart';
import './runner.css';

type ReviewedRun = { workflow_id: string; version: number; inputs: Record<string, unknown> };
type RunSubmission = { body: string; key?: string; sending: boolean; acknowledged?: boolean };
type RunnerPageProps = { platformObservability?: boolean; idempotentStarts?: boolean; asyncStarts?: boolean };

export function RunnerPage(props: RunnerPageProps) {
  const location = useRef({ href: window.location.href, sequence: 0 });
  const [navigation, setNavigation] = useState(() => ({ search: routeSearch(), sequence: 0 }));
  useEffect(() => {
    const onChange = () => {
      const href = window.location.href;
      if (href === location.current.href) return;
      const sequence = location.current.sequence + 1;
      location.current = { href, sequence };
      setNavigation({ search: routeSearch(), sequence });
    };
    window.addEventListener('popstate', onChange);
    window.addEventListener('hashchange', onChange);
    onChange();
    return () => {
      window.removeEventListener('popstate', onChange);
      window.removeEventListener('hashchange', onChange);
    };
  }, []);
  // A navigation can change the actual URL before its browser event arrives.
  const isCurrentLocation = () => navigation.sequence === location.current.sequence &&
    window.location.href === location.current.href;
  const replaceLocation = (runId?: string) => {
    if (!isCurrentLocation()) return;
    const query = runId ? new URLSearchParams({ run: runId }) : undefined;
    history.replaceState(history.state, '', routeHref('runner', query));
    location.current.href = window.location.href;
  };
  return <RunnerView key={navigation.sequence} {...props} search={navigation.search}
    isCurrentLocation={isCurrentLocation} replaceLocation={replaceLocation} />;
}

// Guided sequence: select → inputs → review → execution → results →
// document, with history and approvals alongside. Reusing inputs opens a
// new review and requires the user to start execution.
function RunnerView({ platformObservability = true, idempotentStarts = false, asyncStarts = false,
  search, isCurrentLocation, replaceLocation }: RunnerPageProps & {
    search: URLSearchParams; isCurrentLocation: () => boolean; replaceLocation: (runId?: string) => void;
  }) {
  const scope = manualStartScope(getSession());
  const [pending, setPending] = useState(() => readPendingStart(scope));
  const [workflowId, setWorkflowId] = useState(() => search.get('workflow') ?? pending?.workflowId ?? '');
  const [version, setVersion] = useState<number | null>(() => {
    const value = Number(search.get('version'));
    if (Number.isSafeInteger(value) && value > 0) return value;
    return pending && workflowId === pending.workflowId ? pending.version : null;
  });
  const [inputValues, setInputValues] = useState<Record<string, unknown>>({});
  const [inputErrors, setInputErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState<ReviewedRun | null>(null);
  const submission = useRef<RunSubmission | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [visited, setVisited] = useState<string[]>([]);
  const [viewingRunId, setViewingRunId] = useState<string | null>(() => search.get('run'));
  const [receiptRunId, setReceiptRunId] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [findingPrevious, setFindingPrevious] = useState(false);
  const [separateRunKey, setSeparateRunKey] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const retryingReview = pending && submitted && submission.current?.key === pending.key &&
    submission.current.body === JSON.stringify(submitted);
  const unresolved = pending && !retryingReview ? pending : null;

  const published = useListWorkflowsQuery('published', { skip: !!viewingRunId });
  const publishedWorkflows = new Map(
    (published.data?.workflows ?? []).map((workflow) => [workflow.workflow_id, workflow]),
  );
  const versions = useGetWorkflowVersionsQuery(workflowId, {
    skip: !workflowId || !!viewingRunId,
  });
  const pubVersions = (versions.currentData?.versions ?? []).filter(
    (v) => v.status === 'published',
  );
  const effectiveVersion = version ?? pubVersions[0]?.version ?? null;
  const def =
    pubVersions.find((v) => v.version === effectiveVersion)?.definition ?? null;
  const [createRun, createState] = useCreateRunMutation();
  const liveRun = useGetRunQuery(runId ?? '', { skip: !runId });
  const findingRunDetails = receiptRunId !== null && receiptRunId === viewingRunId;
  const viewing = useGetRunQuery(viewingRunId ?? '', { skip: !viewingRunId, ...(findingRunDetails && { pollingInterval: 1_000 }) });
  const runRecorded = Boolean(viewing.currentData?.run);
  const detailsMayBePending = viewing.error && 'status' in viewing.error && viewing.error.status === 404;
  const stopReceiptPolling = runRecorded || (viewing.isError && !detailsMayBePending);
  useEffect(() => {
    if (!findingRunDetails) return;
    if (stopReceiptPolling) {
      setReceiptRunId(null);
      return;
    }
    const timer = setTimeout(() => setReceiptRunId(null), 5_000);
    return () => clearTimeout(timer);
  }, [findingRunDetails, stopReceiptPolling]);

  const viewRun = (id: string) => {
    if (!isCurrentLocation()) return;
    setViewingRunId(id);
    setRunId(null);
    replaceLocation(id);
  };

  const pickWorkflow = (id: string) => {
    setWorkflowId(id);
    setVersion(null);
    setInputErrors({});
    setRunId(null);
    setViewingRunId(null);
    setSubmitted(null);
    submission.current = null;
    setInputValues({});
    setRunError(null);
  };

  const prepareAgain = (run: RunRow, values: Record<string, unknown>) => {
    pickWorkflow(run.workflow_id);
    setVersion(run.version);
    setInputValues(values);
    setVisited([]);
  };

  const review = () => {
    if (!isCurrentLocation() || !def || effectiveVersion === null || unresolved || submission.current?.sending) {
      return;
    }
    const { values, errors } = validateInputs(def, inputValues);
    setInputErrors(errors);
    setRunError(null);
    const valid = Object.keys(errors).length === 0;
    if (valid && submission.current?.acknowledged) submission.current = null;
    if (valid) setVersion(effectiveVersion);
    setSubmitted(valid ? {workflow_id: workflowId, version: effectiveVersion, inputs: values} : null);
  };

  const start = async (request: ReviewedRun, recoveryKey?: string) => {
    if (!isCurrentLocation() || submission.current?.sending) return;
    const body = JSON.stringify(request);
    const attempt = submission.current?.body === body ? submission.current : { body, sending: false, key: recoveryKey };
    if (attempt.acknowledged || (pending && pending.key !== attempt.key)) return;
    submission.current = attempt;
    attempt.sending = true;
    setRunError(null);
    const epoch = getSession().epoch;
    try {
      if (idempotentStarts) attempt.key ??= crypto.randomUUID();
      if (attempt.key) {
        const saved: PendingManualStart = { key: attempt.key, workflowId: request.workflow_id, version: request.version,
          emptyInputs: Object.keys(request.inputs).length === 0 };
        rememberPendingStart(scope, saved);
        setPending(saved);
      }
      const view = await createRun({...request,
        ...(attempt.key ? {idempotencyKey: attempt.key} : {}),
        ...(attempt.key && asyncStarts ? {respondAsync: true} : {}),
      }).unwrap();
      if (!mounted.current || !isCurrentLocation() || !sessionIsCurrent(epoch)) return;
      if (!view.run_id) throw new Error('The Runtime did not confirm a run ID.');
      attempt.acknowledged = true;
      if (attempt.key) forgetPendingStart(scope, attempt.key);
      setPending(null);
      setSubmitted(null);
      setRunId(view.run_id);
      setVisited((view as { visited?: string[] }).visited ?? []);
      setViewingRunId(null);
      replaceLocation(view.run_id);
      // The live-run query starts itself once runId is set; never refetch
      // here — the subscription does not exist yet (RTK error #38).
    } catch (err) {
      if (!mounted.current || !isCurrentLocation() || !sessionIsCurrent(epoch)) return;
      const message =
        err && typeof err === 'object' && 'data' in err
          ? String(
              (err as { data?: { error?: string } }).data?.error ??
                'Run failed to start.',
            )
          : err instanceof Error
            ? err.message
            : 'Run failed to start.';
      setRunError(message);
    } finally {
      attempt.sending = false;
    }
  };

  const allowSeparateRun = () => {
    if (!isCurrentLocation() || !unresolved || separateRunKey !== unresolved.key || findingPrevious || submission.current?.sending) return;
    forgetPendingStart(scope, unresolved.key);
    submission.current = null;
    setPending(null);
    setSeparateRunKey(null);
    setRunError(null);
  };

  const findPreviousRun = async () => {
    if (!isCurrentLocation() || !unresolved || findingPrevious) return;
    const epoch = getSession().epoch;
    setFindingPrevious(true);
    setRunError(null);
    try {
      const response = await authenticatedFetch('/api/runs/submission', {
        headers: { 'Idempotency-Key': unresolved.key },
      });
      if (response.status === 404) throw new Error('No previous run could be confirmed. Check Run history or try again.');
      if (!response.ok) throw new Error('Could not check the previous start. Try again.');
      const receipt = await response.json().catch(() => null);
      if (!mounted.current || !isCurrentLocation() || !sessionIsCurrent(epoch)) return;
      if (typeof receipt?.run_id !== 'string' || !receipt.run_id || receipt.workflow_id !== unresolved.workflowId ||
          receipt.version !== unresolved.version) throw new Error('Could not verify the previous run. Check Run history.');
      forgetPendingStart(scope, unresolved.key);
      setPending(null);
      submission.current = null;
      setReceiptRunId(receipt.run_id);
      viewRun(receipt.run_id);
    } catch (error) {
      if (mounted.current && isCurrentLocation() && sessionIsCurrent(epoch)) {
        setRunError(error instanceof Error ? error.message : 'Could not check the previous start. Try again.');
      }
    } finally {
      if (mounted.current && isCurrentLocation() && sessionIsCurrent(epoch)) setFindingPrevious(false);
    }
  };

  const activeRun = liveRun.currentData?.run;
  const liveStatus = activeRun?.status;
  const terminal = !!liveStatus && isTerminalRun(liveStatus);
  const policy = (def?.policy ?? {}) as { execution_approval?: string };

  if (viewingRunId) {
    const run = viewing.currentData?.run;
    const local = run && isLocalRun(run.status);
    const startNew = () => {
      if (!isCurrentLocation()) return;
      setViewingRunId(null);
      setReceiptRunId(null);
      replaceLocation();
    };
    return <div className="page-pad runner runner-detail">
      <div className="runner-detail-header">
        <div>
          <h1>{run?.workflow_id ?? 'Run details'}</h1>
          <p>{run ? `Version ${run.version} · ${local ? 'Local agent' : 'Cloud runtime'}` : viewingRunId}</p>
        </div>
        <div className="runner-detail-actions">
          <button type="button" className="btn" onClick={startNew}>New run</button>
          {platformObservability && <ObserveRunLink runId={viewingRunId} primary />}
        </div>
      </div>
      {findingRunDetails && !run && !stopReceiptPolling && <p role="status">The start was recorded. Waiting for run details…</p>}
      {viewing.isError && (!findingRunDetails || stopReceiptPolling) && <p role="alert">Could not load this run. <button type="button" className="btn" onClick={viewing.refetch}>Retry</button></p>}
      {!run && !viewing.isError && !findingRunDetails && <p role="status">Loading run…</p>}
      {run && <section aria-label="Run details" className="section-card runner-run-summary">
        <div className="runner-run-heading">
          <h2>Execution</h2>
          <span className="runner-status" data-status={run.status}>{runStatusLabel(run.status)}</span>
        </div>
        <dl>
          <dt>Run ID</dt><dd>{run.run_id}</dd>
          {run.updated_at && <><dt>Last update</dt><dd>{new Date(run.updated_at).toLocaleString()}</dd></>}
        </dl>
        {local && platformObservability && <p>Step events and provider logs are available in Observability.</p>}
        {!local && <ViewingRun run={run} onPrepare={(saved, values) => {startNew(); prepareAgain(saved, values);}} />}
        {local && !isTerminalRun(run.status) && <RunMonitor key={run.run_id} runId={run.run_id} onTerminal={() => viewing.refetch()} />}
      </section>}
      {run && platformObservability && <RunnerLogs key={run.run_id} runId={run.run_id} />}
    </div>;
  }

  return (
    <div className="page-pad runner">
      <h1>Workflow Runner</h1>
      <p className="page-sub">Start a published workflow or review a previous run.</p>

      <div className="runner-workspace">
      <div className="runner-workspace-main">
      {unresolved && <section aria-label="Unconfirmed workflow start" className="section-card">
        <h2>Unconfirmed workflow start</h2>
        <p>The Runtime may have accepted {unresolved.workflowId} v{unresolved.version}.</p>
        {unresolved.emptyInputs && idempotentStarts ? <>
          <p>Retry this request to recover the run without starting a duplicate.</p>
          <button type="button" className="btn btn-primary" disabled={createState.isLoading} onClick={() => void start({
            workflow_id: unresolved.workflowId, version: unresolved.version, inputs: {},
          }, unresolved.key)}>Retry previous start</button>
        </> : <>
          <p>Look up the original run or check Run history before starting another run.</p>
          <button type="button" className="btn btn-primary" disabled={findingPrevious} onClick={() => void findPreviousRun()}>
            {findingPrevious ? 'Finding run…' : 'Find previous run'}
          </button>
        </>}
        {workflowId !== unresolved.workflowId && <button type="button" className="btn" disabled={createState.isLoading || findingPrevious}
          onClick={() => pickWorkflow(unresolved.workflowId)}>Open workflow history</button>}
        {separateRunKey === unresolved.key ? (
          <div role="group" aria-label="Confirm separate run">
            <p>The earlier start may still run. Starting a separate run could execute this workflow twice.</p>
            <button type="button" className="btn" onClick={() => setSeparateRunKey(null)}>Keep recovery</button>
            <button type="button" className="btn" disabled={createState.isLoading || findingPrevious}
              onClick={allowSeparateRun}>Confirm separate run</button>
          </div>
        ) : (
          <button type="button" className="btn" disabled={createState.isLoading || findingPrevious}
            onClick={() => setSeparateRunKey(unresolved.key)}>Start a separate run</button>
        )}
        {runError && <p className="status-bad" role="alert">{runError}</p>}
      </section>}
      <section aria-label="Select workflow" className="section-card">
        <h2>New run</h2>
        {published.isLoading && <p role="status">Loading published workflows…</p>}
        {published.isError && (
          <p role="alert">Could not load published workflows. <button type="button" className="btn" onClick={published.refetch}>Retry</button></p>
        )}
        {published.isSuccess && publishedWorkflows.size === 0 && (
          <div className="runner-workflow-empty">
            <p>Publish a workflow in Creator to start a run.</p>
            <a className="btn btn-primary" href={routeHref('creator')} onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              navigate('creator');
            }}>Open Creator</a>
          </div>
        )}
        {publishedWorkflows.size > 0 && (
          <div className="field">
            <span>
              <label htmlFor="runner-workflow">Workflow</label>
            </span>
            <select
              id="runner-workflow"
              disabled={createState.isLoading}
              value={workflowId}
              onChange={(e) => pickWorkflow(e.target.value)}
            >
              <option value="">Select…</option>
              {[...publishedWorkflows.values()].map((workflow) => (
                <option key={workflow.workflow_id} value={workflow.workflow_id}>
                  {workflow.name || workflow.workflow_id}
                </option>
              ))}
            </select>
          </div>
        )}
        {version !== null && versions.isSuccess && !def && (
          <div className="status-line" role="alert">
            Version {version} is not available to run.
            {pubVersions.length > 0 && <button type="button" className="btn" onClick={() => setVersion(null)}>Use latest published version</button>}
          </div>
        )}
        {def && (
          <>
            <div className="field">
              <span>
                <label htmlFor="runner-version">Published version</label>
              </span>
              <select
                id="runner-version"
                disabled={createState.isLoading}
                value={effectiveVersion ?? ''}
                onChange={(e) => { setVersion(Number(e.target.value)); setSubmitted(null); setRunError(null); }}
              >
                {pubVersions.map((v) => (
                  <option key={v.version} value={v.version}>
                    v{v.version}
                  </option>
                ))}
              </select>
            </div>
            <p className="status-line">
              {def.name ?? workflowId} · {(def.inputs ?? []).length} inputs
              {policy.execution_approval && policy.execution_approval !== 'none'
                ? ' · runs need execution approval'
                : ' · runs start immediately'}
            </p>
          </>
        )}
      </section>

      {import.meta.env.VITE_STEEL_CLOUD === '1' && def && effectiveVersion && !viewingRunId && (
        <WorkspaceAgentSchedule key={workflowId} workflowId={workflowId} version={effectiveVersion}
          requiresInputs={(def.inputs ?? []).some((input) => input.required)} onViewRun={viewRun} />
      )}

      {def && !viewingRunId && (
        <section aria-label="Project inputs" className="section-card">
          <h2>Inputs</h2>
          <InputForm
            def={def}
            values={inputValues}
            onChange={(v) => {
              setInputValues(v);
              setSubmitted(null);
            }}
            errors={inputErrors}
            disabled={createState.isLoading}
          />
          <button type="button" className="btn btn-primary" onClick={review} disabled={createState.isLoading || Boolean(unresolved)}>
            Review inputs
          </button>
        </section>
      )}

      {def && submitted && !viewingRunId && (
        <section aria-label="Review inputs" className="section-card">
          <h2>Review and start</h2>
          <table className="grid">
            <thead>
              <tr>
                <th>Input</th>
                <th>Value</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(submitted.inputs).map(([k, v]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td className="num">{fmtValue(v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {runError && (
            <p className="status-bad" role="alert">
              {runError}
            </p>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={createState.isLoading || Boolean(unresolved)}
            onClick={() => void start(submitted)}
          >
            {createState.isLoading ? 'Starting…' : retryingReview && runError ? 'Retry start' : 'Start run'}
          </button>
        </section>
      )}

      {runId && !viewingRunId && (
        <section aria-label="Execution" className="section-card">
          <h2>Execution</h2>
          {platformObservability && <ObserveRunLink runId={runId} />}
          <RunMonitor key={runId} runId={runId} onTerminal={() => liveRun.refetch()} />
        </section>
      )}

      {runId && terminal && activeRun && !viewingRunId && (
        <>
          <section aria-label="Results" className="section-card">
            <h2>Results</h2>
            <ResultsView run={activeRun} visited={visited} />
          </section>
          <section aria-label="Document" className="section-card">
            <h2>Customer document</h2>
            <DocumentsPanel runId={runId} active={false} />
          </section>
        </>
      )}
      {runId && platformObservability && <RunnerLogs key={runId} runId={runId} />}

      </div>
      <aside className="runner-workspace-sidebar">
      {workflowId && <section aria-label="Run history" className="section-card">
        <h2>Run history</h2>
        <HistoryPanel
          workflowId={workflowId}
          selectedRunId={viewingRunId ?? runId}
          onSelect={viewRun}
        />
      </section>}

      <ApprovalsInbox workspace excludeRunId={isAwaitingRunApproval(liveStatus) ? runId ?? undefined : undefined} />
      </aside>
      </div>
    </div>
  );
}

function savedInputs(run: RunRow): Record<string, unknown> | undefined {
  const inputs = run.snapshot?.inputs ?? run.inputs;
  return inputs && typeof inputs === 'object' && !Array.isArray(inputs)
    ? inputs as Record<string, unknown>
    : undefined;
}

function ViewingRun({ run, onPrepare }: {
  run: RunRow;
  onPrepare: (run: RunRow, values: Record<string, unknown>) => void;
}) {
  if (!isTerminalRun(run.status)) {
    return <RunMonitor key={run.run_id} runId={run.run_id} onTerminal={() => {}} />;
  }
  const inputs = savedInputs(run);
  return (
    <>
      <ResultsView run={run} />
      {inputs && (
        <button type="button" className="btn" onClick={() => onPrepare(run, inputs)}>Review saved inputs for a new run</button>
      )}
      <h3>Documents</h3>
      <DocumentsPanel runId={run.run_id} active={false} />
    </>
  );
}

function ObserveRunLink({ runId, primary = false }: { runId: string; primary?: boolean }) {
  const query = new URLSearchParams({ run: runId });
  return <a className={primary ? 'btn btn-primary' : 'btn'} href={routeHref('observability', query)} onClick={(event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    navigate('observability', query);
  }}>Inspect in Observability</a>;
}
