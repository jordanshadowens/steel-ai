import { useId, useState, type FormEvent } from 'react';
import { runStatusLabel } from '../api/runStatus';
import {
  useListWorkspaceAgentsQuery,
  useSaveWorkspaceScheduleMutation,
  useSetWorkspaceScheduleStateMutation,
  workspaceConnectionLabel,
  workspaceScheduleLabel,
  type WorkspaceAgent,
  type WorkspaceSchedule,
  type WorkspaceScheduleConfig,
} from '../api/workspaceAgentsApi';
import { routeHref } from '../app/router';
import { getSession } from '../auth/session';

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const toolkitHref = '/app/assets/steel-agent-toolkit.zip';
const googleCloudReviewWorkflow = 'gcp-operations-review';
const privateStatePath = 'ABSOLUTE_PRIVATE_STATE_PATH';
const workflowInputsPath = 'ABSOLUTE_WORKFLOW_INPUTS_PATH';
const timeZoneOptions = ['UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? [])]
  .map((zone) => <option key={zone} value={zone} />);
const dispatchLabels = {
  offered: 'Waiting for runner',
  admitted: 'Accepted by runner',
  skipped: 'Skipped',
  rejected: 'Rejected by runner',
  interrupted: 'Interrupted',
} satisfies Record<NonNullable<WorkspaceSchedule['last_dispatch']>['status'], string>;
const dispatchReasons: Record<string, string> = {
  workflow_unavailable: 'The selected published version was unavailable.',
  missed_while_offline: 'The runner was offline when this run was due.',
  worker_unavailable: 'No runner was available for this attempt.',
  previous_run_active: 'The previous scheduled run was still active.',
  offer_expired: 'The runner did not accept the run before the offer expired.',
  schedule_changed: 'The schedule was updated before the run started.',
  schedule_stopped: 'The schedule was stopped before the run started.',
  invalid_inputs: 'The runner could not supply the required workflow inputs.',
  request_rejected: 'The runner rejected the request to start this run.',
  admission_interrupted: 'The runner connection was interrupted while starting this run.',
};

interface ScheduleDraft {
  cadence: WorkspaceScheduleConfig['cadence'];
  timeZone: string;
  interval: string;
  localTime: string;
  days: number[];
  catchUp: boolean;
  revision: number;
}

function toDraft(schedule: WorkspaceSchedule | null): ScheduleDraft {
  return {
    cadence: schedule?.cadence ?? 'interval',
    timeZone: schedule?.time_zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC',
    interval: schedule?.cadence === 'interval' ? String(schedule.interval_minutes) : '60',
    localTime: schedule && schedule.cadence !== 'interval' ? schedule.local_time : '09:00',
    days: schedule?.cadence === 'weekly' ? schedule.weekdays : [1],
    catchUp: schedule?.catch_up === true,
    revision: schedule?.revision ?? 0,
  };
}

function configuration(form: ScheduleDraft, version: number, reconnectSupported: boolean): WorkspaceScheduleConfig {
  const time_zone = form.timeZone.trim();
  try {
    if (!time_zone || /^[+-]/.test(time_zone)) throw new Error();
    new Intl.DateTimeFormat(undefined, { timeZone: time_zone });
  } catch {
    throw new Error('Enter a time zone such as America/New_York or UTC.');
  }
  const common = { version, time_zone, ...(reconnectSupported ? { catch_up: form.catchUp } : {}) };
  if (form.cadence === 'interval') {
    const interval_minutes = Number(form.interval);
    if (!Number.isInteger(interval_minutes) || interval_minutes < 1 || interval_minutes > 10080) {
      throw new Error('Enter a whole number from 1 to 10,080 minutes.');
    }
    return { ...common, cadence: 'interval', interval_minutes };
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(form.localTime)) throw new Error('Enter a time of day.');
  if (form.cadence === 'daily') return { ...common, cadence: 'daily', local_time: form.localTime };
  if (!form.days.length) throw new Error('Select at least one day of the week.');
  return { ...common, cadence: 'weekly', local_time: form.localTime, weekdays: [...form.days].sort() };
}

function describeError(error: unknown, fallback: string) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' &&
      error.status >= 400 && error.status < 500 && 'data' in error && error.data &&
      typeof error.data === 'object' && 'error' in error.data && typeof error.data.error === 'string') {
    return error.data.error;
  }
  return fallback;
}

