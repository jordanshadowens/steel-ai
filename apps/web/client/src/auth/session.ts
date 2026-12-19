import { publishedAgentWorkflowRows } from '../cloud/agentWorkflowLibrary';

/**
 * Map workspace API paths for cloud portal builds.
 * Most `/api/...` routes go under `/cloud-runtime` when `VITE_STEEL_CLOUD=1`.
 * Keep `/api/agent/*` unprefixed: staging serves Eval transactions JSON there;
 * rewriting to `/cloud-runtime/api/agent/...` is not proven (DEF-02 / PR #9).
 */
export function workspaceApiPath(path: string): string {
  if (path === '/api/agent' || path.startsWith('/api/agent/')) return path;
  return import.meta.env.VITE_STEEL_CLOUD === '1' ? '/cloud-runtime' + path : path;
}

// Bearer credentials never enter Redux, browser storage, URLs, logs or recovery files.
// Hosted sessions use a server-issued HttpOnly cookie that JavaScript cannot read.
export type FirebaseConfig = {
  apiKey: string;
  projectId: string;
  authDomain: string;
};
export type RuntimeConfig =
  | { mode: 'local' }
  | {
      mode: 'account';
      firebase: FirebaseConfig;
      emailLinkContinueUrl?: string;
      authMethod?: 'session-cookie' | 'cloud-session';
    };
