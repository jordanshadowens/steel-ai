import { useHealthQuery } from '../api/steelApi';
import { useWorkspaceUsageQuery } from '../api/workspaceBillingApi';
import { navigate, routeHref, useRoute } from './router';
import type { Route } from './router';
import { CreatorPage } from '../creator/CreatorPage';
import './App.css';
import { Component, lazy, Suspense, useSyncExternalStore, type ReactNode } from 'react';
import type { MouseEvent } from 'react';
import { AccountGate } from '../auth/AccountGate';
import { signOutAccount, getSession, subscribeSession } from '../auth/session';
import { store } from '../store/store';
import { isDirty } from '../store/workflowEditor';
import { ObservabilityUpgrade, PublicWorkspacePlans, WorkspacePlans, WorkspaceUsagePage, WorkspaceWelcome } from '../cloud/WorkspaceBilling';

const RunnerPage = lazy(() => import('../runner/RunnerPage').then(({ RunnerPage }) => ({ default: RunnerPage })));
const Settings = lazy(() => import('../cloud/Settings').then(({ Settings }) => ({ default: Settings })));
const Observability = lazy(() => import('../observability/Observability').then(({ Observability }) => ({ default: Observability })));
const DesignerPage = lazy(() => import('../designer/DesignerPage').then(({ DesignerPage }) => ({ default: DesignerPage })));
const GcpMonitoring = lazy(() => import('../monitoring/GcpMonitoring').then(({ GcpMonitoring }) => ({ default: GcpMonitoring })));
const cloud = import.meta.env.VITE_STEEL_CLOUD === '1';

const DESTINATIONS: Array<{ route: Route; label: string; compact?: string }> = [
  { route: 'creator', label: 'Workflow Creator', compact: 'Creator' },
  { route: 'runner', label: 'Workflow Runner', compact: 'Runner' },
  { route: 'designer', label: 'Data Designer', compact: 'Data' },
  { route: 'observability', label: 'Observability', compact: 'Monitor' },
  { route: 'settings', label: 'Settings' },
];
const pageLabels: Record<Route, string> = {
  creator: 'Workflow Creator', runner: 'Workflow Runner', designer: 'Data Designer',
  observability: 'Observability', settings: 'Settings', pricing: 'Workspace plans',
  usage: 'Usage and billing', tutorial: 'Workspace tutorial', signin: 'Workflow Creator',
  monitoring: 'Google Cloud monitoring',
};

function followRoute(event: MouseEvent<HTMLAnchorElement>, route: Route) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(route);
}

class WorkspaceViewBoundary extends Component<{children: ReactNode}, {failed: boolean}> {
  state = {failed: false};

  static getDerivedStateFromError() {
    return {failed: true};
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <section className="shell-view-error" role="alert">
      <h1>Couldn’t open this view</h1>
      <p>Reload the workspace to try again.</p>
      <button type="button" className="btn" onClick={() => location.reload()}>Reload workspace</button>
    </section>;
  }
}

export function App() {
  const route = useRoute();
  return (
    <AccountGate signedOutContent={cloud && route === 'pricing' ? <PublicWorkspacePlans /> : undefined}>
      <WorkspaceApp route={route} />
    </AccountGate>
  );
}

