import { useSyncExternalStore } from 'react';
import { Provider } from 'react-redux';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { steelApi } from '../api/steelApi';
import { acceptCookieAccount, configureRuntime, endAccount, getSession, subscribeSession } from '../auth/session';
import { store } from '../store/store';
import { GcpMonitoring } from './GcpMonitoring';

const model = (id: string) => ({ type_id: id, name: 'GcpOperationalEvent', status: 'active', version: 1 });
const record = (resource: string) => ({ record_id: resource, values: {
  kind: 'event', project: 'cloud-one', resource, severity: 'ERROR',
  timestamp: '2026-11-30T04:30:00Z', collected_at: '2026-11-30T04:31:00Z',
} });

function signIn(uid: string) {
  acceptCookieAccount({ uid, email: `${uid}@example.invalid`, expiresAt: Date.now() + 300_000 });
}

function MonitoringRoute() {
  const session = useSyncExternalStore(subscribeSession, getSession);
  return session.cookieAuthenticated ? <GcpMonitoring key={session.epoch} /> : null;
}

function openMonitoring() {
  return render(<Provider store={store}><MonitoringRoute /></Provider>);
}

function stubWorkspace(types: () => Response, records: (modelId: string) => Response) {
  vi.stubGlobal('fetch', vi.fn(async (input: Request) => {
    const pathname = new URL(input.url).pathname;
    if (pathname === '/api/designer/types') return types();
    const match = pathname.match(/^\/api\/designer\/types\/([^/]+)\/records$/);
    if (match) return records(match[1]);
    throw new Error(`Unexpected workspace request ${pathname}`);
  }));
}

describe('Google Cloud monitoring refresh', () => {
  beforeEach(() => {
    configureRuntime({
      mode: 'account', authMethod: 'cloud-session',
      firebase: { apiKey: 'test-public', projectId: 'test-project', authDomain: 'test-project.firebaseapp.com' },
    });
    signIn('alice');
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    endAccount();
    vi.unstubAllGlobals();
  });

  it('keeps the last observations on a failed poll and replaces them on a successful retry', async () => {
    vi.useFakeTimers();
    const readRecords = vi.fn()
      .mockReturnValueOnce(Response.json({ records: [record('previous-revision')] }))
      .mockReturnValueOnce(new Response('<html>Unavailable</html>', { status: 503 }))
      .mockReturnValueOnce(Response.json({ records: [record('latest-revision')] }));
    stubWorkspace(() => Response.json({ types: [model('operations')] }), readRecords);
    openMonitoring();
    await act(() => vi.advanceTimersByTimeAsync(50));
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(screen.getByText('previous-revision')).toBeTruthy();
    expect(readRecords).toHaveBeenCalledTimes(1);
    const { fulfilledTimeStamp } = steelApi.endpoints.listDesignerRecords.select({
      id: 'operations', limit: 250, order: 'latest',
    })(store.getState());

    await act(() => vi.advanceTimersByTimeAsync(60_050));
    expect(readRecords).toHaveBeenCalledTimes(2);
    const status = screen.getByRole('status');
    expect(status.textContent).toContain('The latest refresh failed.');
    expect(status.querySelector('time')?.dateTime).toBe(new Date(fulfilledTimeStamp!).toISOString());
    expect(screen.getByText('previous-revision')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(readRecords).toHaveBeenCalledTimes(3);
    expect(screen.getByText('latest-revision')).toBeTruthy();
    expect(screen.queryByText('previous-revision')).toBeNull();
    expect(screen.queryByText(/latest refresh failed/)).toBeNull();
  });

  it('reloads the catalog on return and does not use another model’s cached observations', async () => {
    let types: ReturnType<typeof model>[] = [];
    const readRecords = vi.fn((id: string) => id === 'operations'
      ? Response.json({ records: [record('previous-revision')] })
      : Response.json({ error: 'Unavailable' }, { status: 502 }));
    stubWorkspace(() => Response.json({ types }), readRecords);
    const view = openMonitoring();
    await screen.findByRole('heading', { name: 'Connect Google Cloud' });
    expect(readRecords).not.toHaveBeenCalled();

    view.unmount();
    types = [model('operations')];
    openMonitoring();
    await screen.findByText('previous-revision');

    types = [model('replacement')];
    act(() => { store.dispatch(steelApi.util.invalidateTags(['DesignerType'])); });
    expect((await screen.findByRole('alert')).textContent).toContain('Unable to read workspace observations.');
    expect(readRecords).toHaveBeenLastCalledWith('replacement');
    expect(screen.queryByText('previous-revision')).toBeNull();
    expect(screen.queryByText(/previously loaded observations/)).toBeNull();
  });

  it('does not show a previous account’s records for the same model ID during an outage', async () => {
    stubWorkspace(() => Response.json({ types: [model('operations')] }), () => getSession().uid === 'alice'
      ? Response.json({ records: [record('alice-revision')] })
      : Response.json({ error: 'Unavailable' }, { status: 503 }));
    openMonitoring();
    await screen.findByText('alice-revision');

    act(() => { endAccount(); signIn('bob'); });
    expect(screen.queryByText('alice-revision')).toBeNull();
    expect((await screen.findByRole('alert')).textContent).toContain('Unable to read workspace observations.');
    expect(screen.queryByText(/previously loaded observations/)).toBeNull();
  });
});