export type ShadowAuthSession = {
  authenticated: boolean;
  firebase_uid: string | null;
  email: string | null;
  display_name: string | null;
};
export type SessionState = {
  mode: 'boot' | 'error' | 'local' | 'account';
  epoch: number;
  config?: RuntimeConfig;
  uid?: string;
  email?: string;
  idToken?: string;
  cookieAuthenticated?: boolean;
  sessionRef?: string;
  message?: string;
  auth?: ShadowAuthSession;
};
export function shadowAuthSession(
  value:
    | {
        uid?: string;
        firebase_uid?: string | null;
        email?: string | null;
        display_name?: string | null;
        authenticated?: boolean;
      }
    | null
    | undefined,
): ShadowAuthSession {
  const firebase_uid =
    typeof value?.firebase_uid === 'string' && value.firebase_uid
      ? value.firebase_uid
      : typeof value?.uid === 'string' && value.uid
        ? value.uid
        : null;
  const email =
    typeof value?.email === 'string' && value.email ? value.email : null;
  const authenticated =
    value?.authenticated === true || Boolean(firebase_uid && email);
  if (!authenticated || !firebase_uid || !email) {
    return {
      authenticated: false,
      firebase_uid: null,
      email: null,
      display_name: null,
    };
  }
  return {
    authenticated: true,
    firebase_uid,
    email,
    display_name:
      typeof value?.display_name === 'string' && value.display_name
        ? value.display_name
        : email,
  };
}
let state: SessionState = { mode: 'boot', epoch: 0 };
const listeners = new Set<() => void>();
const boundaryListeners = new Set<() => void>();
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
export const getSession = () => state;
export function subscribeSession(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function onSessionBoundary(listener: () => void) {
  boundaryListeners.add(listener);
  return () => {
    boundaryListeners.delete(listener);
  };
}
function transition(next: Omit<SessionState, 'epoch'>) {
  if (expiryTimer) {
    clearTimeout(expiryTimer);
  }
  state = { ...next, epoch: state.epoch + 1 };
  // Drop caches and editors synchronously before consumers render this identity.
  for (const listener of boundaryListeners) {
    listener();
  }
  for (const listener of listeners) {
    listener();
  }
}
export function configureRuntime(config: RuntimeConfig) {
  transition({ mode: config.mode, config });
}
export function failRuntime(
  message = 'Unable to verify this runtime. Retry before opening a workspace.',
) {
  transition({ mode: 'error', message });
}
export function acceptAccount(value: {
  idToken: string;
  localId: string;
  email: string;
  expiresIn?: string;
}) {
  if (state.mode !== 'account' || state.config?.mode !== 'account') {
    throw new Error('Account sign-in is unavailable on this runtime.');
  }
  if (!value.idToken || !value.localId || !value.email) {
    throw new Error('Sign-in response was incomplete. Request a fresh link.');
  }
  const config = state.config;
  transition({
    mode: 'account',
    config,
    idToken: value.idToken,
    uid: value.localId,
    email: value.email,
    auth: shadowAuthSession({
      authenticated: true,
      firebase_uid: value.localId,
      email: value.email,
      display_name: value.email,
    }),
  });
  const seconds = Math.min(
    86400,
    Math.max(1, Number(value.expiresIn ?? '3600') || 3600),
  );
  expiryTimer = setTimeout(
    () =>
      endAccount('Your session expired. Sign in again to open your workspace.'),
    seconds * 1000,
  );
}
export function acceptCookieAccount(value: {
  uid?: string;
  email?: string;
  sessionRef?: string;
  expiresAt: number;
}) {
  if (
    state.config?.mode !== 'account' ||
    !['session-cookie', 'cloud-session'].includes(state.config.authMethod || '')
  ) {
    throw new Error('Website session is unavailable on this runtime.');
  }
  if (
    (!value.sessionRef && (!value.uid || !value.email)) ||
    !Number.isFinite(value.expiresAt) ||
    value.expiresAt <= Date.now()
  ) {
    throw new Error('Your website session expired. Sign in again.');
  }
  const auth = shadowAuthSession(value);
  transition({
    mode: 'account',
    config: state.config,
    uid: value.uid,
    email: value.email,
    cookieAuthenticated: true,
    sessionRef: value.sessionRef,
    auth,
  });
  expiryTimer = setTimeout(
    () => endAccount('Your website session expired. Sign in again.'),
    Math.min(value.expiresAt - Date.now(), 86400000),
  );
}
export async function signOutAccount() {
  if (
    state.config?.mode === 'account' &&
    ['session-cookie', 'cloud-session'].includes(state.config.authMethod || '')
  ) {
    // Clear local state immediately, including when the server cannot be reached.
    endAccount('Signing out...');
    try {
      const response = await fetch(workspaceApiPath('/api/session'), {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'X-Steel-CSRF': '1' },
        redirect: 'error',
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(
          'Sign-out could not be confirmed. Close this tab and retry on the website.',
        );
      }
      endAccount();
    } catch {
      endAccount(
        'Server sign-out could not be confirmed. Retry sign-out on the website before sharing this browser.',
      );
    }
  } else {
    endAccount();
  }
}
export function endAccount(
  message = 'Signed out. Your saved work remains on the server.',
) {
  if (state.mode !== 'account') {
    return;
  }
  transition({ mode: 'account', config: state.config, message });
}
export function sessionIsCurrent(epoch: number) {
  return state.epoch === epoch;
}

export function parseRuntimeConfig(value: unknown): RuntimeConfig {
  if (!value || typeof value !== 'object') {
    throw new Error('Runtime configuration unavailable');
  }
  const v = value as Record<string, any>;
  if (v.mode === 'local') {
    return { mode: 'local' };
  }
  if (
    v.mode !== 'account' ||
    !v.firebase ||
    typeof v.firebase.apiKey !== 'string' ||
    !v.firebase.apiKey ||
    typeof v.firebase.projectId !== 'string' ||
    !v.firebase.projectId ||
    typeof v.firebase.authDomain !== 'string' ||
    !v.firebase.authDomain
  ) {
    throw new Error('Runtime configuration unavailable');
  }
  if (v.authMethod !== undefined && !['session-cookie', 'cloud-session'].includes(v.authMethod)) {
    throw new Error('Runtime configuration unavailable');
  }
  return {
    mode: 'account',
    ...(v.authMethod ? { authMethod: v.authMethod } : {}),
    firebase: {
      apiKey: v.firebase.apiKey,
      projectId: v.firebase.projectId,
      authDomain: v.firebase.authDomain,
    },
    ...(typeof v.emailLinkContinueUrl === 'string'
      ? { emailLinkContinueUrl: v.emailLinkContinueUrl }
      : {}),
  };
}
export async function fetchWorkspaceBoot(
  url: string,
  options: RequestInit,
  fetchFn: typeof fetch = fetch,
): Promise<Response> {
  for (const delay of [0, 250, 650]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    options.signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(8000);
    try {
      const response = await fetchFn(url, {
        ...options,
        signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
      });
      if (![500, 502, 503, 504].includes(response.status) || delay === 650) return response;
      await response.body?.cancel().catch(() => {});
    } catch (error) {
      if (options.signal?.aborted || delay === 650) throw error;
    }
  }
  throw new Error('Workspace connection unavailable.');
}

export async function loadRuntimeConfig(
  signal?: AbortSignal,
  fetchFn: typeof fetch = fetch,
) {
  const path = workspaceApiPath('/api/runtime-config');
  const options: RequestInit = {
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    signal,
  };
  const response = import.meta.env.VITE_STEEL_CLOUD === '1'
    ? await fetchWorkspaceBoot(path, options, fetchFn)
    : await fetchFn(path, options);
  if (!response.ok) {
    throw new Error('Runtime configuration unavailable');
  }
  return parseRuntimeConfig(await response.json());
}

export class SessionChangedError extends Error {
  constructor() {
    super(
      'The workspace session changed. The previous response was discarded.',
    );
  }
}
export async function authenticatedFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const snapshot = state;
  if (
    snapshot.mode !== 'local' &&
    !(
      snapshot.mode === 'account' &&
      (snapshot.idToken || snapshot.cookieAuthenticated)
    )
  ) {
    throw new Error('Sign in before accessing your workspace.');
  }
  const url = new URL(
    input instanceof Request ? input.url : String(input),
    window.location.origin,
  );
  if (
    url.origin !== window.location.origin ||
    !(url.pathname === '/api' || url.pathname.startsWith('/api/'))
  ) {
    throw new Error('Workspace requests must use this runtime.');
  }
  const headers = new Headers(
    input instanceof Request ? input.headers : undefined,
  );
  if (init?.headers) {
    new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  }
  if (snapshot.mode === 'account' && snapshot.idToken) {
    headers.set('Authorization', `Bearer ${snapshot.idToken}`);
  } else {
    headers.delete('Authorization');
  }
  const cookie =
    snapshot.mode === 'account' && snapshot.cookieAuthenticated === true;
  if (
    cookie &&
    !['GET', 'HEAD', 'OPTIONS'].includes(
      (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase(),
    )
  ) {
    headers.set('X-Steel-CSRF', '1');
  }
  const target = new URL(workspaceApiPath(url.pathname) + url.search, url.origin);
  const source = input instanceof Request
    ? (target.href === input.url ? input : new Request(target, input))
    : target.toString();

  const response = await fetch(source, {
    ...init,
    headers,
    credentials: cookie ? 'same-origin' : 'omit',
    cache: 'no-store',
    redirect: 'error',
  });
  if (!sessionIsCurrent(snapshot.epoch)) {
    throw new SessionChangedError();
  }
  // Staging login-off: portal authz still 401s observability while mode=local.
  // Serve empty walkthrough JSON so Traffic/Usage/Fleet/Audit are not sign-in walls.
  if (
    snapshot.mode === 'local' &&
    !response.ok &&
    (url.pathname.startsWith('/api/observability/') || url.pathname === '/api/observability')
  ) {
    await response.body?.cancel().catch(() => {});
    const path = url.pathname;
    const stub =
      path.includes('/traffic') ? { source: 'staging-local', exchanges: [] } :
      path.includes('/usage') ? { source: 'staging-local', conversations: [] } :
      path.includes('/events') ? { source: 'staging-local', events: [] } :
      path.includes('/agent-runs') ? { agents: [], source: 'staging-local' } :
      { ok: true, source: 'staging-local' };
    return new Response(JSON.stringify(stub), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  // Staging login-off: surface the seven agent workflows for Creator/Runner.
  // Merge into successful GET library/detail lists. On GET library or GET
  // /api/workflows/:id only, rewrite 401/404 into seeded rows so the walkthrough
  // still lists them when the portal has not proxied open-runtime. Never rewrite
  // POST save, DELETE, GET dependencies, publish, or versions failures as 200 —
  // those must stay non-OK so UI actions do not treat a versions stub as success.
  if (
    snapshot.mode === 'local' &&
    (url.pathname === '/api/workflows' || url.pathname.startsWith('/api/workflows/'))
  ) {
    const method = (
      init?.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    const isGet = method === 'GET' || method === 'HEAD';
    // Exact detail path only: /api/workflows/:id (not .../dependencies, /versions, /publish).
    const detailMatch = /^\/api\/workflows\/([^/]+)$/.exec(url.pathname);
    const detailId = detailMatch ? decodeURIComponent(detailMatch[1]) : '';
    const seeded = publishedAgentWorkflowRows();
    const statusFilter = url.searchParams.get('status');
    const seededLibrary = seeded
      .map(({ definition: _definition, ...row }) => row)
      .filter((row) => !statusFilter || row.status === statusFilter);

    if (!response.ok) {
      const injectableStatus = response.status === 401 || response.status === 404;
      if (isGet && injectableStatus && url.pathname === '/api/workflows') {
        await response.body?.cancel().catch(() => {});
        return new Response(JSON.stringify({ workflows: seededLibrary }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (isGet && injectableStatus && detailId) {
        const match = seeded.filter((row) => row.workflow_id === detailId);
        if (match.length) {
          await response.body?.cancel().catch(() => {});
          return new Response(JSON.stringify({ versions: match }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      }
      return response;
    }

    if (isGet && url.pathname === '/api/workflows') {
      const payload = await response.clone().json().catch(() => ({ workflows: [] })) as {
        workflows?: Array<{ workflow_id: string; status?: string }>;
      };
      const existing = Array.isArray(payload.workflows) ? payload.workflows : [];
      const have = new Set(existing.map((row) => row.workflow_id));
      const missing = seeded.filter((row) => !have.has(row.workflow_id));
      const merged = [
        ...existing,
        ...missing.map(({ definition: _definition, ...row }) => row),
      ].filter((row) => !statusFilter || row.status === statusFilter);
      if (missing.length) {
        return new Response(JSON.stringify({ workflows: merged }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    } else if (isGet && detailId) {
      const payload = await response.clone().json().catch(() => ({ versions: [] })) as {
        versions?: unknown[];
      };
      if ((!payload.versions || payload.versions.length === 0)) {
        const match = seeded.filter((row) => row.workflow_id === detailId);
        if (match.length) {
          return new Response(JSON.stringify({ versions: match }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      }
    }
  }
  if (snapshot.mode === 'account' && response.status === 401) {
    // A workspace endpoint can reject a request while the website login is valid.
    const invalid =
      !cookie ||
      (await fetch(workspaceApiPath('/api/session'), {
        headers: { 'X-Steel-Session-View': 'workspace' },
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: init?.signal ?? (input instanceof Request ? input.signal : undefined),
      })
        .then(async (sessionResponse) => {
          if (sessionResponse.status === 401) {
            return true;
          }
          if (!sessionResponse.ok) {
            return false;
          }
          const account = await sessionResponse.json();
          return snapshot.sessionRef
            ? account.sessionRef !== snapshot.sessionRef
            : account.uid !== snapshot.uid || account.email !== snapshot.email;
        })
        .catch(() => false));
    if (!sessionIsCurrent(snapshot.epoch)) {
      throw new SessionChangedError();
    }
    if (invalid) {
      endAccount(
        'Your session expired or this account is not authorized. Sign in again or contact the server owner.',
      );
      throw new SessionChangedError();
    }
  }
  // A logout can happen during body parsing too, not just during fetch().
  const guard =
    <T>(read: () => Promise<T>) =>
    async () => {
      const result = await read();
      if (!sessionIsCurrent(snapshot.epoch)) {
        throw new SessionChangedError();
      }
      return result;
    };
  for (const method of [
    'json',
    'text',
    'blob',
    'arrayBuffer',
    'formData',
  ] as const) {
    const original = response[method].bind(response) as () => Promise<any>;
    Object.defineProperty(response, method, {
      value: guard(original),
      configurable: true,
    });
  }
  const clone = response.clone.bind(response);
  Object.defineProperty(response, 'clone', {
    value: () => {
      const copy = clone();
      for (const method of [
        'json',
        'text',
        'blob',
        'arrayBuffer',
        'formData',
      ] as const) {
        const original = copy[method].bind(copy) as () => Promise<any>;
        Object.defineProperty(copy, method, {
          value: guard(original),
          configurable: true,
        });
      }
      return copy;
    },
  });
  return response;
}
