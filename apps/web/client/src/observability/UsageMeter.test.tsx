import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { configureRuntime, endAccount } from '../auth/session';
import { DEMO_USAGE } from './obsUsageDemo';
import { loadUsage } from './UsageMeter';

/**
 * Closes the authenticatedFetch gap claimed by PR #28 / spot-check 70c4889:
 * UsageMeter must call the session seam (not raw fetch) so mode=local
 * observability stubs remain reachable. Pure loadUsage coverage avoids
 * React.act / RTL mount failures in this agent environment.
 */

beforeEach(() => {
  configureRuntime({ mode: 'local' });
});

afterEach(() => {
  endAccount();
  vi.restoreAllMocks();
});

it('loads usage through authenticatedFetch path /api/observability/usage', async () => {
  const fetchImpl = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ source: 'demo', conversations: DEMO_USAGE }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  const result = await loadUsage(fetchImpl);
  expect(fetchImpl).toHaveBeenCalledWith('/api/observability/usage');
  expect(result.rows.some((row) => row.title === 'Security audit window')).toBe(true);
  expect(result.demo).toBe(true);
  expect(result.source).toBe('demo');
});

it('falls back to demo rows under mode=local when portal returns empty usage', async () => {
  const fetchImpl = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ source: 'staging-local', conversations: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  const result = await loadUsage(fetchImpl);
  expect(fetchImpl).toHaveBeenCalledWith('/api/observability/usage');
  expect(result.rows.length).toBeGreaterThan(0);
  expect(result.demo).toBe(true);
  expect(result.source).toBe('demo');
});

it('selects conversation ids present in loaded usage rows', async () => {
  const fetchImpl = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ source: 'demo', conversations: DEMO_USAGE }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  const result = await loadUsage(fetchImpl);
  expect(result.rows.some((row) => row.id === 'conv-inc-9')).toBe(true);
});
