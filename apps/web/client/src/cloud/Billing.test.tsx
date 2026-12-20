import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../auth/session', () => ({
  getSession: () => ({
    mode: 'account',
    epoch: 1,
    idToken: 'synthetic-token',
    cookieAuthenticated: false,
  }),
  sessionIsCurrent: () => true,
  workspaceApiPath: (path: string) => '/cloud-runtime' + path,
}));

import { Billing } from './Billing';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('posts to cloud-runtime Stripe billing checkout with workspace credentials', async () => {
  const assign = vi.fn();
  vi.stubGlobal('location', { ...window.location, assign });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      new Response(JSON.stringify(url.endsWith('/usage') ? {plan:'free', requests: {used:12, limit:5000, warning:null}, requestsPerMinute:60, checkoutAvailable:true} : { url: 'https://checkout.stripe.com/session-fixture' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );

  render(<Billing />);
  expect(screen.getByRole('heading', { name: 'BASIC' })).toBeTruthy();
  expect(screen.getByText('Free')).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Developer' })).toBeTruthy();
  expect(screen.getByText(/\$29\.99/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Start Developer checkout' }));
  await waitFor(() => expect(assign).toHaveBeenCalledWith('https://checkout.stripe.com/session-fixture'));
  expect(await screen.findByText(/12 of 5,000/)).toBeTruthy();
  expect(fetch).toHaveBeenCalledWith(
    '/cloud-runtime/api/billing/checkout',
    expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ Authorization: 'Bearer synthetic-token' }),
    }),
  );
});
