import { type Ref, type RefObject, useEffect, useId, useRef, useState } from 'react';
import { routeHref } from '../app/router';
import { AgentOutcomeChecks, receiptVerificationReason } from './AgentOutcomeChecks';
import { AgentOverview } from './AgentOverview';
import { GoldenSignalsSummary } from './GoldenSignalsSummary';
import { AgentRunHandoff } from './AgentRunHandoff';
import { checkpointEvent, duration, ExecutionTimeline, Timestamp, title } from './ExecutionTimeline';
import { type AgentOutcomeCheck, type AgentRun, type AgentStepsPage, type HistorySearch, type MonitoredAgent,
  useGetAgentDecisionsQuery, useGetAgentStepsQuery, useListAgentRunsQuery } from './agentActivityApi';
import { useRuntimeTimeline } from './runtimeTimeline';
import { DecisionComparisonCell } from './DecisionRecords';
import { RecordedTable } from './RunData';
import './agent-execution.css';

export type AgentSelection = {agentId: string; runId?: string};

function statusLabel(status?: string) {
  if (status === 'started') return 'Running';
  if (status === 'succeeded') return 'Completed';
  return status ? title(status) : 'Unknown';
}

const historyStatuses = ['started','waiting','retrying','succeeded','failed','cancelled','observed'];
const historyOutcomes = ['verified_success','verified_failure','partially_successful','unverified','verification_unavailable','not_applicable'];
const historySeverities = ['DEFAULT','DEBUG','INFO','NOTICE','WARNING','ERROR','CRITICAL','ALERT','EMERGENCY'];

function versionLabel(run: AgentRun) {
  const workflow = run.workflowVersion && 'Workflow v' + run.workflowVersion;
  const parts = [...new Set([workflow, run.version].filter(Boolean))];
  return parts.length ? parts.join(' · ') : 'Not recorded';
}

const reliabilityDetails = {
  execution_timed_out: {status:'Timed out', detail:'Cloud Run reported a timeout.'},
  completion_checkpoint_missing: {status:'Completion unconfirmed', detail:'Cloud Run finished and the agent completion checkpoint is missing.'},
  heartbeat_expired: {status:'Stalled', detail:'Cloud Run reports the execution is running and the agent heartbeat is overdue.'},
};

