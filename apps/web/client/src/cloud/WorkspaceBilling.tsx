import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  billingError,
  useCompleteWorkspaceOnboardingMutation,
  useConfirmWorkspaceCheckoutMutation,
  useOpenWorkspaceBillingMutation,
  useWorkspaceUsageQuery,
  type CheckoutConfirmationStatus,
  type WorkspaceUsage,
} from '../api/workspaceBillingApi';
import { navigate, routeHref, routeSearch } from '../app/router';
import './workspace-billing.css';

export function Plans({ basicAction, developerAction }: { basicAction: ReactNode; developerAction: ReactNode }) {
  return <div className="billing-grid">
    <section className="billing-card" aria-labelledby="basic-plan">
      <h2 id="basic-plan">BASIC</h2>
      <p className="billing-price">Free</p>
      <ul>
        <li>1 GiB of storage per workspace</li>
        <li>Workflow authoring, execution, and scoped agent tokens</li>
        <li>Managed SQLite and custom database connections</li>
      </ul>
      {basicAction}
    </section>
    <section className="billing-card" aria-labelledby="developer-plan">
      <h2 id="developer-plan">Developer</h2>
      <p className="billing-price">$29.99 <span>per month</span></p>
      <ul>
        <li>100 GB of pooled storage, including up to 5 GiB of active SQLite data</li>
        <li>100,000 standard workspace API requests and 5 GB of outbound downloads per billing cycle</li>
        <li>Platform Observability and detailed execution logs</li>
      </ul>
      {developerAction}
    </section>
  </div>;
}

export function WorkspacePlans({ signedIn = false }: { signedIn?: boolean }) {
  const workspaceEntry = signedIn ? routeHref('creator') : routeHref('signin');
  return <div className="page-pad workspace-billing">
    <h1>Workspace plans</h1>
    <Plans
      basicAction={<a className="btn" href={workspaceEntry}>{signedIn ? 'Open workspace' : 'Get started on BASIC'}</a>}
      developerAction={<a className="btn btn-primary" href={signedIn ? routeHref('usage') : routeHref('signin')}>{signedIn ? 'View usage and billing' : 'Create your account'}</a>}
    />
    <p className="page-sub">Usage warnings appear at 80% and 95%. Automatic overage billing is disabled.</p>
  </div>;
}

export function PublicWorkspacePlans() {
  return <div className="billing-public">
    <header className="shell-nav">
      <div className="shell-identity"><a className="shell-brand" href="/">
        <span className="shell-mark" aria-hidden="true"><span /></span>Steel AI
      </a></div>
      <nav aria-label="Primary"><a className="shell-link shell-link-active" aria-current="page" href={routeHref('pricing')}>Pricing</a><a className="shell-link" href="/docs">Documentation</a></nav>
      <div className="shell-user"><a className="shell-signout" href={routeHref('signin')}>Sign in</a></div>
    </header>
    <main><WorkspacePlans /></main>
  </div>;
}

function useBillingAction() {
  const [open, request] = useOpenWorkspaceBillingMutation();
  const [error, setError] = useState('');
  async function start(action: 'checkout' | 'portal') {
    setError('');
    try {
      const result = await open(action).unwrap();
      const url = new URL(result.url);
      const expected = action === 'checkout' ? 'https://checkout.stripe.com' : 'https://billing.stripe.com';
      if (url.origin !== expected || url.username || url.password) throw new Error();
      window.location.assign(url.href);
    } catch (failure) {
      setError(billingError(typeof failure === 'object' && failure ? failure : undefined, 'Could not open billing. Try again.'));
    }
  }
  return { start, busy: request.isLoading, error };
}

