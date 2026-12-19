import { getSession } from '../auth/session';
import type { ConnectionStatus } from './connectionStatus';

export { localObservabilityJson } from './localObservabilityStub';

/**
 * Staging login-off walkthrough helpers.
 * Production account mode must keep requiring real credentials — these paths
 * only activate when runtime-config reports mode=local.
 *
 * Launch surfaces covered under mode=local when the portal residual-401s
 * open-runtime: provider/database connections, API keys, Stripe billing notices
 * (checkout / portal / onboarding), observability ops JSON (via authenticatedFetch),
 * and eval monitor samples on non-OK `/api/agent/v1/transactions` only.
 * Signup uses AccountGate signupIntent + login-off copy.
 * Designer types use open-runtime when proxied; client does not fake designer writes.
 */
export function isLocalWalkthrough(): boolean {
  return getSession().mode === 'local';
}

export type WalkthroughKey = {
  id: string;
  kind: string;
  personal?: boolean;
  name?: string;
  expiresAt: number;
  lastUsedAt?: number;
  revoked?: boolean;
  workflowIds?: string[];
};

type IssuedKey = WalkthroughKey & { key: string };

const STORAGE_CONNECTIONS = 'steel.local-walkthrough.connections.v1';
const STORAGE_KEYS = 'steel.local-walkthrough.keys.v1';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Session storage can be blocked; in-memory fallback still works for the tab. */
  }
}

let connections: ConnectionStatus = readJson(STORAGE_CONNECTIONS, {
  ai: null,
  database: null,
});

let keys: WalkthroughKey[] = readJson(STORAGE_KEYS, []);

export function resetLocalWalkthroughState() {
  connections = { ai: null, database: null };
  keys = [];
  try {
    window.sessionStorage.removeItem(STORAGE_CONNECTIONS);
    window.sessionStorage.removeItem(STORAGE_KEYS);
  } catch {
    /* ignore */
  }
}

export async function localConnectionRequest<T>(
  path = '',
  method = 'GET',
  body?: unknown,
): Promise<T> {
  const kind = path.replace(/^\//, '') as 'ai' | 'database' | '';
  if (method === 'GET' && !kind) {
    return { ai: connections.ai, database: connections.database } as T;
  }
  if (!kind || (kind !== 'ai' && kind !== 'database')) {
    throw new Error('Unknown connection target.');
  }
  if (method === 'DELETE') {
    connections = { ...connections, [kind]: null };
    writeJson(STORAGE_CONNECTIONS, connections);
    return {} as T;
  }
  const payload = (body ?? {}) as Record<string, unknown>;
  if (method === 'POST') {
    // Test-only: accept without persisting so blank secrets keep current values.
    return {} as T;
  }
  if (method === 'PUT') {
    if (kind === 'ai') {
      const baseUrl = String(payload.baseUrl ?? '');
      const model = String(payload.model ?? '');
      if (!baseUrl || !model) throw new Error('Provider URL and model are required.');
      connections = {
        ...connections,
        ai: { baseUrl, model },
      };
    } else {
      const host = String(payload.host ?? '');
      const database = String(payload.database ?? '');
      const user = String(payload.user ?? '');
      const port = Number(payload.port ?? 5432);
      if (!host || !database || !user) throw new Error('Database host, name, and user are required.');
      connections = {
        ...connections,
        database: {
          host,
          port: Number.isFinite(port) ? port : 5432,
          database,
          user,
          sslMode: 'verify-full',
          customCa: Boolean(payload.ca && String(payload.ca).trim()),
        },
      };
    }
    writeJson(STORAGE_CONNECTIONS, connections);
    return {} as T;
  }
  throw new Error('Unsupported connection method.');
}

export async function localKeyRequest<T>(
  path = '',
  method = 'GET',
  body?: unknown,
): Promise<T> {
  if (method === 'GET' && !path) {
    return { keys: [...keys] } as T;
  }
  if (method === 'POST' && !path) {
    const payload = (body ?? {}) as {
      name?: string;
      workflowIds?: string[];
      expiresInDays?: number;
    };
    const days = Math.max(1, Number(payload.expiresInDays) || 30);
    const issued: IssuedKey = {
      id: 'local_' + Math.random().toString(36).slice(2, 10),
      kind: 'developer',
      personal: true,
      name: payload.name?.trim() || 'Staging walkthrough token',
      expiresAt: Math.floor(Date.now() / 1000) + days * 86400,
      workflowIds: payload.workflowIds ?? [],
      key: 'steel_stg_' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2),
    };
    const { key: _secret, ...meta } = issued;
    keys = [meta, ...keys];
    writeJson(STORAGE_KEYS, keys);
    return issued as T;
  }
  const rotate = /^\/([^/]+)\/rotate$/.exec(path);
  if (method === 'POST' && rotate) {
    const id = rotate[1];
    const existing = keys.find((item) => item.id === id);
    if (!existing) throw new Error('Token not found.');
    keys = keys.map((item) =>
      item.id === id ? { ...item, revoked: true } : item,
    );
    const issued: IssuedKey = {
      ...existing,
      id: 'local_' + Math.random().toString(36).slice(2, 10),
      revoked: false,
      key: 'steel_stg_' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2),
    };
    const { key: _secret, ...meta } = issued;
    keys = [meta, ...keys];
    writeJson(STORAGE_KEYS, keys);
    return issued as T;
  }
  const revoke = /^\/([^/]+)$/.exec(path);
  if (method === 'DELETE' && revoke) {
    keys = keys.map((item) =>
      item.id === revoke[1] ? { ...item, revoked: true } : item,
    );
    writeJson(STORAGE_KEYS, keys);
    return undefined as T;
  }
  throw new Error('Unsupported token request.');
}

/** Staging-safe billing result — no Stripe charge; production still requires auth. */
export function localBillingResult(action: string): { url?: string; notice: string } {
  if (action === 'checkout') {
    return {
      notice:
        'Staging login-off checkout stub: no Stripe charge. Production billing still requires sign-in.',
    };
  }
  if (action === 'onboarding') {
    return {
      notice:
        'Staging login-off onboarding stub: no Stripe customer session. Production billing still requires sign-in.',
    };
  }
  return {
    notice:
      'Staging login-off billing portal stub: no Stripe charge. Production billing portal still requires sign-in.',
  };
}

export function localEvaluationTransactions() {
  const now = Date.now();
  return [
    {
      id: 'stg-eval-1',
      created_ms: now - 120_000,
      task_id: 'staging-walkthrough',
      role: 'assistant',
      provider: 'staging-local',
      model: 'walkthrough-stub',
      time_ms: 820,
      first_answer_ms: 210,
      cost_usd: 0,
      matched_slug: null,
      matched_name: null,
      mean_time_to_first_answer_token_seconds: 0.21,
      mean_output_tokens_per_second: 42,
      reference_cost_per_task: null,
      prompt: 'Staging login-off evaluation sample',
      response: 'Usable eval path without account auth.',
    },
  ];
}