function SelectedExecution({agent, runId, run, signal, outcomeChecks, summaryLoading, summaryFailed, retry, headingRef, showTimeline}: {
  agent: MonitoredAgent; runId: string; run?: AgentRun;
  signal?: NonNullable<MonitoredAgent['alerts']>[number];
  outcomeChecks?: AgentOutcomeCheck[];
  summaryLoading: boolean; summaryFailed: boolean; retry: () => void;
  headingRef: Ref<HTMLHeadingElement>; showTimeline: () => void;
}) {
  const heading = useId();
  const [copyStatus, setCopyStatus] = useState<'copied' | 'unavailable'>();
  const reliability = signal ? reliabilityDetails[signal.code as keyof typeof reliabilityDetails] : undefined;
  const verification = run?.verification;
  const hasVerificationEvidence = verification && [verification.method, verification.expected, verification.observed,
    verification.timestamp].some(value => value != null);
  const active = run?.status === 'started' || run?.status === 'retrying';
  const stale = active && (!run.heartbeatAware || Date.now() - Date.parse(run.timestamp) > (agent.heartbeatExpirySeconds ?? 60) * 1000);
  const status = reliability?.status ?? (stale ? 'Activity unconfirmed' : statusLabel(run?.status));
  const outcome = verification?.status;
  const route = routeHref('observability', new URLSearchParams({agent:agent.id, execution:runId}));
  const href = new URL(route, window.location.origin + window.location.pathname).href;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(href);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('unavailable');
    }
  }

  return <section className="agent-run-summary" aria-labelledby={heading}>
    <div className="agent-run-summary-header">
      <div><h3 id={heading} aria-describedby={heading + '-id'} tabIndex={-1} ref={headingRef}>Selected execution</h3>
        <code id={heading + '-id'}>{runId}</code></div>
      <div className="agent-run-summary-actions">
        <button type="button" className="agent-run-primary" onClick={showTimeline}>View evidence timeline</button>
        <button type="button" className="run-link" onClick={() => void copyLink()}>Copy execution link</button>
      </div>
    </div>
    <div role="status" className="agent-run-copy-status">
      {copyStatus === 'copied' && 'Execution link copied.'}
      {copyStatus === 'unavailable' && <>Copy unavailable. <a href={href}>Open the execution link</a> to copy its address.</>}
    </div>
    {reliability && <p className="agent-run-signal">{reliability.detail} {signal?.at &&
      <>Observed <Timestamp value={signal.at} />.</>}</p>}
    {run?.summary && <p className="agent-run-summary-text">{run.summary}</p>}
    {run && <dl className="agent-run-facts">
      <div><dt>Execution status</dt><dd data-alert={Boolean(reliability || stale || run.status === 'failed')}>{status}</dd></div>
      <div><dt>Verification outcome</dt><dd data-alert={outcome !== 'verified_success' && outcome !== 'not_applicable'}>{title(outcome)}</dd></div>
      <div><dt>Started</dt><dd><Timestamp value={run.started} /></dd></div>
      <div><dt>Finished</dt><dd><Timestamp value={run.finished} /></dd></div>
      <div><dt>Duration</dt><dd>{duration(run.duration)}</dd></div>
      <div><dt>Last recorded activity</dt><dd>{title(run.latestStep)}</dd></div>
    </dl>}
    <AgentOutcomeChecks checks={outcomeChecks} fallback={receiptVerificationReason(agent.id, verification)} />
    {hasVerificationEvidence && <details className="agent-run-verification"><summary>Verification evidence</summary>
      <RecordedTable value={{method:verification.method, expected:verification.expected, observed:verification.observed,
        checked_at:verification.timestamp}} />
    </details>}
    {run && <AgentRunHandoff agentName={agent.name} executionHref={href} executionStatus={status}
      verificationStatus={title(outcome)} run={run} outcomeChecks={outcomeChecks}
      cloudSignal={reliability && {detail:reliability.detail, at:signal?.at}} />}
    {!run && (summaryFailed && !summaryLoading ? <p role="alert">Could not load the execution summary.{' '}
      <button type="button" className="run-link" onClick={retry}>Retry summary</button></p>
      : <p role="status">{summaryLoading ? 'Loading execution summary…' : 'Execution summary unavailable.'}</p>)}
  </section>;
}

function AgentTimeline({agentId, runId, workflowRunId, query, live, openWorkflow, evidenceRef}: {
  live: boolean;
  agentId: string; runId: string; workflowRunId?: string; openWorkflow: (id: string) => void;
  query: {currentData?: AgentStepsPage; isFetching: boolean; isError: boolean; refetch: () => unknown};
  evidenceRef: Ref<HTMLDivElement>;
}) {
  const [pageToken, setPageToken] = useState<string>();
  const [prior, setPrior] = useState<NonNullable<typeof query.currentData>['steps']>([]);
  const [observed, setObserved] = useState<NonNullable<typeof query.currentData>['steps']>([]);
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
  return <div className="agent-run-timeline" role="region" aria-label="Execution evidence" ref={evidenceRef} tabIndex={-1}>
    {linked && <a className="run-link" href={routeHref('observability', new URLSearchParams({run:linked}))} onClick={event => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openWorkflow(linked);
    }}>Open Steel workflow run</a>}
    {agentId === 'incident-triage' &&
      <GoldenSignalsSummary snapshot={query.currentData?.goldenSignals} live={live}
        loading={query.isFetching && !query.currentData} failed={query.isError} />}
    <ExecutionTimeline events={[...steps.map(checkpointEvent), ...workflow.events]} replayEnabled
      loading={(query.isFetching && !query.currentData) || workflow.loading}
      failed={current.isError || workflow.error} retry={() => {void current.refetch(); if (workflow.error) workflow.retry();}} />
    {(next || workflow.canPage) && <div className="obs-toolbar">
      {next && <button type="button" className="run-link" onClick={() => {
        if (pageToken) setPrior(value => [...value, ...(page.currentData?.steps ?? [])]);
        setPageToken(next);
      }}>Load more steps</button>}
      {workflow.canPage && <button type="button" className="run-link" disabled={workflow.paging} onClick={() => void workflow.loadMore()}>Load older Runtime events</button>}
    </div>}
  </div>;
}

