import type { EvaluationTransaction } from './evaluationTransactionsApi';

export const MODEL_PRICING_URL = 'https://docs.grok.com/build/agents-window/models-and-pricing';
export const DEFAULT_MODEL_RATE = 'Grok 4.7 standard';

type ModelRate = { name: string; input: number; cacheRead: number; output: number };

// Published USD per million tokens. These are standard list-rate estimates.
const GROK_STANDARD: ModelRate = { name: DEFAULT_MODEL_RATE, input: 2, cacheRead: 0.5, output: 6 };
const CURSOR_RATES: Record<string, ModelRate> = {
  'grok-4.7': GROK_STANDARD,
  'grok-4.7-fast': { name: 'Grok 4.7 Fast', input: 4, cacheRead: 1, output: 12 },
  'grok-4.7-500k': { name: 'Grok 4.7 500k', input: 4, cacheRead: 1, output: 12 },
  'grok-4.7-500k-fast': { name: 'Grok 4.7 500k Fast', input: 6, cacheRead: 1.5, output: 18 },
  'grok-4.6': { name: 'Grok 4.6 standard', input: 2, cacheRead: 0.5, output: 6 },
  'grok-4.6-fast': { name: 'Grok 4.6 Fast', input: 4, cacheRead: 1, output: 12 },
  'grok-4.5': { name: 'Grok 4.5 standard', input: 2, cacheRead: 0.5, output: 6 },
  'grok-4.5-fast': { name: 'Grok 4.5 Fast', input: 4, cacheRead: 1, output: 18 },
  'composer-2.5': { name: 'Composer 2.5 standard', input: 0.5, cacheRead: 0.2, output: 2.5 },
  'composer-2.5-fast': { name: 'Composer 2.5 Fast', input: 3, cacheRead: 0.5, output: 15 },
};

export type TokenCounts = {
  input: number | null;
  output: number | null;
  total: number | null;
  uncachedInput: number | null;
  cacheRead: number | null;
  cacheWrite: number | null;
};

export type TransactionCost = {
  usd: number;
  source: 'recorded' | 'model-rate' | 'reference-rate';
  basis: string;
};

export type AgentRunTelemetry = {
  transaction: EvaluationTransaction;
  agent: string;
  timestamp: number | null;
  tokens: TokenCounts;
  cost: TransactionCost | null;
  latency: number | null;
  firstAnswer: number | null;
};

const AGENT_NAMES: Record<string, string> = {
  'project-manager': 'Project manager',
  coding: 'Coding agent',
  frontend: 'Frontend agent',
  marketing: 'Marketing agent',
  infra: 'Infrastructure agent',
  tester: 'Product tester',
  evaluator: 'Evaluator',
};

export function agentName(agent: string): string {
  return Object.hasOwn(AGENT_NAMES, agent) ? AGENT_NAMES[agent] : agent.replace(/[-_]+/g, ' ').replace(/^./, char => char.toUpperCase());
}

function nonnegative(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function tokenCount(value: unknown): number | null {
  const parsed = nonnegative(value);
  return parsed !== null && Number.isSafeInteger(parsed) ? parsed : null;
}

function cursorUsage(transaction: EvaluationTransaction): boolean {
  return ['cursor', 'grok-build'].includes(transaction.provider?.toLowerCase() ?? '');
}

function readTokens(transaction: EvaluationTransaction): TokenCounts {
  const uncachedInput = tokenCount(transaction.input_tokens);
  const output = tokenCount(transaction.output_tokens);
  const cacheRead = tokenCount(transaction.cache_read_tokens);
  const context = tokenCount(transaction.context_tokens);
  const total = tokenCount(transaction.total_tokens);
  let cacheWrite = tokenCount(transaction.cache_write_tokens);
  const cursor = cursorUsage(transaction);

  // Older Cursor records serialized missing runtime usage as all zeroes.
  const usageMissing = transaction.usage_reported === false || (cursor &&
    transaction.usage_reported !== true && [uncachedInput, output, cacheRead, cacheWrite, context, total]
      .every(value => value === null || value === 0));
  if (usageMissing) {
    return { input: null, output: null, total: null, uncachedInput: null, cacheRead: null, cacheWrite: null };
  }

  // The Cursor collector records context as input plus cache reads and writes.
  if (cursor && cacheWrite === null && context !== null && uncachedInput !== null && cacheRead !== null &&
      context >= uncachedInput + cacheRead) {
    cacheWrite = context - uncachedInput - cacheRead;
  }

  let input = uncachedInput;
  if (cursor && uncachedInput !== null) {
    input = uncachedInput + (cacheRead ?? 0) + (cacheWrite ?? 0);
  }
  return {
    input,
    output,
    total: total ?? (input !== null && output !== null ? input + output : null),
    uncachedInput,
    cacheRead,
    cacheWrite,
  };
}

function estimateCost(transaction: EvaluationTransaction, tokens: TokenCounts): TransactionCost | null {
  const recorded = nonnegative(transaction.cost_usd);
  if (recorded !== null) return { usd: recorded, source: 'recorded', basis: 'Recorded cost' };
  if (!cursorUsage(transaction)) return null;

  const model = transaction.model?.trim().toLowerCase() ?? '';
  const reference = model === 'default';
  const priceModel = reference ? 'grok-4.7' : model;
  if (!Object.hasOwn(CURSOR_RATES, priceModel)) return null;
  const rate = CURSOR_RATES[priceModel];
  const { uncachedInput, output, cacheRead, cacheWrite } = tokens;
  if (uncachedInput === null || output === null || cacheRead === null || cacheWrite === null) return null;

  // Cache reads get their own rate. Use the input rate for fresh cache writes.
  const usd = ((uncachedInput + cacheWrite) * rate.input + cacheRead * rate.cacheRead + output * rate.output) / 1_000_000;
  return {
    usd,
    source: reference ? 'reference-rate' : 'model-rate',
    basis: reference ? rate.name + ' reference for default model' : rate.name,
  };
}

export function agentRunTelemetry(transaction: EvaluationTransaction): AgentRunTelemetry {
  const tokens = readTokens(transaction);
  const timestamp = nonnegative(transaction.created_ms);
  return {
    transaction,
    agent: transaction.role || 'unknown',
    timestamp: timestamp !== null && Number.isFinite(new Date(timestamp).getTime()) ? timestamp : null,
    tokens,
    cost: estimateCost(transaction, tokens),
    latency: nonnegative(transaction.time_ms),
    firstAnswer: nonnegative(transaction.first_answer_ms),
  };
}

export function formatTokens(value: number | null): string {
  return value === null ? '—' : value.toLocaleString('en-US');
}

export function formatCost(value: number | null): string {
  return value === null ? '—' : value.toLocaleString('en-US', {
    style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 6,
  });
}

export function formatLatency(value: number | null): string {
  if (value === null) return '—';
  if (value < 1000) return Math.round(value).toLocaleString('en-US') + ' ms';
  return (value / 1000).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' s';
}
