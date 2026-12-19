import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { configureRuntime } from '../auth/session';
import {
  catalogLookupUnavailable,
  findMatchingTransaction,
  findObservabilityTarget,
  loadProductionCatalog,
  matchProductionEvidence,
  recordedCost,
  recordedLatencyMs,
  recordedVerification,
} from './productionEvidence';
import type { EvaluationTransaction } from './evaluationTransactionsApi';

const transaction: EvaluationTransaction = {
  id: 1,
  created_ms: 1,
  task_id: 'run-977d7ffc-infra-inventory-01',
  role: 'infra',
  provider: 'cursor',
  model: 'default',
  time_ms: 10,
  first_answer_ms: 5,
  cost_usd: null,
  matched_slug: null,
  matched_name: null,
  mean_time_to_first_answer_token_seconds: null,
  mean_output_tokens_per_second: null,
  reference_cost_per_task: null,
  prompt: 'p',
  response: 'r',
};

const emptyCatalog = { runs: [], agents: [], traffic: [], usage: [], failedSources: [] };

beforeEach(() => {
  configureRuntime({ mode: 'local' });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

it('links only recorded production IDs and does not invent matches', () => {
  const empty = matchProductionEvidence(transaction, emptyCatalog);
  expect(empty).toEqual([]);

  const linked = matchProductionEvidence(transaction, {
    runs: [{ run_id: transaction.task_id, workflow_id: 'inventory', version: 1, status: 'sealed' }],
    agents: [{
      id: 'infra',
      name: 'Infra',
      runs: [{ id: 'exec-1', agentId: 'infra', timestamp: '2026-12-19T00:00:00Z', status: 'succeeded', workflowRunId: transaction.task_id }],
    }],
    traffic: [{
      id: 'ex-1',
      time: '2026-12-19T00:00:00Z',
      method: 'GET',
      url: 'https://api.example/runs/' + transaction.task_id,
      status: 200,
      durationMs: 12,
      identity: 'agent/infra',
      tagState: 'valid',
      requestHeaders: {},
      responseHeaders: {},
    }],
    usage: [{
      id: transaction.task_id,
      title: 'Inventory',
      model: 'default',
      inputTokens: 1,
      outputTokens: 1,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      costUsd: 0,
      durationMs: 1,
      turns: 1,
      lastTime: '2026-12-19T00:00:00Z',
    }],
    failedSources: [],
  });
  expect(linked.map(item => item.kind)).toEqual(['workflow', 'execution', 'audit', 'traffic', 'usage']);
});

it('finds a known task_id in evaluation transactions before production views', () => {
  const hit = findObservabilityTarget(transaction.task_id, [transaction], {
    runs: [{ run_id: transaction.task_id, workflow_id: 'inventory', version: 1, status: 'sealed' }],
    agents: [],
    traffic: [],
    usage: [],
    failedSources: [],
  });
  expect(hit?.view).toBe('eval-monitor');
  expect(hit?.query.get('task')).toBe(transaction.task_id);
});

it('reads verification, cost, and latency only when those fields exist', () => {
  expect(recordedVerification({ status: 'sealed' })).toBeUndefined();
  expect(recordedCost({ status: 'sealed' })).toBeNull();
  expect(recordedLatencyMs({ status: 'sealed' })).toBeNull();
  expect(recordedVerification({ verification: { status: 'verified_success' } })).toBe('verified_success');
  expect(recordedCost({ cost_usd: 0.02 })).toBe(0.02);
  expect(recordedLatencyMs({ duration: 1800 })).toBe(1800);
});

it('finds a matching transaction by recorded join IDs and ignores blanks', () => {
  const withRun = { ...transaction, run_id: 'wf-run-9', execution_id: 'exec-9' };
  expect(findMatchingTransaction([withRun], [transaction.task_id])).toEqual(withRun);
  expect(findMatchingTransaction([withRun], ['wf-run-9'])).toEqual(withRun);
  expect(findMatchingTransaction([withRun], ['exec-9'])).toEqual(withRun);
  expect(findMatchingTransaction([withRun], [' missing ', '', undefined, null])).toBeUndefined();
  expect(findMatchingTransaction([withRun], ['other-run'])).toBeUndefined();
});

it('loads fulfilled production lists from JSON endpoints', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/runs')) {
      return jsonResponse({ runs: [{ run_id: 'wf-1', workflow_id: 'inventory', version: 1, status: 'sealed' }] });
    }
    if (url.includes('/api/observability/agent-runs')) {
      return jsonResponse({
        agents: [{
          id: 'infra',
          name: 'Infra',
          runs: [{ id: 'exec-1', agentId: 'infra', timestamp: '2026-12-19T00:00:00Z', status: 'succeeded' }],
        }],
      });
    }
    if (url.includes('/api/observability/traffic')) {
      return jsonResponse({
        exchanges: [{
          id: 'ex-1',
          time: '2026-12-19T00:00:00Z',
          method: 'GET',
          url: '/api/runs/wf-1',
          status: 200,
          durationMs: 8,
          identity: 'agent/infra',
          tagState: 'valid',
          requestHeaders: {},
          responseHeaders: {},
        }],
      });
    }
    if (url.includes('/api/observability/usage')) {
      return jsonResponse({
        conversations: [{
          id: 'conv-1',
          title: 'Inventory',
          model: 'default',
          inputTokens: 1,
          outputTokens: 1,
          cacheReadTokens: 0,
          cacheCreationTokens: 0,
          costUsd: 0,
          durationMs: 1,
          turns: 1,
          lastTime: '2026-12-19T00:00:00Z',
        }],
      });
    }
    return jsonResponse({ error: 'unexpected' }, 404);
  }));

  const catalog = await loadProductionCatalog();
  expect(catalog.failedSources).toEqual([]);
  expect(catalogLookupUnavailable(catalog)).toBe(false);
  expect(catalog.runs.map(row => row.run_id)).toEqual(['wf-1']);
  expect(catalog.agents.map(agent => agent.id)).toEqual(['infra']);
  expect(catalog.traffic.map(row => row.id)).toEqual(['ex-1']);
  expect(catalog.usage.map(row => row.id)).toEqual(['conv-1']);
});

