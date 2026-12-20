import { useEffect, useMemo, useState } from 'react';
import { navigate, routeSearch } from '../app/router';
import {
  fetchEvaluationTransactions,
  transactionIsMatched,
  type EvaluationTransaction,
} from './evaluationTransactionsApi';
import {
  catalogLookupUnavailable,
  EMPTY_PRODUCTION_CATALOG,
  loadProductionCatalog,
  matchProductionEvidence,
  type ProductionCatalog,
} from './productionEvidence';

export type { EvaluationTransaction };

function formatUsd(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—';
  return '$' + value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}

function formatMs(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—';
  return value.toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' ms';
}

function formatSeconds(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—';
  return value.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 3 }) + ' s';
}

function formatTokensPerSecond(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—';
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' tok/s';
}

function formatCount(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—';
  return value.toLocaleString('en-US');
}

function comparisonHeights(user: number | null | undefined, reference: number | null | undefined) {
  const userValue = user == null || Number.isNaN(user) ? 0 : Math.max(0, user);
  const referenceValue = reference == null || Number.isNaN(reference) ? 0 : Math.max(0, reference);
  const peak = Math.max(userValue, referenceValue, Number.EPSILON);
  return { user: (userValue / peak) * 100, reference: (referenceValue / peak) * 100 };
}

function ComparisonChart({
  title,
  userLabel,
  userValue,
  userDisplay,
  referenceLabel,
  referenceValue,
  referenceDisplay,
}: {
  title: string;
  userLabel: string;
  userValue: number | null;
  userDisplay: string;
  referenceLabel: string;
  referenceValue: number | null;
  referenceDisplay: string;
}) {
  const heights = comparisonHeights(userValue, referenceValue);
  const hasUser = userValue != null && !Number.isNaN(userValue);
  const hasReference = referenceValue != null && !Number.isNaN(referenceValue);
  return (
    <figure className="eval-chart">
      <figcaption>{title}</figcaption>
      <svg viewBox="0 0 200 140" role="img" aria-label={title}>
        <title>{title}</title>
        <rect x="28" y={120 - heights.user} width="56" height={heights.user} fill="#91ffb5" />
        <rect x="116" y={120 - heights.reference} width="56" height={heights.reference} fill="#557097" />
        <line x1="16" y1="120" x2="184" y2="120" stroke="#3d5475" />
        <text x="56" y="134" textAnchor="middle" fill="#b5c3d7" fontSize="10">You</text>
        <text x="144" y="134" textAnchor="middle" fill="#b5c3d7" fontSize="10">Board</text>
      </svg>
      <dl>
        <div>
          <dt>{userLabel}</dt>
          <dd>{hasUser ? userDisplay : '—'}</dd>
        </div>
        <div>
          <dt>{referenceLabel}</dt>
          <dd>{hasReference ? referenceDisplay : '—'}</dd>
        </div>
      </dl>
    </figure>
  );
}

function uniqueValues(transactions: EvaluationTransaction[], key: 'provider' | 'model' | 'role' | 'task_id') {
  return [...new Set(transactions.map(item => item[key]).filter(Boolean))].sort();
}

