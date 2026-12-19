import { useEffect, useMemo, useState } from 'react';
import { routeSearch } from '../app/router';
import { authenticatedFetch } from '../auth/session';
import { isLocalWalkthrough } from '../cloud/localWalkthrough';
import {
  DEMO_USAGE,
  usageTotals,
  type UsageConversation,
} from './obsUsageDemo';
import { Timestamp, duration } from './ExecutionTimeline';

function demoFallbackAllowed() {
  if (isLocalWalkthrough()) return true;
  return (
    import.meta.env.DEV &&
    (import.meta.env.VITE_OBS_DEMO === '1' ||
      new URLSearchParams(window.location.search).get('obsDemo') === '1' ||
      window.location.hash.includes('obsDemo=1'))
  );
}

function money(value: number) {
  return '$' + value.toFixed(3);
}

function tokens(value: number) {
  return value.toLocaleString();
}

/**
 * Load usage via authenticatedFetch (not raw fetch) so mode=local 401 rewrites
 * and portal residual-auth paths stay consistent with TrafficLog / session stubs.
 * Exported for unit coverage without mounting React (RTL act env is flaky here).
 */
export async function loadUsage(
  fetchImpl: typeof authenticatedFetch = authenticatedFetch,
): Promise<{ rows: UsageConversation[]; source: string; demo: boolean }> {
  const response = await fetchImpl('/api/observability/usage');
  if (response.ok) {
    const body = await response.json() as { conversations?: UsageConversation[]; source?: string };
    if (body.conversations?.length) {
      return { rows: body.conversations, source: body.source || 'local', demo: body.source === 'demo' };
    }
  }
  // Staging login-off often returns empty staging-local JSON; keep the meter usable.
  if (demoFallbackAllowed()) return { rows: DEMO_USAGE, source: 'demo', demo: true };
  if (response.ok) return { rows: [], source: 'empty', demo: false };
  throw new Error('Usage unavailable');
}