function ScheduleTime({ value, timeZone }: { value: string; timeZone?: string }) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return <>Unavailable</>;
  return <time dateTime={value}>{date.toLocaleString(undefined, {
    timeZone, year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  })}</time>;
}

function GoogleCloudReportInstructions() {
  return <>
    <p>If a standard runner is already connected for this workflow, stop that process before starting the report runner.</p>
    <h4>Email with Resend SMTP</h4>
    <p>Configure a verified sender and an approved recipient in your host’s secret environment.
      Set <code>STEEL_SRE_RESEND_API_KEY</code>, <code>STEEL_SRE_REPORT_FROM</code> and <code>STEEL_SRE_REPORT_TO</code>.
      See <a href="https://resend.com/docs/send-with-smtp" target="_blank" rel="noreferrer">Resend SMTP setup</a>.</p>
    <pre className="runner-launch-command"><code>{`python -m agents.gcp_monitoring.report --transport resend-smtp --state-dir "${privateStatePath}"`}</code></pre>
    <details>
      <summary>Send reports to an HTTPS webhook</summary>
      <p>Set <code>STEEL_SRE_REPORT_URL</code> and, if needed, <code>STEEL_SRE_REPORT_TOKEN</code> in your host’s secret environment.
        Use an approved receiver that deduplicates by <code>Idempotency-Key</code> and returns a successful response for accepted retries.</p>
      <pre className="runner-launch-command"><code>{`python -m agents.gcp_monitoring.report --transport webhook --state-dir "${privateStatePath}"`}</code></pre>
    </details>
  </>;
}

