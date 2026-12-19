import type { RunRow } from '../api/contracts';
import { authenticatedFetch } from '../auth/session';
import type { MonitoredAgent } from './agentActivityApi';
import {
  findTransactionById,
  transactionJoinIds,
  type EvaluationTransaction,
} from './evaluationTransactionsApi';
import type { TrafficExchange } from './obsTrafficDemo';
import type { UsageConversation } from './obsUsageDemo';

/** Production list endpoints joined to evaluation transactions. */
export type ProductionSource = 'runs' | 'agents' | 'traffic' | 'usage';

/** Existing production records that can be joined to an evaluation task_id. */
export type ProductionCatalog = {
  runs: RunRow[];
  agents: MonitoredAgent[];
  traffic: TrafficExchange[];
  usage: UsageConversation[];
  /**
   * Sources that failed, rejected, or returned non-JSON.
   * Empty lists from a failed source are not a true unmatched join.
   */
  failedSources: ProductionSource[];
};

export type EvidenceLink = {
  kind: 'workflow' | 'execution' | 'audit' | 'traffic' | 'usage';
  id: string;
  label: string;
  query: URLSearchParams;
};

export type FindHit =
  | { view: 'eval-monitor'; query: URLSearchParams; label: string }
  | { view: 'workflow-runs'; query: URLSearchParams; label: string }
  | { view: 'executions'; query: URLSearchParams; label: string }
  | { view: 'trail'; query: URLSearchParams; label: string }
  | { view: 'traffic'; query: URLSearchParams; label: string }
  | { view: 'usage'; query: URLSearchParams; label: string };

export const EMPTY_PRODUCTION_CATALOG: ProductionCatalog = {
  runs: [],
  agents: [],
  traffic: [],
  usage: [],
  failedSources: [],
};

