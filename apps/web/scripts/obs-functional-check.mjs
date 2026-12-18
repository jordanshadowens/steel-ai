#!/usr/bin/env node
/**
 * Functional check for local Observability (Trail / Traffic / Usage).
 * Proves create + list + filter + export against the local SQLite overlay /
 * SteelTrustedRuntime workspace projection.
 */
import { DatabaseSync } from 'node:sqlite';
import { openLocalObsStore } from '../local-obs-store.mts';

const base = process.env.OBS_CHECK_URL || 'http://localhost:5173';

async function call(method, path, body) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: response.status, json, text };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const lines = [];
function log(message) {
  lines.push(message);
  console.log(message);
}

const store = openLocalObsStore(process.env);
log(`workspace=${store.workspacePath || '(none)'}`);
log(`overlay=${store.overlayPath}`);
log(`source=${store.sourceLabel()} hasLocalData=${store.hasLocalData()}`);

const health = await call('GET', '/api/health');
log(`GET /api/health -> ${health.status} ${JSON.stringify(health.json)}`);
assert(health.status === 200 && health.json?.ok, 'health failed');

const agents = await call('GET', '/api/observability/agent-runs');
log(`GET agent-runs -> ${agents.status} source=${agents.json?.source} agents=${agents.json?.agents?.length}`);
assert(agents.status === 200 && Array.isArray(agents.json?.agents) && agents.json.agents.length > 0, 'expected local agents');
assert(agents.json.source !== 'demo', 'expected non-demo source when workspace/local data exists');

const agent = agents.json.agents[0];
const run = agent.runs[0];
assert(run, 'expected at least one run');

const steps = await call(
  'GET',
  `/api/observability/agent-runs/${encodeURIComponent(agent.id)}/${encodeURIComponent(run.id)}/steps`,
);
log(`GET steps ${agent.id}/${run.id} -> ${steps.status} source=${steps.json?.source} steps=${steps.json?.steps?.length}`);
assert(steps.status === 200 && Array.isArray(steps.json?.steps), 'steps failed');

const created = await call('POST', '/api/observability/events', {
  agentId: agent.id,
  runId: run.id,
  step: 'functional_check',
  status: 'succeeded',
  severity: 'INFO',
  source: 'agent',
  eventType: 'step',
  reason: 'Dadcomputer functional check event',
  duration: 17,
});
log(`POST events -> ${created.status} ${JSON.stringify(created.json?.event)}`);
assert(created.status === 201 && created.json?.event?.id, 'create event failed');

const stepsAfter = await call(
  'GET',
  `/api/observability/agent-runs/${encodeURIComponent(agent.id)}/${encodeURIComponent(run.id)}/steps`,
);
const found = (stepsAfter.json?.steps || []).some((step) => step.id === created.json.event.id || step.step === 'functional_check');
log(`list steps after create -> found=${found} count=${stepsAfter.json?.steps?.length}`);
assert(found, 'created event not returned by list steps');

const exportCsv = await call(
  'GET',
  `/api/observability/export?agent=${encodeURIComponent(agent.id)}&q=functional_check`,
);
log(`GET export filter q=functional_check -> ${exportCsv.status} bytes=${exportCsv.text.length}`);
assert(exportCsv.status === 200 && String(exportCsv.text).includes('functional_check'), 'export did not match source filter');

const trafficBefore = await call('GET', '/api/observability/traffic?q=functional-check-exchange');
const trafficCreate = await call('POST', '/api/observability/traffic', {
  method: 'POST',
  url: 'local://obs/functional-check-exchange',
  status: 201,
  durationMs: 9,
  identity: 'ui/functional-check',
  tagState: 'valid',
  requestHeaders: { 'content-type': 'application/json' },
  requestBody: '{"probe":true}',
  responseHeaders: { 'content-type': 'application/json' },
  responseBody: '{"ok":true}',
  boundFinding: 'functional-check-exchange',
});
log(`POST traffic -> ${trafficCreate.status} ${JSON.stringify(trafficCreate.json?.exchange)}`);
assert(trafficCreate.status === 201 && trafficCreate.json?.exchange?.id, 'traffic create failed');

const trafficAfter = await call('GET', '/api/observability/traffic?q=functional-check-exchange');
const trafficHit = (trafficAfter.json?.exchanges || []).some((row) => row.id === trafficCreate.json.exchange.id);
log(`GET traffic filter -> before=${trafficBefore.json?.exchanges?.length || 0} after=${trafficAfter.json?.exchanges?.length || 0} hit=${trafficHit}`);
assert(trafficHit, 'created traffic not returned by filtered list');

const usageCreate = await call('POST', '/api/observability/usage', {
  id: 'usage-functional-check',
  title: 'Functional check meter',
  model: 'local-sqlite',
  inputTokens: 1111,
  outputTokens: 222,
  cacheReadTokens: 10,
  cacheCreationTokens: 5,
  costUsd: 0.0123,
  durationMs: 4400,
  turns: 3,
});
log(`POST usage -> ${usageCreate.status} ${JSON.stringify(usageCreate.json?.conversation)}`);
assert(usageCreate.status === 201 && usageCreate.json?.conversation?.inputTokens === 1111, 'usage create failed');

const usageAfter = await call('GET', '/api/observability/usage?model=local-sqlite');
const usageHit = (usageAfter.json?.conversations || []).some(
  (row) => row.id === 'usage-functional-check' && row.inputTokens === 1111 && row.outputTokens === 222,
);
log(`GET usage model=local-sqlite -> hit=${usageHit} count=${usageAfter.json?.conversations?.length}`);
assert(usageHit, 'created usage not returned by filtered list');

const overlay = new DatabaseSync(store.overlayPath, { readOnly: true });
const eventRow = overlay.prepare('SELECT id, step, reason FROM obs_events WHERE id=?').get(created.json.event.id);
const trafficRow = overlay.prepare('SELECT id, url FROM obs_traffic WHERE id=?').get(trafficCreate.json.exchange.id);
const usageRow = overlay.prepare('SELECT id, input_tokens, output_tokens FROM obs_usage WHERE id=?').get('usage-functional-check');
log(`sqlite event=${JSON.stringify(eventRow)}`);
log(`sqlite traffic=${JSON.stringify(trafficRow)}`);
log(`sqlite usage=${JSON.stringify(usageRow)}`);
assert(eventRow?.step === 'functional_check', 'event missing from overlay sqlite');
assert(String(trafficRow?.url || '').includes('functional-check-exchange'), 'traffic missing from overlay sqlite');
assert(usageRow?.input_tokens === 1111 && usageRow?.output_tokens === 222, 'usage missing from overlay sqlite');

store.close();
overlay.close();
log('PASS local Observability functional check');
