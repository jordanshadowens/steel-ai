import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AccountGate } from './AccountGate';
import { configureRuntime, endAccount, getSession } from './session';

const config = {
  mode: 'account' as const,
  firebase: {
    apiKey: 'synthetic-public-key',
    projectId: 'test',
    authDomain: 'test.firebaseapp.com',
  },
};
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/app/');
  configureRuntime(config);
});
afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
  endAccount();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it('restores a valid hosted session on browser reload', async () => {
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
    { type: 'reload' } as PerformanceNavigationTiming,
  ]);
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/runtime-config') {
      return response({ ...config, authMethod: 'session-cookie' });
    }
    expect(init?.method ?? 'GET').toBe('GET');
    if (url === '/api/session') {
      return response({
        sessionRef: 'synthetic-session',
        expiresAt: Date.now() + 60000,
        access: { runtimePreviewEligible: true },
      });
    }
    expect(url).toBe('/api/workspace');
    return response({ mode: 'account', skillsScope: 'account' });
  });
  vi.stubGlobal('fetch', fetcher);
  render(<AccountGate><div>Private Creator</div></AccountGate>);
  expect(await screen.findByText('Private Creator')).toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(3);
});
const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

it('keeps protected views unmounted when runtime configuration cannot be verified', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({}, 401)));
  render(
    <AccountGate>
      <div>Private Creator</div>
    </AccountGate>,
  );
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Unable to verify this runtime',
  );
  expect(screen.queryByText('Private Creator')).toBeNull();
});

it('does not accept a valid-looking Firebase response before the runtime authorizes the account', async () => {
  window.history.replaceState(
    null,
    '',
    '/app/?mode=signIn&oobCode=synthetic-code',
  );
  const fetcher = vi.fn(async (url: string | URL | Request) => {
    if (String(url) === '/api/runtime-config') {
      return response(config);
    }
    if (String(url).startsWith('https://identitytoolkit.googleapis.com/')) {
      return response({
        idToken: 'synthetic-token',
        localId: 'alice',
        email: 'alice@example.invalid',
        expiresIn: '3600',
      });
    }
    if (String(url) === '/api/workspace') {
      return response({ error: 'Not provisioned' }, 401);
    }
    throw new Error('Unexpected test request');
  });
  vi.stubGlobal('fetch', fetcher);
  render(
    <AccountGate>
      <div>Private Creator</div>
    </AccountGate>,
  );
  await screen.findByRole('button', { name: 'Confirm email and sign in' });
  fireEvent.change(screen.getByLabelText('Email address'), {
    target: { value: 'alice@example.invalid' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Confirm email and sign in' }),
  );
  await screen.findByText(
    'This account is not provisioned on this runtime, or its session expired. Contact the server owner.',
  );
  expect(screen.queryByText('Private Creator')).toBeNull();
  expect(getSession().idToken).toBeUndefined();
  expect(window.location.search).not.toContain('oobCode');
  expect(JSON.stringify(sessionStorage)).not.toContain('synthetic-token');
});

it('automatically opens the authorized workspace from an email link in another tab', async () => {
  const emailKey = 'steel.account.pending-email.v1';
  localStorage.setItem(emailKey, 'alice@example.invalid');
  localStorage.setItem('steel.account.pending-handoff.v1', 'test-handoff');
  const postMessage = vi.fn();
  vi.stubGlobal('BroadcastChannel', vi.fn(function () {
    return { postMessage, close: vi.fn() };
  }));
  window.history.replaceState(
    null,
    '',
    '/app/?mode=signIn&oobCode=synthetic-code',
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url) === '/api/runtime-config') {
        return response(config);
      }
      if (String(url).startsWith('https://identitytoolkit.googleapis.com/')) {
        expect(JSON.parse(String(init?.body))).toMatchObject({
          email: 'alice@example.invalid',
          oobCode: 'synthetic-code',
        });
        return response({
          idToken: 'synthetic-token',
          localId: 'alice',
          email: 'alice@example.invalid',
          expiresIn: '3600',
          refreshToken: 'synthetic-refresh-token',
        });
      }
      if (String(url) === '/api/workspace') {
        expect(new Headers(init?.headers).get('Authorization')).toBe(
          'Bearer synthetic-token',
        );
        return response({ mode: 'account', skillsScope: 'account' });
      }
      throw new Error('Unexpected test request');
    }),
  );
  render(
    <AccountGate>
      <div>Private Creator</div>
    </AccountGate>,
  );
  expect(await screen.findByText('Private Creator')).toBeTruthy();
  expect(localStorage.getItem(emailKey)).toBeNull();
  expect(postMessage).toHaveBeenCalledExactlyOnceWith({
    idToken: 'synthetic-token',
    localId: 'alice',
    email: 'alice@example.invalid',
    expiresIn: '3600',
  });
  expect(getSession().uid).toBe('alice');
  act(() => endAccount());
  expect(screen.queryByText('Private Creator')).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Send sign-in link' }),
  ).toBeTruthy();
});

