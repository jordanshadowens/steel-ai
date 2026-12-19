import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../api/steelApi', () => ({
  useListRunsQuery: () => ({ data: { runs: [] }, isError: false, isLoading: false, refetch: vi.fn() }),
  useListWorkflowsQuery: () => ({ data: { workflows: [] } }),
}));

vi.mock('./AuditTrail', () => ({
  AuditTrail: () => <div>Audit trail panel</div>,
}));

vi.mock('./TrafficLog', () => ({
  TrafficLog: () => <div>Traffic panel</div>,
}));

vi.mock('./UsageMeter', () => ({
  UsageMeter: () => <div>Usage panel</div>,
}));

vi.mock('./AgentActivity', () => ({
  AgentActivity: () => <div>Agent activity panel</div>,
}));

vi.mock('./AgentLogs', () => ({
  AgentLogs: () => <div>Logs panel</div>,
}));

vi.mock('./AgentMetrics', () => ({
  AgentMetrics: () => <div>Metrics panel</div>,
}));

vi.mock('./AgentEvaluations', () => ({
  AgentEvaluations: () => <div>Agent evaluations panel</div>,
}));

vi.mock('./EvaluationMonitor', () => ({
  EvaluationMonitor: () => <div>Eval monitor panel</div>,
}));

import { Observability } from './Observability';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

it('keeps production activity views available beside the eval monitor', () => {
  render(<Observability />);

  const nav = screen.getByRole('navigation', { name: 'Observability views' });
  expect(nav).toBeTruthy();
  for (const label of [
    'Audit trail',
    'Traffic',
    'Usage',
    'Fleet',
    'Executions',
    'Workflow Runs',
    'Logs',
    'Metrics',
    'Evaluations',
    'Eval monitor',
  ]) {
    expect(screen.getByRole('button', { name: label })).toBeTruthy();
  }

  expect(screen.getByRole('search', { name: 'Find production or evaluation activity' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Evaluation', level: 1 })).toBeTruthy();
  expect(screen.getByText(/evaluation transactions and production activity/i)).toBeTruthy();
  // Default view is eval monitor (#23 landing); find form remains from #24.
  expect(screen.getByText('Eval monitor panel')).toBeTruthy();
  expect(screen.getByRole('group', { name: 'Evaluation' })).toBeTruthy();
  expect(screen.getByRole('group', { name: 'Production activity' })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Audit trail' }));
  expect(screen.getByText('Audit trail panel')).toBeTruthy();
  expect(screen.queryByText('Eval monitor panel')).toBeNull();

  // Operators can move across production activity without leaving Observability.
  fireEvent.click(screen.getByRole('button', { name: 'Traffic' }));
  expect(screen.getByText('Traffic panel')).toBeTruthy();
  expect(screen.queryByText('Audit trail panel')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Usage' }));
  expect(screen.getByText('Usage panel')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Evaluations' }));
  expect(screen.getByText('Agent evaluations panel')).toBeTruthy();
});

it('opens the eval monitor from view=transactions and view=eval-monitor query aliases', () => {
  window.history.replaceState(null, '', '/app/#/observability?view=transactions');
  const { unmount } = render(<Observability />);
  expect(screen.getByText('Eval monitor panel')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Eval monitor' }).getAttribute('aria-pressed')).toBe('true');
  unmount();

  window.history.replaceState(null, '', '/app/#/observability?view=eval-monitor');
  render(<Observability />);
  expect(screen.getByText('Eval monitor panel')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Audit trail' }).getAttribute('aria-pressed')).toBe('false');
});
