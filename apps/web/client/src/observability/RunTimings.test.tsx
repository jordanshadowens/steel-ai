import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { RunTimings } from './RunTimings';
import { buildResponseTiming, formatTiming, type TimingEntry } from './responseTiming';

afterEach(cleanup);

const start = Date.parse('2026-12-20T12:00:00.000Z');

function event(id: number, step_id: string, status: string, offset: number, extra: Partial<TimingEntry> = {}): TimingEntry {
  return {
    id,
    step_id,
    status,
    at: new Date(start + offset).toISOString(),
    level: 'info',
    message: '',
    ...extra,
  };
}

it('shows elapsed time and step durations from recorded log events', () => {
  render(
    <RunTimings
      run={{
        status: 'sealed',
        created_at: new Date(start).toISOString(),
        updated_at: new Date(start + 2400).toISOString(),
      }}
      entries={[
        event(1, 'collect', 'step_started', 100),
        event(2, 'collect', 'step_completed', 700),
        event(3, 'answer', 'step_started', 800),
        event(4, 'answer', 'step_failed', 2100),
        event(5, 'answer', 'provider_response', 2000, {
          kind: 'provider',
          duration_ms: 950,
          message: 'Model response',
        }),
      ]}
    />,
  );

  const panel = screen.getByRole('region', { name: 'Response timing' });
  expect(within(panel).getByText('Elapsed time from start to last update').nextElementSibling?.textContent)
    .toBe(formatTiming(2400));
  const steps = within(panel).getByRole('list', { name: 'Step timing' });
  expect(steps.textContent).toContain('collect');
  expect(steps.textContent).toContain(formatTiming(600));
  expect(steps.textContent).toContain('answer');
  expect(steps.textContent).toContain(formatTiming(1300));
  expect(steps.textContent).toContain('Failed');
  const responses = within(panel).getByRole('list', { name: 'Provider and tool response timing' });
  expect(responses.textContent).toContain('answer');
  expect(responses.textContent).toContain(formatTiming(950));
});

it('shows a recorded response time and says when timing is missing', () => {
  const { rerender } = render(
    <RunTimings
      run={{
        status: 'sealed',
        seal_elapsed_ms: 180,
        created_at: new Date(start).toISOString(),
        updated_at: new Date(start + 200).toISOString(),
      }}
      entries={[]}
    />,
  );
  expect(screen.getByText('Recorded response time').nextElementSibling?.textContent).toBe('180 ms');
  expect(screen.getByText('Step and provider response durations were not recorded.')).toBeTruthy();

  rerender(<RunTimings run={{ status: 'sealed' }} entries={[]} />);
  expect(screen.getByText('Response timing was not recorded for this run.')).toBeTruthy();
});

it('can collapse and expand the timing details from the keyboard-operable toggle', () => {
  render(
    <RunTimings
      run={{
        status: 'sealed',
        created_at: new Date(start).toISOString(),
        updated_at: new Date(start + 500).toISOString(),
      }}
      entries={[]}
    />,
  );
  const toggle = screen.getByRole('button', { name: /Response timing/ });
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  const content = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
  expect(content?.hidden).toBe(true);
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(content?.hidden).toBe(false);
  expect(screen.getByText('Elapsed time from start to last update')).toBeTruthy();
});

it('reports loading and unavailable timing before a run is available', () => {
  const { rerender } = render(<RunTimings loading />);
  expect(screen.getByText('Loading response timing…')).toBeTruthy();
  rerender(<RunTimings failed />);
  expect(screen.getByText('Response timing could not be loaded.')).toBeTruthy();
});

it('measures an unfinished step up to the current time and labels an active run as elapsed so far', () => {
  const timing = buildResponseTiming(
    { status: 'running', created_at: new Date(start).toISOString() },
    [event(1, 'generate', 'step_started', 250)],
    start + 1250,
  );
  expect(timing.elapsedLabel).toBe('Elapsed so far');
  expect(timing.elapsedMs).toBe(1250);
  expect(timing.rows).toEqual([
    expect.objectContaining({ label: 'generate', duration: 1000, status: 'running' }),
  ]);
});
