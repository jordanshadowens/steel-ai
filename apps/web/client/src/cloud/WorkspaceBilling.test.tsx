import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { PublicWorkspacePlans, WorkspaceUsagePage, WorkspaceWelcome } from './WorkspaceBilling';
import type { WorkspaceUsage } from '../api/workspaceBillingApi';

const billing = vi.hoisted(() => ({
  finish: vi.fn(),
  confirm: vi.fn(),
  open: vi.fn(),
  refresh: vi.fn(),
  usage: vi.fn(),
}));
vi.mock('../api/workspaceBillingApi', () => ({
  billingError: (_error: unknown, fallback: string) => fallback,
  useCompleteWorkspaceOnboardingMutation: () => [billing.finish, { isError: false, isLoading: false }],
  useConfirmWorkspaceCheckoutMutation: () => [billing.confirm],
  useOpenWorkspaceBillingMutation: () => [billing.open, { isLoading: false }],
  useWorkspaceUsageQuery: billing.usage,
}));
const basic: WorkspaceUsage = {
  plan: 'free', onboardingComplete: false, features: { observability: false },
  checkoutAvailable: true, portalAvailable: false,
  storage: { limit: 2 ** 30, used: 0, warning: null },
};

beforeEach(() => {
  vi.resetAllMocks();
  window.history.replaceState(null, '', '/app/#/pricing');
});
afterEach(cleanup);

test('keeps public plan links inside the Steel AI workspace entry', () => {
  render(<PublicWorkspacePlans />);
  expect(screen.getByRole('heading', { name: 'BASIC' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Developer' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Get started on BASIC' }).getAttribute('href')).toBe('#/signin');
  expect(screen.getByRole('link', { name: 'Create your account' }).getAttribute('href')).toBe('#/signin');
});

test('continues from the tutorial only after BASIC selection is saved', async () => {
  window.history.replaceState(null, '', '/app/#/tutorial');
  let finish!: () => void;
  const saved = new Promise<void>(resolve => { finish = resolve; });
  billing.finish.mockReturnValue({ unwrap: () => saved });
  render(<WorkspaceWelcome usage={basic} />);

  fireEvent.click(screen.getByRole('button', { name: 'Continue with BASIC' }));
  expect(billing.finish).toHaveBeenCalledOnce();
  expect(window.location.hash).toBe('#/tutorial');
  finish();
  await waitFor(() => expect(window.location.hash).toBe('#/?example=incident-intake'));
});