it('records rejected production sources without inventing IDs', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/runs')) return jsonResponse({ error: 'unavailable' }, 503);
    if (url.includes('/api/observability/agent-runs')) {
      return jsonResponse({ agents: [{ id: 'infra', name: 'Infra', runs: [] }] });
    }
    if (url.includes('/api/observability/traffic')) {
      return Promise.reject(new Error('network down'));
    }
    if (url.includes('/api/observability/usage')) {
      return jsonResponse({ conversations: [] });
    }
    return jsonResponse({ error: 'unexpected' }, 404);
  }));

  const catalog = await loadProductionCatalog();
  expect(catalog.runs).toEqual([]);
  expect(catalog.traffic).toEqual([]);
  expect(catalog.agents.map(agent => agent.id)).toEqual(['infra']);
  expect(catalog.usage).toEqual([]);
  expect(catalog.failedSources).toEqual(['runs', 'traffic']);
  expect(catalogLookupUnavailable(catalog)).toBe(true);
});

it('treats non-JSON production responses as failed sources', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/runs')) {
      return new Response('<html>Sign in</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    }
    if (url.includes('/api/observability/agent-runs')) return jsonResponse({ agents: [] });
    if (url.includes('/api/observability/traffic')) {
      return new Response('not json', {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      });
    }
    if (url.includes('/api/observability/usage')) return jsonResponse({ conversations: [] });
    return jsonResponse({ error: 'unexpected' }, 404);
  }));

  const catalog = await loadProductionCatalog();
  expect(catalog.runs).toEqual([]);
  expect(catalog.traffic).toEqual([]);
  expect(catalog.agents).toEqual([]);
  expect(catalog.usage).toEqual([]);
  expect(catalog.failedSources).toEqual(['runs', 'traffic']);
  expect(catalogLookupUnavailable(catalog)).toBe(true);
});
