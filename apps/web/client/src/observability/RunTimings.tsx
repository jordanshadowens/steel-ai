import { useEffect, useId, useState } from 'react';
import { isTerminalRun } from '../api/runStatus';
import {
  barPosition,
  buildResponseTiming,
  formatTiming,
  timingStatusLabel,
  type TimingEntry,
  type TimingRun,
} from './responseTiming';
import './run-timings.css';

/**
 * Shows how long a run and its recorded steps and provider responses took.
 * The panel uses timestamps and duration fields returned with the run. It does
 * not estimate a duration when those values are absent.
 */
export function RunTimings({
  run,
  entries,
  loading = false,
  failed = false,
}: {
  run?: TimingRun;
  entries?: TimingEntry[];
  loading?: boolean;
  failed?: boolean;
}) {
  const [open, setOpen] = useState(true);
  const contentId = useId();
  const active = Boolean(run && !isTerminalRun(run.status));
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active, run?.status]);

  const timing = buildResponseTiming(run, entries ?? [], now);
  const recordedResponse = timing.recorded.find(item => item.label === 'Recorded response time');
  const primary = recordedResponse?.ms ?? timing.elapsedMs ?? timing.recorded[0]?.ms;
  const hasTiming = timing.recorded.length > 0 || timing.elapsedMs !== null || timing.rows.length > 0;
  const stepRows = timing.rows.filter(row => row.source === 'step');
  const responseRows = timing.rows.filter(row => row.source === 'response');

  let summary = 'Not recorded';
  if (loading && !run) summary = 'Loading…';
  else if (failed && !run) summary = 'Unavailable';
  else if (primary !== null) summary = formatTiming(primary);

  return (
    <section className="run-timings" aria-label="Response timing">
      <button
        type="button"
        className="run-timings-toggle"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen(value => !value)}
      >
        <span>
          Response timing
          <small>{summary}</small>
        </span>
        <span className="run-timings-chevron" aria-hidden="true" />
      </button>
      <div id={contentId} className="run-timings-content" data-open={open} hidden={!open}>
        <div>
          {loading && !run && <p role="status">Loading response timing…</p>}
          {failed && !run && <p role="status">Response timing could not be loaded.</p>}
          {!loading && run && !hasTiming && (
            <p>Response timing was not recorded for this run.</p>
          )}
          {failed && run && (
            <p role="status">The latest timing refresh failed. Showing the last timing that loaded.</p>
          )}
          {run && hasTiming && (
            <dl className="run-timings-summary">
              {timing.recorded.map(item => (
                <div key={item.label}>
                  <dt>{item.label}</dt>
                  <dd>{formatTiming(item.ms)}</dd>
                </div>
              ))}
              <div>
                <dt>{timing.elapsedLabel}</dt>
                <dd>{timing.elapsedMs === null ? 'Not recorded' : formatTiming(timing.elapsedMs)}</dd>
              </div>
            </dl>
          )}
          {run && active && (
            <p className="run-timings-note">This run is still in progress. Elapsed time updates while it runs.</p>
          )}
          {run && timing.elapsedMs !== null && ['waiting_approval', 'waiting_skill_approval', 'pending_approval'].includes(run.status) && (
            <p className="run-timings-note">Elapsed time includes time spent waiting for approval.</p>
          )}
          {run && stepRows.length > 0 && (
            <>
              <h3>Step timing</h3>
              <TimingList rows={stepRows} timing={timing} label="Step timing" />
            </>
          )}
          {run && responseRows.length > 0 && (
            <>
              <h3>Provider and tool responses</h3>
              <TimingList rows={responseRows} timing={timing} label="Provider and tool response timing" />
            </>
          )}
          {run && hasTiming && timing.rows.length === 0 && (
            <p className="run-timings-note">Step and provider response durations were not recorded.</p>
          )}
        </div>
      </div>
    </section>
  );
}

function TimingList({
  rows,
  timing,
  label,
}: {
  rows: ReturnType<typeof buildResponseTiming>['rows'];
  timing: ReturnType<typeof buildResponseTiming>;
  label: string;
}) {
  return (
    <ol aria-label={label}>
      {rows.map(row => {
        const position = barPosition(row, timing);
        const state = timingStatusLabel(row.status);
        return (
          <li key={row.key}>
            <span className="run-timing-name">{row.label}</span>
            <span className="run-timing-track" aria-hidden="true">
              <span
                data-state={row.status}
                style={{ left: `${position.left}%`, width: `${position.width}%` }}
              />
            </span>
            <span className="run-timing-duration">
              <span>{formatTiming(row.duration)}</span>
              <span className="run-timing-state">{state}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
