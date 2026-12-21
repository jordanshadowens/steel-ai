import { useHealthQuery } from '../api/steelApi';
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

const RunnerPage = lazy(() => import('../runner/RunnerPage').then(({ RunnerPage }) => ({ default: RunnerPage })));
const Settings = lazy(() => import('../cloud/Settings').then(({ Settings }) => ({ default: Settings })));
const Observability = lazy(() => import('../observability/Observability').then(({ Observability }) => ({ default: Observability })));
const DesignerPage = lazy(() => import('../designer/DesignerPage').then(({ DesignerPage }) => ({ default: DesignerPage })));
const LearnPage = lazy(() => import('../learning/LearnPage').then(({ LearnPage }) => ({ default: LearnPage })));
const ModelPrices = lazy(() => import('../learning/ModelPrices').then(({ ModelPrices }) => ({ default: ModelPrices })));

const DESTINATIONS: Array<{ route: Route; label: string; short: string; icon: string }> = [
  { route: 'learn', label: 'Learn', short: 'Learn', icon: 'book' },
  { route: 'creator', label: 'Workflow Creator', short: 'Build', icon: 'build' },
  { route: 'runner', label: 'Workflow Runner', short: 'Run', icon: 'play' },
  { route: 'designer', label: 'Data Designer', short: 'Data', icon: 'data' },
  { route: 'observability', label: 'Observability', short: 'Observe', icon: 'chart' },
  { route: 'models', label: 'Model prices', short: 'Models', icon: 'model' },
  { route: 'settings', label: 'Settings', short: 'Settings', icon: 'settings' },
];

function DestinationIcon({ icon }: { icon: string }) {
  const paths: Record<string, string> = {
    book: 'M12 5v15M3 4h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5v14h-5a4 4 0 0 0-4 2 4 4 0 0 0-4-2H3z',
    build: 'M4 4h7v7H4zM13 13h7v7h-7zM11 7h5v6M7 11v5h6',
    play: 'M8 4l12 8-12 8z',
    data: 'M4 5c0-4 16-4 16 0v14c0 4-16 4-16 0zM4 5c0 4 16 4 16 0M4 12c0 4 16 4 16 0',
    chart: 'M3 3v18h18M7 15l4-6 4 4 5-7',
    model: 'M12 3 3 8l9 5 9-5zM3 13l9 5 9-5M3 18l9 5 9-5',
    settings: 'M4 7h16M4 17h16M8 4v6M16 14v6',
  };
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[icon]} /></svg>;
}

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
  return (
    <AccountGate>
      <WorkspaceApp />
    </AccountGate>
  );
}

function WorkspaceApp() {
  const session = useSyncExternalStore(subscribeSession, getSession);
  const route = useRoute();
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

  const navigation = (
    <>
        <div className="shell-identity">
          <a className="shell-brand" aria-label="Steel AI home" href={routeHref('learn')} onClick={event => followRoute(event, 'learn')}>
            <span className="shell-mark" aria-hidden="true"><span /></span>
            <span className="shell-brand-name">Steel AI</span>
          </a>
          {import.meta.env.VITE_STEEL_ENVIRONMENT === 'staging' && (
            <span className="shell-environment" title="Temporary test data">Staging</span>
          )}
        </div>
        <nav aria-label="Primary">
          {DESTINATIONS.filter(d => !['observability', 'settings'].includes(d.route) || import.meta.env.VITE_STEEL_CLOUD === '1' || import.meta.env.VITE_OBS_DEMO === '1' || import.meta.env.DEV).map((d) => (
            <a
              key={d.route}
              href={routeHref(d.route)}
              className={
                route === d.route
                  ? 'shell-link shell-link-active'
                  : 'shell-link'
              }
              aria-current={route === d.route ? 'page' : undefined}
              aria-label={d.label}
              title={d.label}
              onClick={(event) => followRoute(event, d.route)}
            >
              <DestinationIcon icon={d.icon} />
              <span>{d.short}</span>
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
          ) : (
            <span
              className="shell-account"
              title={
                import.meta.env.VITE_STEEL_ENVIRONMENT === 'staging'
                  ? 'Shared staging walkthrough — login-off; not a private workspace'
                  : 'Local development workspace'
              }
            >
              {import.meta.env.VITE_STEEL_ENVIRONMENT === 'staging'
                ? 'Shared walkthrough'
                : 'Local workspace'}
            </span>
          )}
        </div>
    </>
  );
  return (
    <div className={'shell' + (route === 'creator' ? ' shell-creator' : '')}>
      <a className="shell-skip" href="#workspace-content" onClick={event => {
        event.preventDefault();
        document.getElementById('workspace-content')?.focus();
      }}>Skip to workspace</a>
      {route !== 'creator' && <aside className="workspace-sidebar" aria-label="Workspace sidebar">{navigation}</aside>}
      <div className="shell-workspace">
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
      <main className="shell-main" data-route={route} id="workspace-content" tabIndex={-1}>
          <div
            key={route}
            className="shell-page"
            aria-label={
              route === 'creator'
                ? 'Workflow Creator'
                : route === 'runner'
                  ? 'Workflow Runner'
                  : route === 'observability' ? 'Evaluation and Observability' : route === 'settings' ? 'Settings' : route === 'learn' ? 'Learn' : route === 'models' ? 'Model prices' : 'Data Designer'
            }
          >
            <WorkspaceViewBoundary>
            {route === 'creator' && <CreatorPage navigation={navigation} />}
            <Suspense fallback={<p role="status">Loading page...</p>}>
              {route === 'runner' && <RunnerPage />}
              {route === 'designer' && <DesignerPage />}
              {route === 'observability' && <Observability />}
              {route === 'settings' && <Settings />}
              {route === 'learn' && <LearnPage />}
              {route === 'models' && <ModelPrices />}
            </Suspense>
            </WorkspaceViewBoundary>
          </div>
      </main>
      </div>
    </div>
  );
}
