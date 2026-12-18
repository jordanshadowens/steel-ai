import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.restoreAllMocks();
});

it('maps workspace identity 503 to the STEEL_WORKSPACE_FIREBASE_WEB_API_KEY operator hint', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      new Response(JSON.stringify({ error: 'Workspace identity is not configured' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
  vi.doMock('../auth/session', () => ({
    getSession: () => ({
      mode: 'account',
      epoch: 1,
      idToken: 'synthetic-token',
      cookieAuthenticated: false,
    }),
    sessionIsCurrent: () => true,
  }));
  vi.doMock('../api/steelApi', () => ({
    useListWorkflowsQuery: () => ({ data: { workflows: [] } }),
  }));
  vi.doMock('../app/FocusTrap', () => ({ ModalDialog: () => null }));

  const { cleanup, render, screen, waitFor } = await import('@testing-library/react');
  const { ApiKeys } = await import('./ApiKeys');
  render(<ApiKeys />);
  await waitFor(() =>
    expect(screen.getByRole('alert').textContent).toMatch(/STEEL_WORKSPACE_FIREBASE_WEB_API_KEY/),
  );
  cleanup();
});