function ScheduleForm({ record, version, requiresInputs, reconnectSupported, onViewRun }: {
  record: WorkspaceAgent;
  version: number;
  requiresInputs: boolean;
  reconnectSupported: boolean;
  onViewRun: (runId: string) => void;
}) {
  const reconnectHelp = useId();
  const [draft, setDraft] = useState<ScheduleDraft | null>(null);
  const [updated, setUpdated] = useState<WorkspaceAgent | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [save, saving] = useSaveWorkspaceScheduleMutation();
  const [setState, changing] = useSetWorkspaceScheduleStateMutation();
  const agent = updated && (updated.schedule?.revision ?? 0) > (record.schedule?.revision ?? 0) ? updated : record;
  const { schedule, workflow_id: workflowId, latest_run: latestRun } = agent;
  const form = draft ?? toDraft(schedule);
  const pending = saving.isLoading || changing.isLoading;
  const changedElsewhere = draft !== null && draft.revision !== (schedule?.revision ?? 0);
  const canScheduleVersion = agent.schedule_capable !== false || agent.version !== version;
  const canStartSchedule = agent.schedule_capable !== false || agent.version !== schedule?.version;
  const isGoogleCloudReview = workflowId === googleCloudReviewWorkflow;
  const useReportRunner = isGoogleCloudReview && !requiresInputs;
  const canShowRunnerSetup = canScheduleVersion && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(workflowId) &&
    (useReportRunner || agent.connection_status !== 'online');

  function edit(patch: Partial<ScheduleDraft>) {
    setDraft({ ...form, ...patch });
    setError('');
    setNotice('');
  }

  async function saveSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (changedElsewhere || !canScheduleVersion) return;
    setError('');
    setNotice('');
    try {
      const config = configuration(form, version, reconnectSupported);
      const result = await save({ workflowId, config, revision: form.revision }).unwrap();
      setUpdated(result.agent);
      setDraft(null);
      setNotice(result.agent.schedule?.enabled ? 'Schedule saved.' : 'Schedule saved. Start it when you are ready.');
    } catch (failure) {
      setError(describeError(failure, 'Could not save the schedule. Try again.'));
    }
  }

  async function toggle() {
    if (!schedule) return;
    const action = schedule.enabled ? 'stop' : 'start';
    setError('');
    setNotice('');
    try {
      const result = await setState({ workflowId, action, revision: schedule.revision }).unwrap();
      setUpdated(result.agent);
      if (draft && !changedElsewhere) setDraft({ ...draft, revision: result.agent.schedule?.revision ?? 0 });
      setNotice(action === 'start' ? 'Schedule start requested.' : 'Schedule paused.');
    } catch (failure) {
      setError(describeError(failure, `Could not ${action} the schedule. Try again.`));
    }
  }

  const dispatch = schedule?.last_dispatch;
  return <>
    <dl className="runner-schedule-summary">
      <div><dt>Schedule</dt><dd>{workspaceScheduleLabel(schedule)}{schedule && ` · v${schedule.version}`}</dd></div>
      <div><dt>Connection</dt><dd>{workspaceConnectionLabel[agent.connection_status]}</dd></div>
      {agent.last_heartbeat_at && <div><dt>Last runner check-in</dt><dd><ScheduleTime value={agent.last_heartbeat_at} /></dd></div>}
      {schedule?.enabled && schedule.next_due_at && <div><dt>Next due</dt><dd>
        <ScheduleTime value={schedule.next_due_at} timeZone={schedule.time_zone} />
      </dd></div>}
      {dispatch && <div><dt>Last dispatch</dt><dd>{dispatchLabels[dispatch.status]} · <ScheduleTime value={dispatch.due_at} timeZone={schedule?.time_zone} />
        {dispatch.reason && <span className="runner-schedule-reason">{dispatchReasons[dispatch.reason] ?? dispatch.reason}</span>}
      </dd></div>}
      {latestRun && <div><dt>Latest run</dt><dd><a href={routeHref('runner', new URLSearchParams({ run: latestRun.run_id }))} onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onViewRun(latestRun.run_id);
      }}>
        {runStatusLabel(latestRun.status)} · View execution
      </a></dd></div>}
    </dl>
    {isGoogleCloudReview && <p><a href={routeHref('monitoring')}>Open Google Cloud monitoring</a> to see this workspace’s stored observations.</p>}
    {isGoogleCloudReview && requiresInputs && <p className="status-line">Scheduled reports require a review version without required inputs.</p>}
    {canShowRunnerSetup && <section className="runner-schedule-connect" aria-label={useReportRunner ? 'Connect the Google Cloud report runner' : 'Connect a runner'}>
      <h3>{useReportRunner ? 'Connect the Google Cloud report runner' : 'Connect a runner'}</h3>
      <p><a href={toolkitHref} download>Download the Steel Agent toolkit</a> and open a terminal in the extracted folder on your runner host. Use Python 3.11 or later.</p>
      <p>Create a token for {useReportRunner ? <code>{workflowId}</code> : 'this workflow'} in <a href={routeHref('settings', new URLSearchParams({ section: 'tokens' }))}>Settings → Personal access tokens</a>.
        Set <code>STEEL_AGENT_URL</code> to <code>{location.origin}</code>. Load the token as <code>STEEL_AGENT_KEY</code> from your host’s secret environment.</p>
      <p>Replace <code>{privateStatePath}</code> with an absolute path to the runner’s private state directory on persistent storage outside the toolkit.
        Use the same directory after restarting the runner or replacing the toolkit. Keep the runner running under your host’s process supervisor.</p>
      {useReportRunner ? <GoogleCloudReportInstructions /> : <>
        {requiresInputs && <p>Save the required inputs for v{version} in a JSON file outside the toolkit. Replace <code>{workflowInputsPath}</code> with the file’s absolute path.</p>}
        <pre className="runner-launch-command"><code>{`python steel-agent.py listen --workflow "${workflowId}"${requiresInputs ? ` --inputs "${workflowInputsPath}"` : ''} --state-dir "${privateStatePath}"`}</code></pre>
      </>}
      <p>Save and start the schedule after the runner connects.</p>
    </section>}
    {schedule && schedule.acknowledged_revision !== schedule.revision && <p className="status-line">
      Waiting for the runner to acknowledge this schedule. Its next check-in can apply the change.
    </p>}
    <form className="runner-schedule-form" onSubmit={saveSchedule}>
      <fieldset disabled={pending}>
        <legend>Configure schedule for v{version}</legend>
        <div className="runner-schedule-fields">
          <label className="field">Frequency
            <select value={form.cadence} onChange={(e) => edit({ cadence: e.target.value as ScheduleDraft['cadence'] })}>
              <option value="interval">Fixed interval</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
            </select>
          </label>
          {form.cadence === 'interval'
            ? <label className="field">Interval (minutes)<input type="number" required min={1} max={10080} step={1}
              value={form.interval} onChange={(e) => edit({ interval: e.target.value })} /></label>
            : <label className="field">Local time<input type="time" required step={60}
              value={form.localTime} onChange={(e) => edit({ localTime: e.target.value })} /></label>}
          <label className="field">Time zone<input required list="runner-agent-time-zones" value={form.timeZone} placeholder="America/New_York"
            spellCheck={false} onChange={(e) => edit({ timeZone: e.target.value })} /></label>
          <datalist id="runner-agent-time-zones">{timeZoneOptions}</datalist>
        </div>
        {form.cadence === 'weekly' && <fieldset className="runner-schedule-days">
          <legend>Days</legend>
          {weekdays.map((day, index) => <label key={day}>
            <input type="checkbox" checked={form.days.includes(index + 1)} onChange={(e) => edit({
              days: e.target.checked ? [...form.days, index + 1] : form.days.filter((value) => value !== index + 1),
            })} /> {day}
          </label>)}
        </fieldset>}
        {reconnectSupported && <div className="runner-schedule-reconnect">
          <label><input type="checkbox" checked={form.catchUp} aria-describedby={reconnectHelp}
            onChange={(event) => edit({ catchUp: event.currentTarget.checked })} /> Run after a brief disconnect</label>
          <p id={reconnectHelp} className="status-line">If the runner reconnects within one minute of the scheduled time, it can start the missed run.
            Older runs and runs that would overlap an active scheduled run are skipped.</p>
        </div>}
        {schedule && schedule.version !== version && <p className="status-line">Save to schedule v{version}.</p>}
        {!canScheduleVersion && <p className="status-line">The hosted Framework Runtime cannot schedule v{version}.
          Select a compatible published version to schedule.</p>}
        {changedElsewhere && <p role="alert" className="status-line">The schedule changed while you were editing. <button
          type="button" className="btn" onClick={() => { setDraft(null); setError(''); }}>Reload schedule</button></p>}
        <div className="runner-schedule-actions">
          <button type="submit" className="btn btn-primary" disabled={changedElsewhere || !canScheduleVersion}>
            {saving.isLoading ? 'Saving schedule…' : 'Save schedule'}
          </button>
          {schedule && <button type="button" className="btn" disabled={!schedule.enabled && Boolean(draft || !canStartSchedule)}
            onClick={() => void toggle()}>{schedule.enabled ? 'Stop schedule' : 'Start schedule'}</button>}
        </div>
        {schedule && !schedule.enabled && draft && <p className="status-line">Save the changes before starting the schedule.</p>}
      </fieldset>
    </form>
    {schedule?.enabled && <p className="status-line">Stopping the schedule prevents future scheduled runs. Runs already admitted continue.</p>}
    {error && <p role="alert" className="status-line status-bad">{error}</p>}
    {notice && <p role="status" className="status-line">{notice}</p>}
  </>;
}

export function WorkspaceAgentSchedule({ workflowId, version, requiresInputs, onViewRun }: {
  workflowId: string;
  version: number;
  requiresInputs: boolean;
  onViewRun: (runId: string) => void;
}) {
  const agents = useListWorkspaceAgentsQuery({ workflow_id: workflowId }, { pollingInterval: 10000 });
  const agent = agents.currentData?.agents.find((entry) => entry.workflow_id === workflowId);
  const runtime = getSession().config;
  const reconnectSupported = runtime?.mode === 'account' && runtime.agentScheduleReconnect === true;
  return <section className="section-card runner-schedule" aria-label="Agent schedule">
    <h2>Agent schedule</h2>
    {agents.isError && <p className="status-line" role="alert">Could not refresh the agent schedule. <button type="button"
      className="btn" onClick={() => void agents.refetch()}>Retry</button></p>}
    {agent ? <ScheduleForm key={version} record={agent} version={version} requiresInputs={requiresInputs}
      reconnectSupported={reconnectSupported} onViewRun={onViewRun} />
      : !agents.isError && <p className="status-line">{agents.isFetching
        ? 'Loading the agent schedule…' : 'This workflow has no published workspace agent.'}</p>}
  </section>;
}
