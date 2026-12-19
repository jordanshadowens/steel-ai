import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { EvaluationTransaction } from './evaluationTransactionsApi';
import { AuditTrail } from './AuditTrail';

const { evalState } = vi.hoisted(() => ({
  evalState: { transactions: [] as EvaluationTransaction[] },
}));

vi.mock('./agentActivityApi', () => ({
  useListAgentRunsQuery: () => ({ isFetching: false, isError: true, currentData: undefined, refetch: vi.fn() }),
  useGetAgentStepsQuery: () => ({ currentData: undefined }),
}));

vi.mock('./useEvaluationTransactions', () => ({
  useEvaluationTransactions: () => evalState.transactions,
}));

afterEach(() => {
  cleanup();
  evalState.transactions = [];
  window.history.replaceState(null, '', '/');
});

const unmatchedTransaction: EvaluationTransaction = {
  id: 4,
  created_ms: 1,
  task_id: 'unrelated-task',
  role: 'infra',
  provider: 'cursor',
  model: 'default',
  time_ms: 10,
  first_answer_ms: 5,
  cost_usd: null,
  matched_slug: null,
  matched_name: null,
  mean_time_to_first_answer_token_seconds: null,
  mean_output_tokens_per_second: null,
  reference_cost_per_task: null,
  prompt: 'p',
  response: 'r',
};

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

it('shows a reverse eval link for a matching audit event and hides it when unmatched', () => {
  window.history.replaceState(null, '', '/?obsDemo=1');
  const openEval = vi.fn();
  evalState.transactions = [{ ...unmatchedTransaction, task_id: 'sec-run-88' }];
  const { rerender } = render(
    <AuditTrail openAgent={vi.fn()} openWorkflow={vi.fn()} openEval={openEval} />,
  );

  const feed = screen.getByRole('region', { name: 'Audit events' });
  fireEvent.click(within(feed).getByRole('button', { name: /Read audit logs/i }));
  fireEvent.click(screen.getByRole('button', { name: 'Open eval transaction' }));
  expect(openEval).toHaveBeenCalledWith('sec-run-88');

  evalState.transactions = [unmatchedTransaction];
  rerender(<AuditTrail openAgent={vi.fn()} openWorkflow={vi.fn()} openEval={openEval} />);
  fireEvent.click(within(screen.getByRole('region', { name: 'Audit events' })).getByRole('button', { name: /Read audit logs/i }));
  expect(screen.queryByRole('button', { name: 'Open eval transaction' })).toBeNull();
});
