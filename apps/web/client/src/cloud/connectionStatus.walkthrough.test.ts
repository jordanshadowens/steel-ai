import { afterEach, beforeEach, expect, it } from 'vitest';
import { configureRuntime, endAccount } from '../auth/session';
import { connectionRequest } from './connectionStatus';
import { resetLocalWalkthroughState } from './localWalkthrough';

beforeEach(() => {
  resetLocalWalkthroughState();
  configureRuntime({ mode: 'local' });
});

afterEach(() => {
  resetLocalWalkthroughState();
  endAccount();
});

it('loads and saves connections in local walkthrough without sign-in', async () => {
  const empty = await connectionRequest<{ ai: null; database: null }>();
  expect(empty.ai).toBeNull();
  expect(empty.database).toBeNull();

  await connectionRequest('/ai', 'PUT', {
    baseUrl: 'https://provider.example/v1',
    model: 'walkthrough-model',
    apiKey: 'sk-walk',
  });
  const status = await connectionRequest<{ ai: { model: string } | null }>();
  expect(status.ai?.model).toBe('walkthrough-model');
});
