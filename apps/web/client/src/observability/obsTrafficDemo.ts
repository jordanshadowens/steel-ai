/** Local-only HTTP traffic fixtures for Observability demo (staging paused). Steel-owned; not from ARTEX. */

export type TrafficTagState = 'valid' | 'invalid' | 'untagged';

export type TrafficExchange = {
  id: string;
  time: string;
  method: string;
  url: string;
  status: number;
  durationMs: number;
  identity: string;
  tagState: TrafficTagState;
  requestHeaders: Record<string, string>;
  requestBody?: string;
  responseHeaders: Record<string, string>;
  responseBody?: string;
  boundFinding?: string;
};

const ago = (sec: number) => new Date(Date.now() - sec * 1000).toISOString();

export const DEMO_TRAFFIC: TrafficExchange[] = [
  {
    id: 'ex-901',
    time: ago(95),
    method: 'GET',
    url: 'https://api.steelai.dev/api/observability/agent-runs',
    status: 200,
    durationMs: 182,
    identity: 'agent/security',
    tagState: 'valid',
    requestHeaders: { accept: 'application/json', 'user-agent': 'steel-agent/7' },
    responseHeaders: { 'content-type': 'application/json' },
    responseBody: '{"agents":[{"id":"security"}]}',
  },
  {
    id: 'ex-902',
    time: ago(140),
    method: 'POST',
    url: 'https://api.steelai.dev/api/skills/observability',
    status: 200,
    durationMs: 640,
    identity: 'agent/incident-triage',
    tagState: 'valid',
    requestHeaders: { 'content-type': 'application/json' },
    requestBody: '{"window":"15m"}',
    responseHeaders: { 'content-type': 'application/json' },
    responseBody: '{"ok":true,"events":3}',
    boundFinding: 'latency-p95-clear',
  },
  {
    id: 'ex-903',
    time: ago(320),
    method: 'GET',
    url: 'https://monitoring.example/v1/metrics?service=steel-api',
    status: 504,
    durationMs: 4002,
    identity: 'agent/incident-triage',
    tagState: 'valid',
    requestHeaders: { accept: 'application/json' },
    responseHeaders: { 'content-type': 'text/plain' },
    responseBody: 'gateway timeout',
  },
  {
    id: 'ex-904',
    time: ago(86050),
    method: 'POST',
    url: 'https://run.googleapis.com/v2/projects/steelai-staging-2026/locations/us-central1/services/steel-portal-staging:replaceTraffic',
    status: 200,
    durationMs: 8120,
    identity: 'agent/deployment',
    tagState: 'valid',
    requestHeaders: { 'content-type': 'application/json' },
    requestBody: '{"traffic":[{"percent":100,"revision":"steel-portal-00054"}]}',
    responseHeaders: { 'content-type': 'application/json' },
    responseBody: '{"name":"steel-portal-staging","ready":true}',
    boundFinding: 'portal-rollout-receipt',
  },
  {
    id: 'ex-905',
    time: ago(200),
    method: 'GET',
    url: 'https://hooks.slack.com/services/T000/B000/demo',
    status: 200,
    durationMs: 240,
    identity: 'chat/ops',
    tagState: 'untagged',
    requestHeaders: { 'content-type': 'application/json' },
    responseHeaders: { 'content-type': 'text/html' },
    responseBody: 'ok',
  },
  {
    id: 'ex-906',
    time: ago(410),
    method: 'GET',
    url: 'https://api.steelai.dev/api/workspace',
    status: 401,
    durationMs: 38,
    identity: 'agent/security',
    tagState: 'invalid',
    requestHeaders: { authorization: 'Bearer [redacted]' },
    responseHeaders: { 'content-type': 'application/json' },
    responseBody: '{"error":"unauthorized"}',
  },
];
