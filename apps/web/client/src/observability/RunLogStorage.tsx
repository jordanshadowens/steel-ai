import { navigate, routeHref } from '../app/router';
import { Timestamp } from './ExecutionTimeline';
import type { RunLogIngestion } from './runtimeTimeline';

const reasonLabels = {
  model_archived: 'The agent log model is archived. Unarchive it in Data Designer.',
  model_unpublished: 'The agent log model needs to be published in Data Designer.',
  model_conflict: 'The agent log model conflicts with the required schema.',
  write_failed: 'Data Designer could not save the logs. Delivery will retry automatically.',
} satisfies Record<NonNullable<RunLogIngestion['reason']>, string>;

export function RunLogStorage({ ingestion }: { ingestion: RunLogIngestion }) {
  const { state, pending, saved, reason, last_ingested_at, models } = ingestion;
  return <section className="run-log-storage" aria-label="Agent logs in Data Designer">
    <h3>Agent logs in Data Designer</h3>
    <div role="status">
      {state === 'none' ? <p>No log delivery recorded for this run.</p> : <>
        <p><strong>{state === 'retrying' ? 'Retrying delivery' : state === 'pending' ? 'Delivery pending' : 'Delivery complete'}</strong>
          {' · '}{saved.toLocaleString()} saved{pending > 0 && ` · ${pending.toLocaleString()} pending`}</p>
        {state === 'retrying' && reason && <p>{reasonLabels[reason]}</p>}
        {last_ingested_at && <p className="obs-note">Last saved <Timestamp value={last_ingested_at} /></p>}
      </>}
    </div>
    {Boolean(models?.length) && <div className="workspace-agent-actions">{models?.map(({name, type_id}) => {
      const query = new URLSearchParams({ model: type_id, tab: 'records' });
      return <a className="run-link" key={type_id} href={routeHref('designer', query)} onClick={(event) => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigate('designer', query);
      }}>{name === 'log_event' ? 'View log events' : 'View log observations'}</a>;
    })}</div>}
  </section>;
}
