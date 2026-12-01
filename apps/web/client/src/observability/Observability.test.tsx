import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Observability } from './Observability';

vi.mock('./WorkspaceAgents', () => ({
  WorkspaceAgents: () => <h2>Workspace agents</h2>,
  WorkspaceAgentHeader: () => <h2>Workspace agent history</h2>,
}));
vi.mock('./AgentActivity', () => ({
  AgentActivity: ({ selected }: { selected?: { agentId: string } }) => (
    <h2>{selected ? `Execution history for ${selected.agentId}` : 'Cloud monitor history'}</h2>
  ),
}));

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

it('uses the workspace publication catalog as the sole agent roster', () => {
  window.history.replaceState(null, '', '/app/#/observability');
  render(<Observability />);
  expect(screen.getByRole('heading', { name: 'Workspace agents' })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Cloud monitor history' })).toBeNull();

  fireEvent.click(screen.getByRole('link', { name: 'Executions' }));
  expect(screen.getByRole('heading', { name: 'Cloud monitor history' })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Workspace agents' })).toBeNull();
});

it('opens a saved Cloud monitor execution link without adding it to the agent roster', () => {
  window.history.replaceState(null, '', '/app/#/observability?agent=security&execution=latest');
  render(<Observability />);
  expect(screen.getByRole('link', { name: 'Executions' }).getAttribute('aria-current')).toBe('page');
  expect(screen.getByRole('heading', { name: 'Execution history for security' })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Workspace agents' })).toBeNull();
});
