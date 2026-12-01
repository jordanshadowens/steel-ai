import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useListWorkspaceAgentsQuery, type WorkspaceAgent } from '../api/workspaceAgentsApi';
import { WorkspaceAgentHeader, WorkspaceAgents } from './WorkspaceAgents';

vi.mock('../api/workspaceAgentsApi', async (original) => ({
  ...await original<typeof import('../api/workspaceAgentsApi')>(),
  useListWorkspaceAgentsQuery: vi.fn(),
}));

afterEach(cleanup);

const sample: WorkspaceAgent = {
  workflow_id: 'health-check', name: 'Health Check', version: 3, connection_status: 'awaiting_connection',
  schedule: null, latest_run: null,
};

function result(agents: WorkspaceAgent[], next_cursor: string | null = null) {
  return { currentData: { agents, next_cursor }, refetch: vi.fn() } as unknown as ReturnType<typeof useListWorkspaceAgentsQuery>;
}

it('follows the workspace catalog cursor and links a published agent to its scoped executions and schedule', () => {
  const other = { ...sample, workflow_id: 'usage-summary', name: 'Usage Summary', connection_status: 'online' as const };
  vi.mocked(useListWorkspaceAgentsQuery).mockImplementation((arg) => typeof arg === 'object' && arg.cursor
    ? result([other]) : result([sample], 'after-first-page'));
  render(<WorkspaceAgents />);

  expect(screen.getByRole('heading', { name: sample.name })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'View executions' }).getAttribute('href')).toContain('workspaceAgent=health-check');
  expect(screen.getByRole('link', { name: 'Configure in Runner' }).getAttribute('href')).toContain('workflow=health-check&version=3');
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  expect(useListWorkspaceAgentsQuery).toHaveBeenLastCalledWith({ cursor: 'after-first-page' }, { pollingInterval: 30000 });
  expect(screen.getByRole('heading', { name: other.name })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: sample.name })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
  expect(screen.getByRole('heading', { name: sample.name })).toBeTruthy();
});

it('updates the agent detail when the workflow is deleted', () => {
  vi.mocked(useListWorkspaceAgentsQuery).mockReturnValue(result([sample]));
  const detail = render(<WorkspaceAgentHeader workflowId={sample.workflow_id} />);
  expect(screen.getByRole('heading', { name: sample.name })).toBeTruthy();
  vi.mocked(useListWorkspaceAgentsQuery).mockReturnValue(result([]));
  detail.rerender(<WorkspaceAgentHeader workflowId={sample.workflow_id} />);
  expect(screen.getByText('This workflow is no longer published.')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Configure in Runner' })).toBeNull();
});
