import { useState, type FormEvent } from 'react';
import { connectionRequest, type useConnectionStatus, type ConnectionStatus } from './connectionStatus';
import './api-keys.css';

type Kind = 'ai' | 'database' | 'http';

function validateHttp(form: FormData, origins: string[]): string {
  const origin = form.get('origin');
  const path = form.get('probePath');
  const token = form.get('bearerToken');
  if (typeof origin !== 'string' || !origins.includes(origin)) return 'Select an approved HTTPS origin.';
  if (typeof path !== 'string' || path.length > 3000 || !path.startsWith('/') || path.startsWith('//') || /[\s\\#\x00-\x1f\x7f]/u.test(path)) {
    return 'Enter a probe path on the selected HTTPS service, such as /health.';
  }
  if (typeof token !== 'string' || token.length > 4096 || !/^[A-Za-z0-9._~+/-]+={0,2}$/u.test(token) || /\s/u.test(token)) {
    return 'Enter a valid bearer token.';
  }
  return '';
}

export function Connections({section, connections}: {section: Kind; connections: ReturnType<typeof useConnectionStatus>}) {
  const {status, setStatus, error: loadError} = connections;
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const httpOrigins = status?.httpOrigins ?? [];

  async function update(kind: Kind, form?: HTMLFormElement, test = false) {
    if (busy) return;
    setError('');
    setNotice('');
    const fields = form ? new FormData(form) : undefined;
    if (kind === 'http' && fields) {
      const validationError = validateHttp(fields, httpOrigins);
      if (validationError) { setError(validationError); return; }
    }
    const body = fields ? Object.fromEntries(fields) : undefined;
    setBusy(true);
    try {
      await connectionRequest('/' + kind, form ? (test ? 'POST' : 'PUT') : 'DELETE', body);
      if (test) { setNotice('Connection test passed.'); return; }
      const secretInput = form?.querySelector<HTMLInputElement>('input[type="password"]');
      if (secretInput) secretInput.value = '';
      setNotice(form ? 'Connection tested and saved.' : 'Connection disconnected.');
      setStatus(await connectionRequest<ConnectionStatus>());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to manage workspace connections.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>, kind: Kind) {
    event.preventDefault();
    void update(kind, event.currentTarget, (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'test');
  }

  const ai = status?.ai;
  const database = status?.database;
  const http = status?.http;
  return <>
    {(error || loadError) && <p role="alert" className="workspace-keys-error">{error || loadError}</p>}
    {notice && <p role="status">{notice}</p>}
    {!status && !error && !loadError && <p role="status">Loading connections…</p>}
    {section === 'ai' && <section className="workspace-setting" id="settings-ai" tabIndex={-1} aria-labelledby="settings-ai-title">
      <header className="workspace-setting-heading">
        <div>
          <h2 id="settings-ai-title">AI provider</h2>
          {status && <p>{ai ? ai.model + ' · ' + ai.baseUrl : 'No AI provider configured'}</p>}
        </div>
      </header>
      {status && <form className="workspace-token-form" method="post" onSubmit={event => submit(event, 'ai')} autoComplete="off">
        <p>A custom provider receives your AI Assist prompts and workflow context.</p>
        <label>Provider URL <input name="baseUrl" type="url" defaultValue={ai?.baseUrl} placeholder="https://provider.example/v1" required maxLength={2048} disabled={busy} /></label>
        <small>Use a public HTTPS base URL or an OpenAI-compatible Chat Completions endpoint.</small>
        <label>Model ID <input name="model" defaultValue={ai?.model} required maxLength={256} disabled={busy} /></label>
        <label>API key <input name="apiKey" type="password" autoComplete="new-password" required maxLength={2048} disabled={busy} /></label>
        <div className="workspace-setting-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>Test and save</button>
          <button type="submit" className="btn" value="test" disabled={busy}>Test connection</button>
          {ai && <button type="button" className="btn" disabled={busy} onClick={() => void update('ai')}>Disconnect</button>}
        </div>
      </form>}
    </section>}
    {section === 'database' && <section className="workspace-setting" id="settings-database" tabIndex={-1} aria-labelledby="settings-database-title">
      <header className="workspace-setting-heading">
        <div>
          <h2 id="settings-database-title">PostgreSQL</h2>
          {status && <p>{database?.host ? database.host + ':' + database.port + '/' + database.database : database?.target ?? 'SQLite (workspace default)'}</p>}
        </div>
      </header>
      {status && <form className="workspace-token-form" method="post" onSubmit={event => submit(event, 'database')} autoComplete="off">
        <p>Use a publicly reachable PostgreSQL hostname with TLS. Steel tests the connection before saving it. Data Designer and Runner use your managed workspace database.</p>
        <div className="workspace-setting-fields">
          <label>Hostname <input name="host" defaultValue={database?.host} placeholder="db.example.com" required maxLength={253} disabled={busy} /></label>
          <label>Port <input name="port" type="number" min={1} max={65535} defaultValue={database?.port ?? 5432} required disabled={busy} /></label>
        </div>
        <label>Database name <input name="database" defaultValue={database?.database} required maxLength={63} disabled={busy} /></label>
        <label>Username <input name="user" defaultValue={database?.user} required maxLength={128} disabled={busy} /></label>
        <label>Password <input name="password" type="password" autoComplete="new-password" required maxLength={2048} disabled={busy} /></label>
        <p>TLS mode <strong>Verify server certificate and hostname</strong></p>
        <label>CA certificate (optional PEM)
          <textarea name="ca" rows={4} maxLength={12000} disabled={busy} placeholder="-----BEGIN CERTIFICATE-----" />
        </label>
        {database?.customCa && <small>Paste the custom CA again if the database still requires it.</small>}
        <div className="workspace-setting-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>Test and save</button>
          <button type="submit" className="btn" value="test" disabled={busy}>Test connection</button>
          {database && <button type="button" className="btn" disabled={busy} onClick={() => void update('database')}>Disconnect</button>}
        </div>
      </form>}
    </section>}
    {section === 'http' && httpOrigins.length > 0 && <section className="workspace-setting" id="settings-http" tabIndex={-1} aria-labelledby="settings-http-title">
      <header className="workspace-setting-heading">
        <div>
          <h2 id="settings-http-title">HTTPS service</h2>
          <p>{http ? http.origin + http.probePath : 'No HTTPS service configured'}</p>
        </div>
      </header>
      <form key={http ? `${http.origin}\n${http.probePath}` : ''} className="workspace-token-form" method="post" onSubmit={event => submit(event, 'http')} autoComplete="off">
        <p>Workflows can read from this service with the HTTP request step. Steel sends a GET to the probe path to test the connection.</p>
        <label>HTTPS origin
          <select name="origin" defaultValue={http && httpOrigins.includes(http.origin) ? http.origin : ''} required disabled={busy}>
            <option value="" disabled>Select an approved origin</option>
            {httpOrigins.map(origin => <option key={origin} value={origin}>{origin}</option>)}
          </select>
        </label>
        <label>Probe path <input name="probePath" defaultValue={http?.probePath} placeholder="/health" required maxLength={3000} disabled={busy} /></label>
        <label>Bearer token <input name="bearerToken" type="password" autoComplete="new-password" required maxLength={4096} disabled={busy} /></label>
        <div className="workspace-setting-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>Test and save</button>
          <button type="submit" className="btn" value="test" disabled={busy}>Test connection</button>
          {http && <button type="button" className="btn" disabled={busy} onClick={() => void update('http')}>Disconnect</button>}
        </div>
      </form>
    </section>}
  </>;
}