function RelatedProductionEvidence({
  transaction,
  catalog,
  loading,
  unavailable,
  onRetry,
}: {
  transaction: EvaluationTransaction;
  catalog: ProductionCatalog;
  loading: boolean;
  unavailable: boolean;
  onRetry: () => void;
}) {
  const links = matchProductionEvidence(transaction, catalog);
  // Not linked is reserved for a successful lookup with no recorded ID match.
  const lookupIncomplete = unavailable && !links.length;
  return (
    <section className="eval-evidence" aria-label="Related production evidence">
      <h4>Related production evidence</h4>
      {loading && <p role="status">Looking up production evidence…</p>}
      {!loading && unavailable && (
        <p role="status">
          Production evidence unavailable
          {' '}
          <button type="button" className="run-link" onClick={onRetry}>
            Retry
          </button>
        </p>
      )}
      {!loading && !lookupIncomplete && !links.length && (
        <p>
          Not linked
          {transaction.task_id ? <> · <code>{transaction.task_id}</code></> : null}
        </p>
      )}
      {!!links.length && (
        <ul>
          {links.map(link => (
            <li key={link.kind + ':' + link.id}>
              <button
                type="button"
                className="run-link"
                onClick={() => navigate('observability', link.query)}
              >
                {link.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Polls evaluation transactions and compares cost / first-answer latency
 * against Artificial Analysis leaderboard reference fields when present.
 */
export function EvaluationMonitor() {
  const [transactions, setTransactions] = useState<EvaluationTransaction[]>([]);
  const [selected, select] = useState('');
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [provider, setProvider] = useState('');
  const [model, setModel] = useState('');
  const [role, setRole] = useState('');
  const [task, setTask] = useState('');
  const [match, setMatch] = useState('');
  const [catalog, setCatalog] = useState<ProductionCatalog>(EMPTY_PRODUCTION_CATALOG);
  const [evidenceLoading, setEvidenceLoading] = useState(true);
  const [catalogUnavailable, setCatalogUnavailable] = useState(false);
  const [catalogReload, setCatalogReload] = useState(0);
  // Transaction poll retry (main #23); catalog uses catalogReload separately.
  const [retryToken, setRetryToken] = useState(0);
  const [search, setSearch] = useState(routeSearch);

  useEffect(() => {
    const update = () => setSearch(routeSearch());
    window.addEventListener('popstate', update);
    window.addEventListener('hashchange', update);
    return () => {
      window.removeEventListener('popstate', update);
      window.removeEventListener('hashchange', update);
    };
  }, []);

  useEffect(() => {
    const request = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        // Portal JSON only: /api/agent/v1/transactions (no /eval fallback).
        const next = await fetchEvaluationTransactions(request.signal);
        if (request.signal.aborted) return;
        setTransactions(next);
        setLoaded(true);
        setError('');
        select((id) => id || String(next[0]?.id ?? ''));
      } catch (cause) {
        if (!request.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Could not load transactions');
          setLoaded(true);
        }
      } finally {
        if (!request.signal.aborted) timer = setTimeout(load, 4000);
      }
    }
    void load();
    return () => {
      request.abort();
      clearTimeout(timer);
    };
  }, [retryToken]);

  useEffect(() => {
    let cancelled = false;
    setEvidenceLoading(true);
    void loadProductionCatalog()
      .then(next => {
        if (cancelled) return;
        setCatalog(next);
        setCatalogUnavailable(catalogLookupUnavailable(next));
      })
      .catch(() => {
        // A rejected catalog load is unavailable evidence, not an unmatched join.
        if (cancelled) return;
        setCatalog({
          ...EMPTY_PRODUCTION_CATALOG,
          failedSources: ['runs', 'agents', 'traffic', 'usage'],
        });
        setCatalogUnavailable(true);
      })
      .finally(() => {
        if (!cancelled) setEvidenceLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [catalogReload]);

  const urlTask = search.get('task') ?? '';
  const urlTxn = search.get('txn') ?? '';

  useEffect(() => {
    if (!transactions.length) return;
    const fromUrl = transactions.find(item =>
      (urlTxn && String(item.id) === urlTxn) || (urlTask && item.task_id === urlTask),
    );
    if (!fromUrl) return;
    select(String(fromUrl.id));
    if (urlTask) setTask(urlTask);
  }, [transactions, urlTask, urlTxn]);

  const visible = useMemo(() => transactions.filter(item => {
    if (provider && item.provider !== provider) return false;
    if (model && item.model !== model) return false;
    if (role && item.role !== role) return false;
    if (task && item.task_id !== task && !item.task_id.toLowerCase().includes(task.trim().toLowerCase())) return false;
    if (match === 'matched' && !transactionIsMatched(item)) return false;
    if (match === 'unmatched' && transactionIsMatched(item)) return false;
    return true;
  }), [transactions, provider, model, role, task, match]);

  const current = visible.find((item) => String(item.id) === selected) || visible[0];
  const matched = current ? transactionIsMatched(current) : false;

  return (
    <section className="eval-layout obs-execution" aria-label="Evaluation transactions">
      <div className="obs-toolbar">
        <h2>Evaluation transactions</h2>
        {error && (
          <button type="button" className="run-link" onClick={() => { setLoaded(false); setRetryToken((value) => value + 1); }}>
            Retry
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {!loaded && !error && <p role="status">Loading transactions…</p>}
      {loaded && !transactions.length && !error && <p>No evaluation transactions yet.</p>}
      {loaded && !!transactions.length && (
        <div className="obs-audit-filters" role="search" aria-label="Evaluation transaction filters">
          <label>Provider
            <select value={provider} onChange={event => setProvider(event.target.value)}>
              <option value="">All providers</option>
              {uniqueValues(transactions, 'provider').map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label>Model
            <select value={model} onChange={event => setModel(event.target.value)}>
              <option value="">All models</option>
              {uniqueValues(transactions, 'model').map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label>Role
            <select value={role} onChange={event => setRole(event.target.value)}>
              <option value="">All roles</option>
              {uniqueValues(transactions, 'role').map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label>Task
            <input value={task} onChange={event => setTask(event.target.value)} placeholder="task_id" />
          </label>
          <label>Match
            <select value={match} onChange={event => setMatch(event.target.value)}>
              <option value="">All transactions</option>
              <option value="matched">Matched</option>
              <option value="unmatched">Unmatched</option>
            </select>
          </label>
        </div>
      )}
      {loaded && !!transactions.length && !visible.length && <p>No matching evaluation transactions.</p>}
      {current && (
        <>
          <div className="eval-model">
            <h3>{current.provider} · {current.model}</h3>
            <p>
              {matched ? (current.matched_name || current.matched_slug) : 'Unmatched'}
              {current.role ? ` · ${current.role}` : ''}
              {current.task_id ? ` · ${current.task_id}` : ''}
            </p>
          </div>
          <div className="eval-metrics" aria-label="Run versus leaderboard">
            <div>
              <h4>Your run</h4>
              <dl>
                <div><dt>Cost</dt><dd>{formatUsd(current.cost_usd)}</dd></div>
                <div><dt>Total time</dt><dd>{formatMs(current.time_ms)}</dd></div>
                <div><dt>First answer</dt><dd>{formatMs(current.first_answer_ms)}</dd></div>
              </dl>
            </div>
            <div>
              <h4>Leaderboard</h4>
              <dl>
                <div><dt>Reference cost / task</dt><dd>{matched ? formatUsd(current.reference_cost_per_task) : '—'}</dd></div>
                <div><dt>Mean output tok/s</dt><dd>{matched ? formatTokensPerSecond(current.mean_output_tokens_per_second) : '—'}</dd></div>
                <div><dt>Mean time to first token</dt><dd>{matched ? formatSeconds(current.mean_time_to_first_answer_token_seconds) : '—'}</dd></div>
              </dl>
            </div>
          </div>
          <div className="eval-metrics eval-tokens" aria-label="Token usage">
            <div>
              <h4>Tokens</h4>
              <dl>
                <div><dt>Input tokens</dt><dd>{formatCount(current.input_tokens)}</dd></div>
                <div><dt>Output tokens</dt><dd>{formatCount(current.output_tokens)}</dd></div>
                <div><dt>Cache-read tokens</dt><dd>{formatCount(current.cache_read_tokens)}</dd></div>
                <div><dt>Context tokens</dt><dd>{formatCount(current.context_tokens)}</dd></div>
                <div><dt>Context window</dt><dd>{formatCount(current.context_window)}</dd></div>
              </dl>
            </div>
          </div>
          {matched ? (
            <div className="eval-charts">
              <ComparisonChart
                title="Cost versus leaderboard"
                userLabel="Your cost"
                userValue={current.cost_usd}
                userDisplay={formatUsd(current.cost_usd)}
                referenceLabel="Reference cost / task"
                referenceValue={current.reference_cost_per_task}
                referenceDisplay={formatUsd(current.reference_cost_per_task)}
              />
              <ComparisonChart
                title="First-answer time versus leaderboard"
                userLabel="Your first answer"
                userValue={current.first_answer_ms == null ? null : current.first_answer_ms / 1000}
                userDisplay={formatMs(current.first_answer_ms)}
                referenceLabel="Mean time to first token"
                referenceValue={current.mean_time_to_first_answer_token_seconds}
                referenceDisplay={formatSeconds(current.mean_time_to_first_answer_token_seconds)}
              />
            </div>
          ) : (
            <p className="eval-unmatched" role="status">Unmatched — no leaderboard reference for this transaction.</p>
          )}
          <RelatedProductionEvidence
            transaction={current}
            catalog={catalog}
            loading={evidenceLoading}
            unavailable={catalogUnavailable}
            onRetry={() => setCatalogReload(value => value + 1)}
          />
          <div className="eval-table-wrap">
            <table className="eval-table">
              <caption>Evaluation transactions</caption>
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Provider</th>
                  <th scope="col">Model</th>
                  <th scope="col">Task</th>
                  <th scope="col">Match</th>
                  <th scope="col">Cost</th>
                  <th scope="col">Latency</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((item) => (
                  <tr
                    key={item.id}
                    aria-selected={String(item.id) === String(current.id)}
                    className={String(item.id) === String(current.id) ? 'is-selected' : undefined}
                    onClick={() => select(String(item.id))}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        select(String(item.id));
                      }
                    }}
                    tabIndex={0}
                  >
                    <td><time dateTime={new Date(item.created_ms).toISOString()}>{new Date(item.created_ms).toLocaleString()}</time></td>
                    <td>{item.provider}</td>
                    <td>{item.model}</td>
                    <td>{item.task_id || item.matched_slug || '—'}</td>
                    <td>{transactionIsMatched(item) ? 'Matched' : 'Unmatched'}</td>
                    <td>{formatUsd(item.cost_usd)}</td>
                    <td>{formatMs(item.first_answer_ms)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="eval-io">
            <section>
              <h4>Prompt</h4>
              <pre>{current.prompt || '—'}</pre>
            </section>
            <section>
              <h4>Response</h4>
              <p className="eval-response-timing">
                Response timing: first answer {formatMs(current.first_answer_ms)}
                {' · '}total time {formatMs(current.time_ms)}
              </p>
              <pre>{current.response || '—'}</pre>
            </section>
          </div>
        </>
      )}
    </section>
  );
}
