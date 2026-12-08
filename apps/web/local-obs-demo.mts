import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { openLocalObsStore, type LocalObsStore } from './local-obs-store.mts';

/**
 * Local Observability host (Dadcomputer).
 * Prefers Steel workspace SQLite + writable local overlay.
 * Fixture demo payloads are used only when there is no local data and
 * VITE_OBS_DEMO / STEEL_OBS_DEMO is set.
 */
function demoPayload() {
  const t = (offsetSec: number) => new Date(Date.now() - offsetSec * 1000).toISOString();
  const agents = [
    {
      id: 'incident-triage',
      name: 'Incident Triage',
      schedule: { state: 'ENABLED', next: t(-3600) },
      runs: [
        {
          id: 'inc-run-1042', agentId: 'incident-triage', timestamp: t(120), status: 'succeeded',
          started: t(420), finished: t(120), duration: 300000, trigger: 'alert',
          summary: 'Cleared latency regression on steel-api', latestStep: 'verify_signals',
          verification: { status: 'verified_success', method: 'golden_signals' }, version: '12',
        },
        {
          id: 'inc-run-1041', agentId: 'incident-triage', timestamp: t(7200), status: 'failed',
          started: t(7500), finished: t(7200), duration: 300000, trigger: 'alert',
          summary: 'Could not confirm error budget recovery', latestStep: 'read_metrics',
          verification: { status: 'partially_successful' }, version: '12',
        },
      ],
    },
    {
      id: 'security',
      name: 'Security Agent',
      schedule: { state: 'ENABLED', next: t(-900) },
      runs: [{
        id: 'sec-run-88', agentId: 'security', timestamp: t(60), status: 'started', started: t(180),
        trigger: 'schedule', summary: 'Reviewing audit window', latestStep: 'read_audit_logs',
        heartbeatAware: true, version: '7',
      }],
    },
    {
      id: 'deployment',
      name: 'Deployment Agent',
      schedule: { state: 'PAUSED' },
      runs: [{
        id: 'deploy-run-21', agentId: 'deployment', timestamp: t(86000), status: 'succeeded',
        started: t(86200), finished: t(86000), duration: 200000, trigger: 'manual',
        summary: 'Promoted portal revision', latestStep: 'record_receipt',
        verification: { status: 'verified_success' }, version: '4', workflowRunId: 'wf-run-demo-9',
      }],
    },
  ];
  const steps: Record<string, object[]> = {
    'incident-triage/inc-run-1042': [
      { id: 's1', executionId: 'inc-run-1042', timestamp: t(400), step: 'accept_alert', severity: 'INFO', status: 'succeeded', source: 'agent', eventType: 'run_started', duration: 40, reason: 'Pager alert matched steel-api latency SLO.', inputs: {}, outputs: { alert: 'latency-p95' }, trace: { trace_id: 'trace-inc', span_id: 'accept' } },
      { id: 's2', executionId: 'inc-run-1042', timestamp: t(320), step: 'read_metrics', severity: 'INFO', status: 'succeeded', source: 'tool', eventType: 'tool_use', duration: 1200, reason: 'Pulled golden signals for the last 10 minutes.', inputs: {}, outputs: { p95_ms: 206 }, trace: { trace_id: 'trace-inc', span_id: 'metrics', parent_span_id: 'accept' } },
      { id: 's3', executionId: 'inc-run-1042', timestamp: t(240), step: 'correlate_deploy', severity: 'WARN', status: 'succeeded', source: 'agent', eventType: 'step', duration: 800, reason: 'Recent portal deploy overlapped the window.', inputs: {}, outputs: { deploy: 'steel-portal-00054' }, trace: { trace_id: 'trace-inc', span_id: 'correlate', parent_span_id: 'accept' } },
      { id: 's4', executionId: 'inc-run-1042', timestamp: t(140), step: 'verify_signals', severity: 'INFO', status: 'succeeded', source: 'agent', eventType: 'verification', duration: 600, reason: 'Error rate recovered under budget.', verification: { status: 'verified_success', method: 'golden_signals' }, inputs: {}, outputs: { outcome: 'verified_success' }, evidenceRefs: ['gs:latency', 'gs:errors'], trace: { trace_id: 'trace-inc', span_id: 'verify', parent_span_id: 'accept' } },
    ],
    'incident-triage/inc-run-1041': [
      { id: 'f1', executionId: 'inc-run-1041', timestamp: t(7400), step: 'accept_alert', severity: 'INFO', status: 'succeeded', source: 'agent', eventType: 'run_started', duration: 30, inputs: {}, outputs: {}, trace: { trace_id: 'trace-fail', span_id: 'accept' } },
      { id: 'f2', executionId: 'inc-run-1041', timestamp: t(7300), step: 'read_metrics', severity: 'ERROR', status: 'failed', source: 'tool', eventType: 'tool_result', duration: 4000, reason: 'Metrics API timed out after 4s.', error: { code: 'METRICS_TIMEOUT' }, inputs: {}, outputs: { outcome: 'failed' }, trace: { trace_id: 'trace-fail', span_id: 'metrics', parent_span_id: 'accept' } },
    ],
    'security/sec-run-88': [
      { id: 'a1', executionId: 'sec-run-88', timestamp: t(160), step: 'read_audit_logs', severity: 'INFO', status: 'started', source: 'tool', eventType: 'tool_use', duration: 900, reason: 'Scanning the last 15 minutes of auth events.', inputs: { window: '15 minutes' }, outputs: { events: 3 }, trace: { trace_id: 'trace-sec', span_id: 'audit' } },
      { id: 'a2', executionId: 'sec-run-88', timestamp: t(90), step: 'classify_findings', severity: 'INFO', status: 'started', source: 'agent', eventType: 'step', reason: 'Grouping suspicious sign-in patterns.', inputs: {}, outputs: {}, trace: { trace_id: 'trace-sec', span_id: 'classify', parent_span_id: 'audit' } },
    ],
    'deployment/deploy-run-21': [
      { id: 'd1', executionId: 'deploy-run-21', timestamp: t(86180), step: 'plan_rollout', severity: 'INFO', status: 'succeeded', source: 'agent', eventType: 'run_started', duration: 200, inputs: {}, outputs: {}, trace: { trace_id: 'trace-dep', span_id: 'plan' } },
      { id: 'd2', executionId: 'deploy-run-21', timestamp: t(86100), step: 'apply_revision', severity: 'INFO', status: 'succeeded', source: 'tool', eventType: 'tool_use', duration: 8000, inputs: {}, outputs: { revision: 'steel-portal-00054' }, trace: { trace_id: 'trace-dep', span_id: 'apply', parent_span_id: 'plan' } },
      { id: 'd3', executionId: 'deploy-run-21', timestamp: t(86020), step: 'record_receipt', severity: 'INFO', status: 'succeeded', source: 'agent', eventType: 'verification', duration: 120, verification: { status: 'verified_success' }, inputs: {}, outputs: { outcome: 'Ready' }, trace: { trace_id: 'trace-dep', span_id: 'receipt', parent_span_id: 'plan' } },
    ],
  };
  const exchanges = [
    { id: 'ex-901', time: t(95), method: 'GET', url: 'https://api.steelai.dev/api/observability/agent-runs', status: 200, durationMs: 182, identity: 'agent/security', tagState: 'valid', requestHeaders: { accept: 'application/json' }, responseHeaders: { 'content-type': 'application/json' }, responseBody: '{"agents":[{"id":"security"}]}' },
    { id: 'ex-902', time: t(140), method: 'POST', url: 'https://api.steelai.dev/api/skills/observability', status: 200, durationMs: 640, identity: 'agent/incident-triage', tagState: 'valid', requestHeaders: { 'content-type': 'application/json' }, requestBody: '{"window":"15m"}', responseHeaders: { 'content-type': 'application/json' }, responseBody: '{"ok":true,"events":3}', boundFinding: 'latency-p95-clear' },
    { id: 'ex-903', time: t(320), method: 'GET', url: 'https://monitoring.example/v1/metrics?service=steel-api', status: 504, durationMs: 4002, identity: 'agent/incident-triage', tagState: 'valid', requestHeaders: { accept: 'application/json' }, responseHeaders: { 'content-type': 'text/plain' }, responseBody: 'gateway timeout' },
    { id: 'ex-904', time: t(86050), method: 'POST', url: 'https://run.googleapis.com/v2/projects/steelai-staging-2026/locations/us-central1/services/steel-portal-staging:replaceTraffic', status: 200, durationMs: 8120, identity: 'agent/deployment', tagState: 'valid', requestHeaders: { 'content-type': 'application/json' }, requestBody: '{"traffic":[{"percent":100,"revision":"steel-portal-00054"}]}', responseHeaders: { 'content-type': 'application/json' }, responseBody: '{"ready":true}', boundFinding: 'portal-rollout-receipt' },
    { id: 'ex-905', time: t(200), method: 'GET', url: 'https://hooks.slack.com/services/T000/B000/demo', status: 200, durationMs: 240, identity: 'chat/ops', tagState: 'untagged', requestHeaders: { 'content-type': 'application/json' }, responseHeaders: { 'content-type': 'text/html' }, responseBody: 'ok' },
    { id: 'ex-906', time: t(410), method: 'GET', url: 'https://api.steelai.dev/api/workspace', status: 401, durationMs: 38, identity: 'agent/security', tagState: 'invalid', requestHeaders: { authorization: 'Bearer [redacted]' }, responseHeaders: { 'content-type': 'application/json' }, responseBody: '{"error":"unauthorized"}' },
  ];
  const conversations = [
    { id: 'conv-sec-12', title: 'Security audit window', model: 'claude-sonnet', inputTokens: 18420, outputTokens: 3120, cacheReadTokens: 9200, cacheCreationTokens: 1400, costUsd: 0.084, durationMs: 210000, turns: 6, lastTime: t(55) },
    { id: 'conv-inc-9', title: 'Latency regression triage', model: 'claude-sonnet', inputTokens: 42100, outputTokens: 8800, cacheReadTokens: 15000, cacheCreationTokens: 2200, costUsd: 0.21, durationMs: 480000, turns: 11, lastTime: t(130) },
    { id: 'conv-dep-3', title: 'Portal rollout receipt', model: 'claude-haiku', inputTokens: 6400, outputTokens: 980, cacheReadTokens: 0, cacheCreationTokens: 400, costUsd: 0.012, durationMs: 90000, turns: 3, lastTime: t(86000) },
    { id: 'conv-ops-1', title: 'Ops chat (rate limited earlier)', model: 'claude-sonnet', inputTokens: 12000, outputTokens: 400, cacheReadTokens: 8000, cacheCreationTokens: 0, costUsd: 0.04, durationMs: 60000, turns: 2, rateLimited: true, limited: true, lastTime: t(400) },
  ];
  return { agents, steps, exchanges, conversations };
}