function AgentExecutions({agent, selected, select, openWorkflow, headingRef}: {
  agent: MonitoredAgent; selected: AgentSelection; select: (value: AgentSelection) => void; openWorkflow: (id: string) => void;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const [filter, setFilter] = useState('');
  const [status, setStatus] = useState('');
  const [outcome, setOutcome] = useState('');
  const [version, setVersion] = useState('');
  const [severity, setSeverity] = useState('');
  const [resource, setResource] = useState('');
  const [from, setFrom] = useState('');
  const [through, setThrough] = useState('');
  const [search, setSearch] = useState<HistorySearch>();
  const [compareId, setCompareId] = useState('');
  const [pageToken, setPageToken] = useState<string>();
  const [prior, setPrior] = useState<AgentRun[]>([]);
  const evidenceRef = useRef<HTMLDivElement>(null);
  const requestedRun = useRef<string | undefined>(undefined);
  const remote = Boolean(pageToken || search);
  const page = useListAgentRunsQuery(remote ? {agent: agent.id, ...search, pageToken} : undefined, {skip: !remote});
  const extra = remote ? page.currentData?.agents.find(item => item.id === agent.id) : undefined;
  const runs = [...new Map([...(extra?.runs ?? []), ...prior, ...(search ? [] : agent.runs)].map(run => [run.id, run])).values()]
    .sort((left, right) => right.timestamp.localeCompare(left.timestamp) || left.id.localeCompare(right.id));
  const runId = selected.runId ?? runs[0]?.id;
  const knownRun = runs.find(item => item.id === runId) ?? agent.runs.find(item => item.id === runId);
  const lookup = useListAgentRunsQuery(runId ? {agent:agent.id, execution:runId} : undefined,
    {skip:!runId || Boolean(knownRun) || agent.sourceAvailable === false});
  const lookupAgent = lookup.currentData?.agents.find(item => item.id === agent.id);
  const run = knownRun ?? lookupAgent?.runs.find(item => item.id === runId);
  const live = !run || ['started','waiting','retrying'].includes(run.status);
  const steps = useGetAgentStepsQuery({agentId:agent.id, runId:runId ?? '', latest:true},
    {skip:!runId, pollingInterval:runId && live ? 10000 : 0});
  const signal = runId ? [agent, extra, lookupAgent].flatMap(source => source?.alerts ?? [])
    .find(alert => alert.executionId === runId && Object.hasOwn(reliabilityDetails, alert.code)) : undefined;
  const compare = compareId === runId ? undefined : runs.find(item => item.id === compareId);
  const currentDecisions = useGetAgentDecisionsQuery({agent:agent.id, execution:run?.id}, {skip:!run || !compare});
  const priorDecisions = useGetAgentDecisionsQuery({agent:agent.id, execution:compare?.id}, {skip:!run || !compare});
  const next = remote ? extra?.nextPageToken : agent.nextPageToken;
  const sourceUnavailable = remote ? extra?.sourceAvailable === false : agent.sourceAvailable === false;

  useEffect(() => {
    if (!runId || requestedRun.current !== runId) return;
    requestedRun.current = undefined;
    headingRef.current?.focus();
  }, [runId]);

  return <section aria-label={agent.name + ' executions'} className="obs-execution">
    <h2 ref={runId ? undefined : headingRef} tabIndex={runId ? undefined : -1}>{agent.name} executions</h2>
    {runId && <SelectedExecution key={'summary-' + runId} agent={agent} runId={runId} run={run} signal={signal}
      outcomeChecks={steps.currentData?.outcomeChecks}
      summaryLoading={lookup.isFetching} summaryFailed={lookup.isError || lookupAgent?.sourceAvailable === false}
      retry={() => void lookup.refetch()}
      headingRef={headingRef} showTimeline={() => {
        evidenceRef.current?.focus({preventScroll:true});
        evidenceRef.current?.scrollIntoView?.({block:'start'});
      }} />}
    <form className="obs-toolbar" onSubmit={event => {
      event.preventDefault();
      setPrior([]);
      setPageToken(undefined);
      setSearch(filter.trim() || status || outcome || version.trim() || severity || resource.trim() || from || through ? {
        execution:filter.trim() || undefined, status:status || undefined, outcome:outcome || undefined,
        version:version.trim() || undefined, severity:severity || undefined, resource:resource.trim() || undefined,
        from:from ? new Date(from + 'T00:00:00').toISOString() : undefined,
        to:through ? new Date(through + 'T23:59:59.999').toISOString() : undefined,
      } : undefined);
    }}>
      <label>Execution ID<input maxLength={256} value={filter} onChange={event => setFilter(event.target.value)} /></label>
      <label>Status<select value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">All statuses</option>{historyStatuses.map(value =>
          <option key={value} value={value}>{statusLabel(value)}</option>)}</select></label>
      <label>Outcome<select value={outcome} onChange={event => setOutcome(event.target.value)}>
        <option value="">All outcomes</option>{historyOutcomes.map(value =>
          <option key={value} value={value}>{title(value)}</option>)}</select></label>
      <label>Version<input maxLength={120} value={version} onChange={event => setVersion(event.target.value)} /></label>
      <label>Checkpoint severity<select value={severity} onChange={event => setSeverity(event.target.value)}>
        <option value="">All severities</option>{historySeverities.map(value =>
          <option key={value} value={value}>{value}</option>)}</select></label>
      <label>Resource<input maxLength={200} value={resource} onChange={event => setResource(event.target.value)} /></label>
      <label>From<input type="date" value={from} onChange={event => setFrom(event.target.value)} /></label>
      <label>Through<input type="date" value={through} min={from || undefined} onChange={event => setThrough(event.target.value)} /></label>
      <button type="submit" className="run-link">Search executions</button>
    </form>
    <div className="run-table-viewport" role="region" aria-label="Execution history" tabIndex={0}>
      <table className="run-table" aria-label="Execution history">
        <thead><tr>{['Execution ID', 'Trigger', 'Started', 'Finished', 'Duration', 'Status', 'Outcome', 'Summary', 'Version'].map(field =>
          <th key={field} scope="col">{field}</th>)}</tr></thead>
        <tbody>{runs.map(item =>
          <tr key={item.id} data-selected={item.id === runId}><th scope="row">
            <button className="run-row-button" type="button" aria-pressed={item.id === runId} onClick={() => {
              if (item.id === runId) headingRef.current?.focus();
              else requestedRun.current = item.id;
              select({agentId:agent.id, runId:item.id});
            }}>{item.id}</button></th>
            <td>{item.trigger ?? 'Not recorded'}</td><td><Timestamp value={item.started} /></td><td><Timestamp value={item.finished} /></td>
            <td>{duration(item.duration)}</td><td>{statusLabel(item.status)}</td><td>{title(item.verification?.status)}</td>
            <td>{item.summary ?? 'Not recorded'}</td><td>{versionLabel(item)}</td></tr>)}
        {sourceUnavailable ? <tr><td colSpan={9}>Log source unavailable.</td></tr>
          : !runs.length && !page.isError && <tr><td colSpan={9}>
            {remote && page.isFetching ? 'Searching execution history…' : search ? 'No matching executions on this page.' : 'No recent executions.'}
          </td></tr>}
        {remote && page.isError && <tr><td colSpan={9}>Could not read execution history.
          <button className="run-link" type="button" onClick={() => void page.refetch()}>Retry history</button></td></tr>}</tbody>
      </table>
    </div>
    {next && <button type="button" className="run-link" disabled={page.isFetching} onClick={() => {
      setPrior(value => [...value, ...(extra?.runs ?? [])]);
      setPageToken(next);
    }}>Load more executions</button>}
    {run && runs.length > 1 && <div className="obs-toolbar"><label>Compare with<select value={compare?.id ?? ''}
      onChange={event => setCompareId(event.target.value)}>
      <option value="">Select an execution</option>{runs.filter(item => item.id !== run.id).map(item =>
        <option key={item.id} value={item.id}>{item.id}</option>)}</select></label></div>}
    {run && compare && <div className="run-table-viewport" role="region" aria-label="Execution comparison" tabIndex={0}>
      <table className="run-table" aria-label="Execution comparison">
        <thead><tr><th scope="col">Field</th><th scope="col">{run.id}</th><th scope="col">{compare.id}</th></tr></thead>
        <tbody>
          <tr><th scope="row">Started</th><td><Timestamp value={run.started} /></td><td><Timestamp value={compare.started} /></td></tr>
          <tr><th scope="row">Status</th><td>{statusLabel(run.status)}</td><td>{statusLabel(compare.status)}</td></tr>
          <tr><th scope="row">Outcome</th><td>{title(run.verification?.status)}</td><td>{title(compare.verification?.status)}</td></tr>
          <tr><th scope="row">Duration</th><td>{duration(run.duration)}</td><td>{duration(compare.duration)}</td></tr>
          <tr><th scope="row">Version</th><td>{versionLabel(run)}</td><td>{versionLabel(compare)}</td></tr>
          <tr><th scope="row">Summary</th><td>{run.summary ?? 'Not recorded'}</td><td>{compare.summary ?? 'Not recorded'}</td></tr>
          <tr><th scope="row">Decision evidence</th>
            <td><DecisionComparisonCell page={currentDecisions.currentData} error={currentDecisions.isError} /></td>
            <td><DecisionComparisonCell page={priorDecisions.currentData} error={priorDecisions.isError} /></td>
          </tr>
        </tbody>
      </table>
    </div>}
    {runId && <AgentTimeline key={runId} agentId={agent.id} runId={runId} workflowRunId={run?.workflowRunId}
      query={steps} live={live} openWorkflow={openWorkflow} evidenceRef={evidenceRef} />}
  </section>;
}

