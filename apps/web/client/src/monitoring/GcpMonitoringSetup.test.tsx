import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { GcpMonitoringSetup } from './GcpMonitoringSetup';

const session = vi.hoisted(() => ({ epoch: 1, runtime: vi.fn() }));
vi.mock('../auth/session', () => ({
  authenticatedFetch: session.runtime,
  getSession: () => ({ epoch: session.epoch }),
  sessionIsCurrent: (epoch: number) => epoch === session.epoch,
}));

const schema = { format: 'steel-schema/1', types: [{ name: 'GcpOperationalEvent', relationships: [],
  fields: [{ name: 'source_id', ftype: 'text', unique: true, required: true }],
}] };
const collect = { workflow_id: 'gcp-collect-operations', name: 'Collect Google Cloud operations', version: 1, status: 'draft',
  inputs: [], steps: [{ step_id: 'collect', type: 'input_collection' }] };
const review = { ...collect, workflow_id: 'gcp-operations-review', name: 'Review Google Cloud operations' };
const bundle = { format: 'steel-google-cloud-monitoring/1', schema, workflows: [collect, review] };

function arrange({ publishedModel = false, collectRow, reviewRow }: {
  publishedModel?: boolean;
  collectRow?: Record<string, unknown>;
  reviewRow?: Record<string, unknown>;
} = {}) {
  const asset = vi.fn(async () => Response.json(bundle));
  vi.stubGlobal('fetch', asset);
  const mutations: Array<{path: string; body: unknown}> = [];
  const model = { type_id: 'type-gcp', name: 'GcpOperationalEvent', status: 'active', version: publishedModel ? 1 : 0 };
  let fields = schema.types[0].fields.map(field => ({ ...field, status: 'active' }));
  let created = publishedModel;
  session.runtime.mockImplementation(async (path: string, options?: RequestInit) => {
    if (options?.method === 'POST' && !path.endsWith('/import/validate')) {
      mutations.push({ path, body: JSON.parse(String(options.body)) });
    }
    switch (path) {
      case '/api/designer/types?include_archived=1': return Response.json({ types: created ? [model] : [] });
      case '/api/designer/import/validate': return Response.json({ ok: true });
      case '/api/designer/import': created = true; return Response.json({ ok: true });
      case '/api/designer/types/type-gcp': return Response.json({ type: { ...model, fields, relationships: [], draft_sha256: 'current' } });
      case '/api/designer/types/type-gcp/versions/1': return Response.json({ spec: { ...model, fields, status: 'published' } });
      case '/api/workflows/gcp-collect-operations?include_deleted=1':
        return collectRow ? Response.json({ versions: [collectRow] }) : new Response(null, { status: 404 });
      case '/api/workflows/gcp-operations-review?include_deleted=1':
        return reviewRow ? Response.json({ versions: [reviewRow] }) : new Response(null, { status: 404 });
      default: throw new Error('Unexpected path in setup test: ' + path);
    }
  });
  const refresh = vi.fn();
  render(<GcpMonitoringSetup onModelChange={refresh} />);
  fireEvent.click(screen.getByRole('button', { name: 'Set up Google Cloud monitoring' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Set up Google Cloud monitoring' }));
  return { asset, mutations, refresh, dialog,
    publishModel: () => { model.version = 1; },
    addConflictingDraft: () => { created = true; fields = fields.map(field => ({ ...field, unique: false })); },
  };
}

beforeEach(() => window.history.replaceState(null, '', '/app/#/monitoring'));
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.unstubAllGlobals(); session.epoch = 1; });

test('previews the shipped model and workflows and hands off the draft for explicit publication', async () => {
  const { asset, mutations, refresh, dialog, publishModel } = arrange();
  expect(asset).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Preview setup' }));
  const apply = await dialog.findByRole('button', { name: 'Apply model draft' });
  expect(asset).toHaveBeenCalledWith('/app/assets/steel-google-cloud-monitoring.json', {
    credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: expect.any(AbortSignal),
  });
  expect(dialog.getByText('Collect Google Cloud operations')).toBeTruthy();
  expect(dialog.getByText('Review Google Cloud operations')).toBeTruthy();
  expect(dialog.queryByRole('link', { name: 'Review template in Creator' })).toBeNull();
  expect(mutations).toEqual([]);

  fireEvent.click(apply);
  expect((await dialog.findByRole('link', { name: 'Open model in Data Designer' })).getAttribute('href'))
    .toBe('#/designer?model=type-gcp');
  expect(dialog.queryByRole('link', { name: 'Review template in Creator' })).toBeNull();
  expect(mutations).toEqual([{ path: '/api/designer/import', body: { doc: schema } }]);
  expect(refresh).toHaveBeenCalledOnce();

  publishModel();
  fireEvent.click(dialog.getByRole('button', { name: 'Refresh preview' }));
  const templates = await dialog.findAllByRole('link', { name: 'Review template in Creator' });
  expect(templates.map(link => link.getAttribute('href'))).toEqual(['#/?preset=gcp-collect-operations', '#/?preset=gcp-operations-review']);
  expect(dialog.getByRole('link', { name: 'workflow-scoped token' }).getAttribute('href')).toBe('#/settings?section=tokens');
  fireEvent.click(templates[0]);
  expect(location.hash).toBe('#/?preset=gcp-collect-operations');
});

test('reopens compatible saved versions and surfaces name conflicts without replacing them', async () => {
  const { dialog, mutations } = arrange({ publishedModel: true,
    collectRow: { workflow_id: collect.workflow_id, version: 3, status: 'published', definition: { ...collect, ui: { positions: {} }, version: 3 } },
    reviewRow: { workflow_id: review.workflow_id, version: 4, status: 'draft', definition: { ...review, name: 'A custom review' } },
  });
  fireEvent.click(dialog.getByRole('button', { name: 'Preview setup' }));
  expect((await dialog.findByRole('link', { name: 'Open in Creator' })).getAttribute('href'))
    .toBe('#/?workflow=gcp-collect-operations&version=3');
  expect(dialog.getByRole('link', { name: 'Open existing workflow' }).getAttribute('href'))
    .toBe('#/?workflow=gcp-operations-review&version=4');
  expect(dialog.queryByRole('link', { name: 'Review template in Creator' })).toBeNull();
  expect(dialog.queryByRole('button', { name: 'Apply model draft' })).toBeNull();
  expect(mutations).toEqual([]);
});

test('cannot apply a model preview from an earlier workspace session', async () => {
  const { dialog, mutations } = arrange();
  fireEvent.click(dialog.getByRole('button', { name: 'Preview setup' }));
  const apply = await dialog.findByRole('button', { name: 'Apply model draft' });
  session.epoch++;
  fireEvent.click(apply);
  expect((await dialog.findByRole('alert')).textContent).toContain('workspace session changed');
  expect(mutations).toEqual([]);
});

test('refuses an incompatible Designer draft created after preview', async () => {
  const { dialog, mutations, addConflictingDraft } = arrange();
  fireEvent.click(dialog.getByRole('button', { name: 'Preview setup' }));
  const apply = await dialog.findByRole('button', { name: 'Apply model draft' });
  addConflictingDraft();
  fireEvent.click(apply);
  expect((await dialog.findByRole('alert')).textContent).toContain('Review the existing GcpOperationalEvent draft');
  expect(mutations).toEqual([]);
});
