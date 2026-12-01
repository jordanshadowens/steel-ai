import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { WorkspaceAgent, WorkspaceSchedule } from '../api/workspaceAgentsApi';
import { configureRuntime, parseRuntimeConfig } from '../auth/session';
import { WorkspaceAgentSchedule } from './WorkspaceAgentSchedule';

const mocks = vi.hoisted(() => ({ list: vi.fn(), save: vi.fn(), setState: vi.fn(), viewRun: vi.fn() }));
vi.mock('../api/workspaceAgentsApi', async (original) => ({
  ...await original<typeof import('../api/workspaceAgentsApi')>(),
  useListWorkspaceAgentsQuery: mocks.list,
  useSaveWorkspaceScheduleMutation: () => [mocks.save, { isLoading: false }],
  useSetWorkspaceScheduleStateMutation: () => [mocks.setState, { isLoading: false }],
}));

const schedule: WorkspaceSchedule = {
  version: 3, cadence: 'weekly', local_time: '09:00', time_zone: 'America/New_York', weekdays: [1, 5],
  enabled: false, revision: 1, acknowledged_revision: 0,
};
const base: WorkspaceAgent = {
  workflow_id: 'health-check', name: 'Health Check', version: 3, connection_status: 'awaiting_connection',
  schedule: null, latest_run: null,
};

function publish(record: WorkspaceAgent) {
  mocks.list.mockReturnValue({ currentData: { agents: [record], next_cursor: null }, refetch: vi.fn() });
}

function accountRuntime(agentScheduleReconnect?: unknown) {
  configureRuntime(parseRuntimeConfig({ mode: 'account', agentScheduleReconnect,
    firebase: { apiKey: 'public-fixture', projectId: 'fixture', authDomain: 'fixture.firebaseapp.com' },
  }));
}

beforeEach(() => { vi.clearAllMocks(); accountRuntime(); publish(base); });
afterEach(cleanup);

it('saves a weekly schedule as paused and sends separate start and stop commands with the current revision', async () => {
  mocks.save.mockReturnValue({ unwrap: async () => ({ agent: { ...base, schedule } }) });
  mocks.setState
    .mockReturnValueOnce({ unwrap: async () => ({ agent: { ...base, schedule: { ...schedule, enabled: true, revision: 2 } } }) })
    .mockReturnValueOnce({ unwrap: async () => ({ agent: { ...base, schedule: { ...schedule, revision: 3 } } }) });
  render(<WorkspaceAgentSchedule workflowId={base.workflow_id} version={3} requiresInputs={false} onViewRun={mocks.viewRun} />);
  expect(screen.getByText('Awaiting runner connection')).toBeTruthy();
  expect(screen.queryByRole('checkbox', { name: 'Run after a brief disconnect' })).toBeNull();

  fireEvent.change(screen.getByLabelText('Frequency'), { target: { value: 'weekly' } });
  fireEvent.change(screen.getByLabelText('Time zone'), { target: { value: 'America/New_York' } });
  fireEvent.click(screen.getByLabelText('Fri'));
  fireEvent.click(screen.getByRole('button', { name: 'Save schedule' }));

  expect(mocks.save).toHaveBeenCalledWith({ workflowId: base.workflow_id, revision: 0, config: {
    version: 3, cadence: 'weekly', local_time: '09:00', time_zone: 'America/New_York', weekdays: [1, 5],
  } });
  expect(mocks.setState).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Start schedule' }));
  expect(mocks.setState).toHaveBeenCalledWith({ workflowId: base.workflow_id, action: 'start', revision: 1 });
  fireEvent.click(await screen.findByRole('button', { name: 'Stop schedule' }));
  expect(mocks.setState).toHaveBeenCalledWith({ workflowId: base.workflow_id, action: 'stop', revision: 2 });
  expect(await screen.findByText('Schedule paused.')).toBeTruthy();
});

