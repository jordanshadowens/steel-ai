import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ApprovalCard, ApprovalsInbox } from './ApprovalsInbox';
import { configureRuntime } from '../auth/session';

const decide = vi.hoisted(() => vi.fn());
const listApprovals = vi.hoisted(() => vi.fn());

vi.mock('../api/steelApi', () => ({
  useDecideApprovalMutation: () => [decide, {isLoading: false, isError: true}],
  useListApprovalsQuery: listApprovals,
}));

afterEach(() => {
  cleanup();
  configureRuntime({mode: 'local'});
  decide.mockReset();
  listApprovals.mockReset();
});

test('uses the recorded first-run decision after a concurrent response', async () => {
  const approval = {approval_id: 13, scope: 'execution', run_id: 'initial-run', status: 'pending'};
  decide.mockReturnValue({unwrap: async () => {
    throw {status: 409, data: {approval: {...approval, decision: 'rejected'}}};
  }});
  const onDecided = vi.fn();
  render(<ApprovalCard approval={approval} onDecided={onDecided} />);
  fireEvent.click(screen.getByRole('button', {name: 'Approve'}));
  expect((await screen.findByRole('status')).textContent).toContain('This run was already rejected.');
  expect((screen.getByRole('button', {name: 'Approve'}) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(onDecided).toHaveBeenCalledExactlyOnceWith({run_id: 'initial-run'});
});

test('requests immediate execution acceptance only for initial approvals on a capable Runtime', async () => {
  configureRuntime({mode: 'account', manualRunIdempotency: true, manualApprovalAsyncStart: true,
    firebase: {apiKey: 'fixture-key', projectId: 'fixture', authDomain: 'fixture.example'}});
  const approval = {approval_id: 13, scope: 'execution', run_id: 'initial-run', status: 'pending'};
  decide.mockReturnValue({unwrap: async () => ({approval: {...approval, decision: 'approved'},
    run_id: approval.run_id, status: 'running'})});
  const onDecided = vi.fn();
  const view = render(<ApprovalCard approval={approval} onDecided={onDecided} />);
  fireEvent.click(screen.getByRole('button', {name: 'Approve'}));
  await waitFor(() => expect(onDecided).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({run_id: 'initial-run'})));
  expect(decide.mock.calls[0][0]).toMatchObject({id: 13, decision: 'approved', respondAsync: true});
  expect(screen.getByRole('status').textContent).toContain('Approval recorded.');
  const approved = screen.getByRole('button', { name: 'Approve' });
  expect((approved as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(approved);
  expect(decide).toHaveBeenCalledTimes(1);

  view.rerender(<ApprovalCard approval={{...approval, approval_id: 14, step_id: 'check-output'}} />);
  fireEvent.click(screen.getByRole('button', {name: 'Approve'}));
  expect(decide.mock.calls[1][0]).toEqual({id: 14, decision: 'approved', decided_by: 'human', comment: undefined});
});

test('workspace approvals omit the run shown in the active monitor and retain other decisions', () => {
  listApprovals.mockReturnValue({ data: { approvals: [
    { approval_id: 1, scope: 'execution', run_id: 'active-run', prompt: 'Active run decision' },
    { approval_id: 2, scope: 'execution', run_id: 'other-run', prompt: 'Other run decision' },
    { approval_id: 3, scope: 'publish', workflow_id: 'draft', prompt: 'Publish decision' },
  ] } });
  render(<ApprovalsInbox workspace excludeRunId="active-run" />);
  expect(screen.queryByText('Active run decision')).toBeNull();
  expect(screen.getByText('Other run decision')).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(2);
  expect(listApprovals).toHaveBeenCalledWith({ pending: true }, { pollingInterval: 15000, skipPollingIfUnfocused: true });
});