test('checks a returned payment and offers a retry without opening duplicate Checkout', async () => {
  window.history.replaceState(null, '', '/app/#/usage?checkout=complete');
  billing.usage.mockReturnValue({ refetch: billing.refresh, data: basic });
  billing.confirm.mockReturnValueOnce({ unwrap: () => Promise.reject(new Error('temporary provider failure')) });
  billing.confirm.mockReturnValueOnce({ unwrap: () => Promise.resolve({ status: 'active' }) });
  const { rerender } = render(<WorkspaceUsagePage />);

  await screen.findByText('We couldn’t check your payment status. Try again in a moment.');
  expect(screen.queryByRole('button', { name: 'Upgrade to Developer' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Check payment status' }));
  await screen.findByText('Payment confirmed. Updating your Developer limits…');
  expect(billing.confirm).toHaveBeenCalledTimes(2);
  expect(billing.open).not.toHaveBeenCalled();

  billing.usage.mockReturnValue({ refetch: billing.refresh, data: { ...basic, plan: 'pro', checkoutAvailable: false } });
  rerender(<WorkspaceUsagePage />);
  expect(screen.getByText('Your Developer plan is active.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Open workspace' }).getAttribute('href')).toBe('#/');
});

test('resumes a pending account confirmation when opened without a Checkout return marker', async () => {
  window.history.replaceState(null, '', '/app/#/usage');
  billing.usage.mockReturnValue({ refetch: billing.refresh, data: { ...basic, checkoutPending: true } });
  billing.confirm.mockReturnValue({ unwrap: () => Promise.resolve({ status: 'unavailable' }) });
  render(<WorkspaceUsagePage />);

  await screen.findByText(/There’s no checkout to confirm/);
  expect(screen.getByRole('button', { name: 'Check payment status' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Upgrade to Developer' })).toBeNull();
  expect(billing.confirm).toHaveBeenCalledOnce();
});

test('shows the remaining plan storage and keeps undefined BASIC allowance explicit', () => {
  billing.usage.mockReturnValue({ refetch: billing.refresh, data: { ...basic, basicRequestActivity: {
    requests: 7, start: Date.parse('2026-11-01T00:00:00Z'), end: Date.parse('2026-12-01T00:00:00Z'),
  } } });
  render(<WorkspaceUsagePage />);
  expect(screen.getByText(/0 GiB used of 1 GiB/)).toBeTruthy();
  expect(screen.getByText('7 successful requests')).toBeTruthy();
  expect(screen.getByText(/Nov 1, 2026 – Nov 30, 2026 \(UTC\)/)).toBeTruthy();
  expect(screen.getByText('The BASIC request allowance is pending configuration.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Upgrade to Developer' })).toBeTruthy();
});

test('shows a configured BASIC request allowance with warnings and its UTC month', () => {
  billing.usage.mockReturnValue({ refetch: billing.refresh, data: {
    ...basic,
    basicRequestActivity: {requests:11, start:Date.parse('2026-11-01T00:00:00Z'), end:Date.parse('2026-12-01T00:00:00Z')},
    requests: {limit:10, used:8, warning:80},
  } satisfies WorkspaceUsage });
  render(<WorkspaceUsagePage />);
  expect(screen.getByRole('meter', {name:'Standard workspace API requests'})).toBeTruthy();
  expect(screen.getByText('8 used of 10 · 2 remaining')).toBeTruthy();
  expect(screen.getByText('80% usage warning')).toBeTruthy();
  expect(screen.getByText(/Nov 1, 2026 – Nov 30, 2026 \(UTC\)/)).toBeTruthy();
  expect(screen.queryByText('The BASIC request allowance is pending configuration.')).toBeNull();
});

test('shows Developer limits separately after the entitlement is active', () => {
  billing.usage.mockReturnValue({ refetch: billing.refresh, data: {
    ...basic, plan: 'pro', checkoutAvailable: false, portalAvailable: true,
    storage: { limit: 100_000_000_000, used: 6_000_000_000, warning: null },
    sqlite: { limit: 5 * 2 ** 30, used: 0, warning: null },
    requests: { limit: 100_000, used: 0, warning: null },
  } satisfies WorkspaceUsage });
  render(<WorkspaceUsagePage />);
  expect(screen.getByText(/6 GB used of 100 GB · 94 GB remaining/)).toBeTruthy();
  expect(screen.getByText(/0 GiB used of 5 GiB/)).toBeTruthy();
  expect(screen.getByRole('meter', { name: 'Standard workspace API requests' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Manage billing' })).toBeTruthy();
});

test('shows nonzero workspace bytes even when they are smaller than one gigabyte', () => {
  billing.usage.mockReturnValue({ refetch: billing.refresh, data: {
    ...basic, plan: 'pro', checkoutAvailable: false,
    storage: { limit: 100_000_000_000, used: 1_208_320, warning: null },
    sqlite: { limit: 5 * 2 ** 30, used: 1_208_320, warning: null },
    downloads: { limit: 5e9, used: 900, warning: null },
  } satisfies WorkspaceUsage });
  render(<WorkspaceUsagePage />);
  expect(screen.getByText(/1.21 MB used of 100 GB/)).toBeTruthy();
  expect(screen.getByText(/1.15 MiB used of 5 GiB/)).toBeTruthy();
  expect(screen.getByText(/900 B used of 5 GB/)).toBeTruthy();
});
