import { expect, it } from 'vitest';
import type { EvaluationTransaction } from './evaluationTransactionsApi';
import { agentRunTelemetry } from './transactionMetrics';

const TRANSACTION: EvaluationTransaction = {
  id: 1, created_ms: 1000, task_id: 'task', role: 'coding', provider: 'cursor', model: 'default',
  time_ms: 2800, first_answer_ms: 350, cost_usd: null,
  matched_slug: null, matched_name: null, mean_time_to_first_answer_token_seconds: null,
  mean_output_tokens_per_second: null, reference_cost_per_task: null, prompt: 'test', response: 'done',
  input_tokens: 100, output_tokens: 10, cache_read_tokens: 50, context_tokens: 170,
};

it('counts separate cached tokens once and prices default runs at the chosen reference rate', () => {
  const run = agentRunTelemetry(TRANSACTION);
  expect(run.tokens).toEqual({ input: 170, output: 10, total: 180, uncachedInput: 100, cacheRead: 50, cacheWrite: 20 });
  expect(run.cost?.usd).toBeCloseTo(0.000325, 9);
  expect(run.cost?.source).toBe('reference-rate');
  expect(run.cost?.basis).toBe('Grok 4.7 standard reference for default model');
  expect(run.latency).toBe(2800);
});

it('uses the named model rate and prefers a recorded cost when present', () => {
  const named = agentRunTelemetry({ ...TRANSACTION, model: 'composer-2.5' });
  expect(named.cost?.usd).toBeCloseTo(0.000095, 9);
  expect(named.cost?.source).toBe('model-rate');
  const recorded = agentRunTelemetry({ ...TRANSACTION, cost_usd: 0.25 });
  expect(recorded.cost).toEqual({ usd: 0.25, source: 'recorded', basis: 'Recorded cost' });
});

it('distinguishes missing legacy Cursor usage from reported zero usage', () => {
  const empty = { ...TRANSACTION, input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, context_tokens: 0 };
  const absent = agentRunTelemetry(empty);
  expect(absent.tokens.total).toBeNull();
  expect(absent.cost).toBeNull();
  const zero = agentRunTelemetry({ ...empty, usage_reported: true });
  expect(zero.tokens.total).toBe(0);
  expect(zero.cost?.usd).toBe(0);
});

it('keeps unpriced models unavailable and preserves inclusive input counts for other providers', () => {
  expect(agentRunTelemetry({ ...TRANSACTION, model: 'unknown-model' }).cost).toBeNull();
  const other = agentRunTelemetry({ ...TRANSACTION, provider: 'openai', model: 'gpt-test' });
  expect(other.tokens.total).toBe(110);
  expect(other.cost).toBeNull();
});
