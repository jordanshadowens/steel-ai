import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AgentOverview } from './AgentOverview';
import type { MonitoredAgent } from './agentActivityApi';

afterEach(cleanup);

const timestamp = '2026-11-26T23:02:00Z';
const security: MonitoredAgent = {
  id: 'security', name: 'Security Agent', sourceAvailable: true, scheduleUnavailable: 'access_denied',
  runs: [{id: 'scan-1', agentId: 'security', status: 'succeeded', timestamp,
    verification: {status: 'partially_successful'}, summary: 'One of six targets had incomplete coverage.'}],
};

it('keeps completion and verification separate and opens the affected run', () => {
  const select = vi.fn();
  render(<AgentOverview agents={[security]} refreshing={false} failed={false} refresh={vi.fn()} select={select} />);
  const card = within(screen.getByRole('list', {name: 'Monitored agents'}));
  expect(card.getByText('Completed')).toBeTruthy();
  expect(card.getByText('Partial verification')).toBeTruthy();
  expect(card.getByText('100%')).toBeTruthy();
  expect(card.getByText('0%')).toBeTruthy();
  expect(card.getByText('Cloud Scheduler access denied')).toBeTruthy();
  expect(card.queryByText('Failed')).toBeNull();

  const attention = within(screen.getByRole('region', {name: 'Needs attention'}));
  fireEvent.click(attention.getByRole('button', {name: /Investigate Security Agent.*Verification coverage/}));
  expect(select).toHaveBeenCalledWith({agentId: 'security', runId: 'scan-1'});
  expect(attention.getAllByRole('button')).toHaveLength(1);
});

it('shows a recorded explanation for an Incident Triage outcome warning', () => {
  const triage: MonitoredAgent = {
    id: 'incident-triage', name: 'Incident Triage Agent', runs: [],
    alerts: [{code: 'missing_verification', executionId: 'incident-1', severity: 'warning',
      reason: 'The recorded verification covers workflow completion.'}],
  };
  render(<AgentOverview agents={[triage]} refreshing={false} failed={false} refresh={vi.fn()} select={vi.fn()} />);

  const attention = within(screen.getByRole('region', {name: 'Needs attention'}));
  expect(attention.getByText('The recorded verification covers workflow completion.')).toBeTruthy();
  expect(attention.getByRole('button', {name: /Investigate Incident Triage Agent/})).toBeTruthy();
});

it('prioritizes failures, keeps cached cards visible, and exposes refresh', () => {
  const deployment: MonitoredAgent = {id: 'deployment', name: 'Deployment Agent', runs: [],
    sourceAvailable: false, schedule: {state: 'DISABLED'}};
  const refresh = vi.fn();
  render(<AgentOverview agents={[security, deployment]} refreshing={false} failed receivedAt={Date.parse(timestamp)}
    refresh={refresh} select={vi.fn()} />);
  expect(screen.getByRole('alert').textContent).toContain('Showing the last available data');
  expect(screen.getByText(/Last updated/)).toBeTruthy();
  expect(screen.getByRole('button', {name: 'Deployment Agent'})).toBeTruthy();
  const signals = within(screen.getByRole('region', {name: 'Needs attention'}));
  expect(signals.getAllByRole('listitem')[0].textContent).toContain('Scheduler job disabled');
  expect(signals.getAllByRole('listitem')).toHaveLength(3);
  fireEvent.click(signals.getByRole('button', {name: 'Show 1 more'}));
  expect(signals.getAllByRole('listitem')).toHaveLength(4);
  fireEvent.click(screen.getByRole('button', {name: 'Retry agents'}));
  expect(refresh).toHaveBeenCalledOnce();
});
