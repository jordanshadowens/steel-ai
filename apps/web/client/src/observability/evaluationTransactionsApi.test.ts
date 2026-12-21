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
      input_tokens: 12,
      output_tokens: 4,
      cache_read_tokens: 2,
      context_tokens: 16,
      context_window: null,
    },
  ],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.restoreAllMocks();
});

it('loads JSON from the unprefixed portal agent transactions path', async () => {
  let seenUrl = '';
  let seenAuth = '';
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(input);
      seenAuth = new Headers(init?.headers).get('Authorization') ?? '';
      return new Response(JSON.stringify(sample), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  vi.doMock('../auth/session', () => ({
    getSession: () => ({
      mode: 'account',
      epoch: 1,
      idToken: 'synthetic-token',
      cookieAuthenticated: false,
    }),
    sessionIsCurrent: () => true,
  }));
  const { AGENT_TRANSACTIONS_PATH, fetchEvaluationTransactions } = await import('./evaluationTransactionsApi');
  const rows = await fetchEvaluationTransactions();
  expect(rows).toEqual(sample.transactions);
  expect(seenUrl).toBe(AGENT_TRANSACTIONS_PATH);
  expect(seenAuth).toBe('Bearer synthetic-token');
  expect(seenUrl).not.toContain('/cloud-runtime');
  expect(seenUrl).not.toContain('/eval/');
});

it('uses the workspace cookie without a Firebase Bearer when cookieAuthenticated', async () => {
  let seenAuth = '';
  let seenCredentials: RequestCredentials | undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      seenAuth = new Headers(init?.headers).get('Authorization') ?? '';
      seenCredentials = init?.credentials;
      return new Response(JSON.stringify(sample), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  vi.doMock('../auth/session', () => ({
    getSession: () => ({
      mode: 'account',
      epoch: 1,
      idToken: 'stale-tab-token',
      cookieAuthenticated: true,
    }),
    sessionIsCurrent: () => true,
  }));
  const { fetchEvaluationTransactions } = await import('./evaluationTransactionsApi');
  await fetchEvaluationTransactions();
  expect(seenAuth).toBe('');
  expect(seenCredentials).toBe('same-origin');
});

it('rejects non-JSON responses without falling back to /eval/api/transactions', async () => {
  let calls = 0;
  let seenUrl = '';
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      calls += 1;
      seenUrl = String(input);
      return new Response('<!doctype html><html><body>SPA</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }),
  );
  vi.doMock('../auth/session', () => ({
    getSession: () => ({ mode: 'local', epoch: 1 }),
    sessionIsCurrent: () => true,
  }));
  const { fetchEvaluationTransactions } = await import('./evaluationTransactionsApi');
  await expect(fetchEvaluationTransactions()).rejects.toThrow(/non-JSON/i);
  expect(calls).toBe(1);
  expect(seenUrl).toBe('/api/agent/v1/transactions');
});

it('mode=local returns server transaction rows on HTTP 200 without walkthrough substitution', async () => {
  const serverRows = [
    {
      ...sample.transactions[0],
      id: 'server-local-200',
      task_id: 'from-server',
      provider: 'server-provider',
      prompt: 'server prompt',
      response: 'server response',
    },
  ];
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      new Response(JSON.stringify({ transactions: serverRows }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
  vi.doMock('../auth/session', () => ({
    getSession: () => ({ mode: 'local', epoch: 1 }),
    sessionIsCurrent: () => true,
  }));
  const { fetchEvaluationTransactions } = await import('./evaluationTransactionsApi');
  const rows = await fetchEvaluationTransactions();
  expect(rows).toEqual(serverRows);
  expect(rows[0].provider).toBe('server-provider');
  expect(rows[0].provider).not.toBe('staging-local');
});

it('mode=local uses walkthrough samples only when the response is not OK', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      new Response(JSON.stringify({ error: 'Workspace session is unavailable.' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
  vi.doMock('../auth/session', () => ({
    getSession: () => ({ mode: 'local', epoch: 1 }),
    sessionIsCurrent: () => true,
  }));
  const { fetchEvaluationTransactions } = await import('./evaluationTransactionsApi');
  const rows = await fetchEvaluationTransactions();
  expect(rows.length).toBeGreaterThan(0);
  expect(rows[0].provider).toBe('staging-local');
  expect(rows[0].task_id).toBe('staging-walkthrough');
  await expect(fetchEvaluationTransactions(undefined, { allowWalkthrough: false }))
    .rejects.toThrow('Workspace session is unavailable.');
});

it('refuses unsigned account sessions before calling the portal transactions path', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.doMock('../auth/session', () => ({
    getSession: () => ({
      mode: 'account',
      epoch: 1,
      idToken: undefined,
      cookieAuthenticated: false,
    }),
    sessionIsCurrent: () => true,
  }));
  const { fetchEvaluationTransactions } = await import('./evaluationTransactionsApi');
  await expect(fetchEvaluationTransactions()).rejects.toThrow(/Sign in before accessing your workspace/);
  expect(fetchMock).not.toHaveBeenCalled();
});

it('uses JSON 401 from /api/agent/v1/transactions without falling back to /eval', async () => {
  const urls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return new Response(JSON.stringify({ error: 'Sign in to your workspace.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  vi.doMock('../auth/session', () => ({
    getSession: () => ({
      mode: 'account',
      epoch: 1,
      idToken: 'synthetic-token',
      cookieAuthenticated: false,
    }),
    sessionIsCurrent: () => true,
  }));
  const { fetchEvaluationTransactions } = await import('./evaluationTransactionsApi');
  await expect(fetchEvaluationTransactions()).rejects.toThrow(/Sign in to your workspace/);
  expect(urls).toEqual(['/api/agent/v1/transactions']);
  expect(urls.some((url) => url.includes('/eval'))).toBe(false);
  expect(urls.some((url) => url.includes('/cloud-runtime'))).toBe(false);
});
