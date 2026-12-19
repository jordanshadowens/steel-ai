import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cleanup,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AccountGate } from './AccountGate';
import { configureRuntime, endAccount } from './session';

const here = dirname(fileURLToPath(import.meta.url));
const appCss = readFileSync(join(here, '../app/App.css'), 'utf8');

afterEach(() => {
  cleanup();
  endAccount();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it('scopes AccountGate to landing-v2 control plate tokens (not navy)', () => {
  // Control coding: destination after /signup bridge must stay on the light plate.
  expect(appCss).toMatch(/\.account-gate\s*\{[^}]*color-scheme:\s*light/s);
  expect(appCss).toContain('--control-bg-page: #e6edf5');
  expect(appCss).toContain('--control-accent: #1f6fbf');
  expect(appCss).toContain('--control-ink: #101827');
  expect(appCss).not.toMatch(/\.account-gate\s*\{[^}]*color-scheme:\s*dark/s);
  expect(appCss).toMatch(/\.account-gate\s+\.btn-primary\s*\{[^}]*min-height:\s*44px/s);
});

it('keeps Create workspace signup framing and BASIC free copy on account mode', async () => {
  window.history.replaceState(null, '', '/app/#/signup');
  configureRuntime({
    mode: 'account',
    firebase: {
      apiKey: 'synthetic-public-key',
      projectId: 'test',
      authDomain: 'test.firebaseapp.com',
    },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL | Request) => {
      const href = String(url);
      if (href.includes('/api/runtime-config')) {
        return new Response(
          JSON.stringify({
            mode: 'account',
            authMethod: 'session-cookie',
            firebase: {
              apiKey: 'synthetic-public-key',
              projectId: 'test',
              authDomain: 'test.firebaseapp.com',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (href.includes('/api/session')) {
        return new Response(JSON.stringify({ error: 'Sign in required' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    }),
  );

  render(
    <AccountGate>
      <div>Private Creator</div>
    </AccountGate>,
  );

  expect(await screen.findByRole('heading', { name: 'Create your workspace' })).toBeTruthy();
  expect(screen.getByText(/BASIC is free/i)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Send signup link' })).toBeTruthy();
  expect(screen.queryByText('Private Creator')).toBeNull();
});

it('staging login-off signup still offers a 44px-class continue CTA into the shared workspace', async () => {
  window.history.replaceState(null, '', '/app/#/signup');
  configureRuntime({ mode: 'local' });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL | Request) =>
      String(url).includes('/api/runtime-config')
        ? new Response(
            JSON.stringify({ mode: 'local', label: 'Staging open workspace' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        : new Response('{}', { status: 404 }),
    ),
  );

  render(
    <AccountGate>
      <div>Private Creator</div>
    </AccountGate>,
  );

  expect(await screen.findByRole('heading', { name: 'Create your workspace' })).toBeTruthy();
  const continueLink = screen.getByRole('link', { name: 'Continue to shared workspace' });
  expect(continueLink.getAttribute('href')).toBe('/app/');
  expect(continueLink.className).toMatch(/btn-primary/);
  expect(screen.queryByLabelText('Email address')).toBeNull();
});
