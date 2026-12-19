import { useEffect, useMemo, useState } from 'react';
import { routeHref, routeSearch } from '../app/router';
import { authenticatedFetch } from '../auth/session';
import { isLocalWalkthrough } from '../cloud/localWalkthrough';
import {
  useGetAgentStepsQuery,
  useListAgentRunsQuery,
  type Checkpoint,
  type MonitoredAgent,
} from './agentActivityApi';
import { DEMO_AGENTS, DEMO_STEPS } from './auditTrailDemo';
import { RecordedTable, approved } from './RunData';
import {
  Timestamp,
  checkpointEvent,
  duration,
  title,
  type TimelineEvent,
} from './ExecutionTimeline';
import { findMatchingTransaction } from './productionEvidence';
import { useEvaluationTransactions } from './useEvaluationTransactions';

export type AuditEvent = TimelineEvent & {
  kind: string;
  tool: string;
  agentId: string;
  agentName: string;
  runId: string;
  parentId?: string;
  isError: boolean;
};

type TimeRange = '1h' | '24h' | '7d' | 'all';

/** Demo fixtures for local/dev and staging login-off walkthrough. */
function isDemoFallbackAllowed() {
  if (isLocalWalkthrough()) return true;
  return (
    import.meta.env.DEV &&
    (import.meta.env.VITE_OBS_DEMO === '1' ||
      new URLSearchParams(window.location.search).get('obsDemo') === '1' ||
      window.location.hash.includes('obsDemo=1'))
  );
}

function kindOf(event: TimelineEvent, checkpoint?: Checkpoint) {
  if (checkpoint?.eventType) return checkpoint.eventType;
  if (event.verification) return 'verification';
  if (event.status === 'failed' || event.severity === 'ERROR') return 'error';
  if (event.source?.toLowerCase() === 'tool' || event.source?.toLowerCase() === 'runtime')
    return event.source.toLowerCase() === 'runtime' ? 'workflow_event' : 'tool_use';
  if (/start|accept|begin/i.test(event.step)) return 'run_started';
  return 'step';
}

function toolOf(event: TimelineEvent, checkpoint?: Checkpoint) {
  if (checkpoint?.source === 'tool' || event.source?.toLowerCase() === 'tool') return event.step;
  if (event.source?.toLowerCase() === 'runtime') return 'runtime';
  return event.source || 'agent';
}

function toAuditEvent(
  event: TimelineEvent,
  agent: MonitoredAgent,
  runId: string,
  checkpoint?: Checkpoint,
): AuditEvent {
  const kind = kindOf(event, checkpoint);
  return {
    ...event,
    kind,
    tool: toolOf(event, checkpoint),
    agentId: agent.id,
    agentName: agent.name,
    runId,
    parentId: event.trace?.parent_span_id
      ? event.trace.trace_id + '/' + event.trace.parent_span_id
      : undefined,
    isError:
      event.status === 'failed' ||
      event.severity === 'ERROR' ||
      Boolean(checkpoint?.error) ||
      kind === 'error',
  };
}

function rangeStart(range: TimeRange) {
  if (range === 'all') return 0;
  const hours = range === '1h' ? 1 : range === '24h' ? 24 : 24 * 7;
  return Date.now() - hours * 3600_000;
}

