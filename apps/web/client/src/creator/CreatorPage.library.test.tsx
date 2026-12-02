import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { WorkflowLibraryRow } from '../api/contracts';
import { steelApi } from '../api/steelApi';
import { acceptCookieAccount, configureRuntime, endAccount, getSession } from '../auth/session';
import { store } from '../store/store';
import { isDirty, updateDraft } from '../store/workflowEditor';
import { CreatorPage } from './CreatorPage';

vi.mock('./WorkflowAssist', () => ({ WorkflowAssist: () => null }));

function signIn(uid: string) {
  acceptCookieAccount({ uid, email: uid + '@example.test', sessionRef: uid + '-fixture-session', expiresAt: Date.now() + 60_000 });
}

function row(id: string, name: string) {
  return { workflow_id: id, version: 1, status: 'published', name } satisfies WorkflowLibraryRow;
}

function pendingWorkflows() {
  let resolve!: (rows: WorkflowLibraryRow[]) => void;
  const promise = new Promise<WorkflowLibraryRow[]>(done => { resolve = done; });
  return { promise, resolve };
}

function listWorkflows(resolveRows: () => WorkflowLibraryRow[] | Promise<WorkflowLibraryRow[]>,
  trashedRows: () => WorkflowLibraryRow[] = () => []) {
  const reads = vi.fn(resolveRows);
  vi.stubGlobal('fetch', vi.fn(async (input: Request | string) => {
    const url = new URL(input instanceof Request ? input.url : input, window.location.origin);
    if (url.pathname.endsWith('/api/workflows') && url.search === '') return Response.json({ workflows: await reads() });
    if (url.pathname.endsWith('/api/workflows') && url.searchParams.get('trash') === '1') {
      return Response.json({ workflows: trashedRows() });
    }
    if (url.pathname.endsWith('/api/skills')) return Response.json({ skills: [] });
    return Response.json({ error: 'Unexpected fixture request' }, { status: 500 });
  }));
  return reads;
}

function page() {
  return <Provider store={store}><CreatorPage key={getSession().epoch} /></Provider>;
}

function openLibrary() {
  fireEvent.click(screen.getByRole('button', { name: 'Workflows' }));
}

beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState(null, '', '/app/#/');
  configureRuntime({ mode: 'account', authMethod: 'cloud-session',
    firebase: { apiKey: 'public-fixture', projectId: 'fixture', authDomain: 'fixture.example.test' },
  });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});

afterEach(() => {
  cleanup();
  endAccount();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

it('refreshes externally published changes when reopening the library and retains unsaved editor changes', async () => {
  signIn('alice');
  const original = row('existing-workflow', 'Existing workflow');
  const external = row('published-outside', 'Published outside Creator');
  let serverRows = [original];
  const reads = listWorkflows(() => serverRows);
  render(page());

  fireEvent.click(screen.getByRole('button', { name: 'Start with an example' }));
  await waitFor(() => expect(steelApi.endpoints.listWorkflows.select()(store.getState()).data?.workflows).toEqual([original]));
  const draft = { ...store.getState().workflowEditor.draft!, name: 'Unsaved customer draft' };
  act(() => { store.dispatch(updateDraft(draft)); });
  expect(isDirty(store.getState().workflowEditor)).toBe(true);

  openLibrary();
  await screen.findByRole('button', { name: original.name });
  expect(screen.queryByRole('button', { name: external.name })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Close library' }));
  await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Workflow library' })).toBeNull());
  const readsBeforeReopen = reads.mock.calls.length;

  serverRows = [original, external];
  openLibrary();
  await screen.findByRole('button', { name: external.name });
  expect(reads).toHaveBeenCalledTimes(readsBeforeReopen + 1);
  expect(store.getState().workflowEditor.draft).toEqual(draft);
  expect(isDirty(store.getState().workflowEditor)).toBe(true);
});

it('shares an in-flight workflow read across a quick close and reopen', async () => {
  signIn('alice');
  const original = row('original-workflow', 'Original workflow');
  const refreshed = row('refreshed-workflow', 'Refreshed workflow');
  const response = pendingWorkflows();
  const reads = listWorkflows(() => [original]);
  render(page());
  fireEvent.click(screen.getByRole('button', { name: 'Start with an example' }));
  await waitFor(() => expect(steelApi.endpoints.listWorkflows.select()(store.getState()).data?.workflows).toEqual([original]));
  reads.mockReturnValueOnce(response.promise);

  openLibrary();
  await screen.findByRole('button', { name: original.name });
  await waitFor(() => expect(reads).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole('button', { name: 'Close library' }));
  openLibrary();
  await act(async () => { response.resolve([original, refreshed]); });
  await screen.findByRole('button', { name: refreshed.name });
  expect(reads).toHaveBeenCalledTimes(2);
});

it('discards a previous workspace refresh that completes after account change', async () => {
  signIn('alice');
  const oldRow = row('alice-workflow', 'Alice private workflow');
  const lateRow = row('alice-late-workflow', 'Alice late workflow');
  const currentRow = row('bob-workflow', 'Bob private workflow');
  const previous = pendingWorkflows();
  const reads = listWorkflows(() => getSession().uid === 'alice' ? [oldRow] : [currentRow]);
  const view = render(page());
  fireEvent.click(screen.getByRole('button', { name: 'Start with an example' }));
  await waitFor(() => expect(steelApi.endpoints.listWorkflows.select()(store.getState()).data?.workflows).toEqual([oldRow]));
  reads.mockReturnValueOnce(previous.promise);

  openLibrary();
  await screen.findByRole('button', { name: oldRow.name });
  await waitFor(() => expect(reads).toHaveBeenCalledTimes(2));
  act(() => {
    signIn('bob');
    view.rerender(page());
  });
  fireEvent.click(screen.getByRole('button', { name: 'Open workflow' }));
  await screen.findByRole('button', { name: currentRow.name });
  await act(async () => { previous.resolve([lateRow]); });
  expect(steelApi.endpoints.listWorkflows.select()(store.getState()).data?.workflows).toEqual([currentRow]);
  expect(screen.queryByRole('button', { name: oldRow.name })).toBeNull();
  expect(screen.queryByRole('button', { name: lateRow.name })).toBeNull();
});

it('refreshes cached Trash results when returning to that view', async () => {
  signIn('alice');
  const original = row('removed-first', 'First trashed workflow');
  const external = row('deleted-outside', 'Deleted outside Creator');
  let trashed = [original];
  listWorkflows(() => [], () => trashed);
  render(page());

  fireEvent.click(screen.getByRole('button', { name: 'Open workflow' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Trash' }));
  await screen.findByText(original.name);
  fireEvent.click(screen.getByRole('button', { name: 'Library' }));
  trashed = [original, external];
  fireEvent.click(screen.getByRole('button', { name: 'Trash' }));
  await screen.findByText(external.name);
});
