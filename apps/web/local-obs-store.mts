import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

export type ObsSource = 'workspace' | 'local' | 'demo' | 'empty';

export type LocalAgentRun = {
  id: string;
  agentId: string;
  timestamp: string;
  status: string;
  started?: string;
  finished?: string;
  duration?: number;
  trigger?: string;
  summary?: string;
  latestStep?: string;
  verification?: { status: string; method?: string };
  version?: string;
  workflowRunId?: string;
};

export type LocalAgent = {
  id: string;
  name: string;
  schedule?: { state?: string; next?: string };
  runs: LocalAgentRun[];
};

export type LocalStep = {
  id: string;
  executionId: string;
  timestamp: string;
  step: string;
  severity: string;
  status: string;
  source: string;
  eventType: string;
  duration?: number;
  reason?: string;
  inputs: unknown;
  outputs: unknown;
  verification?: { status: string; method?: string };
  evidenceRefs?: string[];
  error?: { code: string };
  trace?: { trace_id: string; span_id: string; parent_span_id?: string };
};

export type LocalTraffic = {
  id: string;
  time: string;
  method: string;
  url: string;
  status: number;
  durationMs: number;
  identity: string;
  tagState: 'valid' | 'invalid' | 'untagged';
  requestHeaders: Record<string, string>;
  requestBody?: string;
  responseHeaders: Record<string, string>;
  responseBody?: string;
  boundFinding?: string;
};

export type LocalUsage = {
  id: string;
  title: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  costUsd: number;
  durationMs: number;
  turns: number;
  limited?: boolean;
  rateLimited?: boolean;
  lastTime: string;
};

type Row = Record<string, any>;

const AGENT_ALIASES: Record<string, { id: string; name: string }> = {
  deployment_agent: { id: 'deployment', name: 'Deployment Agent' },
  code_change_review: { id: 'security', name: 'Security / code review' },
  incident_triage: { id: 'incident-triage', name: 'Incident Triage' },
  staging_bootstrap: { id: 'incident-triage', name: 'Incident Triage' },
};

function titleCase(id: string) {
  return id.replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function mapAgent(workflowId: string) {
  return AGENT_ALIASES[workflowId] ?? { id: workflowId, name: titleCase(workflowId) };
}

function mapStatus(status: string | null | undefined) {
  if (!status) return 'started';
  if (status === 'sealed' || status === 'succeeded' || status === 'completed') return 'succeeded';
  if (status === 'failed' || status === 'error') return 'failed';
  if (status === 'running' || status === 'pending' || status === 'waiting') return 'started';
  return status;
}

function isoFromMs(ms: number) {
  return new Date(ms).toISOString();
}

function safeJson(value: unknown, fallback: unknown = {}) {
  if (value == null) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }
  return value;
}

function findWorkspaceSqlite(explicit?: string) {
  if (explicit && existsSync(explicit)) return explicit;
  const localApp = process.env.LOCALAPPDATA || process.env.HOME || '';
  if (!localApp) return undefined;
  const root = join(localApp, 'SteelTrustedRuntime', 'account-data');
  if (!existsSync(root)) return undefined;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = join(root, entry.name, 'steel-workspace.sqlite');
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

function defaultOverlayPath() {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, '.data', 'steel-obs-local.sqlite');
}

