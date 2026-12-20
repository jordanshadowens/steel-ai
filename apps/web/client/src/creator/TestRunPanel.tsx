import { useEffect, useMemo, useRef, useState } from 'react';
import type { WorkflowDefinition } from '../api/contracts';
import { isTerminalRun, runStatusLabel } from '../api/runStatus';
import {
  useCreateRunMutation,
  useGetRunQuery,
  useGetWorkflowVersionsQuery,
} from '../api/steelApi';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { isDirty, selectStep } from '../store/workflowEditor';
import { END_NODE_ID } from './adapter';
import { InputForm } from '../runner/InputForm';
import { validateInputs } from '../runner/inputPresentation';
import { RunnerLogs } from '../runner/RunnerLogs';
import { ResultsView, fmtValue } from '../runner/ResultsView';
import { ApprovalsInbox } from '../runner/ApprovalsInbox';
import '../runner/runner.css';
import { useWorkflowRun } from './workflowRun';
import { RunMetrics, useRunDetails } from './LastRunPanel';

function errorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'data' in err) {
    const data = (err as { data?: { error?: string; message?: string } }).data;
    if (data?.error) return String(data.error);
    if (data?.message) return String(data.message);
  }
  if (err instanceof Error && err.message) return err.message;
  return 'The test run could not start. Check the workflow and try again.';
}

/**
 * Test Run stays on the workflow screen and follows the Workflow Runner
 * sequence: choose inputs, review them, start the published version, then
 * inspect execution, results, and logs.
 */
