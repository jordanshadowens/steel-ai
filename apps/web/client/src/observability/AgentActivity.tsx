import { useEffect, useRef, useState } from 'react';
import { routeHref } from '../app/router';
import { checkpointEvent, duration, ExecutionTimeline, Timestamp, title } from './ExecutionTimeline';
import { isLocalWalkthrough } from '../cloud/localWalkthrough';
import { DEMO_AGENTS } from './auditTrailDemo';
import { type AgentRun, type MonitoredAgent, useGetAgentStepsQuery, useListAgentRunsQuery } from './agentActivityApi';
import { GoldenSignalsSummary } from './GoldenSignalsSummary';
import {
  findMatchingTransaction,
  formatAbsent,
  recordedCost,
  recordedLatencyMs,
} from './productionEvidence';
import { useRuntimeTimeline } from './runtimeTimeline';
import { useEvaluationTransactions } from './useEvaluationTransactions';

export type AgentSelection = {agentId: string; runId?: string};

function statusLabel(status?: string) {
  if (status === 'started') return 'Running';
  if (status === 'succeeded') return 'Completed';
  return status ? title(status) : 'Unknown';
}

function operationalState(agent: MonitoredAgent, run?: AgentRun) {
  if (agent.sourceAvailable === false) return 'Unknown';
  if (agent.reliability === 'heartbeat_expired') return 'Stalled';
  if (agent.reliability === 'execution_timed_out') return 'Failed';
  if (run?.status === 'started')
    return run.heartbeatAware && Date.now() - Date.parse(run.timestamp) <= 60000 ? 'Running' : 'Unknown';
  if (run?.status === 'waiting' || run?.status === 'retrying') return statusLabel(run.status);
  if (agent.schedule?.state === 'PAUSED' || agent.schedule?.state === 'DISABLED') return 'Disabled';
  if (run?.status === 'failed') return 'Failed';
  if (run?.verification?.status === 'partially_successful') return 'Degraded';
  return run?.status === 'succeeded' ? 'Idle' : 'Unknown';
}

function rate(count: number, total: number) {
  return total ? Math.round(count * 100 / total) + '% (' + count + '/' + total + ')' : 'Unavailable';
}

function AgentOverview({agents, loading, failed, retry, select}: {
  agents: MonitoredAgent[]; loading: boolean; failed: boolean; retry: () => void; select: (value: AgentSelection) => void;
}) {
  return <div className="run-table-viewport" role="region" aria-label="Monitored agents" tabIndex={0}>
    <table className="run-table" aria-label="Agent overview">
      <thead><tr>{['Agent', 'Status', 'Current Activity', 'Last Execution', 'Next Execution', 'Duration',
        'Success Rate', 'Verified Outcome Rate', 'Health'].map(field => <th key={field} scope="col">{field}</th>)}</tr></thead>
      <tbody>{agents.map(agent => {
        const run = agent.runs[0];
        const recent = agent.runs.slice(0, 10);
        const terminal = recent.filter(item => ['succeeded', 'failed', 'cancelled'].includes(item.status));
        const eligible = terminal.filter(item => item.verification?.status !== 'not_applicable');
        const state = operationalState(agent, run);
        const health = agent.sourceAvailable === false ? 'Log source unavailable'
          : agent.reliability ? ({
            schedule_overdue:'Scheduler attempt overdue', execution_timed_out:'Execution timed out',
            heartbeat_expired:'Active execution heartbeat expired',
          })[agent.reliability]
          : !run ? 'No recent executions'
          : state === 'Failed' || state === 'Degraded' ? state
          : run.verification?.status === 'verified_success' ? 'Verified check passed' : 'Unknown';
        return <tr key={agent.id}>
          <th scope="row"><button type="button" className="run-row-button" onClick={() => select({agentId:agent.id, runId:run?.id})}>{agent.name}</button></th>
          <td>{state}</td><td>{run?.latestStep ? title(run.latestStep) : 'Not recorded'}</td>
          <td><Timestamp value={run?.started ?? run?.timestamp} /></td>
          <td>{agent.id === 'incident-triage' ? 'On alert' : state === 'Disabled' ? 'Disabled' : <Timestamp value={agent.schedule?.next} />}</td>
          <td>{duration(run?.duration)}</td>
          <td>{rate(terminal.filter(item => item.status === 'succeeded').length, terminal.length)}</td>
          <td>{eligible.some(item => item.verification)
            ? rate(eligible.filter(item => item.verification?.status === 'verified_success').length, eligible.length) : 'Unavailable'}</td><td>{health}</td>
        </tr>;
      })}
      {failed && <tr><td colSpan={9} role="alert">Could not refresh agent executions. <button type="button" className="run-link" onClick={retry}>Retry agents</button></td></tr>}
      {!agents.length && !failed && <tr><td colSpan={9}>{loading ? 'Loading monitored agents…' : 'No monitored agents for this workspace.'}</td></tr>}</tbody>
    </table>
  </div>;
}

