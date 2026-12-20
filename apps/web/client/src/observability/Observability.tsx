import { useEffect, useState, type FormEvent } from 'react';
import { useListRunsQuery, useListWorkflowsQuery } from '../api/steelApi';
import { runStatusLabel } from '../api/runStatus';
import { navigate, routeHref, routeSearch } from '../app/router';
import { AgentActivity, type AgentSelection } from './AgentActivity';
import { AgentLogs } from './AgentLogs';
import { AgentMetrics } from './AgentMetrics';
import { AgentEvaluations } from './AgentEvaluations';
import { AuditTrail } from './AuditTrail';
import { EvaluationMonitor } from './EvaluationMonitor';
import { Overview } from './Overview';
import { TrafficLog } from './TrafficLog';
import { UsageMeter } from './UsageMeter';
import { ExecutionTimeline, Timestamp, title } from './ExecutionTimeline';
import { isLocalWalkthrough } from '../cloud/localWalkthrough';
import { fetchEvaluationTransactions } from './evaluationTransactionsApi';
import {
  findMatchingTransaction,
  formatAbsent,
  findObservabilityTarget,
  loadProductionCatalog,
  recordedCost,
  recordedLatencyMs,
  recordedVerification,
} from './productionEvidence';
import { useRuntimeTimeline } from './runtimeTimeline';
import { useEvaluationTransactions } from './useEvaluationTransactions';
import './cloud.css';

function formatUsd(value: number | null): string {
  return formatAbsent(value, amount =>
    '$' + amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 }));
}

function formatLatency(value: number | null): string {
  return formatAbsent(value, amount => amount.toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' ms');
}

function openEvalMonitor(taskId: string) {
  navigate('observability', new URLSearchParams({ view: 'eval-monitor', task: taskId }));
}

function WorkflowDetail({id, event}: {id: string; event?: string}) {
  const run = useRuntimeTimeline(id);
  const transactions = useEvaluationTransactions();
  const linked = findMatchingTransaction(transactions, [id]);
  const verification = run.events.filter(entry => entry.verification).sort((left, right) =>
    (right.time ?? '').localeCompare(left.time ?? '')).at(0)?.verification;
  return <div className="obs-execution">
    {run.run && <>
      <div className="obs-toolbar"><h3>{run.run.workflow_id}</h3>
        <a className="run-link" href={routeHref('runner', new URLSearchParams({run:id}))}>Open in Runner</a>
        <a className="run-link" href={routeHref('creator', new URLSearchParams({workflow:run.run.workflow_id,
          version:String(run.run.version)}))}>Inspect version in Creator</a>
        {linked && <button type="button" className="run-link" onClick={() => openEvalMonitor(linked.task_id)}>
          Open eval transaction
        </button>}
      </div>
      <div className="run-table-viewport">
        <table className="run-table" aria-label="Workflow run summary">
          <thead><tr>{['Run ID', 'Version', 'Started', 'Status', 'Outcome', 'Current step','Reported tokens in loaded events'].map(field => <th key={field} scope="col">{field}</th>)}</tr></thead>
          <tbody><tr><td><code>{id}</code></td><td>{run.run.version}</td><td><Timestamp value={run.run.created_at} /></td>
            <td>{runStatusLabel(run.run.status)}</td><td>{title(verification?.status ?? 'unverified')}</td>
            <td>{title(run.run.current_step ?? undefined)}</td><td>{run.reportedTokens?.toLocaleString() ?? 'Unavailable'}</td></tr></tbody>
        </table>
      </div>
    </>}
    <ExecutionTimeline events={run.events} loading={run.loading} failed={run.error} retry={run.retry}
      initialEvent={event ? 'runtime:' + event : undefined} />
    {run.canPage && <button type="button" className="run-link" disabled={run.paging} onClick={() => void run.loadMore()}>Load older Runtime events</button>}
  </div>;
}

