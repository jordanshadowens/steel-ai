import { getSession, sessionIsCurrent } from '../auth/session';
import { isLocalWalkthrough, localEvaluationTransactions } from '../cloud/localWalkthrough';

/** Agent transaction with optional Artificial Analysis leaderboard matches. */
export type EvaluationTransaction = {
  id: number | string;
  created_ms: number;
  task_id: string;
  role: string;
  provider: string;
  model: string;
  time_ms: number;
  first_answer_ms: number;
  cost_usd: number | null;
  matched_slug: string | null;
  matched_name: string | null;
  mean_time_to_first_answer_token_seconds: number | null;
  mean_output_tokens_per_second: number | null;
  reference_cost_per_task: number | null;
  prompt: string | null;
  response: string | null;
  /** Token fields already returned by staging `/api/agent/v1/transactions`. */
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_tokens?: number | null;
  cache_write_tokens?: number | null;
  total_tokens?: number | null;
  usage_reported?: boolean;
  context_tokens?: number | null;
  context_window?: number | null;
  /** Optional join keys when the runtime records them. Never invented by the client. */
  run_id?: string | null;
  execution_id?: string | null;
};

/**
 * Unprefixed portal path that staging serves as JSON.
 * `workspaceApiPath` / `authenticatedFetch` leave `/api/agent/*` unprefixed so
 * cloud builds do not force `/cloud-runtime/api/agent/v1/transactions`.
 */
export const AGENT_TRANSACTIONS_PATH = '/api/agent/v1/transactions';

function isJsonResponse(response: Response): boolean {
  const type = response.headers.get('content-type') || '';
  return type.toLowerCase().includes('application/json');
}

async function readTransactions(response: Response): Promise<EvaluationTransaction[]> {
  if (!isJsonResponse(response)) {
    throw new Error('Evaluation transactions endpoint returned non-JSON');
  }
  const result = (await response.json()) as { transactions?: EvaluationTransaction[]; error?: string };
  if (!response.ok) {
    throw new Error(result.error || 'Could not load transactions');
  }
  return Array.isArray(result.transactions) ? result.transactions : [];
}

/**
 * Loads evaluation transactions from `/api/agent/v1/transactions` only.
 * Rejects HTML SPA fallbacks. Does not fall back to `/eval/api/transactions`.
 *
 * DEF-07 server ownership: steel-web returns 401 without a valid workspace cookie
 * and performs cookie→Bearer when the cookie is valid; steel-ai-core returns 401
 * when identity is absent. A CREATOR_REF redeploy does not close the portal leak.
 *
 * mode=local: HTTP 200 JSON uses the server `transactions` rows as-is. Walkthrough
 * samples apply only when the response is not OK (401/503/…).
 */
export async function fetchEvaluationTransactions(
  signal?: AbortSignal,
  options: { allowWalkthrough?: boolean } = {},
): Promise<EvaluationTransaction[]> {
  const session = getSession();
  // Client gate only — does not replace gateway/runtime 401 for bare HTTP callers.
  if (
    session.mode !== 'local' &&
    !(session.mode === 'account' && (session.idToken || session.cookieAuthenticated))
  ) {
    throw new Error('Sign in before accessing your workspace.');
  }
  const cookie = session.mode === 'account' && session.cookieAuthenticated === true;
  const headers = new Headers();
  // Prefer the HttpOnly workspace cookie when present. Sending a tab-held Firebase
  // Bearer alongside it can override the gateway session bridge and 401 (DEF-07).
  if (session.mode === 'account' && session.idToken && !cookie) {
    headers.set('Authorization', `Bearer ${session.idToken}`);
  }
  // Plain fetch of the unprefixed portal path. Never fall back to /eval/api/transactions
  // (including after a JSON 401). workspaceApiPath also leaves /api/agent/* unprefixed.
  const response = await fetch(AGENT_TRANSACTIONS_PATH, {
    signal,
    headers,
    credentials: cookie ? 'same-origin' : 'omit',
    cache: 'no-store',
    redirect: 'error',
  });
  if (!sessionIsCurrent(session.epoch)) {
    throw new Error('The workspace session changed. The previous response was discarded.');
  }
  // mode=local walkthrough samples only after a non-OK response — never replace HTTP 200 rows.
  if (!response.ok && options.allowWalkthrough !== false && isLocalWalkthrough()) {
    await response.body?.cancel().catch(() => {});
    return localEvaluationTransactions();
  }
  return readTransactions(response);
}

export function transactionIsMatched(transaction: EvaluationTransaction): boolean {
  return Boolean(transaction.matched_slug || transaction.matched_name);
}

export function transactionJoinIds(transaction: EvaluationTransaction): string[] {
  return [...new Set(
    [transaction.task_id, transaction.run_id, transaction.execution_id]
      .map(value => (value ?? '').trim())
      .filter(Boolean),
  )];
}

export function findTransactionById(
  transactions: EvaluationTransaction[],
  query: string,
): EvaluationTransaction | undefined {
  const value = query.trim();
  if (!value) return undefined;
  return transactions.find(transaction =>
    transaction.task_id === value
    || String(transaction.id) === value
    || transaction.run_id === value
    || transaction.execution_id === value,
  );
}
