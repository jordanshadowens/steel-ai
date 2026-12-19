import {
  agentName,
  formatCost,
  formatLatency,
  formatTokens,
  type AgentRunTelemetry,
} from './transactionMetrics';

const AGENT_COLORS: Record<string, string> = {
  'project-manager': '#2869a2',
  coding: '#6b54ac',
  frontend: '#008779',
  marketing: '#ba7025',
  infra: '#9c416d',
  tester: '#558035',
  evaluator: '#46586c',
};
const EXTRA_COLORS = ['#236d99', '#ad6446', '#566eb2', '#2f8065', '#9c4c95', '#886e2a'];

type DatedRun = AgentRunTelemetry & { timestamp: number };
type AgentSeries = { agent: string; color: string; runs: DatedRun[] };
type ChartMetric = {
  name: string;
  unit: string;
  value: (run: AgentRunTelemetry) => number | null;
  format: (value: number | null) => string;
  axisFormat: (value: number) => string;
};

const compactNumber = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const METRICS: ChartMetric[] = [
  {
    name: 'Estimated cost', unit: 'USD per run',
    value: run => run.cost?.usd ?? null, format: formatCost,
    axisFormat: value => '$' + (value < 1 ? value.toLocaleString('en-US', { maximumFractionDigits: 6 }) : compactNumber.format(value)),
  },
  {
    name: 'Total tokens', unit: 'Input, cached input and output per run',
    value: run => run.tokens.total, format: formatTokens,
    axisFormat: value => compactNumber.format(value),
  },
  {
    name: 'Latency', unit: 'End-to-end time per run',
    value: run => run.latency, format: formatLatency,
    axisFormat: value => value >= 1000 ? compactNumber.format(value / 1000) + 's' : Math.round(value) + 'ms',
  },
];

function seriesColor(agent: string): string {
  if (Object.hasOwn(AGENT_COLORS, agent)) return AGENT_COLORS[agent];
  const index = Array.from(agent).reduce((hash, character) => hash + character.charCodeAt(0), 0);
  return EXTRA_COLORS[index % EXTRA_COLORS.length];
}

function timeLabel(value: number, span: number): string {
  const date = new Date(value);
  if (span > 24 * 60 * 60 * 1000) return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit', minute: '2-digit', second: span <= 10 * 60 * 1000 ? '2-digit' : undefined,
    hour12: false,
  });
}

function scaleCeiling(largest: number): number {
  if (largest <= 0) return 1;
  const magnitude = Math.pow(10, Math.floor(Math.log10(largest)));
  const normalized = largest / magnitude;
  const step = [1, 2, 5, 10].find(value => value >= normalized) ?? 10;
  return step * magnitude;
}

function TrendChart({ metric, series, start, end, count }: {
  metric: ChartMetric;
  series: AgentSeries[];
  start: number;
  end: number;
  count: number;
}) {
  const recorded = series.flatMap(item => item.runs).filter(run => metric.value(run) !== null);
  const maximum = scaleCeiling(Math.max(0, ...recorded.map(run => metric.value(run) ?? 0)));
  const left = 51, right = 376, top = 16, bottom = 161;
  const span = end - start;
  const x = (timestamp: number) => span === 0 ? (left + right) / 2 : left + (timestamp - start) / span * (right - left);
  const y = (value: number) => bottom - value / maximum * (bottom - top);
  const tickTimes = span === 0 ? [start] : [start, start + span / 2, end];

  return <figure className="telemetry-chart">
    <figcaption>
      <div><h3>{metric.name}</h3><p>{metric.unit}</p></div>
      <span>{recorded.length} / {count} runs</span>
    </figcaption>
    {!recorded.length ? <div className="telemetry-chart-empty">No values recorded in this period.</div> : (
      <svg viewBox="0 0 390 190" role="img" aria-label={metric.name + ' by agent over time'}>
        <title>{metric.name + ' by agent over time'}</title>
        {[0, 0.25, 0.5, 0.75, 1].map(fraction => {
          const value = maximum * fraction;
          return <g key={fraction}>
            <line className="telemetry-chart-grid" x1={left} y1={y(value)} x2={right} y2={y(value)} />
            <text className="telemetry-chart-axis" x={left - 8} y={y(value) + 4} textAnchor="end">{metric.axisFormat(value)}</text>
          </g>;
        })}
        {tickTimes.map((timestamp, index) => (
          <text key={timestamp} className="telemetry-chart-axis" x={x(timestamp)} y={bottom + 19}
            textAnchor={tickTimes.length === 1 || index === 1 ? 'middle' : index === 0 ? 'start' : 'end'}>
            {timeLabel(timestamp, span)}
          </text>
        ))}
        {series.map(item => {
          let path = '';
          let startsSegment = true;
          for (const run of item.runs) {
            const value = metric.value(run);
            if (value === null) {
              startsSegment = true;
              continue;
            }
            path += (startsSegment ? 'M' : 'L') + x(run.timestamp) + ' ' + y(value) + ' ';
            startsSegment = false;
          }
          return <g key={item.agent}>
            <path d={path} fill="none" stroke={item.color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
            {item.runs.map(run => {
              const value = metric.value(run);
              if (value === null) return null;
              return <circle key={run.transaction.id} cx={x(run.timestamp)} cy={y(value)} r="3.7" fill={item.color} stroke="white" strokeWidth="1">
                <title>{agentName(item.agent) + ' · ' + new Date(run.timestamp).toLocaleString() + ' · ' +
                  (metric.name === 'Estimated cost' && run.cost?.source !== 'recorded' ? '≈' : '') + metric.format(value)}</title>
              </circle>;
            })}
          </g>;
        })}
      </svg>
    )}
  </figure>;
}

export function AgentTrendCharts({ runs }: { runs: AgentRunTelemetry[] }) {
  const dated = runs.filter((run): run is DatedRun => run.timestamp !== null)
    .sort((first, second) => first.timestamp - second.timestamp);
  const byAgent = new Map<string, DatedRun[]>();
  for (const run of dated) {
    const group = byAgent.get(run.agent) ?? [];
    group.push(run);
    byAgent.set(run.agent, group);
  }
  const series = [...byAgent.entries()].map(([agent, group]) => ({ agent, runs: group, color: seriesColor(agent) }));
  const start = dated[0]?.timestamp ?? 0;
  const end = dated[dated.length - 1]?.timestamp ?? 0;

  return <section className="telemetry-trends" id="agent-trends" aria-label="Agent trends">
    <div className="telemetry-section-heading">
      <div>
        <h2>Agent trends</h2>
        {dated.length > 0 && <p>{new Date(start).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
          {new Date(start).toDateString() !== new Date(end).toDateString() && ' – ' + new Date(end).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</p>}
      </div>
      <span>Each point is one recorded run</span>
    </div>
    <ul className="telemetry-legend" aria-label="Agents">
      {series.map(item => <li key={item.agent}><span style={{ backgroundColor: item.color }} aria-hidden="true" />{agentName(item.agent)}</li>)}
    </ul>
    <div className="telemetry-chart-grid-layout">
      {METRICS.map(metric => <TrendChart key={metric.name} metric={metric} series={series} start={start} end={end} count={dated.length} />)}
    </div>
  </section>;
}