/** True when at least one production list could not be read. */
export function catalogLookupUnavailable(catalog: Pick<ProductionCatalog, 'failedSources'>): boolean {
  return catalog.failedSources.length > 0;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

async function readJson(path: string): Promise<unknown> {
  const response = await authenticatedFetch(path);
  if (!response.ok) throw new Error('unavailable');
  const type = response.headers.get('content-type') || '';
  if (!type.toLowerCase().includes('application/json')) throw new Error('non-JSON');
  return response.json();
}

function listFromBody<T>(result: PromiseSettledResult<unknown>, key: string): T[] {
  if (result.status !== 'fulfilled') return [];
  const body = asRecord(result.value);
  return Array.isArray(body?.[key]) ? body[key] as T[] : [];
}

/**
 * Loads existing production lists. Failed sources stay empty and are recorded
 * in `failedSources` so callers can distinguish unavailable evidence from a
 * successful lookup with no matching IDs. IDs are never invented.
 */
export async function loadProductionCatalog(): Promise<ProductionCatalog> {
  const [runs, agents, traffic, usage] = await Promise.allSettled([
    readJson('/api/runs'),
    readJson('/api/observability/agent-runs'),
    readJson('/api/observability/traffic'),
    readJson('/api/observability/usage'),
  ]);
  const failedSources: ProductionSource[] = [];
  if (runs.status === 'rejected') failedSources.push('runs');
  if (agents.status === 'rejected') failedSources.push('agents');
  if (traffic.status === 'rejected') failedSources.push('traffic');
  if (usage.status === 'rejected') failedSources.push('usage');
  return {
    runs: listFromBody<RunRow>(runs, 'runs'),
    agents: listFromBody<MonitoredAgent>(agents, 'agents'),
    traffic: listFromBody<TrafficExchange>(traffic, 'exchanges'),
    usage: listFromBody<UsageConversation>(usage, 'conversations'),
    failedSources,
  };
}

function equalsAny(value: unknown, ids: string[]): boolean {
  return typeof value === 'string' && ids.includes(value);
}

function containsAny(value: unknown, ids: string[]): boolean {
  if (typeof value !== 'string' || !value) return false;
  return ids.some(id => id.length >= 4 && value.includes(id));
}

function recordedText(row: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  const nested = asRecord(row.verification);
  if (nested && typeof nested.status === 'string' && nested.status.trim()) return nested.status;
  return undefined;
}

/** Returns a finite recorded number, or null. Does not estimate missing values. */
export function recordedNumber(row: Record<string, unknown> | undefined, keys: string[]): number | null {
  if (!row) return null;
  for (const key of keys) {
    const value = row[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return null;
}

export function recordedVerification(row: Record<string, unknown> | undefined): string | undefined {
  if (!row) return undefined;
  return recordedText(row, ['verification_status', 'outcome', 'verification']);
}

export function recordedCost(row: Record<string, unknown> | undefined): number | null {
  return recordedNumber(row, ['cost_usd', 'costUsd', 'cost']);
}

export function recordedLatencyMs(row: Record<string, unknown> | undefined): number | null {
  return recordedNumber(row, ['first_answer_ms', 'time_ms', 'latency_ms', 'duration_ms', 'duration']);
}

export function formatAbsent(value: string | number | null | undefined, format?: (value: number) => string): string {
  if (value == null || value === '') return '—';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '—';
    return format ? format(value) : String(value);
  }
  return value;
}

function matchingExecutions(ids: string[], agents: MonitoredAgent[]) {
  const matches: { agentId: string; agentName: string; runId: string; workflowRunId?: string }[] = [];
  for (const agent of agents) {
    for (const run of agent.runs ?? []) {
      if (equalsAny(run.id, ids) || equalsAny(run.workflowRunId, ids)) {
        matches.push({
          agentId: agent.id,
          agentName: agent.name,
          runId: run.id,
          workflowRunId: run.workflowRunId,
        });
      }
    }
  }
  return matches;
}

/** Join a transaction to production records using recorded IDs only. */
export function matchProductionEvidence(
  transaction: EvaluationTransaction,
  catalog: ProductionCatalog,
): EvidenceLink[] {
  const ids = transactionJoinIds(transaction);
  if (!ids.length) return [];
  const links: EvidenceLink[] = [];

  for (const run of catalog.runs) {
    if (!equalsAny(run.run_id, ids)) continue;
    links.push({
      kind: 'workflow',
      id: run.run_id,
      label: 'Open workflow run ' + run.run_id,
      query: new URLSearchParams({ run: run.run_id }),
    });
  }

  for (const match of matchingExecutions(ids, catalog.agents)) {
    links.push({
      kind: 'execution',
      id: match.runId,
      label: 'Open execution ' + match.runId,
      query: new URLSearchParams({ agent: match.agentId, execution: match.runId }),
    });
    links.push({
      kind: 'audit',
      id: match.runId,
      label: 'Open audit trail for ' + match.runId,
      query: new URLSearchParams({ auditRun: match.runId }),
    });
  }

  for (const row of catalog.traffic) {
    const hit = equalsAny(row.id, ids)
      || containsAny(row.url, ids)
      || containsAny(row.requestBody, ids)
      || containsAny(row.responseBody, ids)
      || containsAny(row.boundFinding, ids)
      || containsAny(row.identity, ids);
    if (!hit) continue;
    links.push({
      kind: 'traffic',
      id: row.id,
      label: 'Open traffic exchange ' + row.id,
      query: new URLSearchParams({ view: 'traffic', exchange: row.id }),
    });
  }

  for (const row of catalog.usage) {
    if (!equalsAny(row.id, ids) && !containsAny(row.title, ids)) continue;
    links.push({
      kind: 'usage',
      id: row.id,
      label: 'Open usage conversation ' + row.id,
      query: new URLSearchParams({ view: 'usage', conversation: row.id }),
    });
  }

  return links;
}

export function findMatchingTransaction(
  transactions: EvaluationTransaction[],
  ids: Array<string | undefined | null>,
): EvaluationTransaction | undefined {
  const values = ids.map(value => (value ?? '').trim()).filter(Boolean);
  return transactions.find(transaction =>
    values.some(value => transactionJoinIds(transaction).includes(value)),
  );
}

/**
 * Resolve one Observability search. Evaluation task IDs win when the
 * transactions payload contains them, then workflow runs, executions, and other views.
 */
export function findObservabilityTarget(
  query: string,
  transactions: EvaluationTransaction[],
  catalog: ProductionCatalog,
): FindHit | null {
  const value = query.trim();
  if (!value) return null;

  const transaction = findTransactionById(transactions, value);
  if (transaction) {
    return {
      view: 'eval-monitor',
      label: 'Eval monitor · ' + transaction.task_id,
      query: new URLSearchParams({
        view: 'eval-monitor',
        task: transaction.task_id,
        txn: String(transaction.id),
      }),
    };
  }

  const run = catalog.runs.find(item => item.run_id === value);
  if (run) {
    return {
      view: 'workflow-runs',
      label: 'Workflow run ' + run.run_id,
      query: new URLSearchParams({ run: run.run_id }),
    };
  }

  for (const agent of catalog.agents) {
    const execution = (agent.runs ?? []).find(item => item.id === value || item.workflowRunId === value);
    if (!execution) continue;
    return {
      view: 'executions',
      label: 'Execution ' + execution.id,
      query: new URLSearchParams({ agent: agent.id, execution: execution.id }),
    };
  }

  const traffic = catalog.traffic.find(row =>
    row.id === value || containsAny(row.url, [value]) || containsAny(row.boundFinding, [value]),
  );
  if (traffic) {
    return {
      view: 'traffic',
      label: 'Traffic ' + traffic.id,
      query: new URLSearchParams({ view: 'traffic', exchange: traffic.id }),
    };
  }

  const usage = catalog.usage.find(row => row.id === value);
  if (usage) {
    return {
      view: 'usage',
      label: 'Usage ' + usage.id,
      query: new URLSearchParams({ view: 'usage', conversation: usage.id }),
    };
  }

  return null;
}
