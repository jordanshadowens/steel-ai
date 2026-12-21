import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const runs = [
  {
    run_id: 'wf-cost-1',
    workflow_id: 'inventory',
    version: 2,
    status: 'sealed',
    created_at: '2026-12-19T00:00:00Z',
    verification: { status: 'verified_success' },
    cost_usd: 0.04,
    first_answer_ms: 420,
  },
  {
    run_id: 'wf-missing-metrics',
    workflow_id: 'inventory',
    version: 1,
    status: 'sealed',
    created_at: '2026-12-18T00:00:00Z',
  },
];

vi.mock('../api/steelApi', () => ({
  useListRunsQuery: () => ({ data: { runs }, isError: false, isLoading: false, refetch: vi.fn() }),
  useListWorkflowsQuery: () => ({ data: { workflows: [{ workflow_id: 'inventory', name: 'Inventory' }] } }),
}));

vi.mock('./runtimeTimeline', () => ({
  useRuntimeTimeline: () => ({ events: [], loading: false, error: false, retry: vi.fn(), canPage: false }),
}));

vi.mock('./evaluationTransactionsApi', async () => {
  const actual = await vi.importActual<typeof import('./evaluationTransactionsApi')>('./evaluationTransactionsApi');
  return { ...actual, fetchEvaluationTransactions: vi.fn() };
});

vi.mock('./productionEvidence', async () => {
  const actual = await vi.importActual<typeof import('./productionEvidence')>('./productionEvidence');
  return { ...actual, loadProductionCatalog: vi.fn() };
});

vi.mock('./AuditTrail', () => ({ AuditTrail: () => <div>Audit trail panel</div> }));
vi.mock('./TrafficLog', () => ({ TrafficLog: () => <div>Traffic panel</div> }));
vi.mock('./UsageMeter', () => ({ UsageMeter: () => <div>Usage panel</div> }));
vi.mock('./AgentActivity', () => ({ AgentActivity: () => <div>Agent activity panel</div> }));
vi.mock('./AgentLogs', () => ({ AgentLogs: () => <div>Logs panel</div> }));
vi.mock('./AgentMetrics', () => ({ AgentMetrics: () => <div>Metrics panel</div> }));
vi.mock('./AgentEvaluations', () => ({ AgentEvaluations: () => <div>Agent evaluations panel</div> }));

import { fetchEvaluationTransactions } from './evaluationTransactionsApi';
import { loadProductionCatalog } from './productionEvidence';
import { Observability } from './Observability';

const stagingTransaction = {
  id: 1,
  created_ms: Date.parse('2026-12-19T00:00:00.000Z'),
  task_id: 'run-977d7ffc-infra-inventory-01',
  role: 'infra',
  provider: 'cursor',
  model: 'default',
  time_ms: 200186,
  first_answer_ms: 1849,
  cost_usd: null,
  matched_slug: null,
  matched_name: null,
  mean_time_to_first_answer_token_seconds: null,
  mean_output_tokens_per_second: null,
  reference_cost_per_task: null,
  prompt: 'Inventory staging.',
  response: 'Inventory complete.',
  input_tokens: 977106,
  output_tokens: 33565,
  cache_read_tokens: 864640,
  context_tokens: 1841746,
  context_window: null,
};

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  vi.mocked(fetchEvaluationTransactions).mockReset();
  vi.mocked(loadProductionCatalog).mockReset();
});

it('finds a known staging task_id and opens agent runs with that transaction selected', async () => {
  vi.mocked(fetchEvaluationTransactions).mockResolvedValue([stagingTransaction]);
  vi.mocked(loadProductionCatalog).mockResolvedValue({ runs: [], agents: [], traffic: [], usage: [], failedSources: [] });
  window.history.replaceState(null, '', '/observability?view=eval-monitor');
  render(<Observability />);

  fireEvent.change(screen.getByLabelText('Find a run, execution, or task'), {
    target: { value: 'run-977d7ffc-infra-inventory-01' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Find' }));

  const details = await screen.findByLabelText('Run details');
  expect(screen.getByRole('heading', { name: 'Agent runs' })).toBeTruthy();
  expect(within(details).getByRole('heading', { name: 'cursor · default' })).toBeTruthy();
  expect(within(details).getByText('Inventory staging.')).toBeTruthy();
  expect(window.location.search).toContain('task=run-977d7ffc-infra-inventory-01');
});

it('shows reverse eval links on workflow runs when a matching transaction exists', async () => {
  vi.mocked(fetchEvaluationTransactions).mockResolvedValue([{ ...stagingTransaction, task_id: 'wf-cost-1' }]);
  vi.mocked(loadProductionCatalog).mockResolvedValue({ runs, agents: [], traffic: [], usage: [], failedSources: [] });
  window.history.replaceState(null, '', '/observability?view=workflow-runs');
  render(<Observability />);

  const table = await screen.findByRole('table', { name: 'Workflow history' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Open eval transaction' })).toBeTruthy());
  const matched = [...table.querySelectorAll('tr')].find(row => row.textContent?.includes('wf-cost-1'));
  const unmatched = [...table.querySelectorAll('tr')].find(row => row.textContent?.includes('wf-missing-metrics'));
  expect(matched?.textContent).toContain('Open eval transaction');
  expect(unmatched?.textContent).toContain('—');
  expect(unmatched?.textContent).not.toContain('Open eval transaction');

  fireEvent.click(screen.getByRole('button', { name: 'Open eval transaction' }));
  expect(window.location.search).toContain('view=eval-monitor');
  expect(window.location.search).toContain('task=wf-cost-1');
});

it('shows verification, cost, and latency on workflow run rows and leaves missing values blank', async () => {
  vi.mocked(fetchEvaluationTransactions).mockResolvedValue([]);
  vi.mocked(loadProductionCatalog).mockResolvedValue({ runs, agents: [], traffic: [], usage: [], failedSources: [] });
  window.history.replaceState(null, '', '/observability?view=workflow-runs');
  render(<Observability />);

  const table = await screen.findByRole('table', { name: 'Workflow history' });
  expect(table.textContent).toContain('Verified success');
  expect(table.textContent).toContain('$0.04');
  expect(table.textContent).toContain('420 ms');
  const missing = [...table.querySelectorAll('tr')].find(row => row.textContent?.includes('wf-missing-metrics'));
  expect(missing?.textContent).toContain('—');
});
