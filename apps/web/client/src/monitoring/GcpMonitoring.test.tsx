import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { GcpMonitoring, monitoringObservations, summarizeMonitoring } from './GcpMonitoring';

const { types, records } = vi.hoisted(() => ({ types: vi.fn(), records: vi.fn() }));
vi.mock('../api/steelApi', () => ({ useListDesignerTypesQuery: types, useListDesignerRecordsQuery: records }));

const event = (record_id: string, values: Record<string, unknown> = {}) => ({ record_id, values: {
  kind: 'event', project: 'cloud-one', resource: 'service-one',
  timestamp: '2026-11-30T04:30:00Z', collected_at: '2026-11-30T04:31:00Z', ...values,
} });

describe('Google Cloud monitoring', () => {
  afterEach(cleanup);

  beforeEach(() => {
    types.mockReturnValue({ currentData: { types: [{ name: 'GcpOperationalEvent', type_id: 'gcp-model', status: 'active', version: 1 }] } });
    records.mockReturnValue({ currentData: { records: [] } });
  });

  it('reads the authenticated workspace data, matches resources by project, and shows missing evidence', () => {
    records.mockReturnValue({ currentData: { records: [
      event('first', { severity: 'ERROR' }),
      event('second', { severity: 'WARNING', project: 'cloud-two', resource: 'service-two' }),
    ] } });
    render(<GcpMonitoring/>);
    expect(types).toHaveBeenCalledWith(undefined, { refetchOnMountOrArgChange: true });
    expect(records).toHaveBeenCalledWith({ id: 'gcp-model', limit: 250, order: 'latest' }, expect.any(Object));
    expect(screen.getByRole('heading', { name: 'Errors (1)' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Warnings (1)' })).toBeTruthy();
    expect(screen.getByText('No uptime observations in these records.')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: 'Project' }), { target: { value: 'cloud-two' } });
    expect(screen.getByRole('heading', { name: 'Errors (0)' })).toBeTruthy();
    expect(screen.getByText('service-two')).toBeTruthy();
  });

  it('orders late arrivals by event time and keeps collection failures independent', () => {
    const summary = summarizeMonitoring(monitoringObservations([
      event('closed', { kind: 'incident', incident_id: 'incident-one', incident_state: 'closed',
        availability: 'available', timestamp: '2026-11-30T04:50:00Z', collected_at: '2026-11-30T04:51:00Z' }),
      event('late', { kind: 'incident', incident_id: 'incident-one', incident_state: 'open',
        availability: 'unavailable', collected_at: '2026-11-30T04:53:00Z' }),
      event('failure', { kind: 'collection', collection_result: 'failed', collected_at: '2026-11-30T04:55:00Z' }),
      event('zero', { kind: 'metric', metric: 'CPU', metric_value: '0.000' }),
      event('invalid', { timestamp: 'not-a-date' }),
    ]));
    expect(summary.services.map((row) => row.availability)).toEqual(['available']);
    expect(summary.incidents.map((row) => row.state)).toEqual(['closed']);
    expect(summary.metrics.map((row) => row.value)).toEqual([0]);
    expect(summary.success).toBe(Date.parse('2026-11-30T04:53:00Z'));
    expect(summary.failure).toBe(Date.parse('2026-11-30T04:55:00Z'));
    expect(summary.failures).toBe(1);
  });

  it('shows exact revision and source times for readiness and HTTP success while uptime is unknown', () => {
    const revision = 'cloud_run_revision/us-central1/service-one/service-one-current';
    records.mockReturnValue({ currentData: { records: [
      event('ready', { kind: 'metric', metric: 'steel:cloud-run-deployment-ready', metric_value: '1', resource: revision,
        timestamp: '2026-11-30T04:30:15.400Z', availability: 'available' }),
      event('http-current', { kind: 'metric', metric: 'steel:cloud-run-http-success', metric_value: '204', resource: revision,
        timestamp: '2026-11-30T04:29:08.200Z' }),
      event('http-older', { kind: 'metric', metric: 'steel:cloud-run-http-success', metric_value: '200', resource: revision,
        timestamp: '2026-11-30T04:10:10.000Z', collected_at: '2026-11-30T04:50:00Z' }),
    ] } });
    render(<GcpMonitoring/>);
    const scope = (title: string) => within(screen.getByRole('heading', { name: title }).closest('section')!);
    const deployments = scope('Deployment readiness');
    expect(deployments.getByText(revision)).toBeTruthy();
    expect(deployments.getByText('Ready')).toBeTruthy();
    expect(deployments.getByText(/Cloud Run Admin API/).querySelector('time')?.dateTime).toBe('2026-11-30T04:30:15.400Z');
    const requests = scope('Last observed successful request');
    expect(requests.getByText('HTTP 204')).toBeTruthy();
    expect(requests.queryByText('HTTP 200')).toBeNull();
    expect(requests.getByText(/Cloud Logging/).querySelector('time')?.dateTime).toBe('2026-11-30T04:29:08.200Z');
    expect(scope('Service availability').getByText('No uptime observations in these records.')).toBeTruthy();
    expect(scope('Resource utilization').getByText('No resource measurements in these records.')).toBeTruthy();
  });

  it('prompts for the model before fetching records and distinguishes a read error', () => {
    types.mockReturnValue({ currentData: { types: [] } });
    const view = render(<GcpMonitoring/>);
    expect(records).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ skip: true }));
    expect(screen.getByRole('heading', { name: 'Connect Google Cloud' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Set up Google Cloud monitoring' })).toBeTruthy();
    const retry = vi.fn();
    types.mockReturnValue({ isError: true, refetch: retry });
    view.rerender(<GcpMonitoring/>);
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('keeps the setup guide available while an already published model waits for source records', () => {
    render(<GcpMonitoring />);
    expect(screen.getByText('No Google Cloud observations have arrived in this workspace.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Set up Google Cloud monitoring' })).toBeTruthy();
  });

  it('hides cached records and project filters after an authorization failure, including during retry', () => {
    const currentData = { records: [event('prior', { severity: 'ERROR' })] };
    records.mockReturnValue({ currentData });
    const view = render(<GcpMonitoring />);
    expect(screen.getByText('service-one')).toBeTruthy();

    const refetch = vi.fn();
    const error = { status: 403 };
    records.mockReturnValue({ currentData, isError: true, error, refetch });
    view.rerender(<GcpMonitoring />);
    expect(screen.getByRole('alert').textContent).toContain('Unable to read workspace observations.');
    expect(screen.queryByRole('combobox', { name: 'Project' })).toBeNull();
    expect(screen.queryByText('service-one')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledOnce();

    records.mockReturnValue({ currentData, isFetching: true, error, refetch });
    view.rerender(<GcpMonitoring />);
    expect(screen.queryByText('service-one')).toBeNull();
    expect((screen.getByRole('button', { name: 'Retrying…' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
