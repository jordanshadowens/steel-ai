import { useEffect, useMemo, useState } from 'react';
import { routeSearch } from '../app/router';
import { authenticatedFetch } from '../auth/session';
import { isLocalWalkthrough } from '../cloud/localWalkthrough';
import { DEMO_TRAFFIC, type TrafficExchange, type TrafficTagState } from './obsTrafficDemo';
import { Timestamp } from './ExecutionTimeline';

function demoFallbackAllowed() {
  if (isLocalWalkthrough()) return true;
  return (
    import.meta.env.DEV &&
    (import.meta.env.VITE_OBS_DEMO === '1' ||
      new URLSearchParams(window.location.search).get('obsDemo') === '1' ||
      window.location.hash.includes('obsDemo=1'))
  );
}

function chipTone(state: TrafficTagState): 'ok' | 'warn' | 'error' | 'muted' {
  if (state === 'valid') return 'ok';
  if (state === 'invalid') return 'error';
  return 'muted';
}

function statusTone(status: number): 'ok' | 'warn' | 'error' | 'muted' {
  if (status >= 500) return 'error';
  if (status >= 400) return 'warn';
  if (status >= 200 && status < 300) return 'ok';
  return 'muted';
}

async function loadTraffic(): Promise<{ rows: TrafficExchange[]; source: string; demo: boolean }> {
  // authenticatedFetch applies /cloud-runtime in cloud mode and session credentials.
  const response = await authenticatedFetch('/api/observability/traffic');
  if (response.ok) {
    const body = await response.json() as { exchanges?: TrafficExchange[]; source?: string };
    if (body.exchanges?.length) {
      return { rows: body.exchanges, source: body.source || 'local', demo: body.source === 'demo' };
    }
  }
  // Staging login-off often returns empty staging-local JSON; keep the view populated.
  if (demoFallbackAllowed()) return { rows: DEMO_TRAFFIC, source: 'demo', demo: true };
  if (response.ok) return { rows: [], source: 'empty', demo: false };
  throw new Error('Traffic unavailable');
}