it('defaults reconnect catch-up off and saves the selected option with the current schedule revision', async () => {
  accountRuntime(true);
  const interval: WorkspaceSchedule = {
    cadence: 'interval', version: 3, time_zone: 'UTC', interval_minutes: 60,
    enabled: false, revision: 1, acknowledged_revision: 1, catch_up: false,
  };
  mocks.save.mockReturnValueOnce({ unwrap: async () => ({ agent: { ...base, schedule: interval } }) })
    .mockReturnValueOnce({ unwrap: async () => ({ agent: { ...base, schedule: { ...interval, revision: 2, catch_up: true } } }) })
    .mockReturnValueOnce({ unwrap: async () => ({ agent: { ...base, schedule: { ...interval, interval_minutes: 90, revision: 3, catch_up: true } } }) });
  render(<WorkspaceAgentSchedule workflowId={base.workflow_id} version={3} requiresInputs={false} onViewRun={mocks.viewRun} />);
  const checkbox = () => screen.getByRole('checkbox', { name: 'Run after a brief disconnect' }) as HTMLInputElement;
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save schedule' }));

  expect(checkbox().checked).toBe(false);
  expect(document.getElementById(checkbox().getAttribute('aria-describedby')!)?.textContent).toContain('within one minute of the scheduled time');
  fireEvent.change(screen.getByLabelText('Time zone'), { target: { value: 'UTC' } });
  save();
  expect(mocks.save).toHaveBeenNthCalledWith(1, { workflowId: base.workflow_id, revision: 0,
    config: { cadence: 'interval', version: 3, time_zone: 'UTC', interval_minutes: 60, catch_up: false },
  });
  await screen.findByRole('button', { name: 'Start schedule' });

  fireEvent.click(checkbox());
  save();
  expect(mocks.save).toHaveBeenNthCalledWith(2, { workflowId: base.workflow_id, revision: 1,
    config: { cadence: 'interval', version: 3, time_zone: 'UTC', interval_minutes: 60, catch_up: true },
  });
  await screen.findByText('Waiting for the runner to acknowledge this schedule. Its next check-in can apply the change.');
  expect(checkbox().checked).toBe(true);

  fireEvent.change(screen.getByLabelText('Interval (minutes)'), { target: { value: '90' } });
  save();
  expect(mocks.save).toHaveBeenNthCalledWith(3, { workflowId: base.workflow_id, revision: 2,
    config: { cadence: 'interval', version: 3, time_zone: 'UTC', interval_minutes: 90, catch_up: true },
  });
  await screen.findByText('Schedule saved. Start it when you are ready.');
});

it('omits catch-up from updates when the Runtime does not advertise boolean support', async () => {
  accountRuntime('true');
  publish({ ...base, schedule: { ...schedule, catch_up: true } });
  mocks.save.mockReturnValue({ unwrap: async () => ({ agent: { ...base, schedule: { ...schedule, revision: 2 } } }) });
  render(<WorkspaceAgentSchedule workflowId={base.workflow_id} version={3} requiresInputs={false} onViewRun={mocks.viewRun} />);
  expect(screen.queryByRole('checkbox', { name: 'Run after a brief disconnect' })).toBeNull();
  fireEvent.change(screen.getByLabelText('Local time'), { target: { value: '10:00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save schedule' }));
  expect(mocks.save).toHaveBeenCalledWith({ workflowId: base.workflow_id, revision: 1, config: {
    cadence: 'weekly', version: 3, time_zone: 'America/New_York', local_time: '10:00', weekdays: [1, 5],
  } });
  await screen.findByText('Schedule saved. Start it when you are ready.');
});

