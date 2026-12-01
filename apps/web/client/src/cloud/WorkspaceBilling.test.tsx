import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { PublicWorkspacePlans, WorkspaceUsagePage, WorkspaceWelcome } from './WorkspaceBilling';
import type { WorkspaceUsage } from '../api/workspaceBillingApi';

const billing = vi.hoisted(() => ({
  finish: vi.fn(),
  open: vi.fn(),
  refresh: vi.fn(),
  usage: vi.fn(),
}));
vi.mock('../api/workspaceBillingApi', () => ({
  billingError: (_error: unknown, fallback: string) => fallback,
  useCompleteWorkspaceOnboardingMutation: () => [billing.finish, { isError: false, isLoading: false }],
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
  await waitFor(() => expect(window.location.hash).toBe('#/'));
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
