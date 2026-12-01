import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ApprovalCard } from './ApprovalsInbox';
import { configureRuntime } from '../auth/session';

const decide = vi.hoisted(() => vi.fn());

vi.mock('../api/steelApi', () => ({
  useDecideApprovalMutation: () => [decide, {isLoading: false, isError: true}],
}));

afterEach(() => {
  cleanup();
  configureRuntime({mode: 'local'});
  decide.mockReset();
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

  view.rerender(<ApprovalCard approval={{...approval, approval_id: 14, step_id: 'check-output'}} />);
  fireEvent.click(screen.getByRole('button', {name: 'Approve'}));
  expect(decide.mock.calls[1][0]).toEqual({id: 14, decision: 'approved', decided_by: 'human', comment: undefined});
});
