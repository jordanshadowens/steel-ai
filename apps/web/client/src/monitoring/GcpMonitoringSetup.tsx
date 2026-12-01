import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { ModalDialog } from '../app/FocusTrap';
import { navigate, routeHref, type Route } from '../app/router';
import { getSession } from '../auth/session';
import { workspaceRequest } from '../designer/WorkspaceSetupImport';
import { importGoogleCloudModelDraft, inspectGoogleCloudModel, type GoogleCloudModelStatus, type WorkspaceSetup } from '../designer/workspaceSetup';
import { checkSetupSession, inspectGoogleCloudWorkflow, readGoogleCloudSetup, type GoogleCloudWorkflowSetup } from './googleCloudSetup';

type Preview = {
  epoch: number;
  model: WorkspaceSetup;
  modelStatus: GoogleCloudModelStatus;
  workflows: GoogleCloudWorkflowSetup[];
};

function workspaceLink(route: Route, query: URLSearchParams) {
  return {
    href: routeHref(route, query),
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      navigate(route, query);
    },
  };
}

function WorkflowSetupLink({ workflow, modelReady }: { workflow: GoogleCloudWorkflowSetup; modelReady: boolean }) {
  if (workflow.state === 'trashed') return <>This workflow is in Creator Trash. Restore it in the workflow library to review it.</>;
  if (workflow.state === 'missing') {
    return modelReady ? <a {...workspaceLink('creator', new URLSearchParams({ preset: workflow.template.workflow_id }))}>Review template in Creator</a>
      : <>Ready to review after the model is published.</>;
  }
  const target = workspaceLink('creator', new URLSearchParams({ workflow: workflow.template.workflow_id, version: String(workflow.version) }));
  if (workflow.state === 'conflict') return <>Review the custom version with this workflow ID. <a {...target}>Open existing workflow</a></>;
  return <>{workflow.state === 'published' ? 'Published' : 'Saved draft'} v{workflow.version}. <a {...target}>Open in Creator</a></>;
}

export function GcpMonitoringSetup({ onModelChange }: { onModelChange: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<'preview' | 'apply' | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  function close() {
    if (busy === 'apply') return;
    request.current?.abort();
    request.current = null;
    setBusy(null);
    setOpen(false);
    setPreview(null);
    setError('');
  }

  async function inspect() {
    if (request.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    const { epoch } = getSession();
    request.current = controller;
    setBusy('preview');
    setError('');
    setPreview(null);
    try {
      const bundle = await readGoogleCloudSetup(epoch, signal);
      const [modelStatus, ...workflows] = await Promise.all([
        inspectGoogleCloudModel(workspaceRequest(epoch, signal), bundle.model),
        ...bundle.workflows.map(template => inspectGoogleCloudWorkflow(template, epoch, signal)),
      ]);
      checkSetupSession(epoch, signal);
      setPreview({ epoch, model: bundle.model, modelStatus, workflows });
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not preview the Google Cloud setup.');
    } finally {
      controller.abort();
      if (request.current === controller) {
        request.current = null;
        setBusy(null);
      }
    }
  }

  async function applyModel() {
    if (preview?.modelStatus.state !== 'missing' || request.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    setBusy('apply');
    setError('');
    try {
      checkSetupSession(preview.epoch, signal);
      const modelStatus = await importGoogleCloudModelDraft(workspaceRequest(preview.epoch, signal), preview.model);
      checkSetupSession(preview.epoch, signal);
      setPreview({ ...preview, modelStatus });
      onModelChange();
    } catch (cause) {
      if (!signal.aborted) {
        setPreview(null);
        setError(cause instanceof Error ? cause.message : 'Could not apply the Google Cloud model.');
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(null);
      }
    }
  }

  return <>
    <button className="btn btn-primary" type="button" onClick={() => setOpen(true)}>Set up Google Cloud monitoring</button>
    {open && <ModalDialog label="Set up Google Cloud monitoring" wide onClose={close}>
      <h2>Set up Google Cloud monitoring</h2>
      <p>Preview the operational event model and two workflow templates for this workspace. Review and publish each workflow in Creator.</p>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">{busy === 'preview' ? 'Checking your workspace…' : 'Saving the Google Cloud model draft…'}</p>}
      {preview && <section aria-label="Google Cloud setup preview">
        <h3>Setup preview</h3>
        <ul>
          <li><strong>GcpOperationalEvent</strong>{' · '}
            {preview.modelStatus.state === 'missing' ? 'Model draft to create.' : preview.modelStatus.state === 'published' ? 'Compatible model published.' : <>
              Model draft ready for review. <a {...workspaceLink('designer', new URLSearchParams({ model: preview.modelStatus.typeId }))}>Open model in Data Designer</a> and choose <strong>Publish model</strong> after reviewing it.
            </>}
          </li>
          {preview.workflows.map(workflow => <li key={workflow.template.workflow_id}>
            <strong>{workflow.template.name}</strong>{' · '}<WorkflowSetupLink workflow={workflow} modelReady={preview.modelStatus.state === 'published'} />
          </li>)}
        </ul>
        <p>After publishing, create one <a href={routeHref('settings', new URLSearchParams({ section: 'tokens' }))}>workflow-scoped token</a> for each workflow.
          The <a href="/app/assets/steel-agent-toolkit.zip" download>Steel Agent toolkit</a> guide covers the collector, your Pub/Sub subscription, and scheduled reports.</p>
      </section>}
      <div className="dialog-actions">
        <button type="button" className="btn" disabled={busy === 'apply'} onClick={close}>{preview ? 'Close' : 'Cancel'}</button>
        {preview?.modelStatus.state === 'missing' ? <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => void applyModel()}>Apply model draft</button>
          : <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => void inspect()}>{preview ? 'Refresh preview' : 'Preview setup'}</button>}
      </div>
    </ModalDialog>}
  </>;
}