async function readJson(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const part of req) {
    const buffer = Buffer.isBuffer(part) ? part : Buffer.from(part);
    bytes += buffer.length;
    if (bytes > 64_000) throw Object.assign(new Error('Body too large'), { status: 413 });
    chunks.push(buffer);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('Invalid JSON'), { status: 400 });
  }
}

function demoAllowed(env: NodeJS.ProcessEnv) {
  return env.VITE_OBS_DEMO === '1' || env.STEEL_OBS_DEMO === '1';
}

export function localObsDemo(env: NodeJS.ProcessEnv = process.env): Plugin {
  let store: LocalObsStore | undefined;
  return {
    name: 'steel-local-obs',
    apply: 'serve',
    configureServer(server) {
      store = openLocalObsStore(env);
      server.httpServer?.once('close', () => store?.close());
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const path = url.pathname;
        if (!path.startsWith('/api/')) return next();

        const json = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(body));
        };
        const text = (status: number, body: string, type: string) => {
          res.statusCode = status;
          res.setHeader('Content-Type', type);
          res.setHeader('Cache-Control', 'no-store');
          res.end(body);
        };

        const started = Date.now();

        try {
          if (req.method === 'GET' && path === '/api/runtime-config') {
            return json(200, { mode: 'local', observability: store?.sourceLabel() ?? 'empty' });
          }
          if (req.method === 'GET' && path === '/api/health') {
            return json(200, {
              ok: true,
              localObs: true,
              source: store?.sourceLabel() ?? 'empty',
              workspace: store?.workspacePath ?? null,
              overlay: store?.overlayPath ?? null,
              demoFallback: demoAllowed(env),
            });
          }
          if (req.method === 'GET' && path === '/api/workspace') {
            return json(200, {
              mode: 'local',
              plan: 'pro',
              features: { observability: true },
              skillsScope: 'workspace',
              observabilitySource: store?.sourceLabel() ?? 'empty',
            });
          }

          if (!store) return next();

          const useDemo = !store.hasLocalData() && demoAllowed(env);
          const fixtures = useDemo ? demoPayload() : null;
          const capture = (status: number, body: unknown, identity = 'ui/observability') => {
            if (useDemo) return;
            try {
              store?.createTraffic({
                method: req.method || 'GET',
                url: `local://obs${path}${url.search}`,
                status,
                durationMs: Date.now() - started,
                identity,
                tagState: status >= 400 ? 'invalid' : 'valid',
                requestHeaders: { accept: 'application/json' },
                responseHeaders: { 'content-type': 'application/json' },
                responseBody: typeof body === 'string' ? body.slice(0, 2000) : JSON.stringify(body).slice(0, 2000),
                boundFinding: path,
              });
            } catch {
              /* capture is best-effort */
            }
          };

          if (req.method === 'GET' && path === '/api/observability/agent-runs') {
            if (fixtures) {
              const body = { source: 'demo', agents: fixtures.agents };
              capture(200, body);
              return json(200, body);
            }
            const body = store.listAgents();
            capture(200, { source: body.source, agents: body.agents.length });
            return json(200, body);
          }

          const stepsMatch = path.match(/^\/api\/observability\/agent-runs\/([^/]+)\/([^/]+)\/steps$/);
          if (req.method === 'GET' && stepsMatch) {
            const agentId = decodeURIComponent(stepsMatch[1]);
            const runId = decodeURIComponent(stepsMatch[2]);
            if (fixtures) {
              const key = `${agentId}/${runId}`;
              const body = { source: 'demo', steps: fixtures.steps[key] ?? [] };
              capture(200, body);
              return json(200, body);
            }
            const body = store.listSteps(agentId, runId);
            capture(200, { source: body.source, steps: body.steps.length });
            return json(200, body);
          }

          if (req.method === 'POST' && path === '/api/observability/events') {
            const input = await readJson(req);
            const created = store.createEvent(input);
            const body = { source: 'local', event: created };
            capture(201, body, 'ui/audit-trail');
            return json(201, body);
          }

          if (req.method === 'GET' && path === '/api/observability/traffic') {
            if (fixtures) {
              const body = { source: 'demo', exchanges: fixtures.exchanges };
              return json(200, body);
            }
            const body = store.listTraffic(url.searchParams);
            return json(200, body);
          }

          if (req.method === 'POST' && path === '/api/observability/traffic') {
            const input = await readJson(req);
            const created = store.createTraffic(input);
            return json(201, { source: 'local', exchange: created });
          }

          if (req.method === 'GET' && path === '/api/observability/usage') {
            if (fixtures) {
              const body = { source: 'demo', conversations: fixtures.conversations };
              capture(200, body);
              return json(200, body);
            }
            const body = store.listUsage(url.searchParams);
            capture(200, { source: body.source, conversations: body.conversations.length });
            return json(200, body);
          }

          if (req.method === 'POST' && path === '/api/observability/usage') {
            const input = await readJson(req);
            const created = store.createUsage(input);
            const body = { source: 'local', conversation: created };
            capture(201, body, 'ui/usage');
            return json(201, body);
          }

          if (req.method === 'GET' && path === '/api/observability/export') {
            if (fixtures) {
              return text(200, 'time,kind,tool,agent,run_id,step,status,severity,summary,is_error\n', 'text/csv;charset=utf-8');
            }
            const csv = store.exportTrailCsv(url.searchParams);
            capture(200, { exportBytes: csv.length }, 'ui/export');
            res.setHeader('Content-Disposition', 'attachment; filename="steel-observability-audit-trail.csv"');
            return text(200, csv, 'text/csv;charset=utf-8');
          }

          if (req.method === 'GET' && (path === '/api/runs' || path === '/api/workflows')) {
            if (fixtures) {
              return json(200, path === '/api/runs' ? { runs: [] } : { workflows: [] });
            }
            // Prefer product workspace projection for runs when remote runtime is paused.
            if (path === '/api/runs') {
              const { agents } = store.listAgents();
              const runs = agents.flatMap((agent) =>
                agent.runs.map((run) => ({
                  run_id: run.workflowRunId || run.id,
                  workflow_id: agent.id,
                  version: Number(run.version) || 1,
                  status: run.status === 'succeeded' ? 'sealed' : run.status,
                  created_at: run.started || run.timestamp,
                  updated_at: run.finished || run.timestamp,
                  current_step: run.latestStep,
                })),
              );
              return json(200, { runs, source: store.sourceLabel() });
            }
            const { agents } = store.listAgents();
            return json(200, {
              workflows: agents.map((agent) => ({ workflow_id: agent.id, name: agent.name })),
              source: store.sourceLabel(),
            });
          }

          return next();
        } catch (error: any) {
          const status = Number.isSafeInteger(error?.status) ? error.status : 500;
          return json(status, { error: error?.message || 'Local observability error' });
        }
      });
    },
  };
}
