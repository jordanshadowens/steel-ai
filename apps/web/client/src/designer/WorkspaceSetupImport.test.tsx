import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkspaceSetupImport } from './WorkspaceSetupImport';

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), prepare: vi.fn(), apply: vi.fn(), epoch: 1 }));

vi.mock('../auth/session', () => ({
  authenticatedFetch: mocks.fetch,
  getSession: () => ({ epoch: mocks.epoch }),
  sessionIsCurrent: (epoch: number) => epoch === mocks.epoch,
}));

vi.mock('./workspaceSetup', async (original) => ({
  ...await original<typeof import('./workspaceSetup')>(),
  parseWorkspaceSetup: (value: unknown) => value,
  prepareWorkspaceSetup: mocks.prepare,
  applyWorkspaceSetup: mocks.apply,
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  mocks.epoch = 1;
});

function openSetup(source = '{}') {
  const refresh = vi.fn();
  render(<WorkspaceSetupImport onRefresh={refresh} />);
  fireEvent.click(screen.getByRole('button', { name: 'Import setup' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Setup JSON' }), { target: { value: source } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview setup' }));
  return refresh;
}

function enablePreview() {
  mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({}) });
  mocks.prepare.mockImplementation(async (request) => {
    await request('/export');
    return { missingModels: ['MetricPoint'], missingBindings: 1 };
  });
  mocks.apply.mockImplementation(async (request) => {
    await request('/import', { doc: {} });
    return { publishedModels: ['MetricPoint'], insertedBindings: 1 };
  });
}

it('shows a preview before making changes and refreshes Designer after Apply', async () => {
  enablePreview();
  const refresh = openSetup();
  const apply = await screen.findByRole('button', { name: 'Apply setup' });
  expect(screen.getByText('MetricPoint')).toBeTruthy();
  expect(screen.getByText('1 binding to add')).toBeTruthy();
  expect(mocks.apply).not.toHaveBeenCalled();
  expect(mocks.fetch).toHaveBeenCalledWith('/api/designer/export', undefined);
  fireEvent.click(apply);
  expect(await screen.findByText(/Published 1 model and added 1 binding/)).toBeTruthy();
  expect(mocks.fetch).toHaveBeenCalledWith('/api/designer/import', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"doc":{}}',
  });
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('does not apply a preview to a different signed-in workspace', async () => {
  enablePreview();
  openSetup();
  const apply = await screen.findByRole('button', { name: 'Apply setup' });
  mocks.epoch++;
  fireEvent.click(apply);
  expect((await screen.findByRole('alert')).textContent).toContain('workspace session changed');
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Preview setup' })).toBeTruthy();
});

const customerSchema = {
  format: 'steel-schema/1',
  types: [{ name: 'OperationalEvent', fields: [{ name: 'message', ftype: 'text' }], relationships: [] }],
};

it('previews a standalone schema and applies only the create-drafts endpoint', async () => {
  mocks.fetch.mockResolvedValueOnce(Response.json({ ok: true, creates: ['OperationalEvent'] }))
    .mockResolvedValueOnce(Response.json({ ok: true, created: [{ name: 'OperationalEvent', type_id: 'ut_event' }] }));
  const refresh = openSetup(JSON.stringify(customerSchema));
  const apply = await screen.findByRole('button', { name: 'Import as drafts' });
  expect(screen.getByText('Models to create as drafts')).toBeTruthy();
  expect(screen.getByText('OperationalEvent')).toBeTruthy();
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
  expect(mocks.fetch.mock.calls[0][0]).toBe('/api/designer/import/validate');

  fireEvent.click(apply);
  expect(await screen.findByText(/Imported 1 model draft/)).toBeTruthy();
  expect(mocks.fetch.mock.calls).toEqual([
    ['/api/designer/import/validate', expect.objectContaining({ body: JSON.stringify({ doc: customerSchema }) })],
    ['/api/designer/import', expect.objectContaining({ body: JSON.stringify({ doc: customerSchema }) })],
  ]);
  expect(mocks.apply).not.toHaveBeenCalled();
  expect(refresh).toHaveBeenCalledOnce();
});

it('does not offer to import a standalone schema over an existing model', async () => {
  mocks.fetch.mockResolvedValue(Response.json({ ok: false, creates: [], errors: [],
    conflicts: [{ name: 'OperationalEvent', reason: 'name already exists' }] }));
  const refresh = openSetup(JSON.stringify(customerSchema));
  expect((await screen.findByRole('alert')).textContent).toContain('A model named OperationalEvent already exists.');
  expect(screen.queryByRole('button', { name: 'Import as drafts' })).toBeNull();
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
  expect(refresh).not.toHaveBeenCalled();
});
