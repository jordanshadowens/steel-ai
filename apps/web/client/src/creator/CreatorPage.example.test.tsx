import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { InputForm } from '../runner/InputForm';
import { updateDraft, workflowEditorReducer } from '../store/workflowEditor';
import { CreatorPage } from './CreatorPage';
import { incidentIntakeExample } from './incidentIntakeExample';

const requests = vi.hoisted(() => ({ save: vi.fn(), publish: vi.fn(), decide: vi.fn() }));
vi.mock('../api/steelApi', () => ({
  steelApi: {},
  useListSkillsQuery: () => ({ data: { skills: [] } }),
  useListWorkflowsQuery: () => ({ data: { workflows: [] } }),
  useSaveWorkflowMutation: () => [requests.save, {}],
  useSaveWorkflowVersionMutation: () => [vi.fn(), {}],
  useValidateWorkflowMutation: () => [vi.fn(), {}],
  usePreviewWorkflowMutation: () => [vi.fn(), {}],
  usePublishWorkflowMutation: () => [requests.publish, {}],
  useDecideApprovalMutation: () => [requests.decide, {}],
}));
vi.mock('./WorkflowAssist', () => ({ WorkflowAssist: () => null }));

function setup(hash = '#/') {
  window.history.replaceState(null, '', '/app/' + hash);
  const store = configureStore({ reducer: { workflowEditor: workflowEditorReducer } });
  render(<Provider store={store}><CreatorPage /></Provider>);
  return store;
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.stubGlobal('matchMedia', () => ({ addEventListener() {}, removeEventListener() {} }));
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

test('opens the editable starter and follows the normal save and publication flow', async () => {
  requests.save.mockReturnValue({ unwrap: async () => ({ ok: true, row: { version: 1, status: 'draft' } }) });
  requests.publish.mockReturnValue({ unwrap: async () => ({ approval_id: 17, status: 'pending' }) });
  requests.decide.mockReturnValue({ unwrap: async () => ({ status: 'approved' }) });
  const store = setup();

  fireEvent.click(screen.getByRole('button', { name: 'Start with an example' }));
  const { draft, openVersion } = store.getState().workflowEditor;
  const workflowId = draft!.workflow_id;
  expect(draft?.name).toBe('Incident intake');
  expect(workflowId).toMatch(/^incident-intake-[a-f0-9]{8}$/);
  expect(openVersion).toBeNull();
  expect(screen.getByText('Build incident handoff')).toBeTruthy();
  expect(requests.save).not.toHaveBeenCalled();
  expect(requests.publish).not.toHaveBeenCalled();

  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })); });
  expect(requests.save).toHaveBeenCalledWith({ definition: expect.objectContaining({
    workflow_id: workflowId, policy: expect.objectContaining({ execution_approval: 'first_run' }),
  }), created_by: 'human' });
  fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
  await act(async () => {
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Review publication' }))
      .getByRole('button', { name: 'Request approval' }));
  });
  expect(requests.publish).toHaveBeenCalledWith({ id: workflowId, version: 1 });
  expect(requests.decide).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Publication approval' }))
      .getByRole('button', { name: 'Approve' }));
  });
  expect(requests.decide).toHaveBeenCalledWith(expect.objectContaining({ id: 17, decision: 'approved' }));
  expect(screen.getByRole('link', { name: 'Run saved v1' }).getAttribute('href'))
    .toBe(`#/runner?workflow=${workflowId}&version=1`);
});

test('consumes the onboarding link and protects the draft from repeated links', () => {
  const store = setup('#/?example=incident-intake');
  const original = store.getState().workflowEditor.draft!;
  expect(original.name).toBe('Incident intake');
  expect(location.hash).toBe('#/');
  act(() => {
    store.dispatch(updateDraft({ ...original, name: 'My intake' }));
    history.replaceState(null, '', '/app/#/?example=incident-intake');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(store.getState().workflowEditor.draft?.name).toBe('My intake');
  expect(location.hash).toBe('#/');
});

test('shows meaningful example values in normal Runner input controls', () => {
  render(<InputForm def={incidentIntakeExample('incident-intake-test')} values={{}} errors={{}} onChange={vi.fn()} />);
  expect(screen.getByLabelText('Affected service *').getAttribute('placeholder')).toBe('checkout-api');
  expect(screen.getByLabelText('Severity *').getAttribute('placeholder')).toBe('high');
  expect(screen.getByLabelText('Incident summary *').getAttribute('placeholder'))
    .toBe('Checkout requests started timing out after a deploy.');
});