export function openLocalObsStore(env: NodeJS.ProcessEnv = process.env) {
  const workspacePath = findWorkspaceSqlite(
    (env.STEEL_OBS_SQLITE || env.STEEL_WORKSPACE_SQLITE || '').trim() || undefined,
  );
  const overlayPath = (env.STEEL_OBS_LOCAL_SQLITE || '').trim() || defaultOverlayPath();
  mkdirSync(dirname(overlayPath), { recursive: true });

  const overlay = new DatabaseSync(overlayPath);
  overlay.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS obs_events (
      id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL,
      run_id TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      step TEXT NOT NULL,
      severity TEXT NOT NULL,
      status TEXT NOT NULL,
      source TEXT NOT NULL,
      event_type TEXT NOT NULL,
      reason TEXT,
      inputs_json TEXT NOT NULL,
      outputs_json TEXT NOT NULL,
      duration_ms INTEGER,
      trace_json TEXT,
      verification_json TEXT,
      error_json TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS obs_events_run_idx ON obs_events(agent_id, run_id, timestamp);
    CREATE TABLE IF NOT EXISTS obs_traffic (
      id TEXT PRIMARY KEY,
      time TEXT NOT NULL,
      method TEXT NOT NULL,
      url TEXT NOT NULL,
      status INTEGER NOT NULL,
      duration_ms INTEGER NOT NULL,
      identity TEXT NOT NULL,
      tag_state TEXT NOT NULL,
      request_headers TEXT NOT NULL,
      request_body TEXT,
      response_headers TEXT NOT NULL,
      response_body TEXT,
      bound_finding TEXT
    );
    CREATE INDEX IF NOT EXISTS obs_traffic_time_idx ON obs_traffic(time DESC);
    CREATE TABLE IF NOT EXISTS obs_usage (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      model TEXT NOT NULL,
      input_tokens INTEGER NOT NULL,
      output_tokens INTEGER NOT NULL,
      cache_read_tokens INTEGER NOT NULL,
      cache_creation_tokens INTEGER NOT NULL,
      cost_usd REAL NOT NULL,
      duration_ms INTEGER NOT NULL,
      turns INTEGER NOT NULL,
      limited INTEGER NOT NULL,
      rate_limited INTEGER NOT NULL,
      last_time TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS obs_usage_time_idx ON obs_usage(last_time DESC);
  `);

  let workspace: DatabaseSync | undefined;
  if (workspacePath) {
    try {
      workspace = new DatabaseSync(workspacePath, { readOnly: true });
    } catch {
      workspace = undefined;
    }
  }

  const overlayCount = () => {
    const events = overlay.prepare('SELECT COUNT(*) AS c FROM obs_events').get() as Row;
    const traffic = overlay.prepare('SELECT COUNT(*) AS c FROM obs_traffic').get() as Row;
    const usage = overlay.prepare('SELECT COUNT(*) AS c FROM obs_usage').get() as Row;
    return {
      events: Number(events.c) || 0,
      traffic: Number(traffic.c) || 0,
      usage: Number(usage.c) || 0,
    };
  };

  function workspaceRunCount() {
    if (!workspace) return 0;
    try {
      return Number((workspace.prepare('SELECT COUNT(*) AS c FROM workflow_runs').get() as Row).c) || 0;
    } catch {
      return 0;
    }
  }

  function hasLocalData() {
    const counts = overlayCount();
    return counts.events + counts.traffic + counts.usage + workspaceRunCount() > 0;
  }

  function sourceLabel(): ObsSource {
    if (workspaceRunCount() > 0) return 'workspace';
    const counts = overlayCount();
    if (counts.events + counts.traffic + counts.usage > 0) return 'local';
    return 'empty';
  }

  function listWorkspaceAgents(): LocalAgent[] {
    if (!workspace) return [];
    const runs = workspace
      .prepare(
        `SELECT run_id, workflow_id, version, status, current_step, snapshot, created_at, updated_at
         FROM workflow_runs
         ORDER BY created_at DESC
         LIMIT 200`,
      )
      .all() as Row[];
    const byAgent = new Map<string, LocalAgent>();
    for (const row of runs) {
      const mapped = mapAgent(String(row.workflow_id));
      const agent = byAgent.get(mapped.id) ?? {
        id: mapped.id,
        name: mapped.name,
        schedule: { state: 'ENABLED' },
        runs: [],
      };
      if (agent.runs.length >= 12) {
        byAgent.set(mapped.id, agent);
        continue;
      }
      const snap = safeJson(row.snapshot, {}) as Row;
      const stepOutputs = (snap.stepOutputs && typeof snap.stepOutputs === 'object'
        ? snap.stepOutputs
        : {}) as Row;
      const steps = Object.keys(stepOutputs);
      const started = String(row.created_at);
      const finished = String(row.updated_at || row.created_at);
      const duration = Math.max(0, Date.parse(finished) - Date.parse(started));
      const result = snap?.result ?? stepOutputs?.deploy ?? stepOutputs?.out ?? {};
      const verificationStatus =
        result?.verification === 'success_verified' || result?.status === 'passed'
          ? 'verified_success'
          : result?.status === 'failed'
            ? 'partially_successful'
            : undefined;
      agent.runs.push({
        id: String(row.run_id),
        agentId: mapped.id,
        timestamp: finished,
        status: mapStatus(String(row.status)),
        started,
        finished,
        duration: Number.isFinite(duration) ? duration : undefined,
        trigger: 'manual',
        summary:
          typeof snap?.inputs?.summary === 'string'
            ? snap.inputs.summary
            : typeof snap?.inputs?.packet_id === 'string'
              ? `Packet ${snap.inputs.packet_id}`
              : `${mapped.name} run`,
        latestStep: row.current_step ? String(row.current_step) : steps.at(-1),
        verification: verificationStatus ? { status: verificationStatus, method: 'workspace_snapshot' } : undefined,
        version: row.version != null ? String(row.version) : undefined,
        workflowRunId: String(row.run_id),
      });
      byAgent.set(mapped.id, agent);
    }
    return [...byAgent.values()];
  }

  function listOverlayAgents(existing: LocalAgent[]): LocalAgent[] {
    const rows = overlay
      .prepare(
        `SELECT agent_id, run_id, MAX(timestamp) AS latest, COUNT(*) AS steps
         FROM obs_events GROUP BY agent_id, run_id ORDER BY latest DESC`,
      )
      .all() as Row[];
    const byAgent = new Map(existing.map((agent) => [agent.id, { ...agent, runs: [...agent.runs] }]));
    for (const row of rows) {
      const agentId = String(row.agent_id);
      const runId = String(row.run_id);
      const agent = byAgent.get(agentId) ?? {
        id: agentId,
        name: titleCase(agentId),
        schedule: { state: 'ENABLED' },
        runs: [],
      };
      if (agent.runs.some((run) => run.id === runId)) {
        byAgent.set(agentId, agent);
        continue;
      }
      const first = overlay
        .prepare(
          `SELECT timestamp, status, step, reason FROM obs_events
           WHERE agent_id=? AND run_id=? ORDER BY timestamp ASC LIMIT 1`,
        )
        .get(agentId, runId) as Row | undefined;
      const last = overlay
        .prepare(
          `SELECT timestamp, status, step, reason FROM obs_events
           WHERE agent_id=? AND run_id=? ORDER BY timestamp DESC LIMIT 1`,
        )
        .get(agentId, runId) as Row | undefined;
      const started = String(first?.timestamp || row.latest);
      const finished = String(last?.timestamp || row.latest);
      agent.runs.unshift({
        id: runId,
        agentId,
        timestamp: finished,
        status: mapStatus(String(last?.status || 'started')),
        started,
        finished,
        duration: Math.max(0, Date.parse(finished) - Date.parse(started)) || undefined,
        trigger: 'manual',
        summary: String(last?.reason || first?.reason || 'Local recorded run'),
        latestStep: String(last?.step || first?.step || 'event'),
      });
      byAgent.set(agentId, agent);
    }
    return [...byAgent.values()];
  }

  function listAgents(): { source: ObsSource; agents: LocalAgent[] } {
    const agents = listOverlayAgents(listWorkspaceAgents());
    return { source: agents.length ? sourceLabel() : 'empty', agents };
  }

  function workspaceSteps(agentId: string, runId: string): LocalStep[] {
    if (!workspace) return [];
    const row = workspace
      .prepare(
        `SELECT run_id, workflow_id, status, snapshot, created_at, updated_at
         FROM workflow_runs WHERE run_id=? LIMIT 1`,
      )
      .get(runId) as Row | undefined;
    if (!row) return [];
    const mapped = mapAgent(String(row.workflow_id));
    if (mapped.id !== agentId && String(row.workflow_id) !== agentId) return [];
    const snap = safeJson(row.snapshot, {}) as Row;
    const stepOutputs = (snap.stepOutputs && typeof snap.stepOutputs === 'object'
      ? snap.stepOutputs
      : {}) as Row;
    const keys = Object.keys(stepOutputs);
    const start = Date.parse(String(row.created_at));
    const end = Date.parse(String(row.updated_at || row.created_at));
    const span = Math.max(keys.length, 1);
    return keys.map((step, index) => {
      const output = stepOutputs[step];
      const statusRaw = output?.status ?? (index === keys.length - 1 ? row.status : 'succeeded');
      const status = mapStatus(String(statusRaw));
      const ts = new Date(start + ((end - start) * (index + 1)) / span).toISOString();
      const failed = status === 'failed';
      return {
        id: createHash('sha256').update(`${runId}:${step}:${index}`).digest('hex').slice(0, 16),
        executionId: runId,
        timestamp: ts,
        step,
        severity: failed ? 'ERROR' : 'INFO',
        status,
        source: index === 0 ? 'agent' : 'tool',
        eventType: index === 0 ? 'run_started' : failed ? 'tool_result' : 'tool_use',
        duration: Math.round((end - start) / span) || undefined,
        reason:
          typeof output?.error_type === 'string'
            ? String(output.error_type)
            : typeof output?.outcome === 'string'
              ? String(output.outcome)
              : typeof output?.status === 'string'
                ? String(output.status)
                : undefined,
        inputs: snap.inputs ?? {},
        outputs: output ?? {},
        verification:
          output?.verification === 'success_verified'
            ? { status: 'verified_success', method: 'workspace_snapshot' }
            : undefined,
        error: failed ? { code: String(output?.error_type || 'FAILED') } : undefined,
        trace: {
          trace_id: `ws-${runId.slice(0, 8)}`,
          span_id: step,
          parent_span_id: index === 0 ? undefined : keys[0],
        },
      } satisfies LocalStep;
    });
  }

  function overlaySteps(agentId: string, runId: string): LocalStep[] {
    const rows = overlay
      .prepare(
        `SELECT * FROM obs_events WHERE agent_id=? AND run_id=? ORDER BY timestamp ASC`,
      )
      .all(agentId, runId) as Row[];
    return rows.map((row) => ({
      id: String(row.id),
      executionId: String(row.run_id),
      timestamp: String(row.timestamp),
      step: String(row.step),
      severity: String(row.severity),
      status: String(row.status),
      source: String(row.source),
      eventType: String(row.event_type),
      duration: row.duration_ms == null ? undefined : Number(row.duration_ms),
      reason: row.reason == null ? undefined : String(row.reason),
      inputs: safeJson(row.inputs_json, {}),
      outputs: safeJson(row.outputs_json, {}),
      verification: safeJson(row.verification_json, undefined),
      error: safeJson(row.error_json, undefined),
      trace: safeJson(row.trace_json, undefined),
    }));
  }

  function listSteps(agentId: string, runId: string) {
    const local = overlaySteps(agentId, runId);
    const fromWorkspace = workspaceSteps(agentId, runId);
    const seen = new Set(local.map((step) => step.id));
    const merged = [...local, ...fromWorkspace.filter((step) => !seen.has(step.id))];
    merged.sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp));
    return {
      source: (local.length ? 'local' : fromWorkspace.length ? 'workspace' : 'empty') as ObsSource,
      steps: merged,
    };
  }

  function createEvent(input: Row) {
    const agentId = String(input.agentId || input.agent_id || '').trim();
    const runId = String(input.runId || input.run_id || '').trim() || randomUUID();
    if (!agentId || agentId.length > 64) throw Object.assign(new Error('Invalid agentId'), { status: 400 });
    const id = String(input.id || randomUUID());
    const timestamp = String(input.timestamp || new Date().toISOString());
    const step = String(input.step || 'manual_event').slice(0, 120);
    const severity = String(input.severity || 'INFO').slice(0, 16);
    const status = String(input.status || 'succeeded').slice(0, 32);
    const source = String(input.source || 'agent').slice(0, 32);
    const eventType = String(input.eventType || input.event_type || 'step').slice(0, 64);
    const reason = input.reason == null ? null : String(input.reason).slice(0, 2000);
    const duration = Number.isFinite(Number(input.duration ?? input.durationMs))
      ? Math.max(0, Math.round(Number(input.duration ?? input.durationMs)))
      : null;
    const trace = input.trace ?? {
      trace_id: `local-${runId.slice(0, 8)}`,
      span_id: step.replace(/\W+/g, '_').slice(0, 40) || 'step',
    };
    overlay
      .prepare(
        `INSERT INTO obs_events(
          id, agent_id, run_id, timestamp, step, severity, status, source, event_type, reason,
          inputs_json, outputs_json, duration_ms, trace_json, verification_json, error_json, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id,
        agentId,
        runId,
        timestamp,
        step,
        severity,
        status,
        source,
        eventType,
        reason,
        JSON.stringify(input.inputs ?? {}),
        JSON.stringify(input.outputs ?? {}),
        duration,
        JSON.stringify(trace),
        input.verification ? JSON.stringify(input.verification) : null,
        input.error ? JSON.stringify(input.error) : null,
        new Date().toISOString(),
      );
    return { id, agentId, runId, timestamp, step, status };
  }

  function listWorkspaceTraffic(): LocalTraffic[] {
    if (!workspace) return [];
    try {
      const rows = workspace
        .prepare(
          `SELECT request_key, fingerprint, created_ms, response_json
           FROM agent_workflow_requests
           ORDER BY created_ms DESC
           LIMIT 100`,
        )
        .all() as Row[];
      return rows.map((row) => {
        const body = safeJson(row.response_json, {}) as Row;
        const status = Number(body.status) || 200;
        const runId = body?.body?.run_id ? String(body.body.run_id) : undefined;
        const outcome = body?.body?.outputs?.result?.outcome || body?.body?.status;
        return {
          id: `ws-${String(row.fingerprint).slice(0, 16)}`,
          time: isoFromMs(Number(row.created_ms) || Date.now()),
          method: 'POST',
          url: `local://agent-workflow/${row.request_key}`,
          status,
          durationMs: 0,
          identity: `agent/${String(row.request_key).split('-')[0] || 'workflow'}`,
          tagState: status >= 400 ? 'invalid' : 'valid',
          requestHeaders: { 'content-type': 'application/json' },
          requestBody: JSON.stringify({ request_key: row.request_key }),
          responseHeaders: { 'content-type': 'application/json' },
          responseBody: JSON.stringify(body.body ?? body).slice(0, 4000),
          boundFinding: runId || (outcome ? String(outcome) : undefined),
        } satisfies LocalTraffic;
      });
    } catch {
      return [];
    }
  }

  function listOverlayTraffic(): LocalTraffic[] {
    const rows = overlay
      .prepare(`SELECT * FROM obs_traffic ORDER BY time DESC LIMIT 200`)
      .all() as Row[];
    return rows.map((row) => ({
      id: String(row.id),
      time: String(row.time),
      method: String(row.method),
      url: String(row.url),
      status: Number(row.status),
      durationMs: Number(row.duration_ms),
      identity: String(row.identity),
      tagState: row.tag_state as LocalTraffic['tagState'],
      requestHeaders: safeJson(row.request_headers, {}) as Record<string, string>,
      requestBody: row.request_body == null ? undefined : String(row.request_body),
      responseHeaders: safeJson(row.response_headers, {}) as Record<string, string>,
      responseBody: row.response_body == null ? undefined : String(row.response_body),
      boundFinding: row.bound_finding == null ? undefined : String(row.bound_finding),
    }));
  }

  function listTraffic(query?: URLSearchParams) {
    const identity = query?.get('identity')?.trim().toLowerCase() || '';
    const tag = query?.get('tag')?.trim() || '';
    const q = query?.get('q')?.trim().toLowerCase() || '';
    const merged = [...listOverlayTraffic(), ...listWorkspaceTraffic()];
    const seen = new Set<string>();
    const exchanges = merged.filter((row) => {
      if (seen.has(row.id)) return false;
      seen.add(row.id);
      if (identity && !row.identity.toLowerCase().includes(identity)) return false;
      if (tag && row.tagState !== tag) return false;
      if (
        q &&
        ![row.url, row.method, row.boundFinding, row.responseBody, row.identity]
          .join(' ')
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
    return {
      source: exchanges.length ? (listOverlayTraffic().length ? 'local' : sourceLabel()) : ('empty' as ObsSource),
      exchanges,
    };
  }

  function createTraffic(input: Row) {
    const id = String(input.id || randomUUID());
    const time = String(input.time || new Date().toISOString());
    const method = String(input.method || 'GET').toUpperCase().slice(0, 16);
    const url = String(input.url || '').slice(0, 2000);
    if (!url) throw Object.assign(new Error('url required'), { status: 400 });
    const status = Math.max(0, Math.round(Number(input.status) || 0));
    const durationMs = Math.max(0, Math.round(Number(input.durationMs ?? input.duration_ms) || 0));
    const identity = String(input.identity || 'local/obs').slice(0, 120);
    const tagState = (['valid', 'invalid', 'untagged'].includes(String(input.tagState))
      ? String(input.tagState)
      : status >= 400
        ? 'invalid'
        : 'valid') as LocalTraffic['tagState'];
    overlay
      .prepare(
        `INSERT OR REPLACE INTO obs_traffic(
          id, time, method, url, status, duration_ms, identity, tag_state,
          request_headers, request_body, response_headers, response_body, bound_finding
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id,
        time,
        method,
        url,
        status,
        durationMs,
        identity,
        tagState,
        JSON.stringify(input.requestHeaders ?? {}),
        input.requestBody == null ? null : String(input.requestBody).slice(0, 8000),
        JSON.stringify(input.responseHeaders ?? { 'content-type': 'application/json' }),
        input.responseBody == null ? null : String(input.responseBody).slice(0, 8000),
        input.boundFinding == null ? null : String(input.boundFinding).slice(0, 200),
      );
    return { id, time, method, url, status };
  }

  function listUsage(query?: URLSearchParams) {
    const model = query?.get('model')?.trim() || '';
    const rows = overlay
      .prepare(`SELECT * FROM obs_usage ORDER BY last_time DESC LIMIT 200`)
      .all() as Row[];
    let conversations: LocalUsage[] = rows.map((row) => ({
      id: String(row.id),
      title: String(row.title),
      model: String(row.model),
      inputTokens: Number(row.input_tokens) || 0,
      outputTokens: Number(row.output_tokens) || 0,
      cacheReadTokens: Number(row.cache_read_tokens) || 0,
      cacheCreationTokens: Number(row.cache_creation_tokens) || 0,
      costUsd: Number(row.cost_usd) || 0,
      durationMs: Number(row.duration_ms) || 0,
      turns: Number(row.turns) || 0,
      limited: Number(row.limited) === 1,
      rateLimited: Number(row.rate_limited) === 1,
      lastTime: String(row.last_time),
    }));

    // Project sealed workspace runs as conversations when no token meter rows yet,
    // using step counts as turns; tokens stay 0 until a local meter record exists.
    if (!conversations.length && workspace) {
      const runs = workspace
        .prepare(
          `SELECT run_id, workflow_id, snapshot, created_at, updated_at
           FROM workflow_runs ORDER BY created_at DESC LIMIT 40`,
        )
        .all() as Row[];
      conversations = runs.map((row) => {
        const snap = safeJson(row.snapshot, {}) as Row;
        const steps = Object.keys((snap.stepOutputs as Row) || {});
        const started = Date.parse(String(row.created_at));
        const finished = Date.parse(String(row.updated_at || row.created_at));
        return {
          id: `run-${row.run_id}`,
          title:
            typeof snap?.inputs?.summary === 'string'
              ? snap.inputs.summary
              : `${mapAgent(String(row.workflow_id)).name} · ${String(row.run_id).slice(0, 8)}`,
          model: String(snap?.inputs?.review_kind || snap?.model || 'workspace-run'),
          inputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheCreationTokens: 0,
          costUsd: 0,
          durationMs: Math.max(0, finished - started) || 0,
          turns: Math.max(1, steps.length),
          lastTime: String(row.updated_at || row.created_at),
        } satisfies LocalUsage;
      });
    }

    if (model) conversations = conversations.filter((row) => row.model === model);
    return {
      source: conversations.length
        ? ((rows.length ? 'local' : 'workspace') as ObsSource)
        : ('empty' as ObsSource),
      conversations,
    };
  }

  function createUsage(input: Row) {
    const id = String(input.id || randomUUID());
    const title = String(input.title || 'Local run').slice(0, 200);
    const model = String(input.model || 'local-model').slice(0, 120);
    const inputTokens = Math.max(0, Math.round(Number(input.inputTokens ?? input.input_tokens) || 0));
    const outputTokens = Math.max(0, Math.round(Number(input.outputTokens ?? input.output_tokens) || 0));
    const cacheReadTokens = Math.max(
      0,
      Math.round(Number(input.cacheReadTokens ?? input.cache_read_tokens) || 0),
    );
    const cacheCreationTokens = Math.max(
      0,
      Math.round(Number(input.cacheCreationTokens ?? input.cache_creation_tokens) || 0),
    );
    const costUsd = Math.max(0, Number(input.costUsd ?? input.cost_usd) || 0);
    const durationMs = Math.max(0, Math.round(Number(input.durationMs ?? input.duration_ms) || 0));
    const turns = Math.max(1, Math.round(Number(input.turns) || 1));
    const lastTime = String(input.lastTime || input.last_time || new Date().toISOString());
    overlay
      .prepare(
        `INSERT OR REPLACE INTO obs_usage(
          id, title, model, input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens,
          cost_usd, duration_ms, turns, limited, rate_limited, last_time
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id,
        title,
        model,
        inputTokens,
        outputTokens,
        cacheReadTokens,
        cacheCreationTokens,
        costUsd,
        durationMs,
        turns,
        input.limited ? 1 : 0,
        input.rateLimited || input.rate_limited ? 1 : 0,
        lastTime,
      );
    return { id, title, model, inputTokens, outputTokens, turns, lastTime };
  }

  function exportTrailCsv(query?: URLSearchParams) {
    const agentFilter = query?.get('agent')?.trim() || '';
    const kind = query?.get('kind')?.trim() || '';
    const tool = query?.get('tool')?.trim() || '';
    const q = query?.get('q')?.trim().toLowerCase() || '';
    const { agents } = listAgents();
    const rows: string[] = [
      'time,kind,tool,agent,run_id,step,status,severity,summary,is_error',
    ];
    const escape = (value: string) =>
      /["\n,]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
    for (const agent of agents) {
      if (agentFilter && agent.id !== agentFilter) continue;
      for (const run of agent.runs.slice(0, 12)) {
        const { steps } = listSteps(agent.id, run.id);
        for (const step of steps) {
          if (kind && step.eventType !== kind) continue;
          if (tool && (step.source === 'tool' ? step.step : step.source) !== tool) continue;
          const summary = String(step.reason || '');
          const hay = [step.step, summary, agent.name, run.id, step.eventType, step.source]
            .join(' ')
            .toLowerCase();
          if (q && !hay.includes(q)) continue;
          const isError = step.status === 'failed' || step.severity === 'ERROR';
          rows.push(
            [
              step.timestamp,
              step.eventType,
              step.source === 'tool' ? step.step : step.source,
              agent.name,
              run.id,
              step.step,
              step.status,
              step.severity,
              summary,
              String(isError),
            ]
              .map((value) => escape(String(value)))
              .join(','),
          );
        }
      }
    }
    return rows.join('\n');
  }

  function close() {
    overlay.close();
    workspace?.close();
  }

  return {
    workspacePath,
    overlayPath,
    hasLocalData,
    sourceLabel,
    listAgents,
    listSteps,
    createEvent,
    listTraffic,
    createTraffic,
    listUsage,
    createUsage,
    exportTrailCsv,
    overlayCount,
    close,
  };
}

export type LocalObsStore = ReturnType<typeof openLocalObsStore>;
