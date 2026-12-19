import { useState } from 'react';
import { getSession, sessionIsCurrent } from '../auth/session';
import { isLocalWalkthrough, localBillingResult } from './localWalkthrough';
import { billingApiUrl } from './portalApiPaths';
import './api-keys.css';

async function billingRequest(path: string): Promise<{ url?: string; error?: string; notice?: string }> {
  const session = getSession();
  // Staging login-off: no Stripe account session — return an explicit walkthrough stub.
  if (isLocalWalkthrough()) {
    return localBillingResult(path);
  }
  if (!session.idToken && !session.cookieAuthenticated) {
    throw new Error('Sign in before opening billing.');
  }
  // Cloud staging: /cloud-runtime/api/billing/* (JSON). Unprefixed /api/billing/* is SPA HTML.
  const response = await fetch(billingApiUrl(path), {
    method: 'POST',
    cache: 'no-store',
    credentials: session.cookieAuthenticated ? 'same-origin' : 'omit',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      ...(session.idToken ? { Authorization: 'Bearer ' + session.idToken } : {}),
      ...(session.cookieAuthenticated ? { 'X-Steel-CSRF': '1' } : {}),
    },
    body: '{}',
  });
  const value = await response.json().catch(() => undefined) as { url?: string; error?: string } | undefined;
  if (!sessionIsCurrent(session.epoch)) throw new Error('Your workspace session changed.');
  if (!response.ok) throw new Error(value?.error || 'Unable to open billing.');
  return value ?? {};
}

/**
 * Stripe entry points for launch: checkout and customer portal.
 * Marketing /billing redirects here via /app/#/settings?section=billing.
 */
export function Billing() {
  const walkthrough = isLocalWalkthrough();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function open(path: 'checkout' | 'portal' | 'onboarding') {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await billingRequest(path);
      if (result.notice) {
        setNotice(result.notice);
        return;
      }
      if (result.url) {
        window.location.assign(result.url);
        return;
      }
      setNotice('Billing response did not include a redirect URL.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to open billing.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="workspace-setting" id="settings-billing" tabIndex={-1} aria-labelledby="settings-billing-title">
      <header className="workspace-setting-heading">
        <div>
          <h2 id="settings-billing-title">Billing</h2>
          <p>Manage Stripe checkout and the customer billing portal for this workspace.</p>
        </div>
      </header>
      {walkthrough && (
        <p className="workspace-walkthrough-note" role="status">
          Staging login-off walkthrough: checkout buttons show a no-charge notice instead of opening Stripe. Production billing still requires sign-in.
        </p>
      )}
      {error && <p className="workspace-keys-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <div className="workspace-plan-summary" aria-label="Workspace plans">
        <article>
          <h3>BASIC</h3>
          <p className="workspace-plan-price">Free</p>
          <p>Workflow authoring and execution, scoped agent tokens, managed SQLite and custom database connections, 1 GiB storage.</p>
        </article>
        <article>
          <h3>Developer</h3>
          <p className="workspace-plan-price">$29.99<span>/mo</span></p>
          <p>Higher storage and API allowances, Platform Observability and detailed execution logs.</p>
        </article>
      </div>
      <p className="status-line">Usage warnings at 80% and 95%. Automatic overage billing is disabled.</p>
      <div className="workspace-setting-actions">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void open('checkout')}>
          Start Developer checkout
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => void open('portal')}>
          Open billing portal
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => void open('onboarding')}>
          Continue onboarding
        </button>
      </div>
    </section>
  );
}
