import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ApprovalCard } from './ApprovalsInbox';

const decide = vi.hoisted(() => vi.fn());

vi.mock('../api/steelApi', () => ({
  useDecideApprovalMutation: () => [decide, {isLoading: false, isError: true}],
}));

afterEach(cleanup);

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
