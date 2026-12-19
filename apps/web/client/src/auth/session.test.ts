import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  acceptAccount,
  acceptCookieAccount,
  signOutAccount,
  authenticatedFetch,
  configureRuntime,
  endAccount,
  getSession,
  loadRuntimeConfig,
  parseRuntimeConfig,
  workspaceApiPath,
} from './session';
const config = {
  mode: 'account' as const,
  firebase: {
    apiKey: 'test-public-key',
    projectId: 'test-project',
    authDomain: 'test-project.firebaseapp.com',
  },
};
function login(uid = 'alice', token = 'test-alice-secret') {
  configureRuntime(config);
  acceptAccount({
    localId: uid,
    email: uid + '@example.invalid',
    idToken: token,
  });
}
beforeEach(() => {
  vi.useFakeTimers();
  configureRuntime(config);
});
afterEach(() => {
  endAccount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it('leaves /api/agent paths unprefixed so Eval transactions stay off /cloud-runtime', () => {
  expect(workspaceApiPath('/api/agent/v1/transactions')).toBe('/api/agent/v1/transactions');
  expect(workspaceApiPath('/api/agent/v1/transactions')).not.toContain('/cloud-runtime');
  // Billing/observability still use the cloud prefix helper when VITE_STEEL_CLOUD=1;
  // agent routes must never be rewritten (DEF-02 successor to PR #9).
  expect(workspaceApiPath('/api/agent')).toBe('/api/agent');
});

it('authenticatedFetch does not force agent transactions through /cloud-runtime', async () => {
  login();
  const f = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    expect(url).toContain('/api/agent/v1/transactions');
    expect(url).not.toContain('/cloud-runtime');
    return new Response(JSON.stringify({ transactions: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', f);
  await authenticatedFetch('/api/agent/v1/transactions');
  expect(f).toHaveBeenCalledTimes(1);
});

it('fails closed on missing, unauthorized and malformed runtime configuration', async () => {
  expect(() => parseRuntimeConfig({ mode: 'account' })).toThrow();
  expect(() => parseRuntimeConfig({})).toThrow();
  await expect(
    loadRuntimeConfig(
      undefined,
      vi.fn().mockResolvedValue(new Response('{}', { status: 401 })),
    ),
  ).rejects.toThrow();
  const f = vi.fn();
  vi.stubGlobal('fetch', f);
  await expect(authenticatedFetch('/api/skills')).rejects.toThrow('Sign in');
  expect(f).not.toHaveBeenCalled();
});
it('uses account headers only for same-origin runtime APIs and local mode removes auth', async () => {
  login();
  const f = vi
    .fn()
    .mockImplementation(async () => new Response('{"skills":[]}'));
  vi.stubGlobal('fetch', f);
  await (await authenticatedFetch('/api/skills')).json();
  expect(new Headers(f.mock.calls[0][1].headers).get('Authorization')).toBe(
    'Bearer test-alice-secret',
  );
  await expect(
    authenticatedFetch('https://other.example/api/skills'),
  ).rejects.toThrow('this runtime');
  await expect(authenticatedFetch('/not-api')).rejects.toThrow('this runtime');
  configureRuntime({ mode: 'local' });
  await authenticatedFetch('/api/skills', {
    headers: { Authorization: 'Bearer stale' },
  });
  expect(new Headers(f.mock.calls[1][1].headers).has('Authorization')).toBe(
    false,
  );
});
it('discards a prior account response while fetch is in flight', async () => {
  login();
  let done!: (response: Response) => void;
  vi.stubGlobal(
    'fetch',
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          done = resolve;
        }),
    ),
  );
  const pending = authenticatedFetch('/api/skills');
  endAccount();
  acceptAccount({
    localId: 'bob',
    email: 'bob@example.invalid',
    idToken: 'bob-secret',
  });
  done(new Response('{"skills":["alice-private"]}'));
  await expect(pending).rejects.toThrow('discarded');
});
it('also guards response and cloned response body parsing after a session change', async () => {
  login();
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response('{"private":"alice"}')),
  );
  const r = await authenticatedFetch('/api/skills');
  const clone = r.clone();
  endAccount();
  await expect(r.json()).rejects.toThrow('discarded');
  await expect(clone.json()).rejects.toThrow('discarded');
});
it('clears an expired account and never persists its token', async () => {
  login();
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response('{}', { status: 401 })),
  );
  await expect(authenticatedFetch('/api/workflows')).rejects.toThrow(
    'discarded',
  );
  expect(getSession().idToken).toBeUndefined();
  expect(getSession().message).toContain('not authorized');
  expect(JSON.stringify(window.sessionStorage)).not.toContain(
    'test-alice-secret',
  );
});

