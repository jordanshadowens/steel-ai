/** Local-only usage fixtures for Observability demo (staging paused). Steel-owned; not from ARTEX. */

export type UsageConversation = {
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

export type UsageTotals = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  costUsd: number;
  durationMs: number;
  turns: number;
  conversations: number;
  byModel: Record<string, { inputTokens: number; outputTokens: number; costUsd: number }>;
};

const ago = (sec: number) => new Date(Date.now() - sec * 1000).toISOString();

export const DEMO_USAGE: UsageConversation[] = [
  {
    id: 'conv-sec-12',
    title: 'Security audit window',
    model: 'claude-sonnet',
    inputTokens: 18420,
    outputTokens: 3120,
    cacheReadTokens: 9200,
    cacheCreationTokens: 1400,
    costUsd: 0.084,
    durationMs: 210000,
    turns: 6,
    lastTime: ago(55),
  },
  {
    id: 'conv-inc-9',
    title: 'Latency regression triage',
    model: 'claude-sonnet',
    inputTokens: 42100,
    outputTokens: 8800,
    cacheReadTokens: 15000,
    cacheCreationTokens: 2200,
    costUsd: 0.21,
    durationMs: 480000,
    turns: 11,
    lastTime: ago(130),
  },
  {
    id: 'conv-dep-3',
    title: 'Portal rollout receipt',
    model: 'claude-haiku',
    inputTokens: 6400,
    outputTokens: 980,
    cacheReadTokens: 0,
    cacheCreationTokens: 400,
    costUsd: 0.012,
    durationMs: 90000,
    turns: 3,
    lastTime: ago(86000),
  },
  {
    id: 'conv-ops-1',
    title: 'Ops chat (rate limited earlier)',
    model: 'claude-sonnet',
    inputTokens: 12000,
    outputTokens: 400,
    cacheReadTokens: 8000,
    cacheCreationTokens: 0,
    costUsd: 0.04,
    durationMs: 60000,
    turns: 2,
    rateLimited: true,
    limited: true,
    lastTime: ago(400),
  },
];

export function usageTotals(rows: UsageConversation[]): UsageTotals {
  const byModel: UsageTotals['byModel'] = {};
  const totals: UsageTotals = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    costUsd: 0,
    durationMs: 0,
    turns: 0,
    conversations: rows.length,
    byModel,
  };
  for (const row of rows) {
    totals.inputTokens += row.inputTokens;
    totals.outputTokens += row.outputTokens;
    totals.cacheReadTokens += row.cacheReadTokens;
    totals.cacheCreationTokens += row.cacheCreationTokens;
    totals.costUsd += row.costUsd;
    totals.durationMs += row.durationMs;
    totals.turns += row.turns;
    const bucket = byModel[row.model] ?? { inputTokens: 0, outputTokens: 0, costUsd: 0 };
    bucket.inputTokens += row.inputTokens;
    bucket.outputTokens += row.outputTokens;
    bucket.costUsd += row.costUsd;
    byModel[row.model] = bucket;
  }
  return totals;
}
