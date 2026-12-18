import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AuditTrail } from './AuditTrail';

vi.mock('./agentActivityApi', () => ({
  useListAgentRunsQuery: () => ({ isFetching: false, isError: true, currentData: undefined, refetch: vi.fn() }),
  useGetAgentStepsQuery: () => ({ currentData: undefined }),
}));

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

it('renders a trail-first audit feed with filters, chips, drawer, and CSV export', () => {
  window.history.replaceState(null, '', '/?obsDemo=1');
  const openAgent = vi.fn();
  const openWorkflow = vi.fn();
  render(<AuditTrail openAgent={openAgent} openWorkflow={openWorkflow} />);

  expect(screen.getByRole('heading', { name: 'Audit trail' })).toBeTruthy();
  expect(screen.getByLabelText('Audit trail filters')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Export CSV' })).toBeTruthy();
  expect(screen.getByText('Observability · Developer')).toBeTruthy();

  const feed = screen.getByRole('region', { name: 'Audit events' });
  expect(within(feed).getByText('Read audit logs')).toBeTruthy();

  fireEvent.click(within(feed).getByRole('button', { name: /Read audit logs/i }));
  expect(screen.getByLabelText('Event detail')).toBeTruthy();
  expect(screen.getByText('Scanning the last 15 minutes of auth events.')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Open execution' }));
  expect(openAgent).toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'tool_use' } });
  expect(within(feed).queryByText('Classify findings')).toBeNull();
});
