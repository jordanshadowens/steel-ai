import { useState } from 'react';
import { useListDesignerRecordsQuery, useListDesignerTypesQuery } from '../api/steelApi';
import { routeHref } from '../app/router';
import './monitoring.css';

const modelName = 'GcpOperationalEvent';
const observationLimit = 250;
const deploymentReady = 'steel:cloud-run-deployment-ready';
const httpSuccess = 'steel:cloud-run-http-success';

const timeFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC',
});
const preciseTimeFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC',
});
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const timestamp = (value: unknown) => isText(value) ? Date.parse(value) : NaN;
function measurement(value: unknown): number | undefined {
  const numeric = typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value) ? Number(value) : value;
  return typeof numeric === 'number' && Number.isFinite(numeric) ? numeric : undefined;
}

export type Observation = {
  id: string;
  project: string;
  resource: string;
  at: number;
  collectedAt: number;
  kind: 'event' | 'incident' | 'metric' | 'collection';
  severity: string;
  availability?: 'available' | 'unavailable';
  incident?: string;
  state?: 'open' | 'closed';
  metric?: string;
  value?: number;
  unit?: string;
  result?: 'ok' | 'failed';
};

export function monitoringObservations(records: Array<{ record_id: string; values: Record<string, unknown>; created_at?: unknown }>): Observation[] {
  return records.flatMap(({ record_id, values, created_at }): Observation[] => {
    const { project, resource, timestamp: eventTime, collected_at, kind, severity, availability,
      incident_id, incident_state, metric, metric_value, metric_unit, collection_result } = values;
    const at = timestamp(eventTime);
    const committedAt = timestamp(created_at);
    const collectedAt = Number.isFinite(committedAt) ? committedAt : timestamp(collected_at);
    if (!isText(project) || !isText(resource) || !Number.isFinite(at) || !Number.isFinite(collectedAt) ||
        (kind !== 'event' && kind !== 'incident' && kind !== 'metric' && kind !== 'collection')) return [];
    return [{ id: record_id, project, resource, at, collectedAt, kind,
      severity: isText(severity) ? severity : 'DEFAULT',
      availability: availability === 'available' || availability === 'unavailable' ? availability : undefined,
      incident: isText(incident_id) ? incident_id : undefined,
      state: incident_state === 'open' || incident_state === 'closed' ? incident_state : undefined,
      metric: isText(metric) ? metric : undefined,
      value: measurement(metric_value),
      unit: isText(metric_unit) ? metric_unit : undefined,
      result: collection_result === 'ok' || collection_result === 'failed' ? collection_result : undefined,
    }];
  }).sort((a, b) => b.at - a.at || b.collectedAt - a.collectedAt || a.id.localeCompare(b.id));
}

export function summarizeMonitoring(events: Observation[]) {
  const services = new Map<string, Observation>();
  const deployments = new Map<string, Observation>();
  const successfulRequests = new Map<string, Observation>();
  const metrics = new Map<string, Observation>();
  const incidents = new Map<string, Observation>();
  const errors: Observation[] = [];
  const warnings: Observation[] = [];
  let success: number | undefined;
  let failure: number | undefined;
  let failures = 0;
  for (const event of events) {
    const resource = JSON.stringify([event.project, event.resource]);
    if (event.metric === deploymentReady) {
      if (!deployments.has(resource)) deployments.set(resource, event);
    } else if (event.metric === httpSuccess) {
      if (event.value !== undefined && Number.isInteger(event.value) &&
          event.value >= 200 && event.value < 300 && !successfulRequests.has(resource)) successfulRequests.set(resource, event);
    } else {
      if (event.availability && !services.has(resource)) services.set(resource, event);
      if (event.metric && event.value !== undefined) {
        const key = JSON.stringify([resource, event.metric]);
        if (!metrics.has(key)) metrics.set(key, event);
      }
    }
    if (event.incident && event.state) {
      const key = JSON.stringify([event.project, event.incident]);
      if (!incidents.has(key)) incidents.set(key, event);
    }
    if (event.kind === 'event') {
      if (['ERROR', 'CRITICAL', 'ALERT', 'EMERGENCY'].includes(event.severity)) errors.push(event);
      if (event.severity === 'WARNING') warnings.push(event);
    }
    if (event.result === 'failed') {
      failures += 1;
      failure = Math.max(failure ?? 0, event.collectedAt);
    } else {
      success = Math.max(success ?? 0, event.collectedAt);
    }
  }
  return { services: [...services.values()], deployments: [...deployments.values()], successfulRequests: [...successfulRequests.values()],
    metrics: [...metrics.values()], incidents: [...incidents.values()],
    errors, warnings, success, failure, failures };
}

function RecordedTime({ value, precise }: { value: number; precise?: boolean }) {
  return <time dateTime={new Date(value).toISOString()}>{(precise ? preciseTimeFormat : timeFormat).format(value)} UTC</time>;
}

