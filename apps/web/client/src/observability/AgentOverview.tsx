import { useState } from 'react';
import { duration, Timestamp, title } from './ExecutionTimeline';
import type { AgentSelection } from './AgentActivity';
import type { AgentRun, MonitoredAgent } from './agentActivityApi';
import './agent-overview.css';

type Alert = NonNullable<MonitoredAgent['alerts']>[number];
type Tone = 'positive' | 'info' | 'warning' | 'error' | 'neutral';

const alertLabels: Record<string, string> = {
  log_source_unavailable: 'Log source unavailable',
  schedule_source_unavailable: 'Schedule unavailable',
  schedule_overdue: 'Scheduled attempt overdue',
  schedule_disabled: 'Scheduler job disabled',
  schedule_update_failed: 'Scheduler job update failed',
  scheduled_request_failed: 'Scheduler request failed',
  execution_timed_out: 'Execution timed out',
  heartbeat_expired: 'Execution heartbeat expired',
  completion_checkpoint_missing: 'Cloud Run finished without an agent completion checkpoint',
  incomplete_verification: 'Verification coverage is incomplete',
  missing_verification: 'Verification evidence missing',
  verified_failure: 'Verification found a failed outcome',
  execution_failed: 'Latest execution failed',
  repeated_failures: 'Repeated execution failures',
  repeated_step_failures: 'Repeated step failures',
  external_tool_failed: 'External tool failed',
};

const outcomes: Record<string, {label: string; tone: Tone}> = {
  verified_success: {label: 'Verified success', tone: 'positive'},
  verified_failure: {label: 'Verified failure', tone: 'error'},
  partially_successful: {label: 'Partial verification', tone: 'warning'},
  unverified: {label: 'Unverified', tone: 'warning'},
  verification_unavailable: {label: 'Verification unavailable', tone: 'warning'},
  not_applicable: {label: 'Verification not applicable', tone: 'neutral'},
};

function runState(agent: MonitoredAgent, run?: AgentRun): {label: string; tone: Tone} {
  if (agent.sourceAvailable === false) return {label: 'Logs unavailable', tone: 'warning'};
  if (agent.reliability === 'execution_timed_out') return {label: 'Timed out', tone: 'error'};
  if (agent.reliability === 'heartbeat_expired') return {label: 'Heartbeat expired', tone: 'error'};
  if (agent.reliability === 'completion_checkpoint_missing') return {label: 'Completion unrecorded', tone: 'warning'};
  if (!run) return {label: 'No recent executions', tone: 'neutral'};
  if (run.status === 'started' || run.status === 'retrying') {
    const elapsed = Date.now() - Date.parse(run.timestamp);
    const heartbeatFresh = run.heartbeatAware && elapsed <= (agent.heartbeatExpirySeconds ?? 60) * 1000;
    return heartbeatFresh ? {label: run.status === 'started' ? 'Running' : 'Retrying', tone: 'info'}
      : {label: 'Activity unconfirmed', tone: 'warning'};
  }
  if (run.status === 'waiting') return {label: 'Waiting', tone: 'warning'};
  if (run.status === 'failed') return {label: 'Failed', tone: 'error'};
  if (run.status === 'succeeded') return {label: 'Completed', tone: 'neutral'};
  return {label: title(run.status), tone: 'neutral'};
}

function scheduleReason(agent: MonitoredAgent) {
  switch (agent.scheduleUnavailable) {
    case 'access_denied': return 'Cloud Scheduler access denied';
    case 'job_not_found': return 'Cloud Scheduler job not found';
    case 'unavailable': return 'Cloud Scheduler could not be read';
    default: return 'Schedule unavailable';
  }
}

function Schedule({agent}: {agent: MonitoredAgent}) {
  if (agent.id === 'incident-triage') return 'On alert';
  const state = agent.schedule?.state;
  if (state === 'PAUSED') return 'Paused in Cloud Scheduler';
  if (state === 'DISABLED') return 'Disabled in Cloud Scheduler';
  if (state === 'UPDATE_FAILED') return 'Cloud Scheduler update failed';
  if (agent.schedule?.next) return <Timestamp value={agent.schedule.next} />;
  return state === 'ENABLED' ? 'Next attempt not reported' : scheduleReason(agent);
}

