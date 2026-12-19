import { expect, it } from 'vitest';
import {
  findObservabilityTarget,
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

it('links only recorded production IDs and does not invent matches', () => {
  const empty = matchProductionEvidence(transaction, { runs: [], agents: [], traffic: [], usage: [] });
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
  });
  expect(linked.map(item => item.kind)).toEqual(['workflow', 'execution', 'audit', 'traffic', 'usage']);
});

it('finds a known task_id in evaluation transactions before production views', () => {
  const hit = findObservabilityTarget(transaction.task_id, [transaction], {
    runs: [{ run_id: transaction.task_id, workflow_id: 'inventory', version: 1, status: 'sealed' }],
    agents: [],
    traffic: [],
    usage: [],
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
