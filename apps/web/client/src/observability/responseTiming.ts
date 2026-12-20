import { isTerminalRun } from '../api/runStatus';
import { stepTimings, type Entry } from './cloud';

export type TimingEntry = Entry & { duration_ms?: number };

export type TimingRun = {
  status: string;
  created_at?: string;
  updated_at?: string;
  snapshot?: Record<string, unknown>;
  [key: string]: unknown;
};

export type TimingRow = {
  key: string;
  label: string;
  start: number | null;
  duration: number;
  status: string;
  source: 'step' | 'response';
};

export type RecordedTiming = {
  label: string;
  ms: number;
};

export type ResponseTiming = {
  recorded: RecordedTiming[];
  elapsedMs: number | null;
  elapsedLabel: string;
  rows: TimingRow[];
  timelineStart: number;
  timelineEnd: number;
};

function finiteNonNegative(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function parseTime(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function readNumber(source: Record<string, unknown> | undefined, key: string): number | null {
  return source ? finiteNonNegative(source[key]) : null;
}

/**
 * Recorded timing fields are shown with the meaning of the field that supplied
 * them. Elapsed time is derived separately from the run timestamps.
 */
export function recordedRunTimings(run: TimingRun | undefined): RecordedTiming[] {
  if (!run) return [];
  const snapshot = run.snapshot && typeof run.snapshot === 'object' ? run.snapshot : undefined;
  const fields: Array<[string, string]> = [
    ['seal_elapsed_ms', 'Recorded response time'],
    ['duration_ms', 'Recorded duration'],
    ['latency_ms', 'Recorded latency'],
    ['time_ms', 'Recorded total time'],
    ['first_answer_ms', 'First answer'],
  ];
  const found: RecordedTiming[] = [];
  const seen = new Set<string>();
  for (const [key, label] of fields) {
    const value = readNumber(run, key) ?? readNumber(snapshot, key);
    if (value === null || seen.has(label)) continue;
    seen.add(label);
    found.push({ label, ms: value });
  }
  return found;
}

export function formatTiming(ms: number): string {
  const rounded = Math.round(ms);
  const milliseconds = rounded.toLocaleString('en-US') + ' ms';
  if (rounded < 1000) return milliseconds;
  if (rounded < 60_000) {
    return milliseconds + ' (' + (rounded / 1000).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' s)';
  }
  const minutes = Math.floor(rounded / 60_000);
  const seconds = ((rounded % 60_000) / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 });
  return milliseconds + ' (' + minutes + ' min ' + seconds + ' s)';
}

export function timingStatusLabel(status: string): string {
  switch (status) {
    case 'completed': return 'Completed';
    case 'failed': return 'Failed';
    case 'paused': return 'Paused';
    case 'running': return 'Running';
    default: return status ? status.charAt(0).toUpperCase() + status.slice(1).replaceAll('_', ' ') : 'Recorded';
  }
}

function latestLogTime(entries: TimingEntry[]): number | null {
  let latest: number | null = null;
  for (const entry of entries) {
    const at = parseTime(entry.at);
    if (at !== null && (latest === null || at > latest)) latest = at;
  }
  return latest;
}

/**
 * Builds the response-timing summary for one run from fields and log events
 * that the runtime actually recorded. Missing values stay missing.
 */
export function buildResponseTiming(
  run: TimingRun | undefined,
  entries: TimingEntry[],
  now: number,
): ResponseTiming {
  const active = Boolean(run && !isTerminalRun(run.status));
  const created = parseTime(run?.created_at);
  const updated = parseTime(run?.updated_at);
  const logEnd = latestLogTime(entries);
  const end = active
    ? Math.max(now, updated ?? 0, logEnd ?? 0)
    : (updated ?? logEnd ?? now);

  const paired = stepTimings(entries, end);
  const rows: TimingRow[] = paired.map((row, index) => ({
    key: `step:${row.step}:${row.start}:${index}`,
    label: row.step,
    start: row.start,
    duration: row.duration,
    status: row.status,
    source: 'step',
  }));

  const pairedSteps = new Set(paired.map(row => row.step));
  entries.forEach((entry, index) => {
    const duration = finiteNonNegative(entry.duration_ms);
    if (duration === null) return;
    const isResponse = entry.kind === 'provider' || entry.kind === 'tool';
    const isStepDuration = Boolean(entry.step_id) && !isResponse
      && ['step_completed', 'step_failed', 'step_paused'].includes(entry.status ?? '');
    if (!isResponse && !isStepDuration) return;
    if (isStepDuration && entry.step_id && pairedSteps.has(entry.step_id)) return;

    const at = parseTime(entry.at);
    const label = isResponse
      ? `${entry.step_id || entry.message || (entry.kind === 'provider' ? 'Provider response' : 'Tool response')}`
      : String(entry.step_id);
    const status = entry.status === 'step_failed' || entry.level === 'error' || entry.level === 'fatal'
      ? 'failed'
      : entry.status === 'step_paused' ? 'paused' : 'completed';
    rows.push({
      key: `${isResponse ? 'response' : 'step-duration'}:${entry.id}:${index}`,
      label,
      start: at === null ? null : Math.max(0, at - duration),
      duration,
      status,
      source: isResponse ? 'response' : 'step',
    });
  });

  rows.sort((left, right) => (left.start ?? Number.MAX_SAFE_INTEGER) - (right.start ?? Number.MAX_SAFE_INTEGER));

  let elapsedMs: number | null = null;
  if (created !== null) {
    const elapsedEnd = active ? end : (updated ?? logEnd);
    if (elapsedEnd !== null && elapsedEnd >= created) elapsedMs = elapsedEnd - created;
  }

  const starts = [
    ...(created !== null ? [created] : []),
    ...rows.flatMap(row => row.start === null ? [] : [row.start]),
  ];
  const ends = [
    end,
    ...rows.flatMap(row => row.start === null ? [] : [row.start + row.duration]),
  ];
  const timelineStart = starts.length ? Math.min(...starts) : 0;
  const timelineEnd = Math.max(timelineStart, ...ends);

  return {
    recorded: recordedRunTimings(run),
    elapsedMs,
    elapsedLabel: active ? 'Elapsed so far' : 'Elapsed time from start to last update',
    rows,
    timelineStart,
    timelineEnd,
  };
}

export function barPosition(row: TimingRow, timing: ResponseTiming): { left: number; width: number } {
  const span = timing.timelineEnd - timing.timelineStart;
  if (row.start === null || span <= 0) {
    const longest = Math.max(...timing.rows.map(item => item.duration), 1);
    return { left: 0, width: Math.min(100, (row.duration / longest) * 100) };
  }
  const left = Math.min(100, Math.max(0, ((row.start - timing.timelineStart) / span) * 100));
  const width = Math.min(100 - left, Math.max(0, (row.duration / span) * 100));
  return { left, width };
}
