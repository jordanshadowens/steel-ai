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

import { fetchEvaluationTransactions } from './evaluationTransactionsApi';
import { loadProductionCatalog } from './productionEvidence';
import { EvaluationMonitor } from './EvaluationMonitor';

const SAMPLE = {
  transactions: [
    {
      id: 11,
      created_ms: Date.parse('2026-12-18T15:00:00.000Z'),
      task_id: 'latency-probe',
      role: 'assistant',
      provider: 'openai',
      model: 'gpt-test',
      time_ms: 1800,
      first_answer_ms: 420,
      cost_usd: 0.0125,
      matched_slug: 'gpt-test',
      matched_name: 'GPT Test',
      mean_time_to_first_answer_token_seconds: 0.35,
      mean_output_tokens_per_second: 48.2,
      reference_cost_per_task: 0.02,
      prompt: 'Summarize the staging incident.',
      response: 'Latency increased after the deploy.',
      input_tokens: 1200,
      output_tokens: 340,
      cache_read_tokens: 80,
      context_tokens: 1540,
      context_window: 128000,
    },
    {
      id: 12,
      created_ms: Date.parse('2026-12-18T15:05:00.000Z'),
      task_id: 'cost-probe',
      role: 'reviewer',
      provider: 'anthropic',
      model: 'claude-test',
      time_ms: 2400,
      first_answer_ms: 680,
      cost_usd: 0.031,
      matched_slug: null,
      matched_name: null,
      mean_time_to_first_answer_token_seconds: null,
      mean_output_tokens_per_second: null,
      reference_cost_per_task: null,
      prompt: 'Estimate spend.',
      response: 'Cost rose 12%.',
    },
  ],
};

const EMPTY_CATALOG = { runs: [], agents: [], traffic: [], usage: [], failedSources: [] };

const STAGING = {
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
  vi.mocked(fetchEvaluationTransactions).mockReset();
  vi.mocked(loadProductionCatalog).mockReset();
  window.history.replaceState(null, '', '/');
});

it('loads evaluation transactions and shows comparison details', async () => {
  vi.mocked(fetchEvaluationTransactions).mockResolvedValue(SAMPLE.transactions);
  vi.mocked(loadProductionCatalog).mockResolvedValue(EMPTY_CATALOG);

  render(<EvaluationMonitor />);

  expect(screen.getByRole('status').textContent).toContain('Loading transactions…');
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Evaluation transactions' })).toBeTruthy());
  expect(screen.getByRole('heading', { name: 'openai · gpt-test' })).toBeTruthy();
  expect(screen.getByText('Summarize the staging incident.')).toBeTruthy();
  expect(screen.getByText('Latency increased after the deploy.')).toBeTruthy();
  expect(screen.getByLabelText('Cost versus leaderboard')).toBeTruthy();
  expect(screen.getByLabelText('Token usage').textContent).toContain('1,200');

  const table = screen.getByRole('table', { name: 'Evaluation transactions' });
  fireEvent.click(within(table).getByText('anthropic'));
  expect(screen.getByRole('heading', { name: 'anthropic · claude-test' })).toBeTruthy();
  expect(screen.getByText('Estimate spend.')).toBeTruthy();
  expect(screen.getByText(/Unmatched — no leaderboard reference/)).toBeTruthy();
  expect(screen.queryByLabelText('Cost versus leaderboard')).toBeNull();
  expect(fetchEvaluationTransactions).toHaveBeenCalled();
});

