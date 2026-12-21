import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./evaluationTransactionsApi', async () => {
  const actual = await vi.importActual<typeof import('./evaluationTransactionsApi')>('./evaluationTransactionsApi');
  return { ...actual, fetchEvaluationTransactions: vi.fn() };
});

vi.mock('./productionEvidence', async () => {
  const actual = await vi.importActual<typeof import('./productionEvidence')>('./productionEvidence');
  return { ...actual, loadProductionCatalog: vi.fn() };
});

import { fetchEvaluationTransactions, type EvaluationTransaction } from './evaluationTransactionsApi';
import { loadProductionCatalog } from './productionEvidence';
import { EvaluationMonitor } from './EvaluationMonitor';

const EMPTY_CATALOG = { runs: [], agents: [], traffic: [], usage: [], failedSources: [] };
const STAGING: EvaluationTransaction = {
  id: 1,
  created_ms: Date.parse('2026-12-19T00:00:00.000Z'),
  task_id: 'run-infra-01',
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

const NAMED: EvaluationTransaction = {
  ...STAGING,
  id: 2,
  created_ms: Date.parse('2026-12-19T00:05:00.000Z'),
  task_id: 'latency-probe',
  role: 'coding',
  provider: 'openai',
  model: 'gpt-test',
  time_ms: 1800,
  cost_usd: 0.0125,
  prompt: 'Summarize the staging incident.',
  response: 'Latency increased after the deploy.',
  input_tokens: 1200,
  output_tokens: 340,
  cache_read_tokens: 80,
  context_tokens: null,
};

const NO_USAGE: EvaluationTransaction = {
  ...STAGING,
  id: 3,
  created_ms: Date.parse('2026-12-19T00:10:00.000Z'),
  role: 'tester',
  task_id: 'failed-run',
  prompt: 'Test the workflow.',
  response: '',
  time_ms: 125,
  input_tokens: 0,
  output_tokens: 0,
  cache_read_tokens: 0,
  context_tokens: 0,
};

function table() {
  return screen.getByRole('table', { name: 'Agent run transactions' });
}

afterEach(() => {
  cleanup();
  vi.mocked(fetchEvaluationTransactions).mockReset();
  vi.mocked(loadProductionCatalog).mockReset();
  window.history.replaceState(null, '', '/');
});

it('shows input, response, usage, cost and total latency in the run table and charts each metric', async () => {
  vi.mocked(fetchEvaluationTransactions).mockResolvedValue([STAGING, NAMED]);
  vi.mocked(loadProductionCatalog).mockResolvedValue(EMPTY_CATALOG);
  render(<EvaluationMonitor />);

  await within(table()).findByText('Summarize the staging incident.');
  expect(within(table()).getByText('Latency increased after the deploy.')).toBeTruthy();
  expect(within(table()).getByText('1,200')).toBeTruthy();
  expect(within(table()).getByText('340')).toBeTruthy();
  expect(within(table()).getByText('1,540')).toBeTruthy();
  expect(within(table()).getByText('$0.0125')).toBeTruthy();
  expect(within(table()).getByText('1.8 s')).toBeTruthy();
  expect(screen.getByRole('img', { name: 'Estimated cost by agent over time' }).querySelectorAll('circle')).toHaveLength(2);
  expect(screen.getByRole('img', { name: 'Total tokens by agent over time' }).querySelectorAll('circle')).toHaveLength(2);
  expect(screen.getByRole('img', { name: 'Latency by agent over time' }).querySelectorAll('circle')).toHaveLength(2);
  expect(screen.getByLabelText('Agents').textContent).toContain('Infrastructure agent');
  expect(fetchEvaluationTransactions).toHaveBeenCalledWith(expect.any(AbortSignal), { allowWalkthrough: false });

  fireEvent.click(screen.getByRole('button', { name: 'Open run latency-probe' }));
  const details = screen.getByLabelText('Run details');
  expect(within(details).getByText('Summarize the staging incident.')).toBeTruthy();
  expect(within(details).getByText('Latency increased after the deploy.')).toBeTruthy();
  await waitFor(() => expect(within(details).getByText('No linked workflow.')).toBeTruthy());
  fireEvent.click(within(details).getByRole('button', { name: 'Close details' }));
  expect(screen.queryByLabelText('Run details')).toBeNull();
});

it('prices default Cursor runs using the reference rates and omits absent usage from the trends', async () => {
  vi.mocked(fetchEvaluationTransactions).mockResolvedValue([STAGING, NO_USAGE]);
  render(<EvaluationMonitor />);
  const estimated = await within(table()).findByText('≈$2.587922');
  expect(estimated.closest('td')?.title).toContain('Grok 4.7 standard reference');
  expect(within(table()).getByText('1,841,746')).toBeTruthy();
  expect(within(table()).getByText('1,875,311')).toBeTruthy();

  const missing = within(table()).getByRole('button', { name: 'Open run failed-run' }).closest('tr')!;
  const metrics = [...missing.querySelectorAll('td')].slice(4).map(cell => cell.textContent);
  expect(metrics).toEqual(['—', '—', '—', '—', '125 ms']);
  expect(screen.getByRole('img', { name: 'Estimated cost by agent over time' }).querySelectorAll('circle')).toHaveLength(1);
  expect(screen.getByRole('img', { name: 'Total tokens by agent over time' }).querySelectorAll('circle')).toHaveLength(1);
  expect(screen.getByRole('img', { name: 'Latency by agent over time' }).querySelectorAll('circle')).toHaveLength(2);
  fireEvent.click(screen.getByLabelText('With token usage'));
  expect(within(table()).queryByRole('button', { name: 'Open run failed-run' })).toBeNull();
  expect(screen.getByRole('img', { name: 'Latency by agent over time' }).querySelectorAll('circle')).toHaveLength(1);
});

it('filters runs by agent, model, search and time range and updates the charts', async () => {
  vi.mocked(fetchEvaluationTransactions).mockResolvedValue([
    { ...NAMED, created_ms: Date.now() - 60_000 },
    { ...STAGING, created_ms: Date.now() - 8 * 24 * 60 * 60 * 1000 },
  ]);
  render(<EvaluationMonitor />);
  await within(table()).findByText('Inventory staging.');
  fireEvent.change(screen.getByLabelText('Agent'), { target: { value: 'infra' } });
  expect(within(table()).queryByText('Summarize the staging incident.')).toBeNull();
  expect(screen.getByLabelText('Agents').textContent).toBe('Infrastructure agent');

  fireEvent.change(screen.getByLabelText('Agent'), { target: { value: '' } });
  fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'gpt-test' } });
  expect(within(table()).queryByText('Inventory staging.')).toBeNull();
  fireEvent.change(screen.getByLabelText('Model'), { target: { value: '' } });

  fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'inventory complete' } });
  expect(within(table()).getByText('Inventory staging.')).toBeTruthy();
  expect(within(table()).queryByText('Summarize the staging incident.')).toBeNull();
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: '' } });

  fireEvent.change(screen.getByLabelText('Time range'), { target: { value: '7d' } });
  expect(within(table()).queryByText('Inventory staging.')).toBeNull();
  expect(within(table()).getByText('Summarize the staging incident.')).toBeTruthy();
});

