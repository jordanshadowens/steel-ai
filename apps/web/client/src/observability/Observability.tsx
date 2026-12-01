import { useEffect, useState } from 'react';
import { useListRunsQuery, useListWorkflowsQuery } from '../api/steelApi';
import { runStatusLabel } from '../api/runStatus';
import { navigate, routeHref, routeSearch } from '../app/router';
import { AgentActivity, type AgentSelection } from './AgentActivity';
import { AgentLogs } from './AgentLogs';
import { AgentMetrics } from './AgentMetrics';
import { AgentEvaluations } from './AgentEvaluations';
import { ExecutionTimeline, Timestamp, title } from './ExecutionTimeline';
import { RunLogStorage } from './RunLogStorage';
import { useRuntimeTimeline } from './runtimeTimeline';
import { WorkspaceAgentHeader, WorkspaceAgents } from './WorkspaceAgents';
import './cloud.css';

const observabilityViews = [
  ['agents', 'Agents'], ['executions', 'Executions'], ['workflow-runs', 'Workflow Runs'],
  ['logs', 'Logs'], ['metrics', 'Metrics'], ['evaluations', 'Evaluations'],
] as const;

function WorkflowDetail({id, event}: {id: string; event?: string}) {
  const run = useRuntimeTimeline(id);
  const verification = run.events.filter(entry => entry.verification).sort((left, right) =>
    (right.time ?? '').localeCompare(left.time ?? '')).at(0);
  return <div className="obs-execution">
    {run.run && <>
      <div className="obs-toolbar"><h3>{run.run.workflow_id}</h3>
        <a className="run-link" href={routeHref('runner', new URLSearchParams({run:id}))}>Open in Runner</a>
        <a className="run-link" href={routeHref('creator', new URLSearchParams({workflow:run.run.workflow_id,
          version:String(run.run.version)}))}>Inspect version in Creator</a></div>
      <div className="run-table-viewport">
        <table className="run-table" aria-label="Workflow run summary">
          <thead><tr>{['Run ID', 'Version', 'Started', 'Status', 'Outcome', 'Current step','Reported tokens in loaded events',
            'Provider completions with token counts'].map(field => <th key={field} scope="col">{field}</th>)}</tr></thead>
          <tbody><tr><td><code>{id}</code></td><td>{run.run.version}</td><td><Timestamp value={run.run.created_at} /></td>
            <td>{runStatusLabel(run.run.status)}</td><td>{title(verification?.verification?.status ?? 'unverified')}
              {(verification?.why || !verification) && <p className="obs-note">{verification?.why
                ?? (run.canPage ? 'Verification evidence may be in older events.' : 'No verification evidence was recorded in the available events.')}</p>}</td>
            <td>{title(run.run.current_step ?? undefined)}</td><td>{run.reportedTokens?.toLocaleString() ?? 'Unavailable'}</td>
            <td>{run.providerCompletions ? `${run.measuredProviderCompletions}/${run.providerCompletions}` : 'Unavailable'}</td>
          </tr></tbody>
        </table>
      </div>
    </>}
    {run.logIngestion && <RunLogStorage ingestion={run.logIngestion} />}
    <ExecutionTimeline events={run.events} loading={run.loading} failed={run.error} retry={run.retry} replayEnabled
      initialEvent={event ? 'runtime:' + event : undefined} />
    {run.canPage && <button type="button" className="run-link" disabled={run.paging} onClick={() => void run.loadMore()}>Load older Runtime events</button>}
  </div>;
}