export function UsageMeter() {
  const [rows, setRows] = useState<UsageConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [demo, setDemo] = useState(false);
  const [source, setSource] = useState('local');
  const [model, setModel] = useState('');
  const [selectedId, setSelectedId] = useState<string>();
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void loadUsage()
      .then(next => {
        if (cancelled) return;
        setRows(next.rows);
        setDemo(next.demo);
        setSource(next.source);
      })
      .catch(() => {
        if (cancelled) return;
        if (demoFallbackAllowed()) {
          setRows(DEMO_USAGE);
          setDemo(true);
          setSource('demo');
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const visible = useMemo(() => rows
    .filter(row => !model || row.model === model)
    .sort((a, b) => Date.parse(b.lastTime) - Date.parse(a.lastTime)), [rows, model]);
  const totals = usageTotals(visible);
  const requested = routeSearch().get('conversation');
  const selected = rows.find(row => row.id === (selectedId ?? requested))
    ?? visible.find(row => row.id === selectedId)
    ?? visible[0];
  const models = [...new Set(rows.map(row => row.model))].sort();
  const windowCap = Math.max(totals.inputTokens + totals.outputTokens, 1);
  const fill = Math.min(100, Math.round(((totals.inputTokens + totals.outputTokens) / (windowCap * 1.15)) * 100));

  async function recordUsage() {
    setNotice('');
    try {
      const response = await authenticatedFetch('/api/observability/usage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Local Observability meter sample',
          model: 'local-sqlite',
          inputTokens: 1280,
          outputTokens: 420,
          cacheReadTokens: 200,
          cacheCreationTokens: 50,
          costUsd: 0.009,
          durationMs: 18000,
          turns: 2,
        }),
      });
      if (!response.ok) throw new Error('meter failed');
      const created = await response.json() as { conversation?: { id: string; inputTokens: number; outputTokens: number } };
      setNotice(
        `Persisted usage ${created.conversation?.id ?? ''} · in ${created.conversation?.inputTokens ?? 0} / out ${created.conversation?.outputTokens ?? 0}`,
      );
      const refreshed = await loadUsage();
      setRows(refreshed.rows);
      setDemo(refreshed.demo);
      setSource(refreshed.source);
    } catch {
      setNotice('Could not persist usage meter row.');
    }
  }

  return <section className="obs-usage" aria-label="Usage">
    <div className="obs-audit-header">
      <div>
        <h2>Usage</h2>
        <p className="obs-note">
          Token, cost, and turn meter across conversations
          {demo ? ' · demo fallback (no local data)' : ` · ${source} data`}.
        </p>
      </div>
      <div className="obs-chip-row">
        <span className="obs-chip" data-tone="ok">Observability · Developer</span>
        {visible.some(row => row.rateLimited) && <span className="obs-chip" data-tone="warn">Rate limited</span>}
        {visible.some(row => row.limited) && <span className="obs-chip" data-tone="error">Usage limited</span>}
      </div>
    </div>

    <div className="obs-usage-meter" aria-label="Usage summary">
      <div>
        <small>Input tokens</small>
        <strong>{tokens(totals.inputTokens)}</strong>
      </div>
      <div>
        <small>Output tokens</small>
        <strong>{tokens(totals.outputTokens)}</strong>
      </div>
      <div>
        <small>Cache read / create</small>
        <strong>{tokens(totals.cacheReadTokens)} / {tokens(totals.cacheCreationTokens)}</strong>
      </div>
      <div>
        <small>Est. cost</small>
        <strong>{money(totals.costUsd)}</strong>
      </div>
      <div>
        <small>Turns</small>
        <strong>{totals.turns}</strong>
      </div>
      <div>
        <small>Duration</small>
        <strong>{duration(totals.durationMs)}</strong>
      </div>
    </div>

    <div className="obs-usage-bar" aria-label="Relative token load">
      <div className="obs-usage-bar-track"><span style={{ width: fill + '%' }} /></div>
      <small>{fill}% of loaded window · {totals.conversations} conversations</small>
    </div>

    <div className="obs-audit-filters" role="search" aria-label="Usage filters">
      <label>Model
        <select value={model} onChange={event => setModel(event.target.value)}>
          <option value="">All models</option>
          {models.map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      {!demo && <button type="button" className="run-link" onClick={() => void recordUsage()}>Record usage</button>}
      {notice && <p role="status">{notice}</p>}
    </div>

    <div className="obs-audit-layout">
      <div className="obs-audit-list" role="region" aria-label="Conversation usage" tabIndex={0}>
        {loading && <p role="status">Loading usage…</p>}
        {!loading && !visible.length && <p>No usage recorded.</p>}
        <ol className="obs-audit-feed">
          {visible.map(row => (
            <li key={row.id} className="obs-audit-item" data-selected={selected?.id === row.id}>
              <button type="button" className="obs-traffic-row" aria-pressed={selected?.id === row.id} onClick={() => setSelectedId(row.id)}>
                <time dateTime={row.lastTime}>{new Date(row.lastTime).toLocaleString()}</time>
                <span className="obs-chip" data-tone="muted">{row.model}</span>
                <span className="obs-audit-summary">
                  <strong>{row.title}</strong>
                  <span>{tokens(row.inputTokens + row.outputTokens)} tokens · {row.turns} turns · {money(row.costUsd)}</span>
                </span>
                {row.rateLimited ? <span className="obs-chip" data-tone="warn">rate limit</span>
                  : row.limited ? <span className="obs-chip" data-tone="error">limited</span>
                    : <span className="obs-chip" data-tone="ok">ok</span>}
              </button>
            </li>
          ))}
        </ol>
      </div>

      <aside className="obs-audit-drawer" aria-label="Usage detail">
        {selected ? <>
          <div className="obs-audit-drawer-head">
            <h3>{selected.title}</h3>
            <span className="obs-chip" data-tone="muted">{selected.model}</span>
          </div>
          <dl className="obs-audit-meta">
            <div><dt>Last activity</dt><dd><Timestamp value={selected.lastTime} /></dd></div>
            <div><dt>Input</dt><dd>{tokens(selected.inputTokens)}</dd></div>
            <div><dt>Output</dt><dd>{tokens(selected.outputTokens)}</dd></div>
            <div><dt>Cache</dt><dd>{tokens(selected.cacheReadTokens)} read / {tokens(selected.cacheCreationTokens)} create</dd></div>
            <div><dt>Cost</dt><dd>{money(selected.costUsd)}</dd></div>
            <div><dt>Turns</dt><dd>{selected.turns}</dd></div>
            <div><dt>Duration</dt><dd>{duration(selected.durationMs)}</dd></div>
            <div><dt>Flags</dt><dd>{[
              selected.rateLimited ? 'rate limited' : null,
              selected.limited ? 'usage limited' : null,
            ].filter(Boolean).join(', ') || 'none'}</dd></div>
          </dl>
          <h4>By model (filtered set)</h4>
          <ul className="obs-usage-models">
            {Object.entries(totals.byModel).map(([name, stats]) => (
              <li key={name}><strong>{name}</strong> · in {tokens(stats.inputTokens)} / out {tokens(stats.outputTokens)} · {money(stats.costUsd)}</li>
            ))}
          </ul>
        </> : <p className="obs-note">Select a conversation to inspect usage.</p>}
      </aside>
    </div>
  </section>;
}
