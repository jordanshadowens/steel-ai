import { cleanup, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { RunMonitor } from './RunMonitor';

type RunFixture = {
  status: string;
  current_step?: string | null;
};

const useGetRunQuery = vi.fn((_runId?: string, _opts?: unknown) => ({
  data: { run: { status: 'pending_approval' } as RunFixture },
}));

vi.mock('../api/steelApi', () => ({
  useGetRunQuery: (runId: string, opts?: unknown) => useGetRunQuery(runId, opts),
}));
vi.mock('./ApprovalsInbox', () => ({ ApprovalsInbox: () => null }));

test('first-run approval is not described as running', () => {
  try {
    useGetRunQuery.mockReturnValue({
      data: { run: { status: 'pending_approval' } },
    });
    render(<RunMonitor runId="test" onTerminal={() => {}} />);
    expect(screen.getByText('Waiting for execution approval…')).toBeTruthy();
    expect(screen.queryByText('Running…')).toBeNull();
  } finally {
    cleanup();
  }
});

test('surfaces unexpected hub waits past the sync seal path', () => {
  try {
    useGetRunQuery.mockReturnValue({
      data: { run: { status: 'local_running', current_step: 'hub' } },
    });
    render(<RunMonitor runId="stuck" onTerminal={() => {}} />);
    expect(screen.getByText(/waiting on step “hub”/i)).toBeTruthy();
    expect(screen.getByText(/16s QA observe/i)).toBeTruthy();
    expect(screen.queryByText('Running…')).toBeNull();
  } finally {
    cleanup();
  }
});