export function TrafficLog() {
  const [exchanges, setExchanges] = useState<TrafficExchange[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [demo, setDemo] = useState(false);
  const [source, setSource] = useState('local');
  const [identity, setIdentity] = useState('');
  const [tag, setTag] = useState<'' | TrafficTagState>('');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>();
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void loadTraffic()
      .then(result => {
        if (cancelled) return;
        setExchanges(result.rows);
        setDemo(result.demo);
        setSource(result.source);
        setFailed(false);
      })
      .catch(() => {
        if (cancelled) return;
        if (demoFallbackAllowed()) {
          setExchanges(DEMO_TRAFFIC);
          setDemo(true);
          setSource('demo');
          setFailed(false);
        } else {
          setFailed(true);
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const visible = useMemo(() => exchanges
    .filter(row => (!tag || row.tagState === tag)
      && (!identity.trim() || row.identity.toLowerCase().includes(identity.trim().toLowerCase()))
      && (!query.trim() || [row.url, row.method, row.boundFinding, row.responseBody]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase())))
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time)), [exchanges, identity, tag, query]);

  const requested = routeSearch().get('exchange');
  const selected = exchanges.find(row => row.id === (selectedId ?? requested))
    ?? visible.find(row => row.id === selectedId)
    ?? visible[0];

  async function captureExchange() {
    setNotice('');
    try {
      const response = await authenticatedFetch('/api/observability/traffic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: 'GET',
          url: 'local://obs/manual-capture',
          status: 200,
          durationMs: 12,
          identity: 'ui/traffic',
          tagState: 'valid',
          requestHeaders: { accept: 'application/json' },
          responseHeaders: { 'content-type': 'application/json' },
          responseBody: '{"ok":true}',
          boundFinding: 'manual-capture',
        }),
      });
      if (!response.ok) throw new Error('capture failed');
      const created = await response.json() as { exchange?: { id: string } };
      setNotice(`Persisted exchange ${created.exchange?.id ?? ''}`);
      const refreshed = await loadTraffic();
      setExchanges(refreshed.rows);
      setDemo(refreshed.demo);
      setSource(refreshed.source);
    } catch {
      setNotice('Could not persist traffic exchange.');
    }
  }

  return <section className="obs-traffic" aria-label="Traffic">
    <div className="obs-audit-header">
      <div>
        <h2>Traffic</h2>
        <p className="obs-note">
          HTTP request/response log for agent and tool calls
          {demo ? ' · demo fallback (no local data)' : ` · ${source} data`}.
        </p>
      </div>
      <span className="obs-chip" data-tone="ok">Observability · Developer</span>
    </div>

    <div className="obs-audit-filters" role="search" aria-label="Traffic filters">
      <label>Find
        <input value={query} onChange={event => setQuery(event.target.value)} placeholder="url, method, finding…" />
      </label>
      <label>Identity
        <input value={identity} onChange={event => setIdentity(event.target.value)} placeholder="agent/… or chat/…" />
      </label>
      <label>Tag state
        <select value={tag} onChange={event => setTag(event.target.value as '' | TrafficTagState)}>
          <option value="">All</option>
          <option value="valid">Valid</option>
          <option value="invalid">Invalid</option>
          <option value="untagged">Untagged</option>
        </select>
      </label>
      <div className="obs-chip-row" aria-label="Tag chips">
        {(['', 'valid', 'invalid', 'untagged'] as const).map(value => (
          <button key={value || 'all'} type="button" className="obs-chip-button" aria-pressed={tag === value}
            onClick={() => setTag(value)}>{value || 'All tags'}</button>
        ))}
      </div>
      {!demo && <button type="button" className="run-link" onClick={() => void captureExchange()}>Capture exchange</button>}
      {notice && <p role="status">{notice}</p>}
    </div>

    <div className="obs-audit-layout">
      <div className="obs-audit-list" role="region" aria-label="Traffic exchanges" tabIndex={0}>
        {loading && <p role="status">Loading traffic…</p>}
        {failed && <p role="alert">Could not load traffic.</p>}
        {!loading && !visible.length && <p>No matching exchanges.</p>}
        <ol className="obs-audit-feed">
          {visible.map(row => (
            <li key={row.id} className="obs-audit-item" data-selected={selected?.id === row.id} data-error={row.status >= 500 || undefined}>
              <button type="button" className="obs-traffic-row" aria-pressed={selected?.id === row.id} onClick={() => setSelectedId(row.id)}>
                <time dateTime={row.time}>{new Date(row.time).toLocaleString()}</time>
                <span className="obs-chip" data-tone="muted">{row.method}</span>
                <span className="obs-chip" data-tone={statusTone(row.status)}>{row.status}</span>
                <span className="obs-audit-summary">
                  <strong>{row.url}</strong>
                  <span>{row.identity} · {row.durationMs} ms{row.boundFinding ? ` · ${row.boundFinding}` : ''}</span>
                </span>
                <span className="obs-chip" data-tone={chipTone(row.tagState)}>{row.tagState}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>

      <aside className="obs-audit-drawer" aria-label="Exchange detail">
        {selected ? <>
          <div className="obs-audit-drawer-head">
            <h3>{selected.method} {selected.status}</h3>
            <span className="obs-chip" data-tone={chipTone(selected.tagState)}>{selected.tagState}</span>
          </div>
          <dl className="obs-audit-meta">
            <div><dt>When</dt><dd><Timestamp value={selected.time} /></dd></div>
            <div><dt>URL</dt><dd><code>{selected.url}</code></dd></div>
            <div><dt>Identity</dt><dd>{selected.identity}</dd></div>
            <div><dt>Duration</dt><dd>{selected.durationMs} ms</dd></div>
            <div><dt>Finding</dt><dd>{selected.boundFinding ?? 'Not bound'}</dd></div>
          </dl>
          <h4>Request</h4>
          <pre>{JSON.stringify({ headers: selected.requestHeaders, body: selected.requestBody ?? null }, null, 2)}</pre>
          <h4>Response</h4>
          <pre>{JSON.stringify({ headers: selected.responseHeaders, body: selected.responseBody ?? null }, null, 2)}</pre>
        </> : <p className="obs-note">Select an exchange to inspect request/response.</p>}
      </aside>
    </div>
  </section>;
}