export function TestRunPanel() {
  const { setTestRunOpen, setSessionRunId, sessionRunId, setInspectorTab } = useWorkflowRun();
  const dispatch = useAppDispatch();
  const editor = useAppSelector((s) => s.workflowEditor);
  const draft = editor.draft;
  const workflowId = draft?.workflow_id.trim() || editor.openWorkflowId || '';
  const dirty = isDirty(editor);
  const versions = useGetWorkflowVersionsQuery(workflowId, { skip: !workflowId });
  const published = useMemo(
    () => (versions.data?.versions ?? [])
      .filter((row) => row.status === 'published')
      .sort((a, b) => b.version - a.version),
    [versions.data],
  );
  // Start with the saved version that is open, so an older version stays the one being tested.
  const [version, setVersion] = useState<number | null>(editor.openStatus === 'published' ? editor.openVersion : null);
  const chosen = published.find((row) => row.version === version) ?? published[0];
  const definition = chosen?.definition as WorkflowDefinition | undefined;

  const [inputValues, setInputValues] = useState<Record<string, unknown>>({});
  const [inputErrors, setInputErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState<Record<string, unknown> | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [viewStatus, setViewStatus] = useState<string | null>(null);
  const [visited, setVisited] = useState<string[]>([]);
  const [createRun, createState] = useCreateRunMutation();
  const liveRun = useGetRunQuery(sessionRunId ?? '', {
    skip: !sessionRunId,
    pollingInterval: sessionRunId ? 2500 : 0,
  });
  const status = liveRun.data?.run.status ?? viewStatus;
  const terminal = !!status && isTerminalRun(status);

  useEffect(() => {
    setInputValues({});
    setInputErrors({});
    setSubmitted(null);
    setRunError(null);
  }, [workflowId, chosen?.version]);

  const resultsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Bring the finished token use, cost, latency, and response into view together.
    if (terminal && liveRun.data) {
      resultsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }, [terminal, liveRun.data]);

  function review() {
    if (!definition) return;
    const { values, errors } = validateInputs(definition, inputValues);
    setInputErrors(errors);
    setSubmitted(Object.keys(errors).length === 0 ? values : null);
  }

  async function start() {
    if (!definition || !submitted || !chosen) return;
    setRunError(null);
    try {
      const view = await createRun({
        workflow_id: workflowId,
        version: chosen.version,
        inputs: submitted,
      }).unwrap();
      setSessionRunId(view.run_id);
      setVisited((view as { visited?: string[] }).visited ?? []);
      setViewStatus(view.status);
    } catch (err) {
      setRunError(errorMessage(err));
    }
  }

  return (
    <aside className="overlay-panel overlay-right test-run-panel" role="complementary" aria-label="Test Run">
      <div className="drawer-head">
        <div>
          <h2>Test Run</h2>
          <p className="status-line">Try this workflow and see its inputs, response, and cost here.</p>
        </div>
        <button type="button" className="btn" aria-label="Close Test Run" onClick={() => setTestRunOpen(false)}>×</button>
      </div>

      {!workflowId && (
        <p className="studio-guide">Enter a workflow ID in Settings and save the workflow before you test it.</p>
      )}
      {workflowId && versions.isLoading && <p role="status">Loading published versions…</p>}
      {workflowId && versions.isError && (
        <p role="alert" className="status-bad">
          Could not load versions for this workflow.{' '}
          <button type="button" className="btn" onClick={() => void versions.refetch()}>Retry</button>
        </p>
      )}
      {workflowId && versions.isSuccess && published.length === 0 && (
        <div className="studio-guide">
          <strong>Publish this workflow to test it.</strong>
          <p>
            Test Run uses the same run flow as Workflow Runner, which starts a published version.
            Save your changes, choose Publish, and approve the version. Then come back to Test Run.
          </p>
        </div>
      )}

      {definition && chosen && (
        <>
          <div className="field">
            <span><label htmlFor="test-run-version">Published version to test</label></span>
            <select
              id="test-run-version"
              value={chosen.version}
              onChange={(event) => setVersion(Number(event.target.value))}
            >
              {published.map((row) => (
                <option key={row.version} value={row.version}>v{row.version}</option>
              ))}
            </select>
          </div>
          {(dirty || (editor.openVersion !== null && editor.openVersion !== chosen.version) || editor.openStatus !== 'published') && (
            <p className="studio-guide">
              Test Run starts published v{chosen.version}. Changes that are not published yet are not included.
            </p>
          )}

          <section aria-label="Test inputs" className="test-run-section">
            <h3>1. Enter inputs</h3>
            <p className="status-line">These are the values the workflow receives.</p>
            <InputForm
              def={definition}
              values={inputValues}
              onChange={(values) => {
                setInputValues(values);
                setSubmitted(null);
              }}
              errors={inputErrors}
              disabled={createState.isLoading}
            />
            <button type="button" className="btn btn-primary" onClick={review}>Review inputs</button>
          </section>

          {submitted && (
            <section aria-label="Review test inputs" className="test-run-section">
              <h3>2. Review and start</h3>
              <table className="grid">
                <thead>
                  <tr><th>Input</th><th>Value</th></tr>
                </thead>
                <tbody>
                  {Object.entries(submitted).length === 0 && (
                    <tr><td colSpan={2}>This workflow has no inputs.</td></tr>
                  )}
                  {Object.entries(submitted).map(([key, value]) => (
                    <tr key={key}>
                      <td>{key}</td>
                      <td className="num">{fmtValue(value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {runError && <p className="status-bad" role="alert">{runError}</p>}
              <button
                type="button"
                className="btn btn-primary"
                disabled={createState.isLoading}
                onClick={() => void start()}
              >
                {createState.isLoading ? 'Starting…' : 'Start test run'}
              </button>
            </section>
          )}
        </>
      )}

      {sessionRunId && (
        <section aria-label="Test run execution" className="test-run-section test-run-execution" ref={resultsRef}>
          <h3>3. Execution</h3>
          <p className="status-line num" role="status">Run {sessionRunId}{status ? ` · ${runStatusLabel(status)}` : ''}</p>
          {(viewStatus === 'pending_approval' || status === 'pending_approval') && !terminal && (
            <>
              <p className="status-line">Waiting for execution approval before the run starts.</p>
              <ApprovalsInbox
                runId={sessionRunId}
                onDecided={() => {
                  setViewStatus(null);
                  void liveRun.refetch();
                }}
              />
            </>
          )}
          {!(viewStatus === 'pending_approval' && !liveRun.data) && (
            <TestRunStatus
              runId={sessionRunId}
              query={liveRun}
            />
          )}
          {liveRun.data && <RunMetrics runId={sessionRunId} run={liveRun.data.run} />}
          {terminal && liveRun.data && (
            <div aria-label="Test run results">
              <h3>Response</h3>
              <ResultsView run={liveRun.data.run} visited={visited} />
            </div>
          )}
          <button
            type="button"
            className="btn"
            onClick={() => {
              // With no step selected, open the first step so LAST RUN is visible.
              if (!editor.selectedStepId) {
                dispatch(selectStep(draft?.steps?.[0]?.step_id ?? END_NODE_ID));
              }
              setTestRunOpen(false);
              setInspectorTab('last-run');
            }}
          >
            View result in LAST RUN
          </button>
          <p className="status-line">
            {editor.selectedStepId
              ? 'Opens the LAST RUN tab for the selected step.'
              : 'Opens the LAST RUN tab for the first step. Select another step to see its output.'}
          </p>
          <RunnerLogs key={sessionRunId} runId={sessionRunId} />
        </section>
      )}
      {!sessionRunId && workflowId && <PreviousRunHint workflowId={workflowId} />}
    </aside>
  );
}

/**
 * Execution status for the Test Run panel, read from the run query the panel
 * already polls, so the status stays a single line as the run progresses.
 */
function TestRunStatus({
  runId,
  query,
}: {
  runId: string;
  query: ReturnType<typeof useGetRunQuery>;
}) {
  if (query.isLoading) return <p className="status-line" role="status">Starting run…</p>;
  if (query.isError && !query.data) {
    return (
      <p className="status-line">
        <span className="status-bad">Could not load the run. </span>
        <button type="button" className="btn" onClick={() => void query.refetch()}>Retry</button>
      </p>
    );
  }
  const run = query.data?.run;
  if (!run) return null;
  const waiting = run.status === 'waiting_approval' || run.status === 'waiting_skill_approval';
  return (
    <div>
      {/* The execution heading already shows the run status, so repeat it only with the current step. */}
      {run.current_step && !isTerminalRun(run.status) && (
        <p className="status-line num" role="status">
          {runStatusLabel(run.status)} · {run.current_step}
        </p>
      )}
      {waiting && (
        <>
          <p className="status-line">The run is waiting for a decision:</p>
          <ApprovalsInbox runId={runId} onDecided={() => void query.refetch()} />
        </>
      )}
      {run.status === 'pending_approval' && <p className="status-line">Waiting for execution approval…</p>}
      {!isTerminalRun(run.status) && !waiting && run.status !== 'pending_approval' && (
        <p className="status-line">Running…</p>
      )}
    </div>
  );
}

function PreviousRunHint({ workflowId }: { workflowId: string }) {
  const details = useRunDetails(workflowId, null);
  if (!details.run) return null;
  return (
    <p className="status-line">
      Latest saved run: {details.run.run_id.slice(0, 8)} · {runStatusLabel(details.run.status)}.
      Select a step and open LAST RUN to inspect it.
    </p>
  );
}
