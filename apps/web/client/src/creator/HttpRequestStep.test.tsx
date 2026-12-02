import { useRef, useState } from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { WorkflowDefinition } from '../api/contracts';
import { configureRuntime, parseRuntimeConfig } from '../auth/session';
import { openDefinition, selectStep, workflowEditorReducer } from '../store/workflowEditor';
import { blankDefinition, renameStep, renameWorkflowInput, savePayload } from './adapter';
import { Inspector } from './Inspector';
import { Palette, type PaletteDrag } from './Palette';
import { availableRefs, runPreflight } from './preflight';

vi.mock('../api/steelApi', () => ({
  useListWorkflowsQuery: () => ({ data: { workflows: [] } }),
  useListSkillsQuery: () => ({ data: { skills: [] } }),
}));

const account = {
  mode: 'account',
  firebase: { apiKey: 'public-fixture', projectId: 'fixture', authDomain: 'fixture.firebaseapp.com' },
};

function openCanvas(definition: WorkflowDefinition, selected?: string) {
  const store = configureStore({ reducer: { workflowEditor: workflowEditorReducer } });
  store.dispatch(openDefinition({ workflowId: definition.workflow_id, version: null, definition }));
  if (selected) store.dispatch(selectStep(selected));

  function Controls() {
    const drag = useRef<PaletteDrag | null>(null);
    const [body, setBody] = useState<{ loop: string; step: string } | null>(null);
    return <>
      <Palette drag={drag} onInserted={(id) => store.dispatch(selectStep(id))} />
      <Inspector bodySel={body} setBodySel={setBody} />
    </>;
  }

  const view = render(<Provider store={store}><ReactFlowProvider><Controls /></ReactFlowProvider></Provider>);
  return { ...view, draft: () => store.getState().workflowEditor.draft! };
}

function editField(label: string, value: string) {
  const field = screen.getByLabelText(label);
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
  return field;
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  window.history.replaceState(null, '', '/app/#/');
  configureRuntime(parseRuntimeConfig({ ...account, workspaceHttpRequests: true }));
});

