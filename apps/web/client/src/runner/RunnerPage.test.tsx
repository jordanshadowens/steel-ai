import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { navigate, routeSearch } from '../app/router';
import type { WorkflowDefinition } from '../api/contracts';
import { useGetRunQuery, useGetWorkflowVersionsQuery, useListWorkflowsQuery } from '../api/steelApi';
import { acceptCookieAccount, configureRuntime, endAccount } from '../auth/session';
import { RunnerPage } from './RunnerPage';

const listWorkspaceAgents = vi.hoisted(() => vi.fn());
const startRun = vi.hoisted(() => vi.fn());

vi.mock('../app/router', () => ({
  routeSearch: vi.fn(() => new URLSearchParams('run=local-fixture')),
  routeHref: (route: string, query: URLSearchParams) => '/app/#/' + route + '?' + query,
  navigate: vi.fn(),
}));
vi.mock('../api/steelApi', () => ({
  useCreateRunMutation: () => [startRun, {}],
  useGetWorkflowVersionsQuery: vi.fn(() => ({})),
  useListWorkflowsQuery: vi.fn(() => ({})),
  useGetRunQuery: vi.fn(() => ({
    currentData:{run:{run_id:'local-fixture',workflow_id:'meta-briefing-agent',version:1,status:'local_completed'}},
  })),
}));
vi.mock('../api/workspaceAgentsApi', () => ({
  useListWorkspaceAgentsQuery: listWorkspaceAgents,
  useSaveWorkspaceScheduleMutation: () => [vi.fn(), { isLoading: false }],
  useSetWorkspaceScheduleStateMutation: () => [vi.fn(), { isLoading: false }],
  workspaceConnectionLabel: { online: 'Online' },
  workspaceScheduleLabel: () => 'No schedule',
}));
vi.mock('./HistoryPanel', () => ({ HistoryPanel: () => <p>History sidebar</p> }));
vi.mock('./ApprovalsInbox', () => ({
  ApprovalsInbox: ({ runId, workspace, excludeRunId, onDecided }: {
    runId?: string;
    workspace?: boolean;
    excludeRunId?: string;
    onDecided?: (view: { run_id?: string }) => void;
  }) => workspace ? <p data-excluded-run={excludeRunId}>Workspace approvals</p> :
    <button type="button" onClick={() => onDecided?.({ run_id: runId })}>Approve {runId}</button>,
}));
vi.mock('./DocumentsPanel', () => ({ DocumentsPanel: () => <p>Documents panel</p> }));
vi.mock('./RunnerLogs', () => ({ RunnerLogs: () => <p>Detailed run logs</p> }));

const originalUrl = location.href;
afterEach(() => {
  cleanup();
  endAccount();
  sessionStorage.clear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  history.replaceState(history.state, '', originalUrl);
});

test('opens a completed local run as a focused read-only detail', () => {
  render(<RunnerPage />);
  expect(screen.getByRole('heading', {name:'meta-briefing-agent'})).toBeTruthy();
  expect(screen.getByText('Completed')).toBeTruthy();
  expect(screen.getByRole('link', {name:'Inspect in Observability'}).getAttribute('href')).toContain('run=local-fixture');
  expect(screen.getByText('Detailed run logs')).toBeTruthy();
  expect(screen.queryByLabelText('Workflow')).toBeNull();
  expect(screen.queryByText('Running…')).toBeNull();
  expect(screen.queryByText('Documents panel')).toBeNull();
});

