import type { WorkflowDefinition, WorkflowVersionRow } from '../api/contracts';
import { authenticatedFetch, sessionIsCurrent } from '../auth/session';
import { equalSetupValue, googleCloudModelSetup } from '../designer/workspaceSetup';

const setupAsset = '/app/assets/steel-google-cloud-monitoring.json';
export const googleCloudWorkflowIds = ['gcp-collect-operations', 'gcp-operations-review'] as const;
export type GoogleCloudWorkflowId = typeof googleCloudWorkflowIds[number];

export function isGoogleCloudWorkflowId(value: unknown): value is GoogleCloudWorkflowId {
  return googleCloudWorkflowIds.some(id => id === value);
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function checkSetupSession(epoch: number, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!sessionIsCurrent(epoch)) throw new Error('Your workspace session changed. Open the Google Cloud setup again.');
}

function isTemplate(value: unknown): value is WorkflowDefinition {
  return object(value) && isGoogleCloudWorkflowId(value.workflow_id) &&
    value.version === 1 && value.status === 'draft' && typeof value.name === 'string' &&
    Array.isArray(value.inputs) && Array.isArray(value.steps) && value.steps.length > 0;
}

export async function readGoogleCloudSetup(epoch: number, signal: AbortSignal) {
  checkSetupSession(epoch, signal);
  const response = await fetch(setupAsset, { credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal });
  checkSetupSession(epoch, signal);
  if (!response.ok) throw new Error('Could not load the Google Cloud setup. Try again.');
  const payload: unknown = await response.json();
  checkSetupSession(epoch, signal);
  if (!object(payload) || payload.format !== 'steel-google-cloud-monitoring/1' ||
      Object.keys(payload).length !== 3 ||
      !Array.isArray(payload.workflows) || payload.workflows.length !== googleCloudWorkflowIds.length ||
      !payload.workflows.every(isTemplate) || new Set(payload.workflows.map(row => row.workflow_id)).size !== googleCloudWorkflowIds.length) {
    throw new Error('The packaged Google Cloud setup is incomplete.');
  }
  return { model: googleCloudModelSetup(payload.schema), workflows: payload.workflows };
}

function workflowContent(definition: WorkflowDefinition) {
  const { ui, status, version, ...content } = definition;
  return content;
}

export type GoogleCloudWorkflowSetup = { template: WorkflowDefinition } & (
  | { state: 'missing' }
  | { state: 'draft' | 'published' | 'conflict'; version: number }
  | { state: 'trashed' }
);

export async function inspectGoogleCloudWorkflow(template: WorkflowDefinition, epoch: number,
  signal: AbortSignal): Promise<GoogleCloudWorkflowSetup> {
  checkSetupSession(epoch, signal);
  const response = await authenticatedFetch(`/api/workflows/${encodeURIComponent(template.workflow_id)}?include_deleted=1`, { signal });
  checkSetupSession(epoch, signal);
  if (response.status === 404) return { template, state: 'missing' };
  if (!response.ok) throw new Error(`Could not check ${template.name} in this workspace.`);
  const { versions } = await response.json() as { versions?: WorkflowVersionRow[] };
  checkSetupSession(epoch, signal);
  const latest = Array.isArray(versions) ? versions[0] : undefined;
  if (!latest || latest.workflow_id !== template.workflow_id || !Number.isSafeInteger(latest.version) || latest.version < 1) {
    throw new Error(`Could not check ${template.name} in this workspace.`);
  }
  if (latest.deleted_at) return { template, state: 'trashed' };
  const published = versions?.find(row => row.status === 'published');
  const matches = (row: WorkflowVersionRow) => row.definition && equalSetupValue(workflowContent(row.definition), workflowContent(template));
  if (published && matches(published)) return { template, state: 'published', version: published.version };
  if (latest.status === 'draft' && matches(latest)) return { template, state: 'draft', version: latest.version };
  return { template, state: 'conflict', version: latest.version };
}