function WorkflowRuns({selected, event, select}: {selected?: string; event?: string; select: (id: string) => void}) {
  const runQuery = useListRunsQuery(undefined, {pollingInterval:10000});
  const workflowQuery = useListWorkflowsQuery();
  const transactions = useEvaluationTransactions();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const names = new Map(workflowQuery.data?.workflows.map(workflow => [workflow.workflow_id, workflow.name || workflow.workflow_id]));
  const runs = [...(runQuery.data?.runs ?? [])].sort((left, right) =>
    (right.created_at ?? '').localeCompare(left.created_at ?? '') || left.run_id.localeCompare(right.run_id));
  const visible = runs.filter(run => (!status || run.status === status) &&
    [run.run_id, run.workflow_id, names.get(run.workflow_id)].some(value => value?.toLowerCase().includes(search.trim().toLowerCase())));
  return <section className="obs-execution" aria-label="Workflow runs">
    <div className="obs-toolbar"><h2>Workflow runs</h2>
      <label>Find a run<input value={search} onChange={e => setSearch(e.target.value)} /></label>
      <label>Status<select value={status} onChange={e => setStatus(e.target.value)}>
        <option value="">All statuses</option>{[...new Set(runs.map(run => run.status))].map(value =>
          <option key={value} value={value}>{runStatusLabel(value)}</option>)}</select></label>
    </div>
    <div className="run-table-viewport" role="region" aria-label="Workflow history" tabIndex={0}>
      <table className="run-table" aria-label="Workflow history">
        <thead><tr>{['Workflow', 'Run ID', 'Version', 'Started', 'Status', 'Verification', 'Cost', 'Latency', 'Eval'].map(field =>
          <th key={field} scope="col">{field}</th>)}</tr></thead>
        <tbody>{visible.map(run => {
          const linked = findMatchingTransaction(transactions, [run.run_id]);
          const verification = recordedVerification(run);
          const cost = recordedCost(run) ?? linked?.cost_usd ?? null;
          const latency = recordedLatencyMs(run) ?? linked?.first_answer_ms ?? linked?.time_ms ?? null;
          return <tr key={run.run_id} data-selected={selected === run.run_id}>
          <th scope="row"><button type="button" className="run-row-button" aria-pressed={selected === run.run_id}
            onClick={() => select(run.run_id)}>{names.get(run.workflow_id) ?? run.workflow_id}</button></th>
          <td><code>{run.run_id}</code></td><td>{run.version}</td>
          <td><Timestamp value={run.created_at} /></td><td>{runStatusLabel(run.status)}</td>
          <td>{verification ? title(verification) : '—'}</td>
          <td>{linked ? <button type="button" className="run-link" onClick={() => openEvalMonitor(linked.task_id)}>{formatUsd(cost)}</button>
            : formatUsd(cost)}</td>
          <td>{linked ? <button type="button" className="run-link" onClick={() => openEvalMonitor(linked.task_id)}>{formatLatency(latency)}</button>
            : formatLatency(latency)}</td>
          <td>{linked
            ? <button type="button" className="run-link" onClick={() => openEvalMonitor(linked.task_id)}>Open eval transaction</button>
            : '—'}</td>
        </tr>;
        })}
        {runQuery.isError ? <tr><td colSpan={9} role="alert">Could not load workflow runs. <button type="button" className="run-link"
          onClick={() => void runQuery.refetch()}>Retry</button></td></tr>
          : !visible.length && <tr><td colSpan={9}>{runQuery.isLoading ? 'Loading workflow runs…'
            : runs.length ? 'No matching workflow runs.' : 'No workspace runs yet.'}</td></tr>}</tbody>
      </table>
    </div>
    {selected && <WorkflowDetail key={selected} id={selected} event={event} />}
  </section>;
}

type ObsView =
  | 'trail'
  | 'traffic'
  | 'usage'
  | 'fleet'
  | 'executions'
  | 'workflow-runs'
  | 'logs'
  | 'metrics'
  | 'evaluations'
  | 'eval-monitor';

function currentView(search: URLSearchParams): ObsView {
  if (search.get('run') || search.get('view') === 'workflow-runs') return 'workflow-runs';
  if (search.get('agent') || search.get('execution') || search.get('view') === 'execution-history') return 'executions';
  if (search.get('view') === 'fleet' || search.get('view') === 'agents') return 'fleet';
  if (search.get('view') === 'traffic') return 'traffic';
  if (search.get('view') === 'usage') return 'usage';
  if (search.get('view') === 'logs') return 'logs';
  if (search.get('view') === 'metrics') return 'metrics';
  if (search.get('view') === 'evaluations') return 'evaluations';
  if (search.get('view') === 'trail' || search.get('view') === 'audit') return 'trail';
  // Agent runs is the default, including existing transactions and executions aliases.
  return 'eval-monitor';
}

