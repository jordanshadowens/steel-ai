import { useState, type FormEvent } from 'react';
import { connectionRequest, useConnectionStatus, type ConnectionStatus } from './connectionStatus';
import { isLocalWalkthrough } from './localWalkthrough';
import catalog from '../../../../../packages/connector/src/model-catalog.json';
import './api-keys.css';

type Kind = 'ai' | 'database';
export function Connections({section}: {section: Kind}) {
  const walkthrough = isLocalWalkthrough();
  const {status, setStatus, error: loadError} = useConnectionStatus(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function update(kind: Kind, form?: HTMLFormElement, test = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    // Blank secrets mean "keep current"; omit them so the API does not clear stored credentials.
    const body = form ? Object.fromEntries(new FormData(form)) as Record<string, FormDataEntryValue> : undefined;
    if (body) {
      for (const secretField of ['apiKey', 'password'] as const) {
        const value = body[secretField];
        if (typeof value === 'string' && !value.trim()) delete body[secretField];
      }
    }
    try {
      await connectionRequest('/' + kind, form ? (test ? 'POST' : 'PUT') : 'DELETE', body);
      if (test) { setNotice(walkthrough ? 'Walkthrough input accepted. Connect from a private workspace to test a live provider.' : 'Connection test passed.'); return; }
      const secretInput = form?.querySelector<HTMLInputElement>('input[type="password"]');
      if (secretInput) secretInput.value = '';
      setNotice(form ? walkthrough ? 'Walkthrough connection saved.' : 'Connection tested and saved.' : 'Connection disconnected.');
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
  return <>
    {walkthrough && (
      <p className="workspace-walkthrough-note" role="status">
        Staging login-off walkthrough: provider and database settings are saved in this browser tab only. Production still requires sign-in.
      </p>
    )}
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
        <p>Choose a model provider or enter your own inference endpoint. Your private provider key stays server-side.</p>
        <label>Provider <select defaultValue={catalog.models.find(row => row.base === ai?.baseUrl && row.model === ai?.model)?.model ?? ''} disabled={busy}
          onChange={event => {
            const selected = catalog.models.find(row => row.model === event.target.value);
            const form = event.currentTarget.form;
            if (selected && form) {
              (form.elements.namedItem('baseUrl') as HTMLInputElement).value = selected.base;
              (form.elements.namedItem('model') as HTMLInputElement).value = selected.model;
              (form.elements.namedItem('apiKey') as HTMLInputElement).value = '';
            }
          }}>
          <option value="">Custom / self-hosted</option>
          {catalog.models.map(row => <option key={row.model} value={row.model}>{row.family} · {row.name}</option>)}
        </select></label>
        <label>Provider URL <input name="baseUrl" type="url" defaultValue={ai?.baseUrl} placeholder="https://provider.example/v1" required maxLength={2048} disabled={busy} /></label>
        <small>Hosted inference requires a public HTTPS API base. Anthropic uses its Messages API. Other providers use Chat Completions.</small>
        <label>Model ID <input name="model" defaultValue={ai?.model} required maxLength={256} disabled={busy} /></label>
        <label>API key <input name="apiKey" type="password" autoComplete="new-password" required={!ai} maxLength={2048} disabled={busy} placeholder={ai ? 'Leave blank to keep current' : undefined} /></label>
        {ai && <small>Leave the API key blank to keep the current secret for the same provider URL.</small>}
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
        <p>Saving tests the connection. Data Designer and Runner currently use workspace storage.</p>
        <div className="workspace-setting-fields">
          <label>Hostname <input name="host" defaultValue={database?.host} placeholder="db.example.com" required maxLength={253} disabled={busy} /></label>
          <label>Port <input name="port" type="number" min={1} max={65535} defaultValue={database?.port ?? 5432} required disabled={busy} /></label>
        </div>
        <label>Database name <input name="database" defaultValue={database?.database} required maxLength={63} disabled={busy} /></label>
        <label>Username <input name="user" defaultValue={database?.user} required maxLength={128} disabled={busy} /></label>
        <label>Password <input name="password" type="password" autoComplete="new-password" required={!database} maxLength={2048} disabled={busy} placeholder={database ? 'Leave blank to keep current' : undefined} /></label>
        {database && <small>Leave the password blank to keep the current secret.</small>}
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
  </>;
}