it('preserves an edited draft when a newer revision is fetched and explains the last skipped occurrence', () => {
  accountRuntime(true);
  publish({ ...base, schedule });
  const page = render(<WorkspaceAgentSchedule workflowId={base.workflow_id} version={3} requiresInputs={false} onViewRun={mocks.viewRun} />);
  const checkbox = () => screen.getByRole('checkbox', { name: 'Run after a brief disconnect' }) as HTMLInputElement;
  expect(checkbox().checked).toBe(false);
  fireEvent.click(checkbox());
  fireEvent.change(screen.getByLabelText('Local time'), { target: { value: '10:00' } });
  publish({ ...base, schedule: { ...schedule, revision: 2, last_dispatch: {
    status: 'skipped', due_at: '2026-11-26T14:00:00Z', reason: 'missed_while_offline',
  } } });
  page.rerender(<WorkspaceAgentSchedule workflowId={base.workflow_id} version={3} requiresInputs={false} onViewRun={mocks.viewRun} />);

  expect(screen.getByText('The runner was offline when this run was due.')).toBeTruthy();
  expect((screen.getByLabelText('Local time') as HTMLInputElement).value).toBe('10:00');
  expect(checkbox().checked).toBe(true);
  expect((screen.getByRole('button', { name: 'Save schedule' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Reload schedule' }));
  expect((screen.getByLabelText('Local time') as HTMLInputElement).value).toBe('09:00');
  expect(checkbox().checked).toBe(false);
});

it('offers the toolkit and scoped command when the selected workflow runner is offline', () => {
  const page = render(<WorkspaceAgentSchedule workflowId={base.workflow_id} version={3} requiresInputs={false} onViewRun={mocks.viewRun} />);
  expect(screen.getByRole('link', { name: 'Download the Steel Agent toolkit' }).getAttribute('href'))
    .toBe('/app/assets/steel-agent-toolkit.zip');
  expect(screen.getByRole('link', { name: /Personal access tokens/ }).getAttribute('href')).toContain('/settings?section=tokens');
  expect(screen.getByText('python steel-agent.py listen --workflow "health-check" --state-dir "ABSOLUTE_PRIVATE_STATE_PATH"')).toBeTruthy();
  expect(screen.getByText(/on persistent storage outside the toolkit/)).toBeTruthy();

  page.rerender(<WorkspaceAgentSchedule workflowId={base.workflow_id} version={4} requiresInputs onViewRun={mocks.viewRun} />);
  expect(screen.getByText('python steel-agent.py listen --workflow "health-check" --inputs "ABSOLUTE_WORKFLOW_INPUTS_PATH" --state-dir "ABSOLUTE_PRIVATE_STATE_PATH"')).toBeTruthy();
  expect(screen.getByText(/required inputs for v4/)).toBeTruthy();

  publish({ ...base, connection_status: 'online' });
  page.rerender(<WorkspaceAgentSchedule workflowId={base.workflow_id} version={4} requiresInputs onViewRun={mocks.viewRun} />);
  expect(screen.queryByRole('link', { name: 'Download the Steel Agent toolkit' })).toBeNull();
});

it.each(['awaiting_connection', 'online'] as const)('shows the Google Cloud report runner setup when %s', (connection_status) => {
  window.history.replaceState(null, '', '/app/#/runner');
  const workflowId = 'gcp-operations-review';
  publish({ ...base, workflow_id: workflowId, connection_status });
  render(<WorkspaceAgentSchedule workflowId={workflowId} version={3} requiresInputs={false} onViewRun={mocks.viewRun} />);

  expect(screen.getByRole('heading', { name: 'Connect the Google Cloud report runner' })).toBeTruthy();
  expect(screen.getByText('python -m agents.gcp_monitoring.report --transport resend-smtp --state-dir "ABSOLUTE_PRIVATE_STATE_PATH"')).toBeTruthy();
  expect(screen.getByText('STEEL_SRE_RESEND_API_KEY')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Resend SMTP setup' }).getAttribute('href')).toBe('https://resend.com/docs/send-with-smtp');
  expect(screen.getByRole('link', { name: /Personal access tokens/ }).getAttribute('href')).toBe('#/settings?section=tokens');
  expect(screen.getByText(/Use the same directory after restarting/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Open Google Cloud monitoring' }).getAttribute('href')).toBe('#/monitoring');
  expect(screen.queryByText(/python steel-agent\.py listen/)).toBeNull();

  fireEvent.click(screen.getByText('Send reports to an HTTPS webhook'));
  expect(screen.getByText('python -m agents.gcp_monitoring.report --transport webhook --state-dir "ABSOLUTE_PRIVATE_STATE_PATH"')).toBeTruthy();
  expect(screen.getByText('STEEL_SRE_REPORT_URL')).toBeTruthy();
});

it('explains why a modified Google Cloud review with required inputs uses a standard runner', () => {
  const workflowId = 'gcp-operations-review';
  publish({ ...base, workflow_id: workflowId });
  render(<WorkspaceAgentSchedule workflowId={workflowId} version={3} requiresInputs onViewRun={mocks.viewRun} />);
  expect(screen.getByText('Scheduled reports require a review version without required inputs.')).toBeTruthy();
  expect(screen.getByText(/python steel-agent\.py listen .*ABSOLUTE_WORKFLOW_INPUTS_PATH/)).toBeTruthy();
  expect(screen.queryByText(/python -m agents\.gcp_monitoring\.report/)).toBeNull();
});

it('does not make a shell command from an unsupported workflow identifier', () => {
  const workflowId = 'workflow";example';
  publish({ ...base, workflow_id: workflowId });
  render(<WorkspaceAgentSchedule workflowId={workflowId} version={3} requiresInputs={false} onViewRun={mocks.viewRun} />);
  expect(screen.queryByText(/python steel-agent\.py listen/)).toBeNull();
});
