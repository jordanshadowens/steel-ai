import { useEffect, useState } from 'react';
import { getSession, sessionIsCurrent } from '../auth/session';
import { observabilityApiUrl } from '../cloud/portalApiPaths';
import { routeHref } from '../app/router';
import '../learning/learning.css';
import './overview.css';

type Metric = {
  id: string; time: string; kind: 'provider' | 'workflow' | 'agent'; label: string;
  model: string | null; status: 'ok' | 'error' | 'recorded'; error: string | null;
  inputTokens: number | null; outputTokens: number | null; costUsd: number | null;
  totalTokens?: number | null;
  durationMs: number | null; runId: string | null;
};
type OverviewData = {source: string; scope: 'workspace' | 'staging'; metrics: Metric[]; runtimeAvailable?: boolean};
const tokens = (value: number | null) => value === null ? '—' : value.toLocaleString();
const cost = (value: number | null) => value === null ? '—' : '$' + value.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 6});
const latency = (value: number | null) => value === null ? '—' : value >= 60_000
  ? Math.floor(value / 60_000) + 'm ' + Math.floor(value % 60_000 / 1000) + 's'
  : value >= 1000 ? (value / 1000).toFixed(1) + 's' : value.toLocaleString('en-US', {maximumFractionDigits: 0}) + ' ms';
function sum(values: (number | null)[]) {
  const known = values.filter((value): value is number => value !== null && Number.isFinite(value));
  return known.length ? known.reduce((total, value) => total + value, 0) : null;
}

export function Overview() {
  const [data, setData] = useState<OverviewData>();
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const session = getSession();
    setError('');
    fetch(observabilityApiUrl('/summary'), {
      signal: controller.signal, cache: 'no-store', redirect: 'error',
      credentials: session.cookieAuthenticated ? 'same-origin' : 'omit',
      headers: session.idToken && !session.cookieAuthenticated ? {Authorization: 'Bearer ' + session.idToken} : {},
    }).then(async response => {
      const value = await response.json();
      if (!response.ok || !Array.isArray(value.metrics)) throw new Error(value.error || 'Observability data unavailable.');
      if (!controller.signal.aborted && sessionIsCurrent(session.epoch)) setData(value);
    }).catch(() => {
      if (!controller.signal.aborted) setError('Could not load recorded activity. Retry to check the database connection.');
    });
    return () => controller.abort();
  }, [refresh]);
  const rows = data?.metrics ?? [];
  const allTokens = sum(rows.map(row => row.totalTokens ?? (row.inputTokens === null || row.outputTokens === null ? null : row.inputTokens + row.outputTokens)));
  const costs = sum(rows.map(row => row.costUsd));
  const duration = rows.map(row => row.durationMs).filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  const average = duration.length ? duration.reduce((total, value) => total + value, 0) / duration.length : null;
  return <section className="learning-page observability-overview" aria-label="Observability overview">
    <div className="learning-heading">
      <h1>Observability</h1>
      <p>Review recorded errors, model usage, cost estimates, and latency for recent activity.</p>
    </div>
    {data?.scope === 'staging' && <p className="overview-notice">Shared staging walkthrough · recorded test requests. Model usage is included only when a model reports it.</p>}
    {data?.runtimeAvailable === false && <p className="overview-notice" role="status">Workspace execution telemetry is temporarily unavailable. Gateway activity is shown below.</p>}
    <div className="overview-tools">
      <span>{data ? 'Latest ' + rows.length + ' recorded operations · ' + (data.source === 'firestore' ? 'Database connected' : 'Local database') : 'Loading recorded activity…'}</span>
      <button type="button" className="btn" onClick={() => setRefresh(value => value + 1)}>Refresh</button>
    </div>
    {error && <p role="alert" className="overview-error">{error}</p>}
    <div className="overview-cards">
      <article><h2>Errors</h2><strong>{data ? rows.filter(row => row.status === 'error').length : '—'}</strong><small>Failed operations</small></article>
      <article><h2>Tokens</h2><strong>{tokens(allTokens)}</strong><small>Reported token total</small></article>
      <article><h2>Cost</h2><strong>{cost(costs)}</strong><small>Estimated list-price USD</small></article>
      <article><h2>Latency</h2><strong>{latency(average)}</strong><small>Average duration</small></article>
    </div>
    <article className="learning-panel">
      <h2>Recent operations</h2>
      {!rows.length && data && <p>Run a workflow or test a provider connection to record your first operation.</p>}
      {rows.length > 0 && <div className="price-table-wrap"><table className="price-table">
        <thead><tr><th scope="col">Operation</th><th scope="col">Result</th><th scope="col">Input</th><th scope="col">Output</th><th scope="col">Total</th><th scope="col">Cost</th><th scope="col">Latency</th><th scope="col">Time</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <th scope="row">{row.label}<small>{row.model ?? row.runId ?? row.kind}</small></th>
          <td><span className={row.status === 'error' ? 'overview-failed' : 'overview-success'}>{row.status === 'error' ? 'Error' : row.status === 'recorded' ? 'Recorded' : 'OK'}</span>{row.error && <small>{row.error}</small>}</td>
          <td>{tokens(row.inputTokens)}</td><td>{tokens(row.outputTokens)}</td><td>{tokens(row.totalTokens ?? (row.inputTokens === null || row.outputTokens === null ? null : row.inputTokens + row.outputTokens))}</td><td>{cost(row.costUsd)}</td><td>{latency(row.durationMs)}</td>
          <td>{new Date(row.time).toLocaleString()}</td>
        </tr>)}</tbody>
      </table></div>}
      <p className="learning-note">A dash means usage or cost was not reported. Workflow request latency and provider-call latency are measured separately in the activity list.</p>
    </article>
    <div className="overview-links">
      <a href={routeHref('creator')}>Build or test a workflow →</a>
      <a href={routeHref('models')}>Compare token prices →</a>
      <a href={routeHref('observability', new URLSearchParams({view: 'workflow-runs'}))}>Detailed execution history →</a>
    </div>
  </section>;
}
