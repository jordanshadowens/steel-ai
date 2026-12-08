import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DEMO_TRAFFIC } from './obsTrafficDemo';
import { TrafficLog } from './TrafficLog';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows traffic exchanges with tag filters and request/response detail', async () => {
  vi.stubGlobal('fetch', vi.fn(async () =>
    new Response(JSON.stringify({ source: 'demo', exchanges: DEMO_TRAFFIC }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  ));
  render(<TrafficLog />);
  expect(screen.getByRole('heading', { name: 'Traffic' })).toBeTruthy();
  const list = screen.getByRole('region', { name: 'Traffic exchanges' });
  await waitFor(() => expect(within(list).getByText('https://api.steelai.dev/api/workspace')).toBeTruthy());
  fireEvent.click(within(list).getByRole('button', { name: /api\/workspace/i }));
  expect(screen.getByLabelText('Exchange detail')).toBeTruthy();
  expect(screen.getByText(/unauthorized/i)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'invalid' }));
  expect(within(list).getByText('https://api.steelai.dev/api/workspace')).toBeTruthy();
  expect(within(list).queryByText('https://hooks.slack.com/services/T000/B000/demo')).toBeNull();
});
