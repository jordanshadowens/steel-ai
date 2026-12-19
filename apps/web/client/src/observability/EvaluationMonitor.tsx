import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { navigate, routeSearch } from '../app/router';
import { fetchEvaluationTransactions, type EvaluationTransaction } from './evaluationTransactionsApi';
import {
  catalogLookupUnavailable,
  EMPTY_PRODUCTION_CATALOG,
  loadProductionCatalog,
  matchProductionEvidence,
  type ProductionCatalog,
} from './productionEvidence';
import {
  agentName,
  agentRunTelemetry,
  DEFAULT_MODEL_RATE,
  formatCost,
  formatLatency,
  formatTokens,
  MODEL_PRICING_URL,
  type AgentRunTelemetry,
} from './transactionMetrics';
import { AgentTrendCharts } from './AgentTrendCharts';
import './agentTelemetry.css';

export type { EvaluationTransaction };

const PAGE_SIZE = 10;
const PERIODS: Record<string, number> = {
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
};

function RelatedProductionEvidence({ transaction }: { transaction: EvaluationTransaction }) {
  const [catalog, setCatalog] = useState<ProductionCatalog>(EMPTY_PRODUCTION_CATALOG);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void loadProductionCatalog()
      .then(next => {
        if (cancelled) return;
        setCatalog(next);
        setUnavailable(catalogLookupUnavailable(next));
      })
      .catch(() => {
        if (cancelled) return;
        setCatalog(EMPTY_PRODUCTION_CATALOG);
        setUnavailable(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [reload]);

  const links = matchProductionEvidence(transaction, catalog);

  return <section className="telemetry-evidence" aria-label="Related production evidence">
    <h4>Related workflow evidence</h4>
    {loading && <p role="status">Looking up workflow evidence…</p>}
    {!loading && unavailable && <p role="status">Production evidence unavailable{' '}
      <button type="button" className="telemetry-link" onClick={() => setReload(value => value + 1)}>Retry</button>
    </p>}
    {!loading && !unavailable && !links.length && <p>No linked workflow.</p>}
    {links.length > 0 && <ul>{links.map(link => (
      <li key={link.kind + ':' + link.id}>
        <button type="button" className="telemetry-link" onClick={() => navigate('observability', link.query)}>{link.label}</button>
      </li>
    ))}</ul>}
  </section>;
}

function previewText(value: string | null): string {
  const text = value?.trim() || '';
  if (!text) return '—';
  const preview = text.slice(0, 160).replace(/\s+/g, ' ');
  return text.length > 160 ? preview + '…' : preview;
}

function matchesRun(run: AgentRunTelemetry, query: string): boolean {
  const needle = query.trim().toLowerCase();
  const item = run.transaction;
  return !needle || [item.task_id, agentName(run.agent), item.provider, item.model, item.prompt, item.response]
    .some(value => value?.toLowerCase().includes(needle));
}

function RunDetails({ run, close }: { run: AgentRunTelemetry; close: () => void }) {
  const { transaction, tokens, cost, firstAnswer } = run;

  return <section className="telemetry-detail" aria-label="Run details">
    <div className="telemetry-detail-heading">
      <div>
        <h3>{transaction.provider || 'Unknown provider'} · {transaction.model || 'Unknown model'}</h3>
        <p>{agentName(run.agent)} · <code>{transaction.task_id}</code></p>
      </div>
      <button type="button" className="telemetry-button" onClick={close}>Close details</button>
    </div>
    <dl className="telemetry-detail-metrics">
      <div><dt>Uncached input</dt><dd>{formatTokens(tokens.uncachedInput)}</dd></div>
      <div><dt>Cache read</dt><dd>{formatTokens(tokens.cacheRead)}</dd></div>
      <div><dt>Cache write</dt><dd>{formatTokens(tokens.cacheWrite)}</dd></div>
      <div><dt>First response</dt><dd>{formatLatency(firstAnswer)}</dd></div>
      <div><dt>Cost basis</dt><dd>{cost?.basis ?? 'Unavailable'}</dd></div>
    </dl>
    <div className="telemetry-io">
      <section><h4>Input</h4><pre>{transaction.prompt || 'No input recorded.'}</pre></section>
      <section><h4>Response</h4><pre>{transaction.response || 'No response recorded.'}</pre></section>
    </div>
    <RelatedProductionEvidence transaction={transaction} />
  </section>;
}

function RunTime({ timestamp }: { timestamp: number | null }) {
  if (timestamp === null) return <>—</>;
  const date = new Date(timestamp);
  return <time dateTime={date.toISOString()}>
    <span>{date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
    <span className="telemetry-secondary">{date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</span>
  </time>;
}

export function EvaluationMonitor() {
  const [transactions, setTransactions] = useState<EvaluationTransaction[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState('');
  const [query, setQuery] = useState('');
  const [agent, setAgent] = useState('');
  const [model, setModel] = useState('');
  const [period, setPeriod] = useState('all');
  const [withUsage, setWithUsage] = useState(false);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState(routeSearch);
  const appliedRoute = useRef('');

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
        const next = await fetchEvaluationTransactions(request.signal, { allowWalkthrough: false });
        if (request.signal.aborted) return;
        setTransactions(next);
        setLoaded(true);
        setError('');
      } catch (cause) {
        if (!request.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Could not load agent runs');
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
  }, [retry]);

  const runs = useMemo(() => transactions
    .filter(item => !(item.provider === 'staging-local' && item.model === 'walkthrough-stub'))
    .map(agentRunTelemetry)
    .sort((first, second) => (second.timestamp ?? -1) - (first.timestamp ?? -1)), [transactions]);

  const urlTask = search.get('task') ?? '';
  const urlTxn = search.get('txn') ?? '';
  useEffect(() => {
    const key = urlTxn + '|' + urlTask;
    if (!urlTxn && !urlTask) {
      appliedRoute.current = '';
      return;
    }
    if (key === appliedRoute.current) return;
    const fromUrl = runs.find(run =>
      (urlTxn && String(run.transaction.id) === urlTxn) || (urlTask && run.transaction.task_id === urlTask));
    if (!fromUrl) return;
    appliedRoute.current = key;
    setSelected(String(fromUrl.transaction.id));
    const nextQuery = urlTask || fromUrl.transaction.task_id;
    setQuery(nextQuery);
    setAgent('');
    setModel('');
    setPeriod('all');
    setWithUsage(false);
    const matching = runs.filter(run => matchesRun(run, nextQuery));
    const index = matching.findIndex(run => run.transaction.id === fromUrl.transaction.id);
    setPage(Math.max(0, Math.floor(index / PAGE_SIZE)));
  }, [runs, urlTask, urlTxn]);

  const agents = useMemo(() => [...new Set(runs.map(run => run.agent))]
    .sort((first, second) => agentName(first).localeCompare(agentName(second))), [runs]);
  const models = useMemo(() => [...new Set(runs.map(run => run.transaction.model).filter(Boolean))].sort(), [runs]);

  const visible = useMemo(() => {
    const cutoff = PERIODS[period] ? Date.now() - PERIODS[period] : null;
    return runs.filter(run => {
      const item = run.transaction;
      if (agent && run.agent !== agent) return false;
      if (model && item.model !== model) return false;
      if (cutoff !== null && (run.timestamp === null || run.timestamp < cutoff)) return false;
      if (withUsage && run.tokens.total === null) return false;
      return matchesRun(run, query);
    });
  }, [runs, query, agent, model, period, withUsage]);

  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const offset = currentPage * PAGE_SIZE;
  const pageRuns = visible.slice(offset, offset + PAGE_SIZE);
  const usageCount = visible.filter(run => run.tokens.total !== null).length;
  const toggleRun = (id: string) => setSelected(current => current === id ? '' : id);

  return <section className="agent-telemetry" aria-label="Agent run telemetry">
    <section className="telemetry-runs">
      <div className="telemetry-section-heading">
        <div><h2>Agent runs</h2><p>{loaded ? visible.length.toLocaleString('en-US') + ' runs · ' + usageCount.toLocaleString('en-US') + ' with token usage' : 'Loading recorded runs…'}</p></div>
        <div className="telemetry-heading-actions">
          <label className="telemetry-usage-toggle"><input type="checkbox" checked={withUsage}
            onChange={event => { setWithUsage(event.target.checked); setPage(0); }} />With token usage</label>
          <button type="button" className="telemetry-button telemetry-trends-link"
          onClick={() => document.getElementById('agent-trends')?.scrollIntoView({ block: 'start' })}>
            View trends <span aria-hidden="true">↓</span>
          </button>
        </div>
      </div>
      {error && <div className="telemetry-load-error" role="alert">
        <span>{error}</span>
        <button type="button" className="telemetry-button" onClick={() => setRetry(value => value + 1)}>Retry</button>
      </div>}
      <div className="telemetry-filters" role="search" aria-label="Filter agent runs">
        <label className="telemetry-search">Search
          <input type="search" value={query} onChange={event => { setQuery(event.target.value); setPage(0); }}
            placeholder="Input, response, task ID…" autoComplete="off" />
        </label>
        <label>Agent
          <select value={agent} onChange={event => { setAgent(event.target.value); setPage(0); }}>
            <option value="">All agents</option>
            {agents.map(value => <option key={value} value={value}>{agentName(value)}</option>)}
          </select>
        </label>
        <label>Model
          <select value={model} onChange={event => { setModel(event.target.value); setPage(0); }}>
            <option value="">All models</option>
            {models.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label>Time range
          <select value={period} onChange={event => { setPeriod(event.target.value); setPage(0); }}>
            <option value="all">All recorded time</option>
            <option value="24h">Last 24 hours</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
          </select>
        </label>
      </div>
      <div className="telemetry-table-wrap">
        <table className="telemetry-table">
          <caption>Agent run transactions</caption>
          <colgroup>
            {['time', 'agent', 'text', 'text', 'number', 'number', 'number', 'cost', 'latency'].map((column, index) =>
              <col className={'telemetry-col-' + column} key={index} />)}
          </colgroup>
          <thead><tr>
            <th scope="col">Time</th>
            <th scope="col">Agent / model</th>
            <th scope="col">Input</th>
            <th scope="col">Response</th>
            <th scope="col" title="Reported input tokens, including separate Cursor cache reads and writes">Input tokens</th>
            <th scope="col">Output tokens</th>
            <th scope="col">Total tokens</th>
            <th scope="col">Est. cost</th>
            <th scope="col">Latency</th>
          </tr></thead>
          <tbody>
            {!loaded && <tr><td colSpan={9} className="telemetry-empty" role="status">Loading agent runs…</td></tr>}
            {loaded && !pageRuns.length && <tr><td colSpan={9} className="telemetry-empty">
              {runs.length ? 'No runs match these filters.' : 'No agent runs recorded yet.'}
            </td></tr>}
            {pageRuns.map(run => {
              const { transaction: item, tokens, cost, latency } = run;
              const id = String(item.id);
              const expanded = selected === id;
              return <Fragment key={id}>
                <tr className={expanded ? 'telemetry-selected' : undefined} aria-selected={expanded} onClick={() => toggleRun(id)}>
                  <td className="telemetry-time"><RunTime timestamp={run.timestamp} /></td>
                  <td>
                    <button type="button" className="telemetry-agent-button" aria-expanded={expanded}
                      aria-label={(expanded ? 'Close run ' : 'Open run ') + (item.task_id || id)}
                      onClick={event => { event.stopPropagation(); toggleRun(id); }}>{agentName(run.agent)}</button>
                    <span className="telemetry-secondary telemetry-model" title={item.provider + ' / ' + item.model}>{item.model || '—'}</span>
                    {item.task_id && <span className="telemetry-secondary telemetry-task" title={item.task_id}>{item.task_id}</span>}
                  </td>
                  <td><span className="telemetry-preview">{previewText(item.prompt)}</span></td>
                  <td><span className="telemetry-preview">{previewText(item.response)}</span></td>
                  <td className="telemetry-number">{formatTokens(tokens.input)}</td>
                  <td className="telemetry-number">{formatTokens(tokens.output)}</td>
                  <td className="telemetry-number telemetry-total">{formatTokens(tokens.total)}</td>
                  <td className="telemetry-number" title={cost?.basis || 'Cost unavailable'}>
                    {cost ? <span className={cost.source === 'recorded' ? undefined : 'telemetry-estimated'}>
                      {cost.source !== 'recorded' && '≈'}{formatCost(cost.usd)}
                    </span> : '—'}
                  </td>
                  <td className="telemetry-number">{formatLatency(latency)}</td>
                </tr>
                {expanded && <tr className="telemetry-details-row"><td colSpan={9}>
                  <RunDetails run={run} close={() => setSelected('')} />
                </td></tr>}
              </Fragment>;
            })}
          </tbody>
        </table>
      </div>
      <div className="telemetry-table-footer">
        <p>≈ estimated · Default uses {DEFAULT_MODEL_RATE} · — unavailable</p>
        <p>{visible.length ? (offset + 1) + '–' + Math.min(offset + PAGE_SIZE, visible.length) + ' of ' + visible.length : '0 runs'}</p>
        <div className="telemetry-pages">
          <button type="button" className="telemetry-button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
          <span>{currentPage + 1} / {pageCount}</span>
          <button type="button" className="telemetry-button" disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>Next</button>
        </div>
      </div>
    </section>
    <AgentTrendCharts runs={visible} />
    <p className="telemetry-pricing-note">
      Estimated costs use model token rates. Cursor default uses {DEFAULT_MODEL_RATE} as a reference.
      Estimates apply listed rates to aggregate usage and exclude fees or per-call long-context adjustments.{' '}
      <a href={MODEL_PRICING_URL} target="_blank" rel="noreferrer">Model pricing</a>
    </p>
  </section>;
}