it('paginates the table while charting all the filtered runs', async () => {
  const rows = Array.from({ length: 12 }, (_, index) => ({
    ...STAGING, id: index, task_id: 'run-' + index, created_ms: STAGING.created_ms + index * 1000,
  }));
  vi.mocked(fetchEvaluationTransactions).mockResolvedValue(rows);
  render(<EvaluationMonitor />);
  await within(table()).findByRole('button', { name: 'Open run run-11' });
  expect(table().querySelectorAll('tbody tr[aria-selected]')).toHaveLength(10);
  expect(screen.getByRole('img', { name: 'Total tokens by agent over time' }).querySelectorAll('circle')).toHaveLength(12);
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(table().querySelectorAll('tbody tr[aria-selected]')).toHaveLength(2);
  expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'run-11' } });
  expect(within(table()).getByRole('button', { name: 'Open run run-11' })).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Previous' }) as HTMLButtonElement).disabled).toBe(true);
});

it('shows load errors and retries without supplying walkthrough values', async () => {
  vi.mocked(fetchEvaluationTransactions)
    .mockRejectedValueOnce(new Error('Could not load transactions'))
    .mockResolvedValueOnce([STAGING]);
  render(<EvaluationMonitor />);
  await screen.findByRole('alert');
  expect(screen.getByRole('alert').textContent).toContain('Could not load transactions');
  expect(within(table()).getByText('No agent runs recorded yet.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await within(table()).findByText('Inventory staging.');
  expect(screen.queryByRole('alert')).toBeNull();
});

it('preserves task deep links and opens recorded production evidence from expanded details', async () => {
  vi.mocked(fetchEvaluationTransactions).mockResolvedValue([{ ...STAGING, task_id: 'wf-run-9' }, NAMED]);
  vi.mocked(loadProductionCatalog).mockResolvedValue({
    runs: [{ run_id: 'wf-run-9', workflow_id: 'inventory', version: 1, status: 'sealed' }],
    agents: [{ id: 'security', name: 'Security Agent', runs: [{ id: 'wf-run-9', agentId: 'security', timestamp: '2026-12-19T00:00:00Z', status: 'succeeded' }] }],
    traffic: [], usage: [], failedSources: [],
  });
  window.history.replaceState(null, '', '/observability?view=eval-monitor&task=wf-run-9');
  render(<EvaluationMonitor />);
  const details = await screen.findByLabelText('Run details');
  expect(within(details).getByText('Inventory staging.')).toBeTruthy();
  const openWorkflow = await within(details).findByRole('button', { name: 'Open workflow run wf-run-9' });
  expect(within(details).getByRole('button', { name: 'Open execution wf-run-9' })).toBeTruthy();
  fireEvent.click(openWorkflow);
  expect(window.location.search).toContain('run=wf-run-9');
});

it('keeps a retry available for a failed production evidence lookup', async () => {
  vi.mocked(fetchEvaluationTransactions).mockResolvedValue([STAGING]);
  vi.mocked(loadProductionCatalog).mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce(EMPTY_CATALOG);
  render(<EvaluationMonitor />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open run run-infra-01' }));
  const evidence = screen.getByLabelText('Related production evidence');
  await waitFor(() => expect(evidence.textContent).toContain('Production evidence unavailable'));
  fireEvent.click(within(evidence).getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(evidence.textContent).toContain('No linked workflow.'));
  expect(loadProductionCatalog).toHaveBeenCalledTimes(2);
});
