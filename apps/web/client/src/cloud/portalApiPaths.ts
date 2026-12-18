import { workspaceApiPath } from '../auth/session';

/**
 * Portal workspace APIs that staging serves under `/cloud-runtime` when
 * `VITE_STEEL_CLOUD=1`. Local/dev keeps the unprefixed `/api/...` path.
 *
 * Prefer `authenticatedFetch('/api/...')` for Observability (it applies this
 * prefix and session credentials). Billing uses these helpers with explicit auth.
 * `/api/agent/*` is excluded from the prefix inside `workspaceApiPath` so Eval
 * monitor keeps unprefixed `/api/agent/v1/transactions` JSON.
 *
 * Infra (keys service behind STEEL_WORKSPACE_KEYS_ORIGIN):
 * set STEEL_WORKSPACE_FIREBASE_WEB_API_KEY or /cloud-keys returns 503.
 */
export function billingApiUrl(action: string): string {
  return workspaceApiPath('/api/billing/' + action);
}

export function observabilityApiUrl(path: string): string {
  const suffix = path.startsWith('/') ? path : '/' + path;
  return workspaceApiPath('/api/observability' + suffix);
}