afterEach(() => {
  cleanup();
  configureRuntime({ mode: 'local' });
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it('adds a connected HTTP Request and preserves literal and workflow value edits in saved JSON', () => {
  const start = blankDefinition();
  start.inputs = [{ name: 'request_path', type: 'string' }];
  start.steps![0].config = { fields: ['request_path'] };
  const view = openCanvas(start);

  fireEvent.click(screen.getByRole('button', { name: '+ Add step' }));
  fireEvent.change(screen.getByLabelText('Search step types'), { target: { value: 'http_request' } });
  fireEvent.click(screen.getByRole('button', { name: /HTTP Request/ }));
  expect(view.draft().steps?.[0].on_success).toBe('step2');
  expect(view.draft().steps?.[1]).toMatchObject({ type: 'http_request', name: 'HTTP Request', config: { connection: 'http', path: '' } });
  expect(screen.getByRole('link', { name: 'Open HTTPS service settings' }).getAttribute('href')).toBe('#/settings?section=http');

  expect((screen.getByLabelText('Connection reference') as HTMLSelectElement).value).toBe('http');
  editField('Request path', '/health?detail=basic');
  const literal = savePayload(view.draft(), null);
  expect(literal.steps?.[1].config).toEqual({ connection: 'http', path: '/health?detail=basic' });
  expect(runPreflight(literal, [])).toEqual([]);

  fireEvent.change(screen.getByLabelText('Path source'), { target: { value: 'reference' } });
  editField('Path value', 'request_path');
  const bound: WorkflowDefinition = JSON.parse(JSON.stringify(savePayload(view.draft(), null)));
  expect(bound.steps?.[1].config).toEqual({ connection: 'http', path: { from: 'request_path' } });
  expect(runPreflight(bound, [])).toEqual([]);
  expect(availableRefs(bound, 'future').map((option) => option.ref)).toEqual(expect.arrayContaining(['step2.status', 'step2.data', 'step2.observed_at']));
  expect(renameWorkflowInput(bound, 0, 'path')?.steps?.[1].config?.path).toEqual({ from: 'path' });

  view.unmount();
  openCanvas(bound, 'step2');
  expect((screen.getByLabelText('Path source') as HTMLSelectElement).value).toBe('reference');
  expect((screen.getByLabelText('Path value') as HTMLInputElement).value).toBe('request_path');
});

it('keeps stored HTTP Request steps editable on older hosts while the palette hides insertion', () => {
  configureRuntime(parseRuntimeConfig({ ...account, workspaceHttpRequests: 'true' }));
  const start = blankDefinition();
  start.steps![0].on_success = 'read';
  start.steps!.push({ step_id: 'read', type: 'http_request', name: 'Read service',
    config: { connection: 'portable-service', path: '/health' }, on_success: 'end' });
  const view = openCanvas(start, 'read');

  fireEvent.click(screen.getByRole('button', { name: '+ Add step' }));
  expect(screen.queryByRole('button', { name: /HTTP Request/ })).toBeNull();
  expect((screen.getByLabelText('Connection reference') as HTMLSelectElement).value).toBe('portable-service');
  editField('Request path', '/status');
  expect(view.draft().steps?.[1].config).toEqual({ connection: 'portable-service', path: '/status' });
  fireEvent.change(screen.getByLabelText('Connection reference'), { target: { value: 'http' } });
  expect(view.draft().steps?.[1].config).toEqual({ connection: 'http', path: '/status' });
});

it('rejects an absolute or credential-bearing literal and flags unknown reference roots', () => {
  const start = blankDefinition();
  start.steps![0].on_success = 'read';
  start.steps!.push({ step_id: 'read', type: 'http_request', name: 'Read service',
    config: { connection: 'http', path: '/health' }, on_success: 'end' });
  const view = openCanvas(start, 'read');

  const field = editField('Request path', 'https://another.example.test/health');
  expect(field.getAttribute('aria-invalid')).toBe('true');
  expect(view.draft().steps?.[1].config?.path).toBe('');
  editField('Request path', '/health?access%5Ftoken=example-secret');
  expect(screen.getByText('Set credentials in HTTPS service settings.')).toBeTruthy();
  expect(JSON.stringify(view.draft())).not.toContain('example-secret');

  fireEvent.change(screen.getByLabelText('Path source'), { target: { value: 'reference' } });
  editField('Path value', 'unknown.data');
  expect(runPreflight(view.draft(), [])).toEqual([{
    stepId: 'read', severity: 'error', message: 'Choose an input or an earlier step result containing a path.',
  }]);
});

it('adds the step inside a loop and keeps an outer step reference valid when renamed', () => {
  const start = blankDefinition();
  start.inputs = [{ name: 'paths', type: 'array' }, { name: 'request_path', type: 'string' }];
  start.steps![0].config = { fields: ['paths', 'request_path'] };
  start.steps![0].on_success = 'review';
  start.steps!.push({ step_id: 'review', type: 'iteration', name: 'Review services',
    config: { over: 'paths', body: [], max_iterations: 10 }, on_success: 'end' });
  const view = openCanvas(start, 'review');

  fireEvent.change(screen.getByLabelText('Body step type'), { target: { value: 'http_request' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add to body' }));
  fireEvent.change(screen.getByLabelText('Path source'), { target: { value: 'reference' } });
  editField('Path value', 'item');
  expect(runPreflight(view.draft(), [])).toEqual([]);
  editField('Path value', 'start.request_path');
  const changed = renameStep(view.draft(), 'start', 'collect');
  expect(changed?.steps?.[1].config?.body).toMatchObject([
    { step_id: 'b1', type: 'http_request', config: { connection: 'http', path: { from: 'collect.request_path' } } },
  ]);
  expect(runPreflight(changed!, [])).toEqual([]);
});