function WorkspaceApp({ route }: { route: Route }) {
  const session = useSyncExternalStore(subscribeSession, getSession);
  const billing = useWorkspaceUsageQuery(undefined, { skip: !cloud || session.mode !== 'account' });
  const onboarding = billing.data?.onboardingComplete === false && billing.data?.plan === 'free' && !['pricing', 'usage'].includes(route);
  const page = onboarding ? 'tutorial' : route === 'signin' ? 'creator' : route;
  const platformObservability = !cloud || billing.data?.features?.observability === true;
  const health = useHealthQuery(undefined, { pollingInterval: 30000 });
  async function signOut() {
    const state = store.getState();
    if (
      isDirty(state.workflowEditor) &&
      !window.confirm(
        'Sign out and discard unsaved changes? Saved work remains in your account.',
      )
    ) {
      return;
    }
    await signOutAccount();
  }

  return (
    <div className="shell">
      <a className="shell-skip" href="#workspace-content" onClick={event => {
        event.preventDefault();
        document.getElementById('workspace-content')?.focus();
      }}>Skip to workspace</a>
      <header className={cloud ? 'shell-nav shell-nav-cloud' : 'shell-nav'}>
        <div className="shell-identity">
          <a className="shell-brand" href={routeHref('creator')} onClick={event => followRoute(event, 'creator')}>
            <span className="shell-mark" aria-hidden="true"><span /></span>
            Steel AI
          </a>
          {import.meta.env.VITE_STEEL_ENVIRONMENT === 'staging' && (
            <span className="shell-environment" title="Temporary test data">Staging</span>
          )}
        </div>
        <nav aria-label="Primary">
          {DESTINATIONS.filter(d => !['observability', 'settings'].includes(d.route) || cloud).map((d) => (
            <a
              key={d.route}
              href={routeHref(d.route)}
              className={
                page === d.route
                  ? 'shell-link shell-link-active'
                  : 'shell-link'
              }
              aria-current={page === d.route ? 'page' : undefined}
              aria-label={d.compact ? d.label : undefined}
              onClick={(event) => followRoute(event, d.route)}
            >
              {d.compact ? (
                <>
                  <span className="shell-link-full">{d.label}</span>
                  <span className="shell-link-short">{d.compact}</span>
                </>
              ) : d.label}
            </a>
          ))}
        </nav>
        <div className="shell-user">
          {session.mode === 'account' ? (
            <>
              <span className="shell-account" title={session.email}>
                {session.auth?.display_name || session.email || 'Private workspace'}
              </span>
              <button className="shell-signout" type="button" onClick={() => void signOut()}>
                Sign out
              </button>
            </>
          ) : <span className="shell-account">Local workspace</span>}
        </div>
      </header>
      {health.isError && (
        <div className="shell-offline" role="alert">
          <span>Can’t reach the Steel server. Saving, starting runs, and approvals are unavailable.</span>
          <button
            type="button"
            className="btn"
            onClick={() => health.refetch()}
          >
            Retry
          </button>
        </div>
      )}
      <main className="shell-main" data-route={page} id="workspace-content" tabIndex={-1}>
          <div
            key={page}
            className="shell-page"
            aria-label={pageLabels[page]}
          >
            <WorkspaceViewBoundary>
            {page === 'creator' && (billing.isLoading ? <p className="page-pad" role="status">Preparing your workspace…</p> : <CreatorPage />)}
            <Suspense fallback={<p role="status">Loading page...</p>}>
              {page === 'runner' && <RunnerPage platformObservability={platformObservability}
                idempotentStarts={session.config?.mode === 'account' && session.config.manualRunIdempotency === true}
                asyncStarts={session.config?.mode === 'account' && session.config.manualRunAsyncStart === true} />}
              {page === 'designer' && <DesignerPage />}
              {page === 'observability' && (
                platformObservability ? <Observability /> :
                billing.isLoading ? <p className="page-pad" role="status">Checking your plan…</p> :
                billing.isError ? <section className="shell-view-error"><h1>Could not check your plan</h1><button className="btn" type="button" onClick={() => void billing.refetch()}>Retry</button></section> :
                <ObservabilityUpgrade />
              )}
              {page === 'settings' && <Settings />}
              {page === 'pricing' && <WorkspacePlans signedIn />}
              {page === 'usage' && <WorkspaceUsagePage />}
              {page === 'tutorial' && <WorkspaceWelcome usage={billing.data} />}
              {page === 'monitoring' && <GcpMonitoring />}
            </Suspense>
            </WorkspaceViewBoundary>
          </div>
      </main>
    </div>
  );
}
