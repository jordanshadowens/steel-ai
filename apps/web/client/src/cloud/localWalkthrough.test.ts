import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { configureRuntime, endAccount } from '../auth/session';
import {
  isLocalWalkthrough,
  localBillingResult,
  localConnectionRequest,
  localEvaluationTransactions,
  localKeyRequest,
  localObservabilityJson,
  resetLocalWalkthroughState,
} from './localWalkthrough';

beforeEach(() => {
  resetLocalWalkthroughState();
  configureRuntime({ mode: 'local' });
});

afterEach(() => {
  resetLocalWalkthroughState();
  endAccount();
  vi.restoreAllMocks();
});

it('treats mode=local as the staging walkthrough', () => {
  expect(isLocalWalkthrough()).toBe(true);
  configureRuntime({
    mode: 'account',
    firebase: { apiKey: 'k', projectId: 'p', authDomain: 'a' },
  });
  expect(isLocalWalkthrough()).toBe(false);
});

it('configures provider and database connections without sign-in', async () => {
  await localConnectionRequest('/ai', 'PUT', {
    baseUrl: 'https://provider.example/v1',
    model: 'gpt-test',
    apiKey: 'sk-test',
  });
  await localConnectionRequest('/database', 'PUT', {
    host: 'db.example.com',
    port: 5432,
    database: 'steel',
    user: 'steel',
    password: 'secret',
  });
  const status = await localConnectionRequest<{
    ai: { baseUrl: string; model: string } | null;
    database: { host?: string } | null;
  }>('', 'GET');
  expect(status.ai?.model).toBe('gpt-test');
  expect(status.database?.host).toBe('db.example.com');
  await localConnectionRequest('/ai', 'POST', { baseUrl: 'https://provider.example/v1', model: 'gpt-test' });
});

it('creates listable staging API tokens without sign-in', async () => {
  const issued = await localKeyRequest<{ id: string; key: string; name?: string }>('', 'POST', {
    name: 'Walkthrough token',
    workflowIds: [],
    expiresInDays: 7,
  });
  expect(issued.key.startsWith('steel_stg_')).toBe(true);
  const listed = await localKeyRequest<{ keys: { id: string }[] }>('', 'GET');
  expect(listed.keys.some((item) => item.id === issued.id)).toBe(true);
});

it('returns staging billing notices instead of requiring sign-in', () => {
  expect(localBillingResult('checkout').notice).toMatch(/no Stripe charge/i);
  expect(localBillingResult('portal').notice).toMatch(/staging login-off/i);
  expect(localBillingResult('onboarding').notice).toMatch(/no Stripe customer session/i);
  expect(localBillingResult('checkout').url).toBeUndefined();
  expect(localBillingResult('onboarding').url).toBeUndefined();
});

it('creates walkthrough tokens with empty workflow scope', async () => {
  const issued = await localKeyRequest<{ workflowIds?: string[]; key: string }>('', 'POST', {
    name: 'Empty scope',
    workflowIds: [],
    expiresInDays: 7,
  });
  expect(issued.key.startsWith('steel_stg_')).toBe(true);
  expect(issued.workflowIds ?? []).toEqual([]);
});

it('provides evaluation sample rows for the local walkthrough', () => {
  const rows = localEvaluationTransactions();
  expect(rows.length).toBeGreaterThan(0);
  expect(rows[0].provider).toBe('staging-local');
});

it('provides empty observability stubs matching portal residual-401 walkthrough paths', () => {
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
});
