import type { SessionState } from '../auth/session';

const storageKey = 'steel.runner.pending-start.v1';

export type PendingManualStart = {
  key: string;
  workflowId: string;
  version: number;
  emptyInputs: boolean;
};

type ManualStartScope = { primary: string; legacySession?: string };

export function manualStartScope(session: SessionState): ManualStartScope | undefined {
  if (session.mode !== 'account' || (!session.cookieAuthenticated && !session.idToken)) return;
  const browserSession = session.sessionRef ? `session:${session.sessionRef}` : undefined;
  if (session.uid) return { primary: `account:${session.uid}`, legacySession: browserSession };
  if (browserSession) return { primary: browserSession };
}

export function readPendingStart(scope: ManualStartScope | undefined): PendingManualStart | null {
  if (!scope) return null;
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
    const sameAccount = value?.scope === scope.primary || (scope.legacySession && value?.scope === scope.legacySession);
    if (!sameAccount || typeof value.key !== 'string' || !/^[a-zA-Z0-9_-]{16,128}$/.test(value.key) ||
        typeof value.workflowId !== 'string' || !value.workflowId || value.workflowId.length > 256 ||
        !Number.isSafeInteger(value.version) || value.version < 1 || typeof value.emptyInputs !== 'boolean') return null;
    const { key, workflowId, version, emptyInputs } = value;
    return { key, workflowId, version, emptyInputs };
  } catch {
    return null;
  }
}

export function rememberPendingStart(scope: ManualStartScope | undefined, pending: PendingManualStart) {
  if (!scope) return;
  try {
    sessionStorage.setItem(storageKey, JSON.stringify({ scope: scope.primary, ...pending }));
  } catch {
    // In-page replay still works when browser storage is unavailable.
  }
}

export function forgetPendingStart(scope: ManualStartScope | undefined, key: string) {
  try {
    if (readPendingStart(scope)?.key === key) sessionStorage.removeItem(storageKey);
  } catch {
    // Browser storage is optional for in-page replay.
  }
}
