/**
 * TPM launch-surface spot-check (tpm-6f6cd6d5-coding-launch-stubs-01b).
 * Confirms mode=local walkthrough stubs cover signup-adjacent runtime,
 * provider/DB, API keys, observability ops JSON, eval samples, and Stripe
 * without requiring portal auth — while open-runtime seal markers stay intact
 * in the sibling staging-open-runtime package tests.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { authenticatedFetch, configureRuntime, endAccount } from '../auth/session';
import {
  isLocalWalkthrough,
  localBillingResult,
  localConnectionRequest,
  localEvaluationTransactions,
  localKeyRequest,
  localObservabilityJson,
  resetLocalWalkthroughState,
} from './localWalkthrough';
import { settingsSectionFromLocation } from './Settings';

beforeEach(() => {
  resetLocalWalkthroughState();
  configureRuntime({ mode: 'local' });
});

afterEach(() => {
  resetLocalWalkthroughState();
  endAccount();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('covers launch surfaces under mode=local for portal residual 401s', async () => {
  expect(isLocalWalkthrough()).toBe(true);

  // Provider + database (connections)
  await localConnectionRequest('/ai', 'PUT', {
    baseUrl: 'https://provider.example/v1',
    model: 'gpt-launch',
    apiKey: 'sk-test',
  });
  await localConnectionRequest('/database', 'PUT', {
    host: 'db.example.com',
    port: 5432,
    database: 'steel',
    user: 'steel',
    password: 'secret',
  });
  const connections = await localConnectionRequest<{
    ai: { model: string } | null;
    database: { host?: string } | null;
  }>('', 'GET');
  expect(connections.ai?.model).toBe('gpt-launch');
  expect(connections.database?.host).toBe('db.example.com');

  // API keys
  const issued = await localKeyRequest<{ key: string; id: string }>('', 'POST', {
    name: 'Launch stub token',
    workflowIds: [],
    expiresInDays: 7,
  });
  expect(issued.key.startsWith('steel_stg_')).toBe(true);

  // Stripe / billing — no charge
  expect(localBillingResult('checkout').notice).toMatch(/no Stripe charge/i);
  expect(localBillingResult('portal').notice).toMatch(/staging login-off/i);
  expect(localBillingResult('onboarding').notice).toMatch(/no Stripe customer session/i);
  expect(localBillingResult('onboarding').url).toBeUndefined();

  // Observability ops stubs (same bodies authenticatedFetch serves on 401)
  expect(localObservabilityJson('/api/observability/traffic')).toEqual({
    source: 'staging-local',
    exchanges: [],
  });
  expect(localObservabilityJson('/api/observability/usage')).toEqual({
    source: 'staging-local',
    conversations: [],
  });
  expect(localObservabilityJson('/api/observability/events')).toEqual({
    source: 'staging-local',
    events: [],
  });
  expect(localObservabilityJson('/api/observability/agent-runs')).toEqual({
    agents: [],
    source: 'staging-local',
  });

  // Eval monitor samples
  const evalRows = localEvaluationTransactions();
  expect(evalRows[0].provider).toBe('staging-local');
  expect(evalRows[0].task_id).toBe('staging-walkthrough');

  // Settings deep links: provider / database / API keys / billing
  expect(settingsSectionFromLocation({ pathname: '/settings', search: '?section=ai', hash: '' })).toBe('ai');
  expect(settingsSectionFromLocation({ pathname: '/settings', search: '?section=database', hash: '' })).toBe('database');
  expect(settingsSectionFromLocation({ pathname: '/app', search: '', hash: '#/api-keys' })).toBe('tokens');
  expect(settingsSectionFromLocation({ pathname: '/app', search: '', hash: '#/billing' })).toBe('billing');

  // authenticatedFetch rewrites observability 401s
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'Sign in to the workspace.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
  const traffic = await authenticatedFetch('/api/observability/traffic');
  expect(traffic.status).toBe(200);
  expect(await traffic.json()).toEqual({ source: 'staging-local', exchanges: [] });
});
