import { test, expect, vi } from 'vitest';
import { act, render, screen, cleanup } from '@testing-library/react';
import { RunMonitor } from './RunMonitor';
import { useGetRunQuery } from '../api/steelApi';

vi.mock('../api/steelApi', () => ({
  useGetRunQuery: vi.fn(() => ({ data: { run: { status: 'pending_approval' } } })),
}));
vi.mock('./ApprovalsInbox', () => ({ ApprovalsInbox: () => null }));

test('first-run approval is not described as running', () => {
  try {
    render(<RunMonitor runId="test" onTerminal={() => {}} />);
    expect(screen.getByText('Waiting for execution approval…')).toBeTruthy();
    expect(screen.queryByText('Running…')).toBeNull();
  } finally {
    cleanup();
  }
});

test('slows foreground polling for long runs and stops when the run finishes', () => {
  const query = vi.mocked(useGetRunQuery);
  const callback = vi.fn();
  const update = (status: string) => query.mockReturnValue({
    data: { run: { status } }, refetch: vi.fn(),
  } as ReturnType<typeof useGetRunQuery>);
  vi.useFakeTimers();
  try {
    update('running');
    const view = render(<RunMonitor runId="test" onTerminal={callback} />);
    const active = { skipPollingIfUnfocused: true, refetchOnFocus: true, refetchOnReconnect: true };
    expect(query).toHaveBeenLastCalledWith('test', { ...active, pollingInterval: 2_000 });
    act(() => vi.advanceTimersByTime(30_000));
    expect(query).toHaveBeenLastCalledWith('test', { ...active, pollingInterval: 15_000 });
    update('sealed');
    view.rerender(<RunMonitor runId="test" onTerminal={callback} />);
    expect(callback).toHaveBeenCalledExactlyOnceWith('test');
    expect(query).toHaveBeenLastCalledWith('test', {
      pollingInterval: 0, skipPollingIfUnfocused: true, refetchOnFocus: false, refetchOnReconnect: false,
    });
  } finally {
    cleanup();
    vi.useRealTimers();
  }
});
