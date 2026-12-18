import { useEffect, useState } from 'react';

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

/**
 * Polls evaluation transactions and compares cost / first-answer latency
 * against Artificial Analysis leaderboard reference fields when present.
 */
export function EvaluationMonitor() {
  const [transactions, setTransactions] = useState<EvaluationTransaction[]>([]);
  const [selected, select] = useState('');
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const response = await fetch('/eval/api/transactions', { signal: request.signal });
        if (!response.ok) throw new Error('Could not load transactions');
        const result = await response.json() as { transactions: EvaluationTransaction[] };
        if (request.signal.aborted) return;
        setTransactions(result.transactions ?? []);
        setLoaded(true);
        setError('');
        select((id) => id || String(result.transactions?.[0]?.id ?? ''));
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
  }, []);

  const current = transactions.find((item) => String(item.id) === selected) || transactions[0];

  return (
    <section className="eval-layout obs-execution" aria-label="Evaluation transactions">
      <div className="obs-toolbar">
        <h2>Evaluation transactions</h2>
      </div>
      {error && <p role="status">{error}</p>}
      {!loaded && !error && <p role="status">Loading transactions…</p>}
      {loaded && !transactions.length && !error && <p>No evaluation transactions yet.</p>}
      {current && (
        <>
          <div className="eval-model">
            <h3>{current.provider} · {current.model}</h3>
            <p>
              {current.matched_name || current.matched_slug || 'Unmatched'}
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
                <div><dt>Reference cost / task</dt><dd>{formatUsd(current.reference_cost_per_task)}</dd></div>
                <div><dt>Mean output tok/s</dt><dd>{formatTokensPerSecond(current.mean_output_tokens_per_second)}</dd></div>
                <div><dt>Mean time to first token</dt><dd>{formatSeconds(current.mean_time_to_first_answer_token_seconds)}</dd></div>
              </dl>
            </div>
          </div>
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
          <div className="eval-table-wrap">
            <table className="eval-table">
              <caption>Evaluation transactions</caption>
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Provider</th>
                  <th scope="col">Model</th>
                  <th scope="col">Task</th>
                  <th scope="col">Cost</th>
                  <th scope="col">First answer</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((item) => (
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
              <pre>{current.response || '—'}</pre>
            </section>
          </div>
        </>
      )}
    </section>
  );
}