it('surfaces a load failure without dropping the monitor shell', async () => {
  vi.mocked(fetchEvaluationTransactions).mockRejectedValue(new Error('Could not load transactions'));
  vi.mocked(loadProductionCatalog).mockResolvedValue(EMPTY_CATALOG);
  render(<EvaluationMonitor />);
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Could not load transactions'));
  expect(screen.getByRole('heading', { name: 'Evaluation transactions' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
});

it('renders unmatched staging transactions with tokens, missing cost, and Not linked evidence', async () => {
  vi.mocked(fetchEvaluationTransactions).mockResolvedValue([STAGING]);
  vi.mocked(loadProductionCatalog).mockResolvedValue(EMPTY_CATALOG);
  render(<EvaluationMonitor />);

  await waitFor(() => expect(screen.getByRole('heading', { name: 'cursor · default' })).toBeTruthy());
  expect(screen.getAllByText('Unmatched').length).toBeGreaterThan(0);
  expect(screen.getByText(/Unmatched — no leaderboard reference/)).toBeTruthy();
  expect(screen.queryByLabelText('Cost versus leaderboard')).toBeNull();
  expect(screen.getByLabelText('Run versus leaderboard').textContent).toContain('—');
  expect(screen.getByLabelText('Token usage').textContent).toContain('977,106');
  expect(screen.getByLabelText('Token usage').textContent).toContain('33,565');
  expect(screen.getByLabelText('Token usage').textContent).toContain('864,640');
  expect(screen.getByLabelText('Token usage').textContent).toContain('1,841,746');
  expect(screen.getByLabelText('Related production evidence').textContent).toContain('Not linked');
  expect(screen.getByLabelText('Related production evidence').textContent).toContain('run-977d7ffc-infra-inventory-01');
  expect(screen.getByText('Inventory staging.')).toBeTruthy();
  expect(screen.getByText('Inventory complete.')).toBeTruthy();
});

it('opens matching production evidence from a selected transaction', async () => {
  vi.mocked(fetchEvaluationTransactions).mockResolvedValue([
    { ...STAGING, task_id: 'wf-run-9' },
  ]);
  vi.mocked(loadProductionCatalog).mockResolvedValue({
    runs: [{ run_id: 'wf-run-9', workflow_id: 'inventory', version: 1, status: 'sealed' }],
    agents: [{
      id: 'security',
      name: 'Security Agent',
      runs: [{ id: 'wf-run-9', agentId: 'security', timestamp: '2026-12-19T00:00:00Z', status: 'succeeded' }],
    }],
    traffic: [],
    usage: [],
    failedSources: [],
  });
  render(<EvaluationMonitor />);

  await waitFor(() => expect(screen.getByRole('button', { name: 'Open workflow run wf-run-9' })).toBeTruthy());
  expect(screen.getByRole('button', { name: 'Open execution wf-run-9' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Open workflow run wf-run-9' }));
  expect(window.location.search).toContain('run=wf-run-9');
});

it('filters evaluation transactions by provider, model, role, task, and match state', async () => {
  vi.mocked(fetchEvaluationTransactions).mockResolvedValue(SAMPLE.transactions);
  vi.mocked(loadProductionCatalog).mockResolvedValue(EMPTY_CATALOG);
  render(<EvaluationMonitor />);
  await waitFor(() => expect(screen.getByRole('table', { name: 'Evaluation transactions' })).toBeTruthy());

  fireEvent.change(screen.getByLabelText('Match'), { target: { value: 'unmatched' } });
  const table = screen.getByRole('table', { name: 'Evaluation transactions' });
  expect(within(table).queryByText('openai')).toBeNull();
  expect(within(table).getByText('anthropic')).toBeTruthy();

  fireEvent.change(screen.getByLabelText('Match'), { target: { value: '' } });
  fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'openai' } });
  expect(within(screen.getByRole('table', { name: 'Evaluation transactions' })).getByText('openai')).toBeTruthy();
  expect(within(screen.getByRole('table', { name: 'Evaluation transactions' })).queryByText('anthropic')).toBeNull();
});

it('shows unavailable evidence and retries after a failed catalog lookup', async () => {
  vi.mocked(fetchEvaluationTransactions).mockResolvedValue([STAGING]);
  vi.mocked(loadProductionCatalog)
    .mockResolvedValueOnce({
      runs: [],
      agents: [],
      traffic: [],
      usage: [],
      failedSources: ['runs', 'agents', 'traffic', 'usage'],
    })
    .mockResolvedValueOnce(EMPTY_CATALOG);

  render(<EvaluationMonitor />);
  await waitFor(() => expect(screen.getByRole('heading', { name: 'cursor · default' })).toBeTruthy());

  const evidence = screen.getByLabelText('Related production evidence');
  await waitFor(() => expect(evidence.textContent).toContain('Production evidence unavailable'));
  expect(evidence.textContent).not.toContain('Not linked');

  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(evidence.textContent).toContain('Not linked'));
  expect(evidence.textContent).toContain('run-977d7ffc-infra-inventory-01');
  expect(evidence.textContent).not.toContain('Production evidence unavailable');
  expect(loadProductionCatalog).toHaveBeenCalledTimes(2);
});

it('treats a rejected catalog load as unavailable rather than Not linked', async () => {
  vi.mocked(fetchEvaluationTransactions).mockResolvedValue([STAGING]);
  vi.mocked(loadProductionCatalog).mockRejectedValue(new Error('unavailable'));

  render(<EvaluationMonitor />);
  await waitFor(() => expect(screen.getByRole('heading', { name: 'cursor · default' })).toBeTruthy());
  await waitFor(() => expect(screen.getByLabelText('Related production evidence').textContent)
    .toContain('Production evidence unavailable'));
  expect(screen.getByLabelText('Related production evidence').textContent).not.toContain('Not linked');
  expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
});

it('selects the transaction named by the Observability task query', async () => {
  vi.mocked(fetchEvaluationTransactions).mockResolvedValue([SAMPLE.transactions[0], STAGING]);
  vi.mocked(loadProductionCatalog).mockResolvedValue(EMPTY_CATALOG);
  window.history.replaceState(null, '', '/observability?view=eval-monitor&task=run-977d7ffc-infra-inventory-01');
  render(<EvaluationMonitor />);
  await waitFor(() => expect(screen.getByRole('heading', { name: 'cursor · default' })).toBeTruthy());
  expect(screen.getByText('Inventory staging.')).toBeTruthy();
});