export function AgentActivity({selected, select, openWorkflow}: {
  selected?: AgentSelection;
  select: (selection: AgentSelection) => void; openWorkflow: (id: string) => void;
}) {
  const {currentData, isFetching, isError, refetch, fulfilledTimeStamp} =
    useListAgentRunsQuery(undefined, {pollingInterval: 30000});
  const headingRef = useRef<HTMLHeadingElement>(null);
  const wasShowingExecutions = useRef(false);
  const agents = currentData?.agents ?? [];
  const agent = selected && agents.find(item => item.id === selected.agentId);
  const showingExecutions = Boolean(agent);
  useEffect(() => {
    if (showingExecutions && !wasShowingExecutions.current) headingRef.current?.focus();
    wasShowingExecutions.current = showingExecutions;
  }, [showingExecutions]);

  return <section className="obs-execution" aria-label="Agent executions">
    {agent && selected ? <>
      <div className="obs-toolbar"><label>Agent<select value={agent.id} onChange={event => {
        const next = agents.find(item => item.id === event.target.value);
        if (next) select({agentId:next.id, runId:next.runs[0]?.id});
      }}>{agents.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>
      <AgentExecutions key={agent.id} agent={agent} selected={selected} select={select} openWorkflow={openWorkflow} headingRef={headingRef} />
    </>
      : <AgentOverview agents={agents} refreshing={isFetching} failed={isError} receivedAt={fulfilledTimeStamp}
          refresh={() => void refetch()} select={select} />}
  </section>;
}