function AgentTimeline({agentId, runId, workflowRunId, live, openWorkflow}: {
  agentId: string; runId: string; workflowRunId?: string; live: boolean; openWorkflow: (id: string) => void;
}) {
  const query = useGetAgentStepsQuery({agentId, runId, latest:true}, {pollingInterval: live ? 10000 : 0});
  const [pageToken, setPageToken] = useState<string>();
  const [prior, setPrior] = useState<NonNullable<typeof query.currentData>['steps']>([]);
  const [observed, setObserved] = useState<NonNullable<typeof query.currentData>['steps']>([]);
  const wasLive = useRef(live);
  const refetchFirstPage = query.refetch;
  useEffect(() => {
    if (agentId === 'incident-triage' && wasLive.current && !live) void refetchFirstPage();
    wasLive.current = live;
  }, [agentId, live, refetchFirstPage]);
  const fresh = query.currentData?.steps;
  useEffect(() => {
    if (fresh) setObserved(previous => {
      const next = [...new Map([...previous, ...fresh].map(step => [step.id, step])).values()]
        .sort((left, right) => right.timestamp.localeCompare(left.timestamp) || left.id.localeCompare(right.id)).slice(0, 200);
      return next.length === previous.length && next.every((step, index) => step.id === previous[index].id) ? previous : next;
    });
  }, [fresh]);
  const page = useGetAgentStepsQuery({agentId, runId, pageToken, latest:true}, {skip: !pageToken});
  const linked = workflowRunId ?? query.currentData?.workflowRunId;
  const workflow = useRuntimeTimeline(linked);
  const current = pageToken ? page : query;
  const steps = [...observed, ...prior, ...(pageToken ? page.currentData?.steps ?? [] : []), ...(fresh ?? [])];
  const next = current.currentData?.nextPageToken;
  return <>
    {linked && <a className="run-link" href={routeHref('observability', new URLSearchParams({run:linked}))} onClick={event => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openWorkflow(linked);
    }}>Open Steel workflow run</a>}
    {agentId === 'incident-triage' && <GoldenSignalsSummary snapshot={query.currentData?.goldenSignals}
      failed={query.isError} loading={query.isFetching && !query.currentData} live={live} />}
    <ExecutionTimeline events={[...steps.map(checkpointEvent), ...workflow.events]}
      loading={(query.isFetching && !query.currentData) || workflow.loading}
      failed={current.isError || workflow.error} retry={() => {void current.refetch(); if (workflow.error) workflow.retry();}} />
    <div className="obs-toolbar">
      {next && <button type="button" className="run-link" onClick={() => {
        if (pageToken) setPrior(value => [...value, ...(page.currentData?.steps ?? [])]);
        setPageToken(next);
      }}>Load more steps</button>}
      {workflow.canPage && <button type="button" className="run-link" disabled={workflow.paging} onClick={() => void workflow.loadMore()}>Load older Runtime events</button>}
    </div>
  </>;
}

function formatUsd(value: number | null): string {
  return formatAbsent(value, amount =>
    '$' + amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 }));
}

function formatLatency(value: number | null): string {
  return formatAbsent(value, amount => amount.toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' ms');
}

