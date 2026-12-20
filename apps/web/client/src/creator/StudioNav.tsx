import { navigate, routeHref } from '../app/router';
import type { MouseEvent } from 'react';
import { useListRunsQuery } from '../api/steelApi';
import { runStatusLabel, isTerminalRun } from '../api/runStatus';
import { useAppSelector } from '../store/hooks';
import { RunnerLogs } from '../runner/RunnerLogs';
import { fmtValue } from '../runner/ResultsView';
import { RunMetrics } from './LastRunPanel';
import { latestRun, useWorkflowRun } from './workflowRun';
import type { StudioSection } from './workflowRun';

const ITEMS: Array<{ id: StudioSection; label: string; hint: string }> = [
  { id: 'orchestrate', label: 'Orchestrate', hint: 'Build the workflow on the canvas' },
  { id: 'access', label: 'Access Point', hint: 'See how this workflow can be called' },
  { id: 'logs', label: 'Logs', hint: 'Review run history and logs' },
  { id: 'monitoring', label: 'Monitoring', hint: 'Compare status, tokens, cost, and latency' },
];

function Icon({ id }: { id: StudioSection }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  if (id === 'orchestrate') return <svg {...common}><rect x="3" y="4" width="7" height="6" rx="1.5" /><rect x="14" y="14" width="7" height="6" rx="1.5" /><path d="M10 7h4v10" /></svg>;
  if (id === 'access') return <svg {...common}><path d="M12 3v4M12 17v4M3 12h4M17 12h4" /><circle cx="12" cy="12" r="3" /><path d="m5.6 5.6 2.8 2.8m7.2 7.2 2.8 2.8m0-12.8-2.8 2.8m-7.2 7.2-2.8 2.8" /></svg>;
  if (id === 'logs') return <svg {...common}><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 8h6M9 12h6M9 16h4" /></svg>;
  return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
}

function follow(event: MouseEvent<HTMLAnchorElement>, route: 'settings' | 'observability' | 'runner', query?: URLSearchParams) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(route, query);
}