it('opens the workspace in the original tab after a cross-tab sign-in', async () => {
  const channel = { onmessage: undefined as ((event: MessageEvent) => void) | undefined, close: vi.fn() };
  vi.stubGlobal('BroadcastChannel', vi.fn(function () { return channel; }));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/runtime-config') {
      return response(config);
    }
    if (url.startsWith('https://identitytoolkit.googleapis.com/')) {
      return response({});
    }
    expect(url).toBe('/api/workspace');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer synthetic-token');
    return response({ mode: 'account', skillsScope: 'account' });
  }));
  render(<AccountGate><div>Private Creator</div></AccountGate>);
  const send = await screen.findByRole('button', { name: 'Send sign-in link' });
  fireEvent.change(screen.getByLabelText('Email address'), {
    target: { value: 'alice@example.invalid' },
  });
  fireEvent.click(send);
  await screen.findByText(/Check your email/);
  expect(channel.onmessage).toBeTypeOf('function');
  act(() => channel.onmessage?.(new MessageEvent('message', {
    data: { email: 'alice@example.invalid', localId: 'alice', idToken: 'synthetic-token' },
  })));
  expect(await screen.findByText('Private Creator')).toBeTruthy();
});

it('restores an owner website session only after runtime workspace confirmation, without another login', async () => {
  const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url) === '/api/runtime-config') {
      return response({ ...config, authMethod: 'session-cookie' });
    }
    expect(init?.credentials).toBe('same-origin');
    if (String(url) === '/api/session') {
      return response({
        uid: 'owner',
        email: 'owner@example.invalid',
        expiresAt: Date.now() + 60000,
        access: { runtimePreviewEligible: true },
      });
    }
    if (String(url) === '/api/workspace') {
      return response({ mode: 'account', skillsScope: 'account' });
    }
    throw new Error('Unexpected request');
  });
  vi.stubGlobal('fetch', f);
  render(
    <AccountGate>
      <div>Private Creator</div>
    </AccountGate>,
  );
  expect(await screen.findByText('Private Creator')).toBeTruthy();
  expect(getSession().cookieAuthenticated).toBe(true);
  expect(getSession().idToken).toBeUndefined();
  expect(screen.queryByLabelText('Email address')).toBeNull();
});
it('waitlist website session cannot mount Creator', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL | Request) =>
      String(url) === '/api/runtime-config'
        ? response({ ...config, authMethod: 'session-cookie' })
        : response({
            uid: 'other',
            email: 'other@example.invalid',
            expiresAt: Date.now() + 60000,
            access: { runtimePreviewEligible: false },
          }),
    ),
  );
  render(
    <AccountGate>
      <div>Private Creator</div>
    </AccountGate>,
  );
  await screen.findByRole('alert');
  expect(screen.queryByText('Private Creator')).toBeNull();
});
it('offers server-side email sign-in and a website sign-in fallback', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL | Request) =>
      String(url) === '/api/runtime-config'
        ? response({ ...config, authMethod: 'session-cookie' })
        : response({}, 401),
    ),
  );
  render(
    <AccountGate>
      <div>Private Creator</div>
    </AccountGate>,
  );
  expect(
    (
      await screen.findByRole('link', { name: 'Sign in to Steel AI Cloud' })
    ).getAttribute('href'),
  ).toBe('https://steelai.dev/signin');
  expect(screen.getByLabelText('Email address')).toBeTruthy();
  expect(screen.queryByText('Private Creator')).toBeNull();
});

it('explains staging login-off signup instead of dead-ending create-workspace', async () => {
  window.history.replaceState(null, '', '/app/#/signup');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL | Request) =>
      String(url).includes('/api/runtime-config')
        ? response({ mode: 'local', label: 'Staging open workspace' })
        : response({}, 404),
    ),
  );
  render(
    <AccountGate>
      <div>Private Creator</div>
    </AccountGate>,
  );
  expect(await screen.findByRole('heading', { name: 'Create your workspace' })).toBeTruthy();
  expect(screen.getByText(/Signup is unavailable on this staging host/i)).toBeTruthy();
  expect(screen.getByText(/shared walkthrough/i)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Continue to shared workspace' }).getAttribute('href')).toBe(
    '/app/',
  );
  expect(screen.queryByText('Private Creator')).toBeNull();
  expect(screen.queryByLabelText('Email address')).toBeNull();

  act(() => {
    window.history.replaceState(null, '', '/app/#/settings?section=tokens');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  expect(await screen.findByText('Private Creator')).toBeTruthy();
});