export function WorkspaceWelcome({ usage }: { usage?: WorkspaceUsage }) {
  const [complete, progress] = useCompleteWorkspaceOnboardingMutation();
  const billing = useBillingAction();
  const completing = usage?.onboardingComplete === false;
  const canUpgrade = usage?.checkoutAvailable === true;
  async function startBasic() {
    try {
      await complete().unwrap();
      navigate('creator', new URLSearchParams({ example: 'incident-intake' }));
    } catch {
      // Remain on the tutorial with the option to retry.
    }
  }
  return <section className="page-pad workspace-billing">
    <h1>{completing ? 'Set up your Steel AI workspace' : 'Workspace tutorial'}</h1>
    <p>Your managed SQLite database is ready. Start by running an editable incident intake workflow.</p>
    <ol className="billing-tutorial">
      <li><strong>Create.</strong> Review the example in Workflow Creator, then save and publish a version.</li>
      <li><strong>Run.</strong> Test the published version in Workflow Runner and inspect the result in run history.</li>
      <li><strong>Connect.</strong> Use a workflow-scoped token in Settings to connect an agent. Create and inspect SQLite records in Data Designer.</li>
    </ol>
    {completing ? <>
      <h2>Choose a plan</h2>
      <Plans
        basicAction={<button className="btn" type="button" disabled={progress.isLoading || billing.busy} onClick={() => void startBasic()}>{progress.isLoading ? 'Saving…' : 'Continue with BASIC'}</button>}
        developerAction={usage?.checkoutPending ? <a className="btn btn-primary" href={routeHref('usage')}>Check payment status</a> : <button className="btn btn-primary" type="button" disabled={!canUpgrade || billing.busy || progress.isLoading} onClick={() => void billing.start('checkout')}>Upgrade to Developer</button>}
      />
      {!canUpgrade && !usage?.checkoutPending && <p>Developer enrollment is currently unavailable. You can start with BASIC.</p>}
    </> : <div className="billing-actions">
      <a className="btn btn-primary" href={routeHref('creator')}>Open Workflow Creator</a>
      <a className="btn" href={routeHref('monitoring')}>Google Cloud monitoring</a>
    </div>}
    {(progress.isError || billing.error) && <p role="alert">{billing.error || billingError(progress.error, 'Could not save your plan selection. Try again.')}</p>}
  </section>;
}

const numeric = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const utcDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const storageUnits = {
  GB: [[1e9, 'GB'], [1e6, 'MB'], [1e3, 'KB'], [1, 'B']],
  GiB: [[2 ** 30, 'GiB'], [2 ** 20, 'MiB'], [2 ** 10, 'KiB'], [1, 'B']],
} as const;

function UsageMeter({ label, value, unit, period }: {
  label: string; value: NonNullable<WorkspaceUsage['storage']>; unit: 'GB' | 'GiB' | 'requests'; period?: string;
}) {
  function format(amount: number) {
    if (unit === 'requests') return numeric.format(amount);
    const [divisor, label] = storageUnits[unit].find(([threshold]) => amount >= threshold) ?? storageUnits[unit][0];
    return `${numeric.format(amount / divisor)} ${label}`;
  }
  return <section className="billing-card">
    <h2>{label}</h2>
    <meter aria-label={label} min={0} max={value.limit} value={Math.min(value.used, value.limit)} low={value.limit * 0.8} high={value.limit * 0.95} optimum={0} />
    <p>{format(value.used)} used of {format(value.limit)} · {format(Math.max(0, value.limit - value.used))} remaining</p>
    {period && <p>{period}</p>}
    {value.used >= value.limit ? <strong>Limit reached</strong> : value.warning && <strong>{value.warning}% usage warning</strong>}
  </section>;
}

function CheckoutConfirmation() {
  const [confirm] = useConfirmWorkspaceCheckoutMutation();
  const [attempt, setAttempt] = useState(0);
  const [checking, setChecking] = useState(true);
  const [status, setStatus] = useState<CheckoutConfirmationStatus | 'error'>('pending');

  useEffect(() => {
    let current = true;
    let nextCheck: ReturnType<typeof setTimeout> | undefined;
    async function check(remaining: number) {
      try {
        const result = await confirm().unwrap();
        if (!current) return;
        setStatus(result.status);
        if (result.status === 'pending' && remaining > 1) {
          nextCheck = setTimeout(() => void check(remaining - 1), 5_000);
          return;
        }
      } catch {
        if (!current) return;
        setStatus('error');
      }
      setChecking(false);
    }
    void check(attempt === 0 ? 4 : 1);
    return () => {
      current = false;
      clearTimeout(nextCheck);
    };
  }, [attempt, confirm]);

  const message = {
    active: 'Payment confirmed. Updating your Developer limits…',
    pending: checking ? 'Checking your payment with Stripe…' : 'Your payment is still being confirmed. You can keep using your workspace while it finishes.',
    unavailable: 'There’s no checkout to confirm for this account. If you finished paying, check again later or review your Stripe receipt.',
    error: 'We couldn’t check your payment status. Try again in a moment.',
  }[status];

  return <section className="billing-card billing-checkout" aria-labelledby="billing-checkout-title">
    <h2 id="billing-checkout-title">Developer activation</h2>
    <p role="status">{message}</p>
    {status !== 'active' && <div className="billing-actions">
      <button type="button" className="btn" disabled={checking} onClick={() => {
        setChecking(true);
        setStatus('pending');
        setAttempt(previous => previous + 1);
      }}>Check payment status</button>
      <a className="btn" href={routeHref('creator')}>Back to workspace</a>
    </div>}
  </section>;
}