function AgentExecutions({agent, selected, select, openWorkflow, openEval}: {
  agent: MonitoredAgent; selected: AgentSelection; select: (value: AgentSelection) => void; openWorkflow: (id: string) => void;
  openEval?: (taskId: string) => void;
}) {
  const transactions = useEvaluationTransactions();
  const [filter, setFilter] = useState('');
  const [status, setStatus] = useState('');
  const [pageToken, setPageToken] = useState<string>();
  const [prior, setPrior] = useState<AgentRun[]>([]);
  const page = useListAgentRunsQuery(pageToken ? {agent: agent.id, pageToken} : undefined, {skip: !pageToken});
  const extra = pageToken ? page.currentData?.agents.find(item => item.id === agent.id) : undefined;
  const runs = [...new Map([...(extra?.runs ?? []), ...prior, ...agent.runs].map(run => [run.id, run])).values()]
    .sort((left, right) => right.timestamp.localeCompare(left.timestamp) || left.id.localeCompare(right.id));
  const runId = selected.runId ?? runs[0]?.id;
  const run = runs.find(item => item.id === runId);
  const next = pageToken ? extra?.nextPageToken : agent.nextPageToken;
  return <section aria-label={agent.name + ' executions'} className="obs-execution">
    <div className="obs-toolbar"><h2>{agent.name} executions</h2>
      <label>Execution ID<input value={filter} onChange={event => setFilter(event.target.value)} /></label>
      <label>Status<select value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">All statuses</option>{[...new Set(runs.map(item => item.status))].map(value =>
          <option key={value} value={value}>{statusLabel(value)}</option>)}</select></label>
    </div>
    <div className="run-table-viewport" role="region" aria-label="Execution history" tabIndex={0}>
      <table className="run-table" aria-label="Execution history">
        <thead><tr>{['Execution ID', 'Trigger', 'Started', 'Finished', 'Duration', 'Status', 'Outcome', 'Cost', 'Latency', 'Summary', 'Version', 'Eval'].map(field =>
          <th key={field} scope="col">{field}</th>)}</tr></thead>
        <tbody>{runs.filter(item => item.id.toLowerCase().includes(filter.trim().toLowerCase()) && (!status || item.status === status)).map(item => {
          const linked = findMatchingTransaction(transactions, [item.id, item.workflowRunId]);
          const cost = recordedCost(item as unknown as Record<string, unknown>) ?? linked?.cost_usd ?? null;
          const latency = recordedLatencyMs(item as unknown as Record<string, unknown>) ?? linked?.first_answer_ms ?? linked?.time_ms ?? null;
          return <tr key={item.id} data-selected={item.id === runId}><th scope="row">
            <button className="run-row-button" type="button" aria-pressed={item.id === runId}
              onClick={() => select({agentId:agent.id, runId:item.id})}>{item.id}</button></th>
            <td>{item.trigger ?? 'Not recorded'}</td><td><Timestamp value={item.started} /></td><td><Timestamp value={item.finished} /></td>
            <td>{duration(item.duration)}</td><td>{statusLabel(item.status)}</td>
            <td>{item.verification?.status ? title(item.verification.status) : '—'}</td>
            <td>{linked && openEval ? <button type="button" className="run-link" onClick={() => openEval(linked.task_id)}>{formatUsd(cost)}</button>
              : formatUsd(cost)}</td>
            <td>{linked && openEval ? <button type="button" className="run-link" onClick={() => openEval(linked.task_id)}>{formatLatency(latency)}</button>
              : formatLatency(latency)}</td>
            <td>{item.summary ?? 'Not recorded'}</td><td>{item.version ?? 'Not recorded'}</td>
            <td>{linked && openEval
              ? <button type="button" className="run-link" onClick={() => openEval(linked.task_id)}>Open eval transaction</button>
              : '—'}</td></tr>;
        })}
        {agent.sourceAvailable === false ? <tr><td colSpan={12}>Log source unavailable.</td></tr>
          : !runs.length && <tr><td colSpan={12}>No recent executions.</td></tr>}
        {pageToken && (page.isError || extra?.sourceAvailable === false) && <tr><td colSpan={12}>Could not read the next page.
          <button className="run-link" type="button" onClick={() => void page.refetch()}>Retry history</button></td></tr>}</tbody>
      </table>
    </div>
    {next && <button type="button" className="run-link" onClick={() => {
      setPrior(value => [...value, ...(extra?.runs ?? [])]);
      setPageToken(next);
    }}>Load more executions</button>}
    {runId && <AgentTimeline key={runId} agentId={agent.id} runId={runId} workflowRunId={run?.workflowRunId}
      live={!run || ['started','waiting','retrying'].includes(run.status)} openWorkflow={openWorkflow} />}
    {runId && (() => {
      const linked = findMatchingTransaction(transactions, [runId, run?.workflowRunId]);
      return linked && openEval
        ? <button type="button" className="run-link" onClick={() => openEval(linked.task_id)}>Open eval transaction</button>
        : null;
    })()}
  </section>;
}

export function AgentActivity({selected, executions, select, openWorkflow, openEval}: {
  selected?: AgentSelection; executions?: boolean;
  select: (selection: AgentSelection) => void; openWorkflow: (id: string) => void;
  openEval?: (taskId: string) => void;
}) {
  const {currentData, isFetching, isError, refetch} = useListAgentRunsQuery(undefined, {pollingInterval: 30000});
  const liveAgents = currentData?.agents ?? [];
  // Staging login-off often returns empty agent-runs JSON; keep Fleet/Executions browsable.
  const agents =
    isLocalWalkthrough() && !isFetching && (isError || liveAgents.length === 0)
      ? DEMO_AGENTS
      : liveAgents;
  const walkthroughDemo = agents === DEMO_AGENTS;
  const latest = executions && !selected ? [...agents].sort((left, right) =>
    (right.runs[0]?.timestamp ?? '').localeCompare(left.runs[0]?.timestamp ?? ''))[0] : undefined;
  const agent = selected ? agents.find(item => item.id === selected.agentId) : latest;
  const selection = selected ?? (agent ? {agentId:agent.id} : undefined);
  return <section className="obs-execution" aria-label="Agent executions">
    {agent && selection ? <>
      <div className="obs-toolbar"><label>Agent<select value={agent.id} onChange={event => {
        const next = agents.find(item => item.id === event.target.value);
        if (next) select({agentId:next.id, runId:next.runs[0]?.id});
      }}>{agents.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>
      <AgentExecutions key={agent.id} agent={agent} selected={selection} select={select} openWorkflow={openWorkflow} openEval={openEval} />
    </>
      : <>
        <h2>Agents</h2>
        <p className="obs-note">
          Rates use up to 10 recent executions per agent within seven days.
          {walkthroughDemo ? ' · staging walkthrough sample' : ''}
        </p>
        <AgentOverview agents={agents} loading={isFetching} failed={!walkthroughDemo && isError} retry={refetch} select={select} />
      </>}
  </section>;
}