function WorkflowRuns({workflowId, selected, event, select}: {
  workflowId?: string; selected?: string; event?: string; select: (id: string) => void;
}) {
  const runQuery = useListRunsQuery(workflowId ? {workflow_id: workflowId} : undefined, {pollingInterval:10000});
  const workflowQuery = useListWorkflowsQuery();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const names = new Map(workflowQuery.data?.workflows.map(workflow => [workflow.workflow_id, workflow.name || workflow.workflow_id]));
  const runs = [...(runQuery.currentData?.runs ?? [])].sort((left, right) =>
    (right.created_at ?? '').localeCompare(left.created_at ?? '') || left.run_id.localeCompare(right.run_id));
  const visible = runs.filter(run => (!status || run.status === status) &&
    [run.run_id, run.workflow_id, names.get(run.workflow_id)].some(value => value?.toLowerCase().includes(search.trim().toLowerCase())));
  return <section className="obs-execution" aria-label="Workflow runs">
    <div className="obs-toolbar"><h2>{workflowId ? 'Execution history' : 'Workflow runs'}</h2>
      <label>Find a run<input value={search} onChange={e => setSearch(e.target.value)} /></label>
      <label>Status<select value={status} onChange={e => setStatus(e.target.value)}>
        <option value="">All statuses</option>{[...new Set(runs.map(run => run.status))].map(value =>
          <option key={value} value={value}>{runStatusLabel(value)}</option>)}</select></label>
    </div>
    <div className="run-table-viewport" role="region" aria-label="Workflow history" tabIndex={0}>
      <table className="run-table" aria-label="Workflow history">
        <thead><tr>{['Workflow', 'Run ID', 'Version', 'Started', 'Status'].map(field => <th key={field} scope="col">{field}</th>)}</tr></thead>
        <tbody>{visible.map(run => <tr key={run.run_id} data-selected={selected === run.run_id}>
          <th scope="row"><button type="button" className="run-row-button" aria-pressed={selected === run.run_id}
            onClick={() => select(run.run_id)}>{names.get(run.workflow_id) ?? run.workflow_id}</button></th>
          <td><code>{run.run_id}</code></td><td>{run.version}</td>
          <td><Timestamp value={run.created_at} /></td><td>{runStatusLabel(run.status)}</td></tr>)}
        {runQuery.isError ? <tr><td colSpan={5} role="alert">Could not load workflow runs. <button type="button" className="run-link"
          onClick={() => void runQuery.refetch()}>Retry</button></td></tr>
          : !visible.length && <tr><td colSpan={5}>{runQuery.isLoading ? 'Loading workflow runs…'
            : runs.length ? 'No matching workflow runs.' : workflowId ? 'No runs recorded for this workflow.' : 'No workspace runs yet.'}</td></tr>}</tbody>
      </table>
    </div>
    {selected && <WorkflowDetail key={selected} id={selected} event={event} />}
  </section>;
}

export function Observability() {
  const [search, setSearch] = useState(routeSearch);
  useEffect(() => {
    const update = () => setSearch(routeSearch());
    window.addEventListener('popstate', update);
    window.addEventListener('hashchange', update);
    return () => {window.removeEventListener('popstate', update); window.removeEventListener('hashchange', update);};
  }, []);
  const run = search.get('run') ?? undefined;
  const workspaceAgent = search.get('workspaceAgent') ?? undefined;
  const agent = search.get('agent');
  const selection: AgentSelection | undefined = agent ? {agentId:agent, runId:search.get('execution') ?? undefined} : undefined;
  const workflows = Boolean((run && !workspaceAgent) || search.get('view') === 'workflow-runs');
  const executions = Boolean(workspaceAgent || selection || search.get('view') === 'executions');
  const logs = search.get('view') === 'logs' && !workflows && !selection;
  const metrics = search.get('view') === 'metrics' && !workflows && !selection;
  const evaluations = search.get('view') === 'evaluations' && !workflows && !selection;
  const active = workflows ? 'workflow-runs' : executions ? 'executions' : logs ? 'logs'
    : metrics ? 'metrics' : evaluations ? 'evaluations' : 'agents';
  function openWorkflow(id: string) {navigate('observability', new URLSearchParams({run:id}));}
  function openWorkspaceExecution(id: string) {
    if (workspaceAgent) navigate('observability', new URLSearchParams({workspaceAgent, run:id}));
  }
  function openAgent(value: AgentSelection) {
    const query = new URLSearchParams({agent:value.agentId});
    if (value.runId) query.set('execution', value.runId);
    navigate('observability', query);
  }
  return <section id="observability" className="operations" aria-label="Observability">
    <header className="obs-header">
      <h1>Observability</h1>
      <nav className="obs-nav" aria-label="Observability views">
        {observabilityViews.map(([view, label]) => {
          const query = view === active ? search : view === 'agents' ? undefined : new URLSearchParams({view});
          return <a key={view} href={routeHref('observability', query)} aria-current={view === active ? 'page' : undefined}
            onClick={event => {
              if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              if (view !== active) navigate('observability', query);
            }}>{label}</a>;
        })}
      </nav>
    </header>
    {active === 'evaluations' ? <AgentEvaluations openExecution={(agentId, runId) => openAgent({agentId, runId})} />
      : active === 'metrics' ? <AgentMetrics /> : active === 'logs' ? <AgentLogs openExecution={(agentId, runId) => openAgent({agentId, runId})} />
      : active === 'workflow-runs' ? <WorkflowRuns selected={run} event={search.get('event') ?? undefined} select={openWorkflow} />
      : workspaceAgent ? <>
        <WorkspaceAgentHeader workflowId={workspaceAgent} />
        <WorkflowRuns key={workspaceAgent} workflowId={workspaceAgent} selected={run} event={search.get('event') ?? undefined}
          select={openWorkspaceExecution} />
      </> : active === 'executions'
        ? <AgentActivity selected={selection} select={openAgent} openWorkflow={openWorkflow} />
        : <WorkspaceAgents />}
  </section>;
}