export function WorkspaceUsagePage() {
  const { data: usage, isFetching, error, refetch } = useWorkspaceUsageQuery();
  const billing = useBillingAction();
  const returnFromCheckout = routeSearch().get('checkout') === 'complete';
  const confirmingCheckout = usage?.plan !== 'pro' && (returnFromCheckout || usage?.checkoutPending === true);
  const basicActivity = usage?.basicRequestActivity;
  const basicWindow = basicActivity
    ? `${utcDate.format(basicActivity.start)} – ${utcDate.format(basicActivity.end - 1)} (UTC)` : undefined;
  return <section className="page-pad workspace-billing">
    <h1>Usage and billing</h1>
    {(error || billing.error) && <p role="alert">{billing.error || billingError(error, 'Could not read your workspace usage.')}</p>}
    {!usage && !error && <p role="status">Loading usage…</p>}
    {confirmingCheckout && <CheckoutConfirmation />}
    {returnFromCheckout && usage?.plan === 'pro' && <p role="status">Your Developer plan is active. <a href={routeHref('creator')}>Open workspace</a></p>}
    {usage && <>
      <p>{usage.plan === 'legacy' ? 'Usage limits are unavailable for this workspace.' : usage.plan === 'pro' ? 'Developer · $29.99 per month' : 'BASIC · Free'}</p>
      {usage.cycleEnd && <p>Billing cycle ends {new Date(usage.cycleEnd).toLocaleDateString(undefined, { dateStyle: 'long' })}.</p>}
      <div className="billing-grid">
        {usage.storage && <UsageMeter label="Total storage" value={usage.storage} unit={usage.plan === 'free' ? 'GiB' : 'GB'} />}
        {usage.sqlite && <UsageMeter label="Active SQLite data" value={usage.sqlite} unit="GiB" />}
        {usage.requests ? <UsageMeter label="Standard workspace API requests" value={usage.requests} unit="requests" period={basicWindow} /> :
          usage.plan === 'free' && <section className="billing-card">
            <h2>Standard workspace API requests</h2>
            {basicActivity && <>
              <p>{numeric.format(basicActivity.requests)} successful requests</p>
              <p>{basicWindow}</p>
            </>}
            <p>The BASIC request allowance is pending configuration.</p>
          </section>}
        {usage.downloads && <UsageMeter label="Outbound workspace downloads" value={usage.downloads} unit="GB" />}
      </div>
    </>}
    <div className="billing-actions">
      {usage?.checkoutAvailable && !confirmingCheckout && <button type="button" className="btn btn-primary" disabled={billing.busy} onClick={() => void billing.start('checkout')}>Upgrade to Developer</button>}
      {usage?.portalAvailable && <button type="button" className="btn" disabled={billing.busy} onClick={() => void billing.start('portal')}>Manage billing</button>}
      <button type="button" className="btn" disabled={isFetching} onClick={() => void refetch()}>Refresh usage</button>
      <a className="btn" href={routeHref('pricing')}>View plans</a>
    </div>
  </section>;
}

export function ObservabilityUpgrade() {
  return <section className="shell-view-error">
    <h1>Platform Observability</h1>
    <p>Execution timelines, service health, and detailed logs are included with Developer.</p>
    <a className="btn btn-primary" href={routeHref('usage')}>View usage and upgrade options</a>
  </section>;
}