it('serves walkthrough observability JSON under mode=local when the portal returns 401', async () => {
  configureRuntime({ mode: 'local' });
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'Sign in to the workspace.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
  const traffic = await authenticatedFetch('/api/observability/traffic');
  expect(traffic.status).toBe(200);
  expect(await traffic.json()).toEqual({ source: 'staging-local', exchanges: [] });

  const usage = await authenticatedFetch('/api/observability/usage');
  expect(await usage.json()).toEqual({ source: 'staging-local', conversations: [] });

  const events = await authenticatedFetch('/api/observability/events');
  expect(await events.json()).toEqual({ source: 'staging-local', events: [] });

  const agents = await authenticatedFetch('/api/observability/agent-runs');
  expect(await agents.json()).toEqual({ agents: [], source: 'staging-local' });
});

it('injects seeded agent workflows under mode=local when the portal returns 401', async () => {
  configureRuntime({ mode: 'local' });
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response('{"error":"unauthorized"}', { status: 401 })),
  );
  const response = await authenticatedFetch('/api/workflows?status=published');
  expect(response.ok).toBe(true);
  const body = await response.json() as { workflows: Array<{ workflow_id: string; status: string }> };
  expect(body.workflows.map((row) => row.workflow_id).sort()).toEqual([
    'coding-agent',
    'evaluator',
    'frontend-agent',
    'infra-agent',
    'marketing-agent',
    'product-tester',
    'project-manager',
  ]);
  expect(body.workflows.every((row) => row.status === 'published')).toBe(true);
});

it('injects a seeded workflow detail under mode=local when the portal returns 404', async () => {
  configureRuntime({ mode: 'local' });
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response('{"error":"missing"}', { status: 404 })),
  );
  const response = await authenticatedFetch('/api/workflows/evaluator');
  expect(response.ok).toBe(true);
  const body = await response.json() as {
    versions: Array<{ workflow_id: string; definition: { execution?: string; description?: string } }>;
  };
  expect(body.versions).toHaveLength(1);
  expect(body.versions[0].workflow_id).toBe('evaluator');
  expect(body.versions[0].definition.execution).toBe('staging-local');
  expect(body.versions[0].definition.description).toMatch(/Does not dispatch to Cloud Run/i);
});

it('does not rewrite failed workflow save, delete, or dependencies under mode=local', async () => {
  configureRuntime({ mode: 'local' });
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    if (method === 'POST' && url.includes('/api/workflows')) {
      return new Response(JSON.stringify({ error: 'save failed' }), { status: 500 });
    }
    if (method === 'DELETE' && url.includes('/api/workflows/coding-agent')) {
      return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
    }
    if (method === 'GET' && url.includes('/api/workflows/coding-agent/dependencies')) {
      return new Response(JSON.stringify({ error: 'missing' }), { status: 404 });
    }
    return new Response(JSON.stringify({ error: 'unexpected' }), { status: 418 });
  });
  vi.stubGlobal('fetch', fetchMock);

  const save = await authenticatedFetch('/api/workflows', {
    method: 'POST',
    body: JSON.stringify({ definition: { workflow_id: 'coding-agent' } }),
  });
  expect(save.status).toBe(500);
  expect(save.ok).toBe(false);
  expect(await save.json()).toEqual({ error: 'save failed' });

  const remove = await authenticatedFetch('/api/workflows/coding-agent', {
    method: 'DELETE',
    body: JSON.stringify({}),
  });
  expect(remove.status).toBe(404);
  expect(remove.ok).toBe(false);
  expect(await remove.json()).toEqual({ error: 'not found' });

  const deps = await authenticatedFetch('/api/workflows/coding-agent/dependencies');
  expect(deps.status).toBe(404);
  expect(deps.ok).toBe(false);
  expect(await deps.json()).toEqual({ error: 'missing' });
});

