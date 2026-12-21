import { useEffect, useState } from 'react';
import { getSession, sessionIsCurrent } from '../auth/session';
import { isLocalWalkthrough, localBillingResult } from './localWalkthrough';
import { billingApiUrl } from './portalApiPaths';
import { routeSearch } from '../app/router';
import './api-keys.css';

type Usage = {
  plan?: 'free' | 'pro' | 'legacy'; requests?: {used: number; limit: number; warning: number | null};
  requestsPerMinute?: number; checkoutAvailable?: boolean; portalAvailable?: boolean; checkoutPending?: boolean;
  onboardingComplete?: boolean;
};
type BillingResponse = Usage & { url?: string; error?: string; notice?: string; status?: string };

async function billingRequest(path: string, signal?: AbortSignal): Promise<BillingResponse> {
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
    method: path === 'usage' ? 'GET' : 'POST',
    signal,
    cache: 'no-store',
    credentials: session.cookieAuthenticated ? 'same-origin' : 'omit',
    redirect: 'error',
    headers: {
      ...(path !== 'usage' ? {'Content-Type': 'application/json'} : {}),
      ...(session.idToken && !session.cookieAuthenticated ? { Authorization: 'Bearer ' + session.idToken } : {}),
      ...(path !== 'usage' && session.cookieAuthenticated ? { 'X-Steel-CSRF': '1' } : {}),
    },
    ...(path !== 'usage' && path !== 'checkout-confirmation' ? {body: '{}'} : {}),
  });
  const value = await response.json().catch(() => undefined) as BillingResponse | undefined;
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
  const [usage, setUsage] = useState<Usage>();
  const [usageError, setUsageError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (walkthrough) return;
    const controller = new AbortController();
    setUsageError('');
    void (async () => {
      // Stripe's return URL can arrive before the webhook. Reconcile from the
      // server, then render the actual paid period.
      if (routeSearch().get('checkout') === 'complete' && refresh === 0) {
        await billingRequest('checkout-confirmation', controller.signal);
      }
      return billingRequest('usage', controller.signal);
    })().then(value => {
      if (!controller.signal.aborted) setUsage(value);
    }).catch(() => {
      if (!controller.signal.aborted) setUsageError('Unable to load your current plan and usage.');
    });
    return () => controller.abort();
  }, [walkthrough, refresh]);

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
        const destination = new URL(result.url);
        const expectedHost = path === 'checkout' ? 'checkout.stripe.com' : 'billing.stripe.com';
        if (destination.origin !== 'https://' + expectedHost || destination.username || destination.password) throw new Error('Unexpected billing redirect.');
        window.location.assign(destination.href);
        return;
      }
      if (result.onboardingComplete) {
        setNotice('Workspace onboarding complete.');
        setRefresh(value => value + 1);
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
      {usageError && <p role="alert">{usageError}{' '}<button className="btn" type="button" onClick={() => setRefresh(value => value + 1)}>Retry</button></p>}
      {!walkthrough && usage?.plan && <div className="workspace-plan-status" aria-label="Current plan and usage">
        <strong>Current plan · {usage.plan === 'pro' ? 'Developer' : usage.plan === 'free' ? 'BASIC' : 'Existing workspace'}</strong>
        {usage.requests && <p>{usage.requests.used.toLocaleString()} of {usage.requests.limit.toLocaleString()} standard requests used
          {usage.requests.warning ? ' · ' + usage.requests.warning + '% usage warning' : ''}</p>}
        {usage.requestsPerMinute && <p>{usage.requestsPerMinute} workspace requests per minute</p>}
        {usage.checkoutPending && <p>Payment confirmation pending. Refresh shortly.</p>}
      </div>}
      <div className="workspace-plan-summary" aria-label="Workspace plans">
        <article>
          <h3>BASIC</h3>
          <p className="workspace-plan-price">Free</p>
          <p>5,000 standard API requests per month, 60 workspace requests per minute, 1 GiB storage, workflow tools and scoped agent tokens.</p>
        </article>
        <article>
          <h3>Developer</h3>
          <p className="workspace-plan-price">$29.99<span>/mo</span></p>
          <p>100,000 standard API requests per billing month, 300 workspace requests per minute, 100 GB storage, detailed observability and execution logs.</p>
        </article>
      </div>
      <p className="status-line">Usage warnings at 80% and 95%. Automatic overage billing is disabled.</p>
      <div className="workspace-setting-actions">
        <button type="button" className="btn btn-primary" disabled={busy || usage?.checkoutAvailable === false} onClick={() => void open('checkout')}>
          Start Developer checkout
        </button>
        <button type="button" className="btn" disabled={busy || usage?.portalAvailable === false} onClick={() => void open('portal')}>
          Open billing portal
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => void open('onboarding')}>
          Continue onboarding
        </button>
      </div>
    </section>
  );
}