function ObservationList({ title, items, empty, describe, source }: {
  title: string;
  items: Observation[];
  empty: string;
  describe: (item: Observation) => string;
  source?: string;
}) {
  return <section className="monitoring-panel">
    <h2>{title}</h2>
    {items.length === 0 ? <p>{empty}</p> : <ul>
      {items.slice(0, 10).map((item) => <li key={item.id}>
        <strong>{item.resource}</strong>
        <span>{describe(item)}</span>
        <small>{item.project} · {source && `${source} · `}<RecordedTime value={item.at} precise={Boolean(source)}/></small>
      </li>)}
    </ul>}
  </section>;
}

export function GcpMonitoring() {
  const [project, setProject] = useState('');
  const types = useListDesignerTypesQuery(undefined);
  const model = types.data?.types.find((type) => type.name === modelName && type.status === 'active' && type.version > 0);
  const records = useListDesignerRecordsQuery({ id: model?.type_id ?? '', limit: observationLimit, order: 'latest' }, {
    skip: !model,
    pollingInterval: 60_000,
    refetchOnMountOrArgChange: true,
  });
  const events = monitoringObservations(records.currentData?.records ?? []);
  const projects = [...new Set(events.map((event) => event.project))].sort();
  const selected = projects.includes(project) ? project : '';
  const filtered = selected ? events.filter((event) => event.project === selected) : events;
  const summary = summarizeMonitoring(filtered);

  return <div className="gcp-monitoring">
    <header className="monitoring-heading">
      <h1>Google Cloud monitoring</h1>
      {events.length > 0 && <label>Project <select value={selected} onChange={(event) => setProject(event.currentTarget.value)}>
        <option value="">All projects</option>
        {projects.map((name) => <option key={name}>{name}</option>)}
      </select></label>}
    </header>
    {(types.isError || records.isError) ? <div role="alert" className="monitoring-panel">
      <p>Unable to read workspace observations.</p>
      <button className="btn" onClick={() => void (types.isError ? types.refetch() : records.refetch())}>Retry</button>
    </div> : (types.isLoading || records.isLoading || (model && !records.currentData)) ?
      <p role="status">Loading workspace observations…</p> : events.length === 0 ?
      <section className="monitoring-panel" aria-labelledby="monitoring-setup-title">
        <h2 id="monitoring-setup-title">Connect Google Cloud</h2>
        <p>{model ? 'No Google Cloud observations have arrived in this workspace.' : 'Set up a data model and collection workflow to display observations from your project.'}</p>
        <ol>
          <li><a href="/app/assets/steel-agent-toolkit.zip" download>Download the Steel Agent toolkit</a> and open the included Google Cloud monitoring guide.</li>
          {!model && <li>Import and publish the included <code>{modelName}</code> schema in <a href={routeHref('designer')}>Data Designer</a>.</li>}
          <li>Import and publish <strong>Collect Google Cloud operations</strong> and <strong>Review Google Cloud operations</strong> in <a href={routeHref('creator')}>Workflow Creator</a>.</li>
          <li>Issue one <a href={routeHref('settings', new URLSearchParams({section: 'tokens'}))}>workflow-scoped token</a> for each workflow. Follow the guide to connect the collector to a Pub/Sub subscription you can read.</li>
        </ol>
      </section> : <>
        <p className="monitoring-scope">{filtered.length} stored observations in the latest {observationLimit} workspace records.</p>
        <div className="monitoring-grid">
          <section className="monitoring-panel">
            <h2>Data collection</h2>
            <dl>
              <dt>Last successful collection</dt>
              <dd>{summary.success === undefined ? 'Unavailable' : <RecordedTime value={summary.success}/>}</dd>
              <dt>Recorded failures</dt>
              <dd>{summary.failures}{summary.failure === undefined ? '' : <> · <RecordedTime value={summary.failure}/></>}</dd>
            </dl>
          </section>
          <ObservationList title="Service availability" items={summary.services} empty="No uptime observations in these records."
            describe={(item) => item.availability === 'available' ? 'Available' : 'Unavailable'}/>
          <ObservationList title="Deployment readiness" items={summary.deployments} empty="No deployment readiness observations in these records."
            source="Cloud Run Admin API" describe={(item) => item.value === 1 ? 'Ready' : item.value === 0 ? 'Not ready' : 'Unknown'}/>
          <ObservationList title="Last observed successful request" items={summary.successfulRequests} empty="No successful requests observed for these revisions."
            source="Cloud Logging" describe={(item) => `HTTP ${item.value}`}/>
          <ObservationList title="Resource utilization" items={summary.metrics} empty="No resource measurements in these records."
            describe={(item) => `${item.metric} · ${item.value}${item.unit ? ` ${item.unit}` : ''}`}/>
          <ObservationList title="Incident history" items={summary.incidents} empty="No incident notifications in these records."
            describe={(item) => `${item.state === 'closed' ? 'Closed' : 'Open'} · ${item.incident}`}/>
          <ObservationList title={`Errors (${summary.errors.length})`} items={summary.errors} empty="No errors in these records."
            describe={(item) => item.severity}/>
          <ObservationList title={`Warnings (${summary.warnings.length})`} items={summary.warnings} empty="No warnings in these records."
            describe={(item) => item.severity}/>
        </div>
      </>}
  </div>;
}
