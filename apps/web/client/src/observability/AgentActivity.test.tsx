import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AgentActivity } from './AgentActivity';
import type { AgentOutcomeCheck } from './agentActivityApi';

const {list, details, runtime, decisions} = vi.hoisted(() => ({list: vi.fn(), details: vi.fn(), runtime:vi.fn(), decisions:vi.fn()}));
vi.mock('./agentActivityApi', () => ({useListAgentRunsQuery:list, useGetAgentStepsQuery:details,
  useGetAgentDecisionsQuery:(...args: unknown[]) => decisions(...args) ?? {}}));
vi.mock('./runtimeTimeline', () => ({useRuntimeTimeline:runtime}));
afterEach(() => {cleanup(); vi.resetAllMocks(); vi.unstubAllGlobals();});

const at = '2026-01-02T03:04:05Z';
const security = {id:'security', name:'Security Agent', runs:[{id:'security-job-12', agentId:'security', timestamp:at, status:'succeeded'}]};
const triage = {id:'incident-triage', name:'Incident Triage', runs:[]};
const deploy = {id:'deployment', name:'Deployment Agent', sourceAvailable:false, runs:[]};
const selection = {agentId:'security', runId:'security-job-12'};

it('keeps the golden signals and outcome panel while older triage evidence loads', () => {
  const run = {id:'signals', agentId:triage.id, timestamp:at, status:'succeeded'};
  list.mockReturnValue({currentData:{agents:[{...triage, runs:[run]}]}});
  runtime.mockReturnValue({events:[]});
  const snapshot = {resource_status:'supported', revision:'steel-api-verify-00001', expected_minutes:10,
    window_start:'2026-01-02T02:50:00Z', window_end:'2026-01-02T03:00:00Z',
    latency:{status:'partial', observed_minutes:8, ok_p95_ms:206, error_p95_ms:null},
    traffic:{status:'available',observed_minutes:10, requests_per_second:1, request_count:600},
    saturation:{status:'partial',cpu_observed_minutes:5,memory_observed_minutes:10,cpu_p95_percent:20,memory_p95_percent:50},
    errors:{status:'available',observed_minutes:10,error_percent:0,error_count:0,request_count:600}};
  const outcomeChecks = [{id:'runtime_receipt',status:'confirmed',reason:'Receipt is sealed.'}];
  details.mockImplementation(({pageToken}: {pageToken?: string}) => ({currentData: pageToken
    ? {steps:[{id:'old',timestamp:at,step:'verified_inputs',severity:'INFO',inputs:{},outputs:{}}]}
    : {steps:[{id:'first',timestamp:at,step:'workflow_result',severity:'INFO',inputs:{},outputs:{}}],
      goldenSignals:snapshot, outcomeChecks,nextPageToken:'older'}}));
  render(<AgentActivity selected={{agentId:triage.id,runId:run.id}} select={vi.fn()} openWorkflow={vi.fn()} />);
  const signals = within(screen.getByRole('region',{name:'Golden signals'}));
  expect(signals.getByRole('heading',{name:'Latency'})).toBeTruthy();
  expect(signals.getByText('206 ms')).toBeTruthy();
  expect(signals.getByText('0%')).toBeTruthy();
  expect(screen.getByRole('region',{name:'Outcome checks'})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Load more steps'}));
  expect(screen.getByRole('button',{name:'Verified inputs'})).toBeTruthy();
  expect(signals.getByText('0%')).toBeTruthy();
});

it('keeps agents visible during a partial outage and opens a table with evidence for the selected run', () => {
  list.mockReturnValue({currentData:{agents:[triage, security, deploy]}});
  runtime.mockReturnValue({events:[]});
  const select = vi.fn();
  const {rerender} = render(<AgentActivity select={select} openWorkflow={vi.fn()} />);
  expect(screen.getByRole('button', {name:'Incident Triage'})).toBeTruthy();
  expect(screen.getByText('Log source unavailable')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', {name:'Security Agent'}));
  expect(select).toHaveBeenCalledWith(selection);
  details.mockImplementation(({pageToken}: {pageToken?: string}) => ({currentData: pageToken
    ? {steps:[{id:'2',timestamp:at,step:'record_receipt',severity:'INFO',inputs:{},outputs:{issue:1}}]}
    : {steps:[{id:'1',timestamp:at,step:'read_audit_logs',severity:'INFO',inputs:{window:'15 minutes',password:'secret-test-value'},
      outputs:{events:3, reviewed:Array.from({length:70}, (_, index) => 'item-' + index)},reason:'Observed three matching events.'}],nextPageToken:'more'}}));
  rerender(<AgentActivity selected={selection} select={select} openWorkflow={vi.fn()} />);
  expect(document.activeElement).toBe(screen.getByRole('heading',{name:'Selected execution'}));
  expect(screen.getByRole('table', {name:'Execution history'})).toBeTruthy();
  const timeline = screen.getByRole('table', {name:'Execution timeline'});
  expect(within(timeline).getByText('Observed three matching events.')).toBeTruthy();
  fireEvent.click(within(timeline).getByRole('button', {name:'Read audit logs'}));
  expect(within(timeline).getByText('15 minutes')).toBeTruthy();
  expect(within(timeline).getByText('[redacted]')).toBeTruthy();
  expect(screen.queryByText(/secret-test-value/)).toBeNull();
  expect(within(timeline).getByText('item-69')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', {name:'Load more steps'}));
  expect(within(timeline).getByRole('button', {name:'Record receipt'})).toBeTruthy();
  expect(details).toHaveBeenCalledWith(expect.objectContaining({agentId:'security',runId:'security-job-12',pageToken:'more'}), expect.anything());
});

it('combines linked Runtime events and keeps their original navigation', () => {
  const linked = {id:'inc-1', agentId:triage.id, timestamp:at, status:'succeeded', workflowRunId:'wf-run'};
  list.mockReturnValue({currentData:{agents:[{...triage, runs:[linked]}]}});
  details.mockReturnValue({currentData:{steps:[{id:'a',timestamp:at,step:'submit_workflow',severity:'INFO',inputs:{},outputs:{},
    trace:{trace_id:'trace',span_id:'submit'}}]}});
  runtime.mockReturnValue({events:[{id:'rt',time:'2026-01-02T03:04:06Z',step:'Runtime step',source:'Runtime',severity:'INFO',
    trace:{trace_id:'trace',span_id:'runtime',parent_span_id:'submit'}}]});
  const open = vi.fn();
  render(<AgentActivity selected={{agentId:triage.id, runId:'inc-1'}} select={vi.fn()} openWorkflow={open}/>);
  expect(within(screen.getByRole('table', {name:'Execution timeline'})).getByText('Runtime step')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', {name:'Span hierarchy'}));
  expect(within(screen.getByRole('table', {name:'Span hierarchy'})).getByText('Runtime step')).toBeTruthy();
  fireEvent.click(screen.getByRole('link', {name:'Open Steel workflow run'}));
  expect(open).toHaveBeenCalledWith('wf-run');
});

it('explains separate triage checks before history using the same evidence request as the timeline', async () => {
  const linked = {id:'inc-1', agentId:triage.id, timestamp:at, status:'succeeded', workflowRunId:'wf-run',
    verification:{status:'unverified', method:'Steel Runtime receipt'}};
  const checks: AgentOutcomeCheck[] = [
    {id:'runtime_receipt', status:'confirmed', reason:'Steel Runtime recorded the workflow as sealed.'},
    {id:'notification_payload', status:'confirmed', reason:'The payload matched the submitted incident and resource.'},
    {id:'log_evidence', status:'inconclusive', reason:'The workflow collected zero matching log entries.'},
    {id:'memory_evidence', status:'inconclusive', reason:'The alert window has insufficient memory samples.'},
    {id:'notification_delivery', status:'not_applicable', reason:'This workflow prepares the notification payload.'},
  ];
  list.mockReturnValue({currentData:{agents:[{...triage, runs:[linked]}]}});
  const completedPage = {currentData:{steps:[{id:'first', timestamp:at, step:'workflow_result', severity:'INFO',
    inputs:{}, outputs:{secret:'raw-evidence-test-value'}}], outcomeChecks:checks, nextPageToken:'older'}};
  const olderPage = {currentData:{steps:[{id:'previous', timestamp:at, step:'verified_inputs', severity:'INFO', inputs:{}, outputs:{}}]}};
  details.mockImplementation(({pageToken}: {pageToken?: string}) => pageToken ? olderPage : completedPage);
  runtime.mockReturnValue({events:[]});

  render(<AgentActivity selected={{agentId:triage.id, runId:linked.id}} select={vi.fn()} openWorkflow={vi.fn()} />);

  const summary = within(screen.getByRole('region',{name:'Selected execution'}));
  const checkPanel = summary.getByRole('region',{name:'Outcome checks'});
  const history = screen.getByRole('region',{name:'Execution history'});
  expect(checkPanel.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(summary.getByText('Unverified')).toBeTruthy();
  const logCheck = within(checkPanel).getByText('Cloud Logging evidence').closest('li')!;
  expect(within(logCheck).getByText('Inconclusive')).toBeTruthy();
  expect(within(logCheck).getByText(checks[2].reason)).toBeTruthy();
  expect(within(checkPanel).getByText('Owner notification delivery')).toBeTruthy();
  expect(within(checkPanel).getByText('Not applicable')).toBeTruthy();
  expect(details.mock.calls.filter(([args, options]) => !args.pageToken && !options.skip)).toHaveLength(1);

  const timeline = within(screen.getByRole('table',{name:'Execution timeline'}));
  expect(timeline.getByRole('button',{name:'Workflow result'})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Load more steps'}));
  expect(timeline.getByRole('button',{name:'Verified inputs'})).toBeTruthy();
  expect(within(checkPanel).getByText(checks[2].reason)).toBeTruthy();
  fireEvent.click(summary.getByText('Handoff draft'));
  const draft = await summary.findByRole<HTMLTextAreaElement>('textbox',{name:'Plain-text handoff'});
  expect(draft.value).toContain('Cloud Logging evidence (Inconclusive)');
  expect(draft.value).toContain('Owner notification delivery (Not applicable)');
  expect(draft.value).not.toContain('raw-evidence-test-value');
});

it('explains the scope of a receipt when earlier triage evidence is unavailable', () => {
  const linked = {id:'inc-1', agentId:triage.id, timestamp:at, status:'succeeded',
    verification:{status:'unverified', method:'Steel Runtime receipt'}};
  list.mockReturnValue({currentData:{agents:[{...triage, runs:[linked]}]}});
  details.mockReturnValue({isError:true, refetch:vi.fn()});
  runtime.mockReturnValue({events:[]});

  render(<AgentActivity selected={{agentId:triage.id, runId:linked.id}} select={vi.fn()} openWorkflow={vi.fn()} />);

  const checks = within(screen.getByRole('region',{name:'Outcome checks'}));
  expect(checks.getByText(/The recorded verification covers workflow completion/)).toBeTruthy();
  expect(checks.queryByText('Confirmed')).toBeNull();
  expect(within(screen.getByRole('region',{name:'Selected execution'})).getByText('Unverified')).toBeTruthy();
});

it('requests no traces when the account has no monitored agents or the list fails', () => {
  list.mockReturnValue({currentData:{agents:[]}});
  const props = {selected:selection, select:vi.fn(), openWorkflow:vi.fn()};
  const {rerender} = render(<AgentActivity {...props} />);
  expect(screen.getByText('No monitored agents for this workspace.')).toBeTruthy();
  expect(details).not.toHaveBeenCalled();
  list.mockReturnValue({isError:true, refetch:vi.fn()});
  rerender(<AgentActivity {...props} />);
  expect(screen.getByRole('alert').textContent).toContain('Could not refresh agent executions');
  expect(details).not.toHaveBeenCalled();
});

it('focuses an agent without a run after overview navigation and preserves focus while switching agents', () => {
  list.mockReturnValue({currentData:{agents:[triage,security]}});
  details.mockReturnValue({currentData:{steps:[]}});
  runtime.mockReturnValue({events:[]});
  const props = {select:vi.fn(), openWorkflow:vi.fn()};
  const {rerender} = render(<AgentActivity {...props} />);
  const card = screen.getByRole('button',{name:'Incident Triage'});
  card.focus();
  fireEvent.click(card);
  expect(props.select).toHaveBeenCalledWith({agentId:triage.id,runId:undefined});
  rerender(<AgentActivity {...props} selected={{agentId:triage.id}} />);
  expect(document.activeElement).toBe(screen.getByRole('heading',{name:'Incident Triage executions'}));

  const agentPicker = screen.getByLabelText('Agent');
  agentPicker.focus();
  fireEvent.change(agentPicker,{target:{value:security.id}});
  rerender(<AgentActivity {...props} selected={selection} />);
  expect(document.activeElement).toBe(agentPicker);
});

it('requests a bounded history search and compares recorded technical status and verified outcomes', () => {
  const latest = {...security.runs[0], version:'release-2', verification:{status:'partially_successful'}};
  const previous = {...latest,id:'security-job-11', timestamp:'2026-01-01T03:04:05Z',version:'release-1',
    verification:{status:'verified_success'}};
  list.mockImplementation((query?: {outcome?: string}) => ({currentData:{agents:[
    {...security,runs:query?.outcome ? [latest] : [latest,previous]},
  ]}}));
  details.mockReturnValue({currentData:{steps:[]}});
  runtime.mockReturnValue({events:[]});
  render(<AgentActivity selected={selection} select={vi.fn()} openWorkflow={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Compare with'), {target:{value:previous.id}});
  const comparison = within(screen.getByRole('table',{name:'Execution comparison'}));
  expect(decisions).toHaveBeenCalledWith({agent:'security',execution:latest.id}, {skip:false});
  expect(decisions).toHaveBeenCalledWith({agent:'security',execution:previous.id}, {skip:false});
  expect(comparison.getAllByText('Completed')).toHaveLength(2);
  expect(comparison.getByText('Partially successful')).toBeTruthy();
  expect(comparison.getByText('Verified success')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Outcome'), {target:{value:'partially_successful'}});
  fireEvent.change(screen.getByLabelText('Checkpoint severity'), {target:{value:'WARNING'}});
  fireEvent.change(screen.getByLabelText('Resource'), {target:{value:'staging/revision'}});
  fireEvent.click(screen.getByRole('button',{name:'Search executions'}));
  expect(list).toHaveBeenCalledWith(expect.objectContaining({agent:'security',outcome:'partially_successful',
    severity:'WARNING',resource:'staging/revision'}),expect.anything());
  const history = within(screen.getByRole('table',{name:'Execution history'}));
  expect(history.queryByRole('button',{name:previous.id})).toBeNull();
});

it('puts the selected outcome, redacted verification evidence and handoff link before execution history', async () => {
  const latest = {...security.runs[0], summary:'One of six targets had incomplete coverage.',
    verification:{status:'partially_successful', method:'Target coverage review',
      observed:{targets_reviewed:6, password:'secret-test-value'}}};
  const previous = {...security.runs[0], id:'security-job-11', timestamp:'2026-01-01T03:04:05Z'};
  list.mockReturnValue({currentData:{agents:[{...security,runs:[latest,previous]}]}});
  details.mockReturnValue({currentData:{steps:[]}});
  runtime.mockReturnValue({events:[]});
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', {clipboard:{writeText}});
  const originalUrl = window.location.href;
  const props = {select:vi.fn(), openWorkflow:vi.fn()};
  const {rerender} = render(<AgentActivity {...props} selected={selection} />);
  const summary = screen.getByRole('region',{name:'Selected execution'});
  const history = screen.getByRole('region',{name:'Execution history'});
  expect(summary.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(summary).getByText('Completed')).toBeTruthy();
  expect(within(summary).getByText('Partially successful')).toBeTruthy();
  expect(within(summary).getByText(latest.summary)).toBeTruthy();
  expect(within(summary).getByText('Target coverage review')).toBeTruthy();
  expect(within(summary).getByText('[redacted]')).toBeTruthy();
  expect(within(summary).getByText('Handoff draft')).toBeTruthy();
  expect(screen.queryByText('secret-test-value')).toBeNull();

  fireEvent.click(within(summary).getByRole('button',{name:'View evidence timeline'}));
  expect(document.activeElement).toBe(screen.getByRole('region',{name:'Execution evidence'}));
  try {
    window.history.replaceState(null, '', '/app/?account=private-test#/observability');
    rerender(<AgentActivity {...props} selected={selection} />);
    fireEvent.click(within(summary).getByRole('button',{name:'Copy execution link'}));
    await waitFor(() => expect(within(summary).getByRole('status').textContent).toBe('Execution link copied.'));
    const executionLink = new URL(writeText.mock.calls[0][0]);
    expect(executionLink.pathname).toBe('/app/');
    expect(executionLink.search).toBe('');
    expect(executionLink.hash).toBe('#/observability?agent=security&execution=security-job-12');
  } finally {
    window.history.replaceState(null, '', originalUrl);
  }

  fireEvent.click(within(history).getByRole('button',{name:previous.id}));
  expect(props.select).toHaveBeenCalledWith({agentId:security.id,runId:previous.id});
  rerender(<AgentActivity {...props} selected={{agentId:security.id,runId:previous.id}} />);
  expect(document.activeElement).toBe(screen.getByRole('heading',{name:'Selected execution'}));
  expect(screen.queryByText('Execution link copied.')).toBeNull();
});

it('looks up linked executions outside recent history and scopes control-plane diagnoses to their execution IDs', () => {
  const older = {...security.runs[0], id:'security-job-05', status:'started', timestamp:'2026-01-01T03:04:05Z',
    heartbeatAware:true, summary:'Read-only checkpoint fetched by execution ID.'};
  const alerts = [{code:'execution_timed_out',severity:'error',executionId:older.id,at}];
  list.mockImplementation((query?: {execution?: string}) => ({currentData:{agents:[
    query?.execution === older.id ? {...security,runs:[older],alerts} : {...security,alerts},
  ]}}));
  details.mockReturnValue({currentData:{steps:[]}});
  runtime.mockReturnValue({events:[]});
  const props = {select:vi.fn(), openWorkflow:vi.fn()};
  const {rerender} = render(<AgentActivity {...props} selected={{agentId:security.id,runId:older.id}} />);
  const summary = within(screen.getByRole('region',{name:'Selected execution'}));
  expect(list).toHaveBeenCalledWith({agent:security.id,execution:older.id},{skip:false});
  expect(summary.getByText(older.summary)).toBeTruthy();
  expect(summary.getByText('Timed out')).toBeTruthy();
  expect(summary.getByText(/Cloud Run reported a timeout/)).toBeTruthy();

  rerender(<AgentActivity {...props} selected={selection} />);
  expect(screen.queryByText('Timed out')).toBeNull();
});

it('does not offer a handoff when a linked run cannot be resolved', () => {
  list.mockReturnValue({currentData:{agents:[security]}});
  details.mockReturnValue({currentData:{steps:[]}});
  runtime.mockReturnValue({events:[]});
  render(<AgentActivity selected={{agentId:security.id,runId:'not-in-retained-history'}} select={vi.fn()} openWorkflow={vi.fn()} />);
  expect(screen.getByText('Execution summary unavailable.')).toBeTruthy();
  expect(screen.queryByText('Handoff draft')).toBeNull();
});