it('cookie mode sends no bearer credential and adds CSRF only for mutations', async () => {
  configureRuntime({ ...config, authMethod: 'session-cookie' });
  acceptCookieAccount({
    uid: 'owner',
    email: 'owner@example.invalid',
    expiresAt: Date.now() + 60000,
  });
  const f = vi.fn().mockImplementation(async () => new Response('{}'));
  vi.stubGlobal('fetch', f);
  await authenticatedFetch('/api/skills', {
    headers: { Authorization: 'Bearer stale' },
  });
  await authenticatedFetch('/api/workflows', { method: 'POST', body: '{}' });
  expect(f.mock.calls[0][1].credentials).toBe('same-origin');
  expect(new Headers(f.mock.calls[0][1].headers).has('Authorization')).toBe(
    false,
  );
  expect(new Headers(f.mock.calls[0][1].headers).has('X-Steel-CSRF')).toBe(
    false,
  );
  expect(new Headers(f.mock.calls[1][1].headers).get('X-Steel-CSRF')).toBe('1');
  expect(getSession().idToken).toBeUndefined();
  expect(getSession().auth).toEqual({
    authenticated: true,
    firebase_uid: 'owner',
    email: 'owner@example.invalid',
    display_name: 'owner@example.invalid',
  });
});
it('keeps a valid website login after an action is rejected, then clears an expired login', async () => {
  configureRuntime({ ...config, authMethod: 'session-cookie' });
  const account = {
    uid: 'owner',
    email: 'owner@example.invalid',
    expiresAt: Date.now() + 60000,
  };
  acceptCookieAccount(account);
  const epoch = getSession().epoch;
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response('{"error":"Action denied"}', { status: 401 }))
    .mockResolvedValueOnce(Response.json(account))
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal('fetch', fetchMock);

  const response = await authenticatedFetch('/api/workflows', { method: 'POST' });
  expect(response.status).toBe(401);
  await expect(response.json()).resolves.toEqual({ error: 'Action denied' });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/session', expect.objectContaining({
    credentials: 'same-origin',
  }));
  expect(getSession().epoch).toBe(epoch);

  await expect(authenticatedFetch('/api/workflows')).rejects.toThrow('discarded');
  expect(getSession().cookieAuthenticated).toBeUndefined();
});

it('cookie logout drops local state even if server logout fails and gives a useful warning', async () => {
  configureRuntime({ ...config, authMethod: 'session-cookie' });
  acceptCookieAccount({
    uid: 'owner',
    email: 'owner@example.invalid',
    expiresAt: Date.now() + 60000,
  });
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  const out = signOutAccount();
  expect(getSession().cookieAuthenticated).toBeUndefined();
  await out;
  expect(getSession().message).toContain('could not be confirmed');
  await expect(authenticatedFetch('/api/skills')).rejects.toThrow('Sign in');
});

it('retries a transient workspace boot without retrying authentication responses', async () => {
  const { fetchWorkspaceBoot } = await import('./session');
  const fetcher = vi.fn().mockResolvedValueOnce(new Response('', {status:503}))
    .mockRejectedValueOnce(new TypeError('Network request failed'))
    .mockResolvedValue(new Response('', {status:401}));
  const result = fetchWorkspaceBoot('/cloud-runtime/api/session', {}, fetcher);
  await vi.advanceTimersByTimeAsync(950);
  expect((await result).status).toBe(401);
  expect(fetcher).toHaveBeenCalledTimes(3);
  const unauthorized = vi.fn().mockResolvedValue(new Response('', {status:401}));
  await fetchWorkspaceBoot('/cloud-runtime/api/session', {}, unauthorized);
  expect(unauthorized).toHaveBeenCalledTimes(1);
});
