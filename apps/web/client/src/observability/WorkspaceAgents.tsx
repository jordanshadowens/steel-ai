import { useEffect, useRef, useState, type ReactNode } from 'react';
import { runStatusLabel } from '../api/runStatus';
import {
  useListWorkspaceAgentsQuery,
  workspaceConnectionLabel,
  workspaceScheduleLabel,
  type WorkspaceAgent,
} from '../api/workspaceAgentsApi';
import { navigate, routeHref } from '../app/router';
import { Timestamp } from './ExecutionTimeline';
import './agent-overview.css';

export function WorkspaceObservabilityLink({ query, children }: { query?: URLSearchParams; children: ReactNode }) {
  return <a className="run-link" href={routeHref('observability', query)} onClick={(event) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate('observability', query);
  }}>{children}</a>;
}

function ScheduleLink({ agent }: { agent: WorkspaceAgent }) {
  const query = new URLSearchParams({ workflow: agent.workflow_id, version: String(agent.schedule?.version ?? agent.version) });
  return <a className="run-link" href={routeHref('runner', query)} onClick={(event) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate('runner', query);
  }}>Configure in Runner</a>;
}

function AgentSummary({ agent }: { agent: WorkspaceAgent }) {
  return <dl className="agent-overview-facts">
    <div><dt>Published version</dt><dd>v{agent.version}</dd></div>
    <div><dt>Connection</dt><dd>{workspaceConnectionLabel[agent.connection_status]}</dd></div>
    {agent.last_heartbeat_at && <div><dt>Last runner check-in</dt><dd><Timestamp value={agent.last_heartbeat_at} /></dd></div>}
    <div><dt>Schedule</dt><dd>{workspaceScheduleLabel(agent.schedule)}</dd></div>
    {agent.schedule?.enabled && agent.schedule.next_due_at && <div><dt>Next due</dt><dd>
      <Timestamp value={agent.schedule.next_due_at} />
    </dd></div>}
    <div><dt>Latest run</dt><dd>{agent.latest_run ? runStatusLabel(agent.latest_run.status) : 'No runs recorded'}</dd></div>
    {agent.latest_run?.verification_reason && <div><dt>Verification</dt><dd>{agent.latest_run.verification_reason}</dd></div>}
  </dl>;
}

function WorkspaceAgentCard({ agent }: { agent: WorkspaceAgent }) {
  const query = new URLSearchParams({ workspaceAgent: agent.workflow_id });
  if (agent.latest_run) query.set('run', agent.latest_run.run_id);
  return <li className="agent-overview-card" data-tone={agent.connection_status === 'offline' ? 'error' : undefined}>
    <h3>{agent.name || agent.workflow_id}</h3>
    <AgentSummary agent={agent} />
    <div className="workspace-agent-actions">
      <WorkspaceObservabilityLink query={query}>View executions</WorkspaceObservabilityLink>
      <ScheduleLink agent={agent} />
    </div>
  </li>;
}

export function WorkspaceAgents() {
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  const query = useListWorkspaceAgentsQuery(cursor ? { cursor } : undefined, { pollingInterval: 30000 });
  const agents = query.currentData?.agents ?? [];
  const next = query.currentData?.next_cursor;
  return <section className="agent-overview workspace-agents" aria-labelledby="workspace-agents-heading">
    <div className="agent-overview-heading">
      <h2 id="workspace-agents-heading">Workspace agents</h2>
      <div className="agent-overview-refresh">
        {query.fulfilledTimeStamp && <p className="obs-note">Last updated <Timestamp value={new Date(query.fulfilledTimeStamp).toISOString()} /></p>}
        <button type="button" className="agent-overview-button" disabled={query.isFetching} onClick={() => void query.refetch()}>
          {query.isFetching ? 'Refreshing…' : 'Refresh workspace agents'}
        </button>
      </div>
    </div>
    {query.isError && <p className="agent-overview-message" role="alert">Could not refresh workspace agents.
      {agents.length > 0 && ' Showing the last available data.'}</p>}
    {agents.length === 0 && !query.isError && <p className="agent-overview-message" role="status">
      {query.isFetching ? 'Loading workspace agents…' : cursor ? 'No published agents on this page.'
        : 'Publish a workflow in Creator to add it here.'}
    </p>}
    {agents.length > 0 && <ul className="agent-overview-grid" aria-label="Published workspace agents">
      {agents.map((agent) => <WorkspaceAgentCard key={agent.workflow_id} agent={agent} />)}
    </ul>}
    {(cursor || next) && <nav className="workspace-agent-actions" aria-label="Workspace agent pages">
      <button type="button" className="agent-overview-button" disabled={!cursor} onClick={() => setCursors(cursors.slice(0, -1))}>
        Previous page
      </button>
      <button type="button" className="agent-overview-button" disabled={!next || query.isFetching} onClick={() => {
        if (next) setCursors([...cursors, next]);
      }}>Next page</button>
    </nav>}
  </section>;
}

export function WorkspaceAgentHeader({ workflowId }: { workflowId: string }) {
  const query = useListWorkspaceAgentsQuery({ workflow_id: workflowId }, { pollingInterval: 10000 });
  const agent = query.currentData?.agents.find((entry) => entry.workflow_id === workflowId);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [workflowId]);
  return <section className="agent-overview workspace-agents" aria-label="Workspace agent details">
    <div className="agent-overview-heading">
      <h2 ref={heading} tabIndex={-1}>{agent ? agent.name || agent.workflow_id : 'Workspace agent'}</h2>
      <WorkspaceObservabilityLink>Back to agents</WorkspaceObservabilityLink>
    </div>
    {query.isError && <p role="alert" className="agent-overview-message">Could not load agent details. <button type="button"
      className="agent-overview-button" onClick={() => void query.refetch()}>Retry</button></p>}
    {agent ? <div className="agent-overview-card">
      <AgentSummary agent={agent} />
      <div className="workspace-agent-actions"><ScheduleLink agent={agent} />
        {agent.latest_run && <WorkspaceObservabilityLink query={new URLSearchParams({ workspaceAgent: workflowId, run: agent.latest_run.run_id })}>
          Inspect latest run
        </WorkspaceObservabilityLink>}
      </div>
    </div> : !query.isError && <p className="agent-overview-message" role="status">
      {query.isFetching ? 'Loading agent details…' : 'This workflow is no longer published.'}
    </p>}
  </section>;
}
