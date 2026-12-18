import { authenticatedFetch } from '../auth/session';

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
};

/** Staging/production portal JSON API (auth required). */
export const AGENT_TRANSACTIONS_PATH = '/api/agent/v1/transactions';
/** Local Vite rewrite to mushroom; must not be used when the host returns SPA HTML. */
export const EVAL_TRANSACTIONS_PATH = '/eval/api/transactions';

const TRANSACTION_PATHS = [AGENT_TRANSACTIONS_PATH, EVAL_TRANSACTIONS_PATH] as const;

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
 * Loads evaluation transactions as JSON only.
 * Prefers `/api/agent/v1/transactions` (staging portal already serves JSON there).
 * Falls back to `/eval/api/transactions` for the local Vite → mushroom rewrite.
 * HTML SPA fallbacks (DEF-02) are rejected so the Eval monitor never parses index.html.
 */
export async function fetchEvaluationTransactions(signal?: AbortSignal): Promise<EvaluationTransaction[]> {
  let lastError = 'Could not load transactions';
  for (const path of TRANSACTION_PATHS) {
    try {
      const response =
        path === AGENT_TRANSACTIONS_PATH
          ? await authenticatedFetch(path, { signal })
          : await fetch(path, { signal, credentials: 'same-origin', cache: 'no-store', redirect: 'error' });
      return await readTransactions(response);
    } catch (cause) {
      if (signal?.aborted) throw cause;
      lastError = cause instanceof Error ? cause.message : lastError;
    }
  }
  throw new Error(lastError);
}
