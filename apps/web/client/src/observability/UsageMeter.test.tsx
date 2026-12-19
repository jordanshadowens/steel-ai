import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { configureRuntime } from '../auth/session';
import { DEMO_USAGE } from './obsUsageDemo';
import { UsageMeter } from './UsageMeter';

beforeEach(() => {
  // UsageMeter loads via authenticatedFetch; without a local session the stubbed
  // fetch never runs and the list stays empty ("No usage recorded").
  configureRuntime({ mode: 'local' });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it('shows usage totals and conversation detail', async () => {
  vi.stubGlobal('fetch', vi.fn(async () =>
    new Response(JSON.stringify({ source: 'demo', conversations: DEMO_USAGE }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  ));
  render(<UsageMeter />);
  expect(screen.getByRole('heading', { name: 'Usage' })).toBeTruthy();
  expect(screen.getByLabelText('Usage summary')).toBeTruthy();
  const list = screen.getByRole('region', { name: 'Conversation usage' });
  await waitFor(() => expect(within(list).getByText('Security audit window')).toBeTruthy());
  fireEvent.click(within(list).getByRole('button', { name: /Security audit window/i }));
  expect(screen.getByLabelText('Usage detail')).toBeTruthy();
  expect(screen.getByText('18,420')).toBeTruthy();
  expect(screen.getByText('Rate limited')).toBeTruthy();
});

it('selects the conversation named by the Observability query', async () => {
  vi.stubGlobal('fetch', vi.fn(async () =>
    new Response(JSON.stringify({ source: 'demo', conversations: DEMO_USAGE }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  ));
  window.history.replaceState(null, '', '/observability?view=usage&conversation=conv-inc-9');
  render(<UsageMeter />);
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Latency regression triage' })).toBeTruthy());
});
