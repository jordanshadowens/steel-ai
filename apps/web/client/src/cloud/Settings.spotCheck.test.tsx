import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

/**
 * Launch-surface spot-check: Settings must keep AI provider, database, API keys
 * (tokens), and Stripe billing reachable without expanding beyond those sections.
 */
vi.mock('./ApiKeys', () => ({
  ApiKeys: () => <div>API keys launch panel</div>,
}));

vi.mock('./Billing', () => ({
  Billing: () => <div>Stripe billing launch panel</div>,
}));

vi.mock('./Connections', () => ({
  Connections: ({ section }: { section: string }) => (
    <div>{section === 'database' ? 'Database launch panel' : 'AI provider launch panel'}</div>
  ),
}));

import { Settings } from './Settings';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

it('exposes the four Settings launch sections in the nav', () => {
  window.history.replaceState(null, '', '/app/#/settings');
  render(<Settings />);

  expect(screen.getByRole('navigation', { name: 'Settings sections' })).toBeTruthy();
  for (const label of ['AI provider', 'Database', 'Personal access tokens', 'Billing']) {
    expect(screen.getByRole('link', { name: label })).toBeTruthy();
  }
  // Default section is AI provider when no section query is present.
  expect(screen.getByText('AI provider launch panel')).toBeTruthy();
});

it('deep-links each Settings launch section from the query string', () => {
  const cases: Array<{ href: string; panel: string }> = [
    { href: '/app/#/settings?section=ai', panel: 'AI provider launch panel' },
    { href: '/app/#/settings?section=database', panel: 'Database launch panel' },
    { href: '/app/#/settings?section=tokens', panel: 'API keys launch panel' },
    { href: '/app/#/settings?section=billing', panel: 'Stripe billing launch panel' },
  ];

  for (const { href, panel } of cases) {
    cleanup();
    window.history.replaceState(null, '', href);
    render(<Settings />);
    expect(screen.getByText(panel)).toBeTruthy();
  }
});

it('maps #/api-keys and #/billing aliases onto tokens and billing sections', () => {
  window.history.replaceState(null, '', '/app/#/api-keys');
  const { unmount } = render(<Settings />);
  expect(screen.getByText('API keys launch panel')).toBeTruthy();
  unmount();

  window.history.replaceState(null, '', '/app/#/billing');
  render(<Settings />);
  expect(screen.getByText('Stripe billing launch panel')).toBeTruthy();
});