function agentAlerts(agent: MonitoredAgent): Alert[] {
  const alerts = new Map((agent.alerts ?? []).map(alert => [alert.code, alert]));
  const run = agent.runs[0];
  function add(code: string, severity = 'warning', executionId?: string) {
    if (!alerts.has(code)) alerts.set(code, {code, severity, executionId});
  }
  if (agent.sourceAvailable === false) add('log_source_unavailable');
  if (agent.scheduleUnavailable) add('schedule_source_unavailable');
  if (agent.schedule?.state === 'DISABLED') add('schedule_disabled', 'error');
  if (agent.schedule?.state === 'UPDATE_FAILED') add('schedule_update_failed', 'error');
  if (agent.reliability) {
    const schedulerAlert = agent.reliability === 'schedule_overdue';
    const severity = schedulerAlert || agent.reliability === 'completion_checkpoint_missing' ? 'warning' : 'error';
    add(agent.reliability, severity, schedulerAlert ? undefined : run?.id);
  }
  if (run?.status === 'failed' && !alerts.has('repeated_failures')) add('execution_failed', 'error', run.id);
  if (run?.verification?.status === 'verified_failure') add('verified_failure', 'error', run.id);
  if (run?.verification?.status === 'unverified' && run.status === 'succeeded') add('missing_verification', 'warning', run.id);
  if (run?.verification && ['partially_successful', 'verification_unavailable'].includes(run.verification.status)) {
    add('incomplete_verification', 'warning', run.id);
  }
  return [...alerts.values()];
}

function Status({label, tone}: {label: string; tone: Tone}) {
  return <span className="agent-overview-status" data-tone={tone}>{label}</span>;
}

function Rate({label, count, total, missing}: {label: string; count: number; total: number; missing: string}) {
  return <div className="agent-overview-rate">
    <dt>{label}</dt>
    <dd>{total ? <><strong>{Math.round(count * 100 / total)}%</strong><small>{count} / {total} runs</small></>
      : <span>{missing}</span>}</dd>
  </div>;
}

function AgentCard({agent, open}: {agent: MonitoredAgent; open: (value: AgentSelection) => void}) {
  const run = agent.runs[0];
  const terminal = agent.runs.slice(0, 10).filter(item => ['succeeded', 'failed', 'cancelled'].includes(item.status));
  const eligible = terminal.filter(item => item.verification?.status !== 'not_applicable');
  const available = agent.sourceAvailable !== false;
  const state = runState(agent, run);
  const outcome = run?.verification?.status ? outcomes[run.verification.status] : undefined;
  return <li className="agent-overview-card" data-tone={outcome?.tone === 'error' ? 'error' : state.tone}>
    <h3><button type="button" className="agent-overview-open" onClick={() => open({agentId: agent.id, runId: run?.id})}>
      {agent.name}<span aria-hidden="true">↗</span>
    </button></h3>
    <div className="agent-overview-statuses">
      <Status {...state} />
      {run && available && <Status {...(outcome ?? {label: 'Outcome not recorded', tone: 'neutral'})} />}
    </div>
    {available && run?.summary && <p className="agent-overview-summary">{run.summary}</p>}
    <dl className="agent-overview-facts">
      <div><dt>Last reported activity</dt><dd>{run ? <Timestamp value={run.timestamp} /> : '—'}</dd></div>
      {run?.latestStep && <div><dt>Last checkpoint</dt><dd>{title(run.latestStep)}</dd></div>}
      {run?.duration !== undefined && <div><dt>Duration</dt><dd>{duration(run.duration)}</dd></div>}
      <div><dt>{agent.id === 'incident-triage' ? 'Trigger' : 'Next scheduled attempt'}</dt><dd><Schedule agent={agent} /></dd></div>
    </dl>
    <dl className="agent-overview-rates">
      <Rate label="Execution success" count={terminal.filter(item => item.status === 'succeeded').length}
        total={available ? terminal.length : 0} missing={available ? 'No finished runs' : 'Unavailable'} />
      <Rate label="Verified success" count={eligible.filter(item => item.verification?.status === 'verified_success').length}
        total={available && eligible.some(item => item.verification) ? eligible.length : 0}
        missing={!available ? 'Unavailable' : eligible.length ? 'Not recorded' : terminal.length ? 'Not applicable' : 'No finished runs'} />
    </dl>
  </li>;
}