test('keeps BASIC run status available without Developer-only logs', () => {
  render(<RunnerPage platformObservability={false} />);
  expect(screen.getByText('Completed')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Inspect in Observability' })).toBeNull();
  expect(screen.queryByText('Detailed run logs')).toBeNull();
});

function mockRunnerNavigation(search: string) {
  const workflowIds = ['collect-example', 'review-example'];
  const versions = (workflowId: string) => [2, 1].map(version => ({
    workflow_id: workflowId, version, status: 'published',
    definition: { workflow_id: workflowId, name: workflowId, inputs: [], steps: [] },
  }));
  history.replaceState(null, '', '/app/#/runner?' + search);
  vi.mocked(routeSearch).mockImplementation(() => new URLSearchParams(location.hash.split('?')[1]));
  vi.mocked(useListWorkflowsQuery).mockReturnValue({
    data: { workflows: workflowIds.map(workflow_id => ({ workflow_id, status: 'published' })) },
    refetch: vi.fn(),
  } as ReturnType<typeof useListWorkflowsQuery>);
  vi.mocked(useGetWorkflowVersionsQuery).mockImplementation(workflowId => ({
    currentData: { versions: typeof workflowId === 'string' && workflowIds.includes(workflowId) ? versions(workflowId) : [] },
    refetch: vi.fn(),
  }) as ReturnType<typeof useGetWorkflowVersionsQuery>);
  vi.mocked(useGetRunQuery).mockImplementation(id => (id === 'collection-run' ? {
    currentData: { run: { run_id: id, workflow_id: 'collect-example', version: 2, status: 'sealed',
      outputs: { report: 'Recorded collection result' } } }, refetch: vi.fn(),
  } : {}) as ReturnType<typeof useGetRunQuery>);
  startRun.mockReset();
}

test('follows a workflow and version deep link from run details and restores the previous detail on back', async () => {
  mockRunnerNavigation('run=collection-run');
  render(<RunnerPage platformObservability={false} />);
  expect(screen.getByText('Recorded collection result')).toBeTruthy();

  history.pushState(null, '', '/app/#/runner?workflow=review-example&version=1');
  fireEvent(window, new HashChangeEvent('hashchange'));
  expect((screen.getByLabelText('Workflow') as HTMLSelectElement).value).toBe('review-example');
  expect((screen.getByLabelText('Published version') as HTMLSelectElement).value).toBe('1');
  expect(screen.queryByText('Recorded collection result')).toBeNull();

  // The same hash can report both browser events; a local dropdown change survives.
  fireEvent.change(screen.getByLabelText('Workflow'), { target: { value: 'collect-example' } });
  fireEvent(window, new PopStateEvent('popstate'));
  expect((screen.getByLabelText('Workflow') as HTMLSelectElement).value).toBe('collect-example');

  history.back();
  expect(await screen.findByText('Recorded collection result')).toBeTruthy();
  expect(screen.queryByLabelText('Workflow')).toBeNull();
  expect(startRun).not.toHaveBeenCalled();
});

test('fences a stale review and a delayed start response when Runner navigates to another workflow', async () => {
  mockRunnerNavigation('workflow=collect-example&version=2');
  let acknowledge!: (view: { run_id: string }) => void;
  const response = new Promise<{ run_id: string }>(resolve => { acknowledge = resolve; });
  startRun.mockReturnValue({ unwrap: () => response });
  render(<RunnerPage platformObservability={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Review inputs' }));
  const staleStart = screen.getByRole('button', { name: 'Start run' });

  history.pushState(null, '', '/app/#/runner?workflow=review-example&version=1');
  fireEvent.click(staleStart);
  expect(startRun).not.toHaveBeenCalled();

  history.replaceState(null, '', '/app/#/runner?workflow=collect-example&version=2');
  fireEvent.click(staleStart);
  expect(startRun).toHaveBeenCalledWith({ workflow_id: 'collect-example', version: 2, inputs: {} });
  history.pushState(null, '', '/app/#/runner?workflow=review-example&version=1');
  fireEvent(window, new HashChangeEvent('hashchange'));
  await act(async () => acknowledge({ run_id: 'collection-run' }));

  expect(location.hash).toBe('#/runner?workflow=review-example&version=1');
  expect((screen.getByLabelText('Published version') as HTMLSelectElement).value).toBe('1');
  expect(screen.queryByRole('button', { name: 'Start run' })).toBeNull();
  expect(screen.queryByText('Recorded collection result')).toBeNull();
  startRun.mockReturnValue({ unwrap: async () => ({ run_id: 'review-run' }) });
  fireEvent.click(screen.getByRole('button', { name: 'Review inputs' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start run' }));
  expect(startRun).toHaveBeenLastCalledWith({ workflow_id: 'review-example', version: 1, inputs: {} });
  await waitFor(() => expect(location.hash).toBe('#/runner?run=review-run'));
});

test('points an empty workspace to Creator instead of showing an empty workflow selector', () => {
  vi.mocked(routeSearch).mockReturnValue(new URLSearchParams());
  vi.mocked(useListWorkflowsQuery).mockReturnValue({
    isSuccess: true,
    data: { workflows: [] },
    refetch: vi.fn(),
  } as ReturnType<typeof useListWorkflowsQuery>);

  render(<RunnerPage />);
  expect(screen.getByText('Publish a workflow in Creator to start a run.')).toBeTruthy();
  expect(screen.queryByLabelText('Workflow')).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: 'Open Creator' }));
  expect(navigate).toHaveBeenCalledWith('creator');
});

test('opens the latest scheduled execution in Runner for a BASIC account', () => {
  const workflowId = 'scheduled-review';
  const runId = 'scheduled-review-1';
  vi.stubEnv('VITE_STEEL_CLOUD', '1');
  vi.mocked(routeSearch).mockReturnValue(new URLSearchParams({ workflow: workflowId }));
  vi.mocked(useListWorkflowsQuery).mockReturnValue({
    isSuccess: true, data: { workflows: [{ workflow_id: workflowId, name: 'Scheduled review', status: 'published' }] },
    refetch: vi.fn(),
  } as ReturnType<typeof useListWorkflowsQuery>);
  vi.mocked(useGetWorkflowVersionsQuery).mockReturnValue({
    currentData: { versions: [{ workflow_id: workflowId, version: 1, status: 'published',
      definition: { workflow_id: workflowId, name: 'Scheduled review', inputs: [], steps: [] } }] },
    refetch: vi.fn(),
  } as ReturnType<typeof useGetWorkflowVersionsQuery>);
  vi.mocked(useGetRunQuery).mockImplementation((id) => (id === runId ? {
    currentData: { run: { run_id: runId, workflow_id: workflowId, version: 1, status: 'sealed', outputs: { report: 'Saved workspace result' } } },
  } : {}) as ReturnType<typeof useGetRunQuery>);
  listWorkspaceAgents.mockReturnValue({ currentData: { agents: [{ workflow_id: workflowId, version: 1, connection_status: 'online',
    schedule: null, latest_run: { run_id: runId, status: 'sealed' } }] } });

  render(<RunnerPage platformObservability={false} />);
  const execution = screen.getByRole('link', { name: /View execution/ });
  expect(execution.getAttribute('href')).toBe(`/app/#/runner?run=${runId}`);
  fireEvent.click(execution);

  expect(location.hash).toBe(`#/runner?run=${runId}`);
  expect(useGetRunQuery).toHaveBeenCalledWith(runId, { skip: false });
  expect(screen.getByRole('heading', { name: 'Execution' })).toBeTruthy();
  expect(screen.getByText('Saved workspace result')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Inspect in Observability' })).toBeNull();
  expect(screen.queryByText('Detailed run logs')).toBeNull();
});

test('retries the same reviewed submission and consumes the review after acknowledgment', async () => {
  const workflowId = 'manual-review';
  const published = (version: number) => ({ workflow_id: workflowId, version, status: 'published',
    definition: { workflow_id: workflowId, inputs: [], steps: [] } });
  vi.mocked(routeSearch).mockReturnValue(new URLSearchParams({ workflow: workflowId }));
  vi.mocked(useListWorkflowsQuery).mockReturnValue({
    data: { workflows: [{ workflow_id: workflowId, name: 'Manual review', status: 'published' }] },
    refetch: vi.fn(),
  } as ReturnType<typeof useListWorkflowsQuery>);
  vi.mocked(useGetWorkflowVersionsQuery).mockReturnValue({
    currentData: { versions: [published(1)] }, refetch: vi.fn(),
  } as ReturnType<typeof useGetWorkflowVersionsQuery>);
  const payload = { run: { run_id: 'own-run', workflow_id: workflowId, version: 1, status: 'pending_approval' } };
  vi.mocked(useGetRunQuery).mockImplementation((id) => (id === 'own-run' ? {
    data: payload, currentData: payload, refetch: vi.fn(),
  } : {}) as ReturnType<typeof useGetRunQuery>);
  startRun.mockReset();
  startRun.mockImplementationOnce(() => ({unwrap: async () => {throw new Error('Connection interrupted.');}}));
  startRun.mockImplementation(() => ({unwrap: async () => ({run_id: 'own-run', status: 'pending_approval'})}));

  const {rerender, unmount} = render(<RunnerPage idempotentStarts />);
  fireEvent.click(screen.getByRole('button', {name: 'Review inputs'}));
  fireEvent.click(screen.getByRole('button', {name: 'Start run'}));
  await screen.findByRole('alert');
  const first = startRun.mock.calls[0][0];
  expect(first).toEqual({workflow_id: workflowId, version: 1, inputs: {}, idempotencyKey: expect.any(String)});

  vi.mocked(useGetWorkflowVersionsQuery).mockReturnValue({
    currentData: { versions: [published(2), published(1)] }, refetch: vi.fn(),
  } as ReturnType<typeof useGetWorkflowVersionsQuery>);
  rerender(<RunnerPage idempotentStarts />);
  fireEvent.click(screen.getByRole('button', {name: 'Retry start'}));
  await screen.findByRole('button', { name: 'Approve own-run' });
  expect(screen.getAllByRole('button', { name: 'Approve own-run' })).toHaveLength(1);
  expect(screen.getByText('Workspace approvals').getAttribute('data-excluded-run')).toBe('own-run');
  expect(startRun.mock.calls[1][0]).toEqual(first);
  expect(screen.queryByRole('button', { name: 'Start run' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Retry start' })).toBeNull();
  expect(location.hash).toBe('#/runner?run=own-run');

  fireEvent.click(screen.getByRole('button', {name: 'Review inputs'}));
  fireEvent.click(screen.getByRole('button', {name: 'Start run'}));
  expect(startRun.mock.calls[2][0].idempotencyKey).not.toBe(first.idempotencyKey);
  await screen.findByRole('button', { name: 'Approve own-run' });
  unmount();
  vi.mocked(routeSearch).mockReturnValue(new URLSearchParams(location.hash.split('?')[1]));
  render(<RunnerPage idempotentStarts />);
  expect(screen.getByRole('heading', { name: workflowId })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Approve own-run' })).toBeTruthy();
  expect(startRun).toHaveBeenCalledTimes(3);
});

function signInRunner(sessionRef: string, uid?: string) {
  configureRuntime({ mode: 'account', authMethod: 'cloud-session',
    firebase: { apiKey: 'public-fixture', projectId: 'fixture', authDomain: 'fixture.firebaseapp.com' },
  });
  acceptCookieAccount({ sessionRef, uid, email: uid ? `${uid}@example.test` : undefined, expiresAt: Date.now() + 60_000 });
}

function lostStart(workflowId: string, inputs: WorkflowDefinition['inputs'] = []) {
  vi.mocked(routeSearch).mockReturnValue(new URLSearchParams({ workflow: workflowId }));
  vi.mocked(useListWorkflowsQuery).mockReturnValue({
    data: { workflows: [{ workflow_id: workflowId, name: 'Pending workflow', status: 'published' }] },
    refetch: vi.fn(),
  } as ReturnType<typeof useListWorkflowsQuery>);
  vi.mocked(useGetWorkflowVersionsQuery).mockReturnValue({
    currentData: { versions: [{ workflow_id: workflowId, version: 1, status: 'published',
      definition: { workflow_id: workflowId, inputs, steps: [] } }] },
    refetch: vi.fn(),
  } as ReturnType<typeof useGetWorkflowVersionsQuery>);
  vi.mocked(useGetRunQuery).mockImplementation(id => {
    const payload = { run: { run_id: id, workflow_id: workflowId, version: 1, status: 'pending_approval' } };
    return (id === 'previous-run' ? { data: payload, currentData: payload, refetch: vi.fn() } : {}) as ReturnType<typeof useGetRunQuery>;
  });
  startRun.mockReset();
  startRun.mockImplementationOnce(() => ({ unwrap: async () => { throw new Error('Connection interrupted.'); } }));
  startRun.mockImplementation(() => ({ unwrap: async () => ({ run_id: 'previous-run', status: 'pending_approval' }) }));
}

test('restores an empty-input start in the same session and reuses the exact key after reload', async () => {
  signInRunner('original-browser-session');
  lostStart('workspace-operations-review');
  const view = render(<RunnerPage idempotentStarts asyncStarts />);
  fireEvent.click(screen.getByRole('button', { name: 'Review inputs' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start run' }));
  await screen.findByText('Connection interrupted.');
  const original = startRun.mock.calls[0][0];
  view.unmount();

  vi.mocked(routeSearch).mockReturnValue(new URLSearchParams());
  const priorRuntime = render(<RunnerPage />);
  expect(screen.queryByRole('button', { name: 'Retry previous start' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Find previous run' })).toBeTruthy();
  expect(startRun).toHaveBeenCalledOnce();
  priorRuntime.unmount();

  render(<RunnerPage idempotentStarts asyncStarts />);
  expect(screen.getByRole('heading', { name: 'Unconfirmed workflow start' })).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Review inputs' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Retry previous start' }));
  await screen.findByRole('button', { name: 'Approve previous-run' });
  expect(startRun.mock.calls.map(([body]) => body)).toEqual([original, original]);
  expect(location.hash).toBe('#/runner?run=previous-run');
  expect(sessionStorage.length).toBe(0);
});

test('finds a restored input-bearing submission without posting again or saving its inputs', async () => {
  signInRunner('original-browser-session');
  lostStart('invoice-review', [{ name: 'invoice', type: 'string', required: true }]);
  const view = render(<RunnerPage idempotentStarts />);
  fireEvent.change(screen.getByLabelText(/invoice/i), { target: { value: 'private-invoice-content' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review inputs' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start run' }));
  await screen.findByText('Connection interrupted.');
  const stored = sessionStorage.getItem(sessionStorage.key(0)!);
  expect(JSON.parse(stored!)).toEqual({ scope: 'session:original-browser-session', key: startRun.mock.calls[0][0].idempotencyKey,
    workflowId: 'invoice-review', version: 1, emptyInputs: false });
  view.unmount();
  signInRunner('original-browser-session', 'verified-account');

  const fetchReceipt = vi.fn()
    .mockResolvedValueOnce(Response.json({ error: 'Not found' }, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ run_id: 'unrelated-run', workflow_id: 'invoice-review', version: 2 }))
    .mockResolvedValueOnce(Response.json({ run_id: 'previous-run', workflow_id: 'invoice-review', version: 1 }));
  vi.stubGlobal('fetch', fetchReceipt);
  const loadedDetails = vi.mocked(useGetRunQuery).getMockImplementation()!;
  let hasDetails = false;
  vi.mocked(useGetRunQuery).mockImplementation((id, options) => {
    if (id === 'previous-run' && !hasDetails) return {
      isError: true, error: { status: 404, data: {} }, refetch: vi.fn(),
    } as ReturnType<typeof useGetRunQuery>;
    return loadedDetails(id, options);
  });
  const recovered = render(<RunnerPage idempotentStarts />);
  expect(screen.queryByRole('button', { name: 'Retry previous start' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Find previous run' }));
  await screen.findByText(/No previous run could be confirmed/);
  expect(sessionStorage.length).toBe(1);
  expect(startRun).toHaveBeenCalledOnce();

  fireEvent.click(screen.getByRole('button', { name: 'Find previous run' }));
  await screen.findByText(/Could not verify the previous run/);
  expect(sessionStorage.length).toBe(1);
  expect(startRun).toHaveBeenCalledOnce();

  fireEvent.click(screen.getByRole('button', { name: 'Find previous run' }));
  await screen.findByText(/The start was recorded/);
  expect(useGetRunQuery).toHaveBeenCalledWith('previous-run', expect.objectContaining({ pollingInterval: 1_000 }));
  vi.mocked(useGetRunQuery).mockClear();
  hasDetails = true;
  recovered.rerender(<RunnerPage idempotentStarts />);
  await screen.findByRole('button', { name: 'Approve previous-run' });
  expect(useGetRunQuery).toHaveBeenCalledWith('previous-run', { skip: false });
  expect(fetchReceipt).toHaveBeenCalledTimes(3);
  const [url, request] = fetchReceipt.mock.calls[2];
  expect(new URL(url).pathname).toBe('/api/runs/submission');
  expect(request.headers.get('Idempotency-Key')).toBe(startRun.mock.calls[0][0].idempotencyKey);
  expect(request.credentials).toBe('same-origin');
  expect(request.body).toBeUndefined();
  expect(startRun).toHaveBeenCalledOnce();
  expect(sessionStorage.length).toBe(0);
  expect(location.hash).toBe('#/runner?run=previous-run');
});

test('does not restore a pending start from another account session', async () => {
  signInRunner('original-browser-session');
  lostStart('invoice-review');
  const view = render(<RunnerPage idempotentStarts />);
  fireEvent.click(screen.getByRole('button', { name: 'Review inputs' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start run' }));
  await screen.findByText('Connection interrupted.');
  view.unmount();

  signInRunner('different-browser-session');
  vi.mocked(routeSearch).mockReturnValue(new URLSearchParams());
  render(<RunnerPage idempotentStarts />);
  expect(screen.queryByRole('heading', { name: 'Unconfirmed workflow start' })).toBeNull();
  expect(startRun).toHaveBeenCalledOnce();
});

test('recovers the original start after a new browser session for the verified account', async () => {
  signInRunner('old-cookie', 'same-account');
  lostStart('invoice-review');
  const previous = render(<RunnerPage idempotentStarts />);
  fireEvent.click(screen.getByRole('button', { name: 'Review inputs' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start run' }));
  await screen.findByText('Connection interrupted.');
  const original = startRun.mock.calls[0][0];
  expect(JSON.parse(sessionStorage.getItem(sessionStorage.key(0)!)!).scope).toBe('account:same-account');
  previous.unmount();

  signInRunner('other-cookie', 'other-account');
  vi.mocked(routeSearch).mockReturnValue(new URLSearchParams());
  const unrelated = render(<RunnerPage idempotentStarts />);
  expect(screen.queryByRole('heading', { name: 'Unconfirmed workflow start' })).toBeNull();
  unrelated.unmount();

  signInRunner('new-cookie', 'same-account');
  render(<RunnerPage idempotentStarts />);
  fireEvent.click(screen.getByRole('button', { name: 'Retry previous start' }));
  await screen.findByRole('button', { name: 'Approve previous-run' });
  expect(startRun.mock.calls.map(([body]) => body)).toEqual([original, original]);
});

test('preserves the unresolved key until the customer confirms a separate run', async () => {
  signInRunner('unchanged-cookie', 'same-account');
  lostStart('invoice-review');
  const previous = render(<RunnerPage idempotentStarts />);
  fireEvent.click(screen.getByRole('button', { name: 'Review inputs' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start run' }));
  await screen.findByText('Connection interrupted.');
  const original = startRun.mock.calls[0][0];
  const key = sessionStorage.key(0)!;
  const stored = sessionStorage.getItem(key);
  previous.unmount();

  render(<RunnerPage idempotentStarts />);
  fireEvent.click(screen.getByRole('button', { name: 'Start a separate run' }));
  expect(screen.getByText(/could execute this workflow twice/)).toBeTruthy();
  expect(sessionStorage.getItem(key)).toBe(stored);
  expect((screen.getByRole('button', { name: 'Review inputs' }) as HTMLButtonElement).disabled).toBe(true);
  expect(startRun).toHaveBeenCalledOnce();

  fireEvent.click(screen.getByRole('button', { name: 'Keep recovery' }));
  expect(screen.queryByRole('button', { name: 'Confirm separate run' })).toBeNull();
  expect(sessionStorage.getItem(key)).toBe(stored);

  fireEvent.click(screen.getByRole('button', { name: 'Start a separate run' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm separate run' }));
  expect(sessionStorage.getItem(key)).toBeNull();
  expect(startRun).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Review inputs' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start run' }));
  await screen.findByRole('button', { name: 'Approve previous-run' });
  expect(startRun).toHaveBeenCalledTimes(2);
  expect(startRun.mock.calls[1][0].idempotencyKey).not.toBe(original.idempotencyKey);
});

test('reopened hosted runs show scoped approval controls and follow the recorded run status', () => {
  const runId = 'pending-hosted-run';
  vi.mocked(routeSearch).mockReturnValue(new URLSearchParams({ run: runId }));
  const refetch = vi.fn();
  let status = 'pending_approval';
  let readFailed = false;
  vi.mocked(useGetRunQuery).mockImplementation((id) => {
    if (id !== runId) return {} as ReturnType<typeof useGetRunQuery>;
    const payload = { run: { run_id: runId, workflow_id: 'invoice_review', version: 1, status } };
    return { data: payload, currentData: payload, refetch, isError: readFailed } as ReturnType<typeof useGetRunQuery>;
  });
  const view = render(<RunnerPage platformObservability={false} />);
  expect(screen.getByText('Waiting for execution approval…')).toBeTruthy();
  expect(screen.getAllByRole('button', { name: `Approve ${runId}` })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: `Approve ${runId}` }));
  expect(refetch).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Decision recorded. Checking run status…')).toBeTruthy();
  expect(useGetRunQuery).toHaveBeenCalledWith(runId, expect.objectContaining({
    pollingInterval: 2000, skipPollingIfUnfocused: false, refetchOnFocus: true,
  }));

  readFailed = true;
  view.rerender(<RunnerPage platformObservability={false} />);
  expect(screen.getByText('Could not refresh the run. Its last known status is shown.')).toBeTruthy();
  expect(screen.getByText('Decision recorded. Checking run status…')).toBeTruthy();

  readFailed = false;
  status = 'waiting_skill_approval';
  view.rerender(<RunnerPage platformObservability={false} />);
  expect(screen.getAllByRole('button', { name: `Approve ${runId}` })).toHaveLength(1);

  status = 'running';
  view.rerender(<RunnerPage platformObservability={false} />);
  expect(screen.getByText('Running…')).toBeTruthy();
  expect(screen.queryByRole('button', { name: `Approve ${runId}` })).toBeNull();
  expect(screen.queryByText('Decision recorded. Checking run status…')).toBeNull();
});

test('monitors a hosted run as soon as asynchronous start returns its identifier', async () => {
  const workflowId = 'long-review';
  const runId = 'long-review-run';
  vi.mocked(routeSearch).mockReturnValue(new URLSearchParams({ workflow: workflowId }));
  vi.mocked(useListWorkflowsQuery).mockReturnValue({
    data: { workflows: [{ workflow_id: workflowId, name: 'Long review', status: 'published' }] },
    refetch: vi.fn(),
  } as ReturnType<typeof useListWorkflowsQuery>);
  vi.mocked(useGetWorkflowVersionsQuery).mockReturnValue({
    currentData: { versions: [{ workflow_id: workflowId, version: 1, status: 'published',
      definition: { workflow_id: workflowId, inputs: [], steps: [] } }] },
    refetch: vi.fn(),
  } as ReturnType<typeof useGetWorkflowVersionsQuery>);
  const payload = { run: { run_id: runId, workflow_id: workflowId, version: 1,
    status: 'running', current_step: 'gather' } };
  vi.mocked(useGetRunQuery).mockImplementation((id) => (id === runId ? {
    data: payload, currentData: payload, refetch: vi.fn(),
  } : {}) as ReturnType<typeof useGetRunQuery>);
  startRun.mockReset();
  startRun.mockImplementation(() => ({ unwrap: async () => ({ run_id: runId, status: 'running' }) }));

  const view = render(<RunnerPage idempotentStarts asyncStarts />);
  fireEvent.click(screen.getByRole('button', { name: 'Review inputs' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start run' }));
  await screen.findByText('Running · gather');
  expect(startRun).toHaveBeenCalledWith({ workflow_id: workflowId, version: 1, inputs: {},
    idempotencyKey: expect.any(String), respondAsync: true });
  expect(useGetRunQuery).toHaveBeenCalledWith(runId, expect.objectContaining({ pollingInterval: 2000 }));

  view.unmount();
  vi.mocked(useGetRunQuery).mockClear();
  vi.mocked(routeSearch).mockReturnValue(new URLSearchParams({ run: runId }));
  render(<RunnerPage idempotentStarts asyncStarts />);
  expect(screen.getByText('Running · gather')).toBeTruthy();
  expect(useGetRunQuery).toHaveBeenCalledWith(runId, expect.objectContaining({ pollingInterval: 2000 }));
});
