import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
});

it('prefixes billing and observability under /cloud-runtime in cloud mode', async () => {
  vi.doMock('../auth/session', () => ({
    workspaceApiPath: (path: string) => '/cloud-runtime' + path,
  }));
  const { billingApiUrl, observabilityApiUrl } = await import('./portalApiPaths');
  expect(billingApiUrl('checkout')).toBe('/cloud-runtime/api/billing/checkout');
  expect(billingApiUrl('portal')).toBe('/cloud-runtime/api/billing/portal');
  expect(observabilityApiUrl('/traffic')).toBe('/cloud-runtime/api/observability/traffic');
  expect(observabilityApiUrl('usage')).toBe('/cloud-runtime/api/observability/usage');
  expect(observabilityApiUrl('/events')).toBe('/cloud-runtime/api/observability/events');
});

it('keeps unprefixed /api paths for local (non-cloud) hosts', async () => {
  vi.doMock('../auth/session', () => ({
    workspaceApiPath: (path: string) => path,
  }));
  const { billingApiUrl, observabilityApiUrl } = await import('./portalApiPaths');
  expect(billingApiUrl('checkout')).toBe('/api/billing/checkout');
  expect(observabilityApiUrl('/traffic')).toBe('/api/observability/traffic');
});
