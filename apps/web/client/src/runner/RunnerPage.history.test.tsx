import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { RunRow } from '../api/contracts';
import { acceptCookieAccount, configureRuntime, endAccount } from '../auth/session';
import { store } from '../store/store';
import { RunnerPage } from './RunnerPage';

const alpha = 'alpha-workflow';
const beta = 'beta-workflow';
const alphaRun = { run_id: 'alpharun-01', workflow_id: alpha, version: 2, status: 'sealed' } satisfies RunRow;
const betaRun = { run_id: 'beta-run-01', workflow_id: beta, version: 2, status: 'sealed',
  outputs: { summary: 'Recorded Beta result' } } satisfies RunRow;
const newRun = { ...alphaRun, run_id: 'newalpha-02' };

function pendingRuns() {
  let resolve!: (rows: RunRow[]) => void;
  const promise = new Promise<RunRow[]>(done => { resolve = done; });
  return { promise, resolve };
}

function server(loadHistory: (workflowId: string) => RunRow[] | Promise<RunRow[]>) {
  const historyReads = vi.fn(loadHistory);
  const fetchMock = vi.fn(async (input: Request | string) => {
    const url = new URL(input instanceof Request ? input.url : input, window.location.origin);
    const path = url.pathname.replace(/^\/cloud-runtime/, '');
    if (path === '/api/runs') return Response.json({ runs: await historyReads(url.searchParams.get('workflow_id') ?? '') });
    if (path === '/api/runs/' + betaRun.run_id) return Response.json({ run: betaRun });
    if (path === '/api/workflows') return Response.json({
      workflows: [alpha, beta].map(workflow_id => ({ workflow_id, version: 2, status: 'published' })),
    });
    if (path === '/api/workflows/' + alpha || path === '/api/workflows/' + beta) {
      const workflow_id = path.slice('/api/workflows/'.length);
      return Response.json({ versions: [2, 1].map(version => ({ workflow_id, version, status: 'published',
        definition: { workflow_id, name: workflow_id, inputs: [], steps: [] } })) });
    }
    if (path === '/api/approvals') return Response.json({ approvals: [] });
    if (path === '/api/documents') return Response.json({ documents: [] });
    return Response.json({ error: 'Unexpected fixture request' }, { status: 500 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { historyReads, fetchMock };
}

function runner() {
  return render(<Provider store={store}><RunnerPage platformObservability={false} /></Provider>);
}

const historyRegion = () => within(screen.getByRole('region', { name: 'Run history' }));

beforeEach(() => {
  window.history.replaceState(null, '', '/app/#/runner?workflow=' + alpha + '&version=2');
  configureRuntime({ mode: 'account', authMethod: 'cloud-session',
    firebase: { apiKey: 'public-fixture', projectId: 'fixture', authDomain: 'fixture.example.test' },
  });
  acceptCookieAccount({ uid: 'runner-fixture', sessionRef: 'runner-fixture-session', expiresAt: Date.now() + 60_000 });
});

afterEach(() => {
  cleanup();
  endAccount();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

test('scopes history to the current workflow while it loads and opens the exact recorded run', async () => {
  const nextHistory = pendingRuns();
  const { historyReads, fetchMock } = server(id => id === alpha ? [alphaRun] : nextHistory.promise);
  runner();
  await historyRegion().findByRole('button', { name: /alpharun/ });
  expect((await screen.findByLabelText('Workflow') as HTMLSelectElement).value).toBe(alpha);
  expect((await screen.findByLabelText('Published version') as HTMLSelectElement).value).toBe('2');

  fireEvent.change(screen.getByLabelText('Workflow'), { target: { value: beta } });
  await waitFor(() => expect(historyReads).toHaveBeenLastCalledWith(beta));
  expect(historyRegion().queryByRole('button', { name: /alpharun/ })).toBeNull();
  expect(historyRegion().getByText('Loading runs…')).toBeTruthy();
  expect(historyRegion().queryByText('No runs match.')).toBeNull();

  await act(async () => { nextHistory.resolve([betaRun]); });
  const record = await historyRegion().findByRole('button', { name: /beta-run/ });
  fireEvent.click(record);
  expect(window.location.hash).toBe('#/runner?run=' + betaRun.run_id);
  expect(await screen.findByText('Recorded Beta result')).toBeTruthy();
  expect(screen.queryByLabelText('Workflow')).toBeNull();
  expect(fetchMock.mock.calls.every(([input]) => input instanceof Request && input.method === 'GET')).toBe(true);
});

test('shows same-workflow cached rows while refreshing external runs on reopen', async () => {
  const nextHistory = pendingRuns();
  const { historyReads } = server(() => [alphaRun]);
  const view = runner();
  await historyRegion().findByRole('button', { name: /alpharun/ });
  expect(historyReads).toHaveBeenCalledTimes(1);
  view.unmount();

  historyReads.mockReturnValueOnce(nextHistory.promise);
  runner();
  await waitFor(() => expect(historyReads).toHaveBeenCalledTimes(2));
  expect(historyRegion().getByRole('button', { name: /alpharun/ })).toBeTruthy();
  expect(historyRegion().queryByText('Loading runs…')).toBeNull();
  expect(historyRegion().queryByRole('button', { name: /newalpha/ })).toBeNull();

  await act(async () => { nextHistory.resolve([newRun, alphaRun]); });
  await historyRegion().findByRole('button', { name: /newalpha/ });
  expect(historyRegion().getByRole('button', { name: /alpharun/ })).toBeTruthy();
  expect(historyReads.mock.calls).toEqual([[alpha], [alpha]]);
});