export function AgentOverview({agents, refreshing, failed, receivedAt, refresh, select}: {
  agents: MonitoredAgent[]; refreshing: boolean; failed: boolean; receivedAt?: number;
  refresh: () => void; select: (value: AgentSelection) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const alerts = agents.flatMap(agent => agentAlerts(agent).map(alert => ({agent, alert})))
    .sort((a, b) => Number(b.alert.severity === 'error') - Number(a.alert.severity === 'error')
      || Number(Boolean(b.alert.executionId)) - Number(Boolean(a.alert.executionId)));
  const visibleAlerts = showAll ? alerts : alerts.slice(0, 3);
  return <div className="agent-overview">
    <div className="agent-overview-heading">
      <h2>Cloud monitor history</h2>
      <div className="agent-overview-refresh">
        <p className="obs-note">{receivedAt ? <>Last updated <Timestamp value={new Date(receivedAt).toISOString()} /></> : 'Auto-refreshes every 30 seconds'}</p>
        <button type="button" className="agent-overview-button" disabled={refreshing} onClick={refresh}>
          {refreshing ? 'Refreshing…' : failed ? 'Retry agents' : 'Refresh'}
        </button>
      </div>
    </div>
    {failed && <p className="agent-overview-message" role="alert">Could not refresh agent executions.
      {agents.length > 0 && ' Showing the last available data.'}</p>}
    {!agents.length && !failed && <p className="agent-overview-message" role="status">
      {refreshing ? 'Loading monitored agents…' : 'No monitored agents for this workspace.'}</p>}
    {agents.length > 0 && <div className="agent-overview-content" data-alerts={alerts.length > 0}>
      {alerts.length > 0 && <section className="agent-overview-attention" aria-labelledby="agent-attention-heading">
        <div className="agent-overview-attention-heading"><h3 id="agent-attention-heading">Needs attention</h3>
          <span>{alerts.length} {alerts.length === 1 ? 'alert' : 'alerts'}</span></div>
        <ul id="agent-attention-list">{visibleAlerts.map(({agent, alert}) => <li key={`${agent.id}:${alert.code}`}>
          <Status label={alert.severity === 'error' ? 'Error' : 'Warning'} tone={alert.severity === 'error' ? 'error' : 'warning'} />
          <p><strong>{alertLabels[alert.code] ?? title(alert.code)}</strong>
            <span>{agent.name}{alert.code === 'schedule_source_unavailable' && agent.scheduleUnavailable && ` · ${scheduleReason(agent)}`}
              {alert.count !== undefined && ` · ${alert.count} ${alert.count === 1 ? 'occurrence' : 'occurrences'}`}</span>
            {alert.reason && <span>{alert.reason}</span>}</p>
          {alert.executionId && <button type="button" className="agent-overview-button"
            aria-label={`Investigate ${agent.name} – ${alertLabels[alert.code] ?? title(alert.code)}`}
            onClick={() => select({agentId: agent.id, runId: alert.executionId})}>Investigate <span aria-hidden="true">↗</span></button>}
        </li>)}</ul>
        {alerts.length > 3 && <button type="button" className="agent-overview-button" aria-expanded={showAll}
          aria-controls="agent-attention-list" onClick={() => setShowAll(value => !value)}>
          {showAll ? 'Show fewer alerts' : `Show ${alerts.length - 3} more`}</button>}
      </section>}
      <div className="agent-overview-cards">
        <ul className="agent-overview-grid" aria-label="Monitored agents">{agents.map(agent => <AgentCard key={agent.id} agent={agent} open={select} />)}</ul>
        <p className="obs-note">Rates sample up to 10 recent runs per agent within seven days. Verified success uses finished runs eligible for verification.</p>
      </div>
    </div>}
  </div>;
}