export function StudioNav() {
  const { section, setSection, setTestRunOpen } = useWorkflowRun();
  const draft = useAppSelector((s) => s.workflowEditor.draft);
  const status = useAppSelector((s) => s.workflowEditor.openStatus);
  return (
    <aside className="studio-nav" aria-label="Studio">
      <div className="studio-nav-brand">
        <button type="button" className="studio-back" onClick={() => setSection('orchestrate')} aria-label="Back to Orchestrate">
          ‹ STUDIO
        </button>
      </div>
      <div className="studio-workflow">
        <span className="studio-workflow-icon" aria-hidden="true">W</span>
        <div>
          <strong>{draft?.name || draft?.workflow_id || 'New workflow'}</strong>
          <span>WORKFLOW{status ? ` · ${status}` : ''}</span>
        </div>
      </div>
      <nav aria-label="Workflow studio">
        {ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={section === item.id ? 'studio-nav-item studio-nav-item-active' : 'studio-nav-item'}
            aria-current={section === item.id ? 'page' : undefined}
            title={item.hint}
            onClick={() => {
              setSection(item.id);
              if (item.id !== 'orchestrate') setTestRunOpen(false);
            }}
          >
            <Icon id={item.id} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
      <p className="studio-nav-help">
        Start in Orchestrate. Add steps, then use Test Run to check the result and its cost.
      </p>
    </aside>
  );
}

function useWorkflowId() {
  const editor = useAppSelector((s) => s.workflowEditor);
  return editor.draft?.workflow_id.trim() || editor.openWorkflowId || '';
}

export function StudioSectionView() {
  const { section, setSection, setTestRunOpen, sessionRunId } = useWorkflowRun();
  const workflowId = useWorkflowId();
  const draft = useAppSelector((s) => s.workflowEditor.draft);
  const runs = useListRunsQuery(workflowId ? { workflow_id: workflowId } : undefined, {
    skip: !workflowId || section === 'orchestrate' || section === 'access',
    pollingInterval: 8000,
  });
  const list = [...(runs.data?.runs ?? [])].sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''));
  const latest = latestRun(list, sessionRunId);

  if (section === 'orchestrate') return null;

  if (section === 'access') {
    const tokensQuery = new URLSearchParams({ section: 'tokens' });
    const runnerQuery = workflowId ? new URLSearchParams({ workflow: workflowId }) : undefined;
    return (
      <section className="studio-section" aria-label="Access Point">
        <h1>Access Point</h1>
        <p className="page-sub">Choose how you or a client application can start this workflow.</p>
        <div className="studio-cards">
          <article className="section-card">
            <h2>Test it in this studio</h2>
            <p>Test Run starts the published version and shows inputs, the response, failures, token use, estimated cost, and latency without leaving this screen.</p>
            <button type="button" className="btn btn-primary" onClick={() => { setSection('orchestrate'); setTestRunOpen(true); }}>
              Open Test Run
            </button>
          </article>
          <article className="section-card">
            <h2>Workflow Runner</h2>
            <p>Use Workflow Runner to start a published workflow, handle approvals, and review earlier runs.</p>
            <a className="btn" href={routeHref('runner', runnerQuery)} onClick={(event) => follow(event, 'runner', runnerQuery)}>Open Workflow Runner</a>
          </article>
          <article className="section-card">
            <h2>API access</h2>
            <p>
              Personal access tokens let a client application or the developer CLI call published workflows.
              {workflowId ? <> This workflow ID is <code>{workflowId}</code>.</> : ' Save the workflow to get its ID.'}
            </p>
            <a className="btn" href={routeHref('settings', tokensQuery)} onClick={(event) => follow(event, 'settings', tokensQuery)}>Open personal access tokens</a>
          </article>
        </div>
        {draft && (draft.inputs?.length ?? 0) > 0 && (
          <article className="section-card">
            <h2>Inputs callers provide</h2>
            <ul>
              {draft.inputs?.map((input) => (
                <li key={input.name}><code>{input.name}</code> · {input.type}{input.required ? ' · required' : ''}</li>
              ))}
            </ul>
          </article>
        )}
      </section>
    );
  }

  if (section === 'logs') {
    const logsQuery = new URLSearchParams({ view: 'logs' });
    return (
      <section className="studio-section" aria-label="Logs">
        <h1>Logs</h1>
        <p className="page-sub">Runs for {draft?.name || workflowId || 'this workflow'}, newest first.</p>
        {!workflowId && <p className="studio-guide">Save the workflow to collect run logs.</p>}
        {runs.isLoading && <p role="status">Loading runs…</p>}
        {runs.isError && <p role="alert" className="status-bad">Could not load runs. <button type="button" className="btn" onClick={() => void runs.refetch()}>Retry</button></p>}
        {workflowId && runs.isSuccess && list.length === 0 && (
          <div className="studio-guide">
            <p>No runs yet. Use Test Run to create the first one.</p>
            <button type="button" className="btn btn-primary" onClick={() => { setSection('orchestrate'); setTestRunOpen(true); }}>Open Test Run</button>
          </div>
        )}
        {list.length > 0 && (
          <div className="list-card" aria-label="Run history">
            {list.slice(0, 20).map((run) => (
              <div key={run.run_id} className="list-row">
                <span className="list-title num">{run.run_id.slice(0, 8)}</span>
                <span className="list-meta num">v{run.version} · {runStatusLabel(run.status)}{run.created_at ? ` · ${new Date(run.created_at).toLocaleString()}` : ''}</span>
              </div>
            ))}
          </div>
        )}
        {latest && <RunnerLogs key={latest.run_id} runId={latest.run_id} />}
        <p><a href={routeHref('observability', logsQuery)} onClick={(event) => follow(event, 'observability', logsQuery)}>Open all logs in Evaluation</a></p>
      </section>
    );
  }

  const metricsQuery = new URLSearchParams({ view: 'metrics' });
  const completed = list.filter((run) => run.status === 'sealed' || run.status === 'local_completed').length;
  const failed = list.filter((run) => run.status === 'failed' || run.status === 'local_failed').length;
  return (
    <section className="studio-section" aria-label="Monitoring">
      <h1>Monitoring</h1>
      <p className="page-sub">See whether runs succeed and compare token use, estimated cost, and latency.</p>
      {!workflowId && <p className="studio-guide">Save the workflow to monitor its runs.</p>}
      {runs.isLoading && <p role="status">Loading runs…</p>}
      {runs.isError && <p role="alert" className="status-bad">Could not load runs. <button type="button" className="btn" onClick={() => void runs.refetch()}>Retry</button></p>}
      <div className="run-metrics studio-summary" aria-label="Run totals">
        <div><dt>Runs</dt><dd className="num">{list.length}</dd></div>
        <div><dt>Completed</dt><dd className="num">{completed}</dd></div>
        <div><dt>Failed</dt><dd className="num">{failed}</dd></div>
        <div><dt>In progress</dt><dd className="num">{list.filter((run) => !isTerminalRun(run.status)).length}</dd></div>
      </div>
      {latest ? (
        <article className="section-card">
          <h2>Latest run</h2>
          <p className="status-line num">{latest.run_id} · v{latest.version} · {runStatusLabel(latest.status)}</p>
          <RunMetrics runId={latest.run_id} run={latest} />
          <h3>Response</h3>
          <pre className="dump num">{fmtValue((latest.snapshot?.outputs as unknown) ?? latest.outputs ?? {})}</pre>
          {(latest.error || (typeof latest.snapshot?.error === 'string' && latest.snapshot.error)) && (
            <p className="status-bad" role="alert">{latest.error || String(latest.snapshot?.error)}</p>
          )}
        </article>
      ) : workflowId && runs.isSuccess ? (
        <div className="studio-guide">
          <p>No runs to monitor yet.</p>
          <button type="button" className="btn btn-primary" onClick={() => { setSection('orchestrate'); setTestRunOpen(true); }}>Open Test Run</button>
        </div>
      ) : null}
      <p><a href={routeHref('observability', metricsQuery)} onClick={(event) => follow(event, 'observability', metricsQuery)}>Open metrics in Evaluation</a></p>
    </section>
  );
}