export function Observability() {
  const [search, setSearch] = useState(routeSearch);
  const [findQuery, setFindQuery] = useState('');
  const [findStatus, setFindStatus] = useState('');
  const [finding, setFinding] = useState(false);
  useEffect(() => {
    const update = () => setSearch(routeSearch());
    window.addEventListener('popstate', update);
    window.addEventListener('hashchange', update);
    return () => {window.removeEventListener('popstate', update); window.removeEventListener('hashchange', update);};
  }, []);
  const run = search.get('run') ?? undefined;
  const agent = search.get('agent');
  const selection: AgentSelection | undefined = agent ? {agentId:agent, runId:search.get('execution') ?? undefined} : undefined;
  const view = currentView(search);
  const overview = !search.get('view') && !search.get('task') && !search.get('run') && !search.get('agent') && !search.get('execution');
  function openWorkflow(id: string) {navigate('observability', new URLSearchParams({run:id}));}
  function openAgent(value: AgentSelection) {
    const query = new URLSearchParams({agent:value.agentId});
    if (value.runId) query.set('execution', value.runId);
    navigate('observability', query);
  }
  async function findActivity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = findQuery.trim();
    if (!query) {
      setFindStatus('Enter a run ID, execution ID, or task ID.');
      return;
    }
    setFinding(true);
    setFindStatus('Searching…');
    try {
      const [transactions, catalog] = await Promise.all([
        fetchEvaluationTransactions().catch(() => []),
        loadProductionCatalog(),
      ]);
      const hit = findObservabilityTarget(query, transactions, catalog);
      if (!hit) {
        setFindStatus('No matching run, execution, or task.');
        return;
      }
      setFindStatus(hit.label);
      navigate('observability', hit.query);
    } catch {
      setFindStatus('Could not search observability records.');
    } finally {
      setFinding(false);
    }
  }
  // Grouped tabs from #23 landing UX; find form above keeps #24 production-evidence search.
  const evaluationTabs: { id: ObsView; label: string; query?: URLSearchParams }[] = [
    { id: 'eval-monitor', label: 'Agent runs', query: new URLSearchParams({ view: 'executions' }) },
    { id: 'evaluations', label: 'Evaluations', query: new URLSearchParams({ view: 'evaluations' }) },
    { id: 'workflow-runs', label: 'Workflow Runs', query: new URLSearchParams({ view: 'workflow-runs' }) },
    { id: 'executions', label: 'Execution history', query: new URLSearchParams({ view: 'execution-history' }) },
  ];
  const productionTabs: { id: ObsView; label: string; query?: URLSearchParams }[] = [
    { id: 'trail', label: 'Audit trail', query: new URLSearchParams({ view: 'trail' }) },
    { id: 'traffic', label: 'Traffic', query: new URLSearchParams({ view: 'traffic' }) },
    { id: 'usage', label: 'Usage', query: new URLSearchParams({ view: 'usage' }) },
    { id: 'fleet', label: 'Fleet', query: new URLSearchParams({ view: 'fleet' }) },
    { id: 'logs', label: 'Logs', query: new URLSearchParams({ view: 'logs' }) },
    { id: 'metrics', label: 'Metrics', query: new URLSearchParams({ view: 'metrics' }) },
  ];
  const walkthrough = isLocalWalkthrough();
  const telemetry = view === 'eval-monitor';
  if (overview) return <Overview />;
  return <section id="observability" className={'operations' + (telemetry ? ' agent-operations' : '')} aria-label="Evaluation and Observability">
    <div className="obs-page-heading">
      <header className="obs-intro">
        <h1>{telemetry ? 'Agent observability' : 'Evaluation'}</h1>
        {!telemetry && <p className="obs-lede">
          Prove runs here — evaluation transactions and production activity in one place. Find by run, execution, or task ID.
        </p>}
        {walkthrough && !telemetry && (
          <p className="obs-walkthrough-note" role="status">
            Staging walkthrough: views may show sample or stub data. This is not live production telemetry.
          </p>
        )}
      </header>
      <form className="obs-find" role="search" aria-label="Find production or evaluation activity" onSubmit={event => void findActivity(event)}>
        <label>Find a run, execution, or task
          <input
            value={findQuery}
            onChange={event => setFindQuery(event.target.value)}
            placeholder="run ID, execution ID, or task_id"
            autoComplete="off"
          />
        </label>
        <button type="submit" className="run-link" disabled={finding}>{finding ? 'Finding…' : 'Find'}</button>
        {findStatus && <p role="status">{findStatus}</p>}
      </form>
    </div>
    <nav className="obs-toolbar obs-nav" aria-label="Observability views">
      <a className="run-link" href={routeHref('observability')}>Overview</a>
      <div className="obs-nav-group" role="group" aria-label="Evaluation">
        {evaluationTabs.map(tab => <button
          key={tab.id}
          type="button"
          className="run-link"
          aria-pressed={view === tab.id}
          onClick={() => navigate('observability', tab.query)}
        >{tab.label}</button>)}
      </div>
      <div className="obs-nav-group" role="group" aria-label="Production activity">
        {productionTabs.map(tab => <button
          key={tab.id}
          type="button"
          className="run-link"
          aria-pressed={view === tab.id}
          onClick={() => navigate('observability', tab.query)}
        >{tab.label}</button>)}
      </div>
    </nav>
    {view === 'eval-monitor' ? <EvaluationMonitor />
      : view === 'evaluations' ? <AgentEvaluations openExecution={(agentId, runId) => openAgent({agentId, runId})} />
      : view === 'metrics' ? <AgentMetrics />
      : view === 'logs' ? <AgentLogs openExecution={(agentId, runId) => openAgent({agentId, runId})} />
      : view === 'workflow-runs' ? <WorkflowRuns selected={run} event={search.get('event') ?? undefined} select={openWorkflow} />
      : view === 'executions' || view === 'fleet' ? <AgentActivity
        selected={selection}
        executions={view === 'executions'}
        select={openAgent}
        openWorkflow={openWorkflow}
        openEval={openEvalMonitor}
      />
      : view === 'traffic' ? <TrafficLog />
      : view === 'usage' ? <UsageMeter />
      : <AuditTrail
        openAgent={(agentId, runId) => openAgent({ agentId, runId })}
        openWorkflow={openWorkflow}
        openEval={openEvalMonitor}
      />}
  </section>;
}
