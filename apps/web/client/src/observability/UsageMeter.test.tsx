import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const fetchMock = vi.fn();
vi.mock('../auth/session', () => ({
  authenticatedFetch: (...args: unknown[]) => fetchMock(...args),
}));

import { DEMO_USAGE } from './obsUsageDemo';
import { UsageMeter } from './UsageMeter';

afterEach(() => {
  cleanup();
  fetchMock.mockReset();
});

it('shows usage totals and conversation detail', async () => {
  // UsageMeter loads via authenticatedFetch (same path as Traffic/Audit), not raw fetch.
  fetchMock.mockResolvedValue(
    new Response(JSON.stringify({ source: 'demo', conversations: DEMO_USAGE }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  render(<UsageMeter />);
  expect(screen.getByRole('heading', { name: 'Usage' })).toBeTruthy();
  expect(screen.getByLabelText('Usage summary')).toBeTruthy();
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith('/api/observability/usage'),
  );
  const list = screen.getByRole('region', { name: 'Conversation usage' });
  await waitFor(() => expect(within(list).getByText('Security audit window')).toBeTruthy());
  fireEvent.click(within(list).getByRole('button', { name: /Security audit window/i }));
  expect(screen.getByLabelText('Usage detail')).toBeTruthy();
  expect(screen.getByText('18,420')).toBeTruthy();
  expect(screen.getByText('Rate limited')).toBeTruthy();
});
