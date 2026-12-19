import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const getRunState = vi.hoisted(() => ({
  data: { run: { status: 'pending_approval', current_step: null as string | null } },
}));

vi.mock('../api/steelApi', () => ({
  useGetRunQuery: () => ({ data: getRunState.data, isLoading: false, isError: false }),
}));
vi.mock('./ApprovalsInbox', () => ({ ApprovalsInbox: () => null }));

import { RunMonitor } from './RunMonitor';

afterEach(() => {
  cleanup();
  getRunState.data = { run: { status: 'pending_approval', current_step: null } };
});

test('first-run approval is not described as running', () => {
  render(<RunMonitor runId="test" onTerminal={() => {}} />);
  expect(screen.getByText('Waiting for execution approval…')).toBeTruthy();
  expect(screen.queryByText('Running…')).toBeNull();
});

test('hub-stuck local_running shows boundary warning instead of Running…', () => {
  getRunState.data = { run: { status: 'local_running', current_step: 'hub' } };
  render(<RunMonitor runId="hub-stuck" onTerminal={() => {}} />);
  // runStatusLabel(local_running) => "Running"; current_step appends " · hub"
  expect(screen.getByText(/Running\s*·\s*hub/i)).toBeTruthy();
  expect(screen.getByText(/waiting on step “hub”/i)).toBeTruthy();
  expect(screen.queryByText('Running…')).toBeNull();
});
