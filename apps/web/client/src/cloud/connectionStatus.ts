import { useEffect, useState } from 'react';
import { getSession, sessionIsCurrent } from '../auth/session';
import { isLocalWalkthrough, localConnectionRequest } from './localWalkthrough';

export type ConnectionStatus = {
  ai: {baseUrl: string; model: string} | null;
  database: {target?: string; host?: string; port?: number; database?: string; user: string; sslMode: string; customCa: boolean} | null;
};

export async function connectionRequest<T>(path = '', method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const session = getSession();
  // Staging login-off: portal still 401s connections; keep walkthrough usable in-tab.
  if (isLocalWalkthrough()) {
    return localConnectionRequest<T>(path, method, body);
  }
  if (!session.idToken && !session.cookieAuthenticated) {
    throw new Error('Sign in to manage workspace connections.');
  }
  const response = await fetch('/cloud-runtime/api/connections' + path, {
    method,
    cache: 'no-store',
    credentials: session.cookieAuthenticated ? 'same-origin' : 'omit',
    redirect: 'error',
    signal,
    headers: {
      ...(session.idToken && !session.cookieAuthenticated ? { Authorization: 'Bearer ' + session.idToken } : {}),
      ...(method !== 'GET' && session.cookieAuthenticated ? { 'X-Steel-CSRF': '1' } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!sessionIsCurrent(session.epoch)) throw new Error('Your workspace session changed.');
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || 'Unable to manage workspace connections.');
  return value;
}

export function useConnectionStatus(enabled: boolean) {
  const [status, setStatus] = useState<ConnectionStatus>();
  const [error, setError] = useState('');
  useEffect(() => {
    setStatus(undefined);
    setError('');
    if (!enabled) return;
    const controller = new AbortController();
    void connectionRequest<ConnectionStatus>('', 'GET', undefined, controller.signal)
      .then(value => { if (!controller.signal.aborted) setStatus(value); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [enabled]);
  return {status, setStatus, error};
}
