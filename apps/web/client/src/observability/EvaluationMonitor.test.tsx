import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./evaluationTransactionsApi', () => ({
  fetchEvaluationTransactions: vi.fn(),
}));

import { fetchEvaluationTransactions } from './evaluationTransactionsApi';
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
    },
    {
      id: 12,
      created_ms: Date.parse('2026-12-18T15:05:00.000Z'),
      task_id: 'cost-probe',
      role: 'assistant',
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

afterEach(() => {
  cleanup();
  vi.mocked(fetchEvaluationTransactions).mockReset();
});

it('loads evaluation transactions and shows comparison details', async () => {
  vi.mocked(fetchEvaluationTransactions).mockResolvedValue(SAMPLE.transactions);

  render(<EvaluationMonitor />);

  expect(screen.getByRole('status').textContent).toContain('Loading transactions…');
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Evaluation transactions' })).toBeTruthy());
  expect(screen.getByRole('heading', { name: 'openai · gpt-test' })).toBeTruthy();
  expect(screen.getByText('Summarize the staging incident.')).toBeTruthy();
  expect(screen.getByText('Latency increased after the deploy.')).toBeTruthy();
  expect(screen.getByLabelText('Cost versus leaderboard')).toBeTruthy();

  const table = screen.getByRole('table', { name: 'Evaluation transactions' });
  fireEvent.click(within(table).getByText('anthropic'));
  expect(screen.getByRole('heading', { name: 'anthropic · claude-test' })).toBeTruthy();
  expect(screen.getByText('Estimate spend.')).toBeTruthy();
  expect(fetchEvaluationTransactions).toHaveBeenCalled();
});

it('surfaces a load failure without dropping the monitor shell', async () => {
  vi.mocked(fetchEvaluationTransactions).mockRejectedValue(new Error('Could not load transactions'));
  render(<EvaluationMonitor />);
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Could not load transactions'));
  expect(screen.getByRole('heading', { name: 'Evaluation transactions' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
});
