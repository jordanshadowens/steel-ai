import { afterEach, expect, it, vi } from 'vitest';

const sample = {
  transactions: [
    {
      id: 7,
      created_ms: 1,
      task_id: 't',
      role: 'assistant',
      provider: 'openai',
      model: 'gpt-test',
      time_ms: 10,
      first_answer_ms: 5,
      cost_usd: 0.01,
      matched_slug: null,
      matched_name: null,
      mean_time_to_first_answer_token_seconds: null,
      mean_output_tokens_per_second: null,
      reference_cost_per_task: null,
      prompt: 'p',
      response: 'r',
    },
  ],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.restoreAllMocks();
});

it('loads JSON from the agent transactions API used on staging', async () => {
  const authenticatedFetch = vi.fn(async () =>
    new Response(JSON.stringify(sample), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  vi.doMock('../auth/session', () => ({ authenticatedFetch }));
  const { AGENT_TRANSACTIONS_PATH, fetchEvaluationTransactions } = await import('./evaluationTransactionsApi');
  const rows = await fetchEvaluationTransactions();
  expect(rows).toEqual(sample.transactions);
  expect(authenticatedFetch).toHaveBeenCalledWith(AGENT_TRANSACTIONS_PATH, expect.anything());
});

it('rejects SPA HTML from /eval/api/transactions when the agent API fails', async () => {
  vi.doMock('../auth/session', () => ({
    authenticatedFetch: vi.fn(async () => {
      throw new Error('Sign in before accessing your workspace.');
    }),
  }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      new Response('<!doctype html><html><body>SPA</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }),
    ),
  );
  const { fetchEvaluationTransactions } = await import('./evaluationTransactionsApi');
  await expect(fetchEvaluationTransactions()).rejects.toThrow(/non-JSON|Sign in/i);
});

it('falls back to /eval/api/transactions JSON for local Vite mushroom proxy', async () => {
  vi.doMock('../auth/session', () => ({
    authenticatedFetch: vi.fn(async () => {
      throw new Error('Sign in before accessing your workspace.');
    }),
  }));
  const fetchMock = vi.fn(async () =>
    new Response(JSON.stringify(sample), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  vi.stubGlobal('fetch', fetchMock);
  const { EVAL_TRANSACTIONS_PATH, fetchEvaluationTransactions } = await import('./evaluationTransactionsApi');
  const rows = await fetchEvaluationTransactions();
  expect(rows[0]?.model).toBe('gpt-test');
  expect(fetchMock).toHaveBeenCalledWith(
    EVAL_TRANSACTIONS_PATH,
    expect.objectContaining({ credentials: 'same-origin' }),
  );
});