function csvEscape(value: string) {
  return /["\n,]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
}

function downloadCsv(events: AuditEvent[]) {
  const header = ['time', 'kind', 'tool', 'agent', 'run_id', 'step', 'status', 'severity', 'summary', 'is_error'];
  const rows = events.map(event => [
    event.time ?? '',
    event.kind,
    event.tool,
    event.agentName,
    event.runId,
    event.step,
    event.status ?? '',
    event.severity,
    event.why ?? event.result ?? '',
    String(event.isError),
  ].map(csvEscape).join(','));
  const blob = new Blob([[header.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'steel-observability-audit-trail.csv';
  anchor.click();
  URL.revokeObjectURL(url);
}

function StatusChip({ label, tone }: { label: string; tone?: 'ok' | 'warn' | 'error' | 'live' | 'muted' }) {
  return <span className="obs-chip" data-tone={tone ?? 'muted'}>{label}</span>;
}

function toneFor(event: AuditEvent): 'ok' | 'warn' | 'error' | 'live' | 'muted' {
  if (event.isError || event.status === 'failed') return 'error';
  if (event.status === 'started' || event.status === 'waiting' || event.status === 'retrying') return 'live';
  if (event.severity === 'WARN' || event.verification?.status === 'partially_successful') return 'warn';
  if (event.status === 'succeeded' || event.verification?.status === 'verified_success') return 'ok';
  return 'muted';
}

function useLocalAgents(): {
  agents: MonitoredAgent[];
  loading: boolean;
  failed: boolean;
  demo: boolean;
  source: string;
  retry: () => void;
} {
  const query = useListAgentRunsQuery(undefined, { pollingInterval: 15000 });
  const agents = query.currentData?.agents ?? [];
  const empty = !query.isFetching && !query.isError && !agents.length;
  const apiSource = (query.currentData as { source?: string } | undefined)?.source;
  // Demo fixtures only when the local/runtime API has no data and demo fallback is enabled.
  if (isDemoFallbackAllowed() && (query.isError || empty) && !query.isFetching) {
    return { agents: DEMO_AGENTS, loading: false, failed: false, demo: true, source: 'demo', retry: () => void query.refetch() };
  }
  return {
    agents,
    loading: query.isFetching,
    failed: query.isError,
    demo: apiSource === 'demo',
    source: apiSource || (agents.length ? 'local' : 'empty'),
    retry: () => void query.refetch(),
  };
}

function AgentStepsLoader({
  agent,
  runId,
  onSteps,
}: {
  agent: MonitoredAgent;
  runId: string;
  onSteps: (agentId: string, runId: string, steps: Checkpoint[]) => void;
}) {
  const query = useGetAgentStepsQuery(
    { agentId: agent.id, runId, latest: true },
    { pollingInterval: 0 },
  );
  useEffect(() => {
    if (query.currentData?.steps?.length) {
      onSteps(agent.id, runId, query.currentData.steps);
      return;
    }
    if (isDemoFallbackAllowed() && (query.isError || (!query.isFetching && !(query.currentData?.steps?.length)))) {
      onSteps(agent.id, runId, DEMO_STEPS[agent.id + '/' + runId] ?? []);
    }
  }, [agent.id, runId, onSteps, query.currentData?.steps, query.isError, query.isFetching]);
  return null;
}

export function AuditTrail({
  openAgent,
  openWorkflow,
  openEval,
}: {
  openAgent: (agentId: string, runId?: string) => void;
  openWorkflow: (runId: string) => void;
  openEval?: (taskId: string) => void;
}) {
  const { agents, loading, failed, demo, source, retry } = useLocalAgents();
  const transactions = useEvaluationTransactions();
  const [stepsByRun, setStepsByRun] = useState<Record<string, Checkpoint[]>>({});
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [tool, setTool] = useState('');
  const [agentFilter, setAgentFilter] = useState('');
  const [range, setRange] = useState<TimeRange>('all');
  const [severityChip, setSeverityChip] = useState('');
  const [selectedId, setSelectedId] = useState<string>();
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [expandedInline, setExpandedInline] = useState<Set<string>>(() => new Set());
  const [draftStep, setDraftStep] = useState('manual_check');
  const [draftReason, setDraftReason] = useState('');
  const [recording, setRecording] = useState(false);
  const [recordNotice, setRecordNotice] = useState('');

  const loadTargets = useMemo(() => {
    const targets: { agent: MonitoredAgent; runId: string }[] = [];
    for (const agent of agents) {
      if (agentFilter && agent.id !== agentFilter) continue;
      for (const run of agent.runs.slice(0, 8)) targets.push({ agent, runId: run.id });
    }
    return targets;
  }, [agents, agentFilter]);

  useEffect(() => {
    if (!demo) return;
    const next: Record<string, Checkpoint[]> = {};
    for (const { agent, runId } of loadTargets) {
      next[agent.id + '/' + runId] = DEMO_STEPS[agent.id + '/' + runId] ?? [];
    }
    setStepsByRun(next);
  }, [demo, loadTargets]);

  async function recordEvent() {
    const agent = agents.find(item => item.id === agentFilter) ?? agents[0];
    if (!agent?.runs[0]) {
      setRecordNotice('Load a local agent run before recording.');
      return;
    }
    setRecording(true);
    setRecordNotice('');
    try {
      const response = await authenticatedFetch('/api/observability/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agentId: agent.id,
          runId: agent.runs[0].id,
          step: draftStep || 'manual_check',
          status: 'succeeded',
          severity: 'INFO',
          source: 'agent',
          eventType: 'step',
          reason: draftReason || 'Recorded from local Observability trail',
          duration: 25,
        }),
      });
      if (!response.ok) throw new Error('Record failed');
      const body = await response.json() as { event?: { id: string; runId: string } };
      setRecordNotice(`Persisted event ${body.event?.id ?? ''} on run ${body.event?.runId ?? agent.runs[0].id}`);
      retry();
    } catch {
      setRecordNotice('Could not persist event to local SQLite.');
    } finally {
      setRecording(false);
    }
  }

  async function exportFromSource() {
    try {
      const params = new URLSearchParams();
      if (agentFilter) params.set('agent', agentFilter);
      if (kind) params.set('kind', kind);
      if (tool) params.set('tool', tool);
      if (search.trim()) params.set('q', search.trim());
      const response = await authenticatedFetch(
        '/api/observability/export' + (params.size ? '?' + params.toString() : ''),
      );
      if (!response.ok) throw new Error('export failed');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'steel-observability-audit-trail.csv';
      anchor.click();
      URL.revokeObjectURL(url);
    } catch {
      downloadCsv(visible);
    }
  }

  const onSteps = useMemo(() => {
    return (agentId: string, runId: string, steps: Checkpoint[]) => {
      setStepsByRun(previous => {
        const key = agentId + '/' + runId;
        const same =
          previous[key]?.length === steps.length &&
          previous[key]?.every((step, index) => step.id === steps[index]?.id);
        return same ? previous : { ...previous, [key]: steps };
      });
    };
  }, []);

  const events = useMemo(() => {
    const collected: AuditEvent[] = [];
    const start = rangeStart(range);
    for (const agent of agents) {
      if (agentFilter && agent.id !== agentFilter) continue;
      for (const run of agent.runs.slice(0, 8)) {
        const steps = stepsByRun[agent.id + '/' + run.id] ?? [];
        for (const checkpoint of steps) {
          const base = checkpointEvent(checkpoint);
          const event = toAuditEvent(base, agent, run.id, checkpoint);
          const time = Date.parse(event.time || '');
          if (start && Number.isFinite(time) && time < start) continue;
          collected.push(event);
        }
      }
    }
    return collected.sort((left, right) =>
      (Date.parse(right.time || '') || 0) - (Date.parse(left.time || '') || 0) ||
      right.id.localeCompare(left.id));
  }, [agents, agentFilter, range, stepsByRun]);

  const kinds = [...new Set(events.map(event => event.kind))].sort();
  const tools = [...new Set(events.map(event => event.tool))].sort();

  const visible = events.filter(event => {
    if (kind && event.kind !== kind) return false;
    if (tool && event.tool !== tool) return false;
    if (severityChip === 'error' && !event.isError) return false;
    if (severityChip === 'live' && toneFor(event) !== 'live') return false;
    if (severityChip === 'ok' && toneFor(event) !== 'ok') return false;
    if (severityChip === 'warn' && toneFor(event) !== 'warn') return false;
    const haystack = [event.step, event.why, event.result, event.agentName, event.runId, event.kind, event.tool]
      .join(' ')
      .toLowerCase();
    return !search.trim() || haystack.includes(search.trim().toLowerCase());
  });

  const bySpan = new Map(visible.map(event => [
    event.trace ? event.trace.trace_id + '/' + event.trace.span_id : event.id,
    event,
  ]));

  type Row = { event: AuditEvent; depth: number; groupKey?: string; childCount?: number };
  const rows: Row[] = [];
  const rendered = new Set<string>();
  for (const event of visible) {
    const key = event.trace ? event.trace.trace_id + '/' + event.trace.span_id : event.id;
    if (rendered.has(key)) continue;
    if (event.parentId && bySpan.has(event.parentId)) continue;
    const children = visible.filter(candidate => {
      const candidateKey = candidate.trace
        ? candidate.trace.trace_id + '/' + candidate.trace.span_id
        : candidate.id;
      return candidate.parentId === key && candidateKey !== key;
    });
    rows.push({ event, depth: 0, groupKey: children.length ? key : undefined, childCount: children.length });
    rendered.add(key);
    if (children.length && !collapsed.has(key)) {
      for (const child of children.sort((a, b) =>
        (Date.parse(b.time || '') || 0) - (Date.parse(a.time || '') || 0))) {
        const childKey = child.trace ? child.trace.trace_id + '/' + child.trace.span_id : child.id;
        rows.push({ event: child, depth: 1 });
        rendered.add(childKey);
      }
    }
  }
  for (const event of visible) {
    const key = event.trace ? event.trace.trace_id + '/' + event.trace.span_id : event.id;
    if (!rendered.has(key)) rows.push({ event, depth: 0 });
  }

  const requestedRun = routeSearch().get('auditRun');
  const selected = visible.find(event => event.id === selectedId)
    ?? (requestedRun ? visible.find(event => event.runId === requestedRun) : undefined)
    ?? rows[0]?.event;
  const linkedEval = selected
    ? findMatchingTransaction(transactions, [
      selected.runId,
      agents.find(agent => agent.id === selected.agentId)?.runs.find(run => run.id === selected.runId)?.workflowRunId,
    ])
    : undefined;

  function toggleCollapsed(key: string) {
    setCollapsed(current => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleExpanded(id: string) {
    setExpandedInline(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return <section className="obs-audit" aria-label="Audit trail">
    {loadTargets.map(({ agent, runId }) =>
      <AgentStepsLoader key={agent.id + '/' + runId} agent={agent} runId={runId} onSteps={onSteps} />)}
    <div className="obs-audit-header">
      <div>
        <h2>Audit trail</h2>
        <p className="obs-note">
          Reverse-chronological agent and tool activity
          {demo ? ' · demo fallback (no local data)' : ` · ${source} data`}.
        </p>
      </div>
      <StatusChip label="Observability · Developer" tone="ok" />
    </div>

    <div className="obs-audit-filters" role="search" aria-label="Audit trail filters">
      <label>Find an event
        <input value={search} onChange={event => setSearch(event.target.value)} placeholder="step, agent, run id…" />
      </label>
      <label>Kind
        <select value={kind} onChange={event => setKind(event.target.value)}>
          <option value="">All kinds</option>
          {kinds.map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <label>Tool / source
        <select value={tool} onChange={event => setTool(event.target.value)}>
          <option value="">All tools</option>
          {tools.map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <label>Agent
        <select value={agentFilter} onChange={event => setAgentFilter(event.target.value)}>
          <option value="">All agents</option>
          {agents.map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
        </select>
      </label>
      <label>Time range
        <select value={range} onChange={event => setRange(event.target.value as TimeRange)}>
          <option value="1h">Last 1 hour</option>
          <option value="24h">Last 24 hours</option>
          <option value="7d">Last 7 days</option>
          <option value="all">All loaded</option>
        </select>
      </label>
      <button type="button" className="run-link" onClick={() => void exportFromSource()}>Export CSV</button>
    </div>

    {!demo && <div className="obs-audit-filters" aria-label="Record local event">
      <label>Step
        <input value={draftStep} onChange={event => setDraftStep(event.target.value)} placeholder="manual_check" />
      </label>
      <label>Reason
        <input value={draftReason} onChange={event => setDraftReason(event.target.value)} placeholder="why this event happened" />
      </label>
      <button type="button" className="run-link" disabled={recording} onClick={() => void recordEvent()}>
        {recording ? 'Recording…' : 'Record event'}
      </button>
      {recordNotice && <p role="status">{recordNotice}</p>}
    </div>}

    <div className="obs-chip-row" aria-label="Outcome filters">
      {[
        ['', 'All'],
        ['live', 'Live'],
        ['ok', 'Completed'],
        ['warn', 'Degraded'],
        ['error', 'Failed'],
      ].map(([value, label]) => (
        <button
          key={label}
          type="button"
          className="obs-chip-button"
          aria-pressed={severityChip === value}
          onClick={() => setSeverityChip(value)}
        >{label}</button>
      ))}
    </div>

    <div className="obs-audit-layout">
      <div className="obs-audit-list" role="region" aria-label="Audit events" tabIndex={0}>
        {failed && !demo && <p role="alert">Could not refresh audit events. <button type="button" className="run-link" onClick={retry}>Retry</button></p>}
        {loading && !rows.length && <p role="status">Loading audit trail…</p>}
        {!loading && !rows.length && <p>No matching events in this window.</p>}
        <ol className="obs-audit-feed">
          {rows.map(({ event, depth, groupKey, childCount }) => {
            const selectedRow = selected?.id === event.id;
            return <li key={event.id} className="obs-audit-item" data-selected={selectedRow} data-error={event.isError || undefined} style={{ paddingInlineStart: 12 + depth * 16 }}>
              <button type="button" className="obs-audit-row" aria-pressed={selectedRow} onClick={() => setSelectedId(event.id)}>
                <time dateTime={event.time}>{event.time ? new Date(event.time).toLocaleString() : 'Not recorded'}</time>
                <StatusChip label={event.kind} tone={toneFor(event)} />
                <span className="obs-audit-summary">
                  <strong>{event.step}</strong>
                  <span>{event.agentName} · {event.tool}</span>
                </span>
                <StatusChip label={title(event.status)} tone={toneFor(event)} />
                <span className="obs-audit-duration">{duration(event.duration)}</span>
              </button>
              <div className="obs-audit-actions">
                {groupKey && <button type="button" className="run-link" aria-expanded={!collapsed.has(groupKey)}
                  onClick={() => toggleCollapsed(groupKey)}>{collapsed.has(groupKey) ? `Show ${childCount} nested` : `Hide nested`}</button>}
                <button type="button" className="run-link" aria-expanded={expandedInline.has(event.id)}
                  onClick={() => toggleExpanded(event.id)}>{expandedInline.has(event.id) ? 'Hide detail' : 'Expand'}</button>
              </div>
              {expandedInline.has(event.id) && <div className="obs-audit-inline">
                <p>{event.why ?? event.result ?? 'No summary recorded.'}</p>
              </div>}
            </li>;
          })}
        </ol>
      </div>

      <aside className="obs-audit-drawer" aria-label="Event detail">
        {selected ? <>
          <div className="obs-audit-drawer-head">
            <h3>{selected.step}</h3>
            <StatusChip label={selected.kind} tone={toneFor(selected)} />
          </div>
          <dl className="obs-audit-meta">
            <div><dt>When</dt><dd><Timestamp value={selected.time} /></dd></div>
            <div><dt>Agent</dt><dd>{selected.agentName}</dd></div>
            <div><dt>Run</dt><dd><code>{selected.runId}</code></dd></div>
            <div><dt>Tool</dt><dd>{selected.tool}</dd></div>
            <div><dt>Status</dt><dd>{title(selected.status)}</dd></div>
            <div><dt>Severity</dt><dd>{selected.severity}</dd></div>
            <div><dt>Duration</dt><dd>{duration(selected.duration)}</dd></div>
            <div><dt>Why</dt><dd>{selected.why ?? 'Not recorded'}</dd></div>
            <div><dt>Result</dt><dd>{selected.result ?? 'Not recorded'}</dd></div>
          </dl>
          <div className="obs-toolbar">
            <button type="button" className="run-link" onClick={() => openAgent(selected.agentId, selected.runId)}>Open execution</button>
            <a className="run-link" href={routeHref('runner', new URLSearchParams({ run: selected.runId }))}>Open in Runner</a>
            {agents.find(agent => agent.id === selected.agentId)?.runs.find(run => run.id === selected.runId)?.workflowRunId &&
              <button type="button" className="run-link" onClick={() => {
                const workflow = agents.find(agent => agent.id === selected.agentId)?.runs.find(run => run.id === selected.runId)?.workflowRunId;
                if (workflow) openWorkflow(workflow);
              }}>Open workflow run</button>}
            {linkedEval && openEval &&
              <button type="button" className="run-link" onClick={() => openEval(linkedEval.task_id)}>Open eval transaction</button>}
          </div>
          <RecordedTable value={{ ...selected.details, verification: selected.verification, trace: selected.trace, span_links: selected.links }} />
          <details><summary>View redacted event data</summary>
            <pre>{JSON.stringify(approved(selected), null, 2)}</pre></details>
        </> : <p className="obs-note">Select an event to inspect evidence.</p>}
      </aside>
    </div>
  </section>;
}
