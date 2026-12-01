import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { AgentRunHandoff } from './AgentRunHandoff';

afterEach(() => {cleanup(); vi.unstubAllGlobals();});

const context = {
  agentName:'Security Agent',
  executionHref:'https://steel.example/app/#/observability?agent=security&execution=security-job-12',
  executionStatus:'Timed out',
  verificationStatus:'Partially successful',
  run:{id:'security-job-12',timestamp:'2026-11-26T19:01:00-05:00', started:'2026-11-26T19:00:00-05:00',
    summary:'One of six targets had incomplete coverage.'},
  cloudSignal:{detail:'Cloud Run reported a timeout.',at:'2026-11-26T19:01:03-05:00'},
};

it('provides a focusable native disclosure and copies only the displayed handoff fields', async () => {
  const user = userEvent.setup();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', {clipboard:{writeText}});
  const run = {...context.run, finished:'2026-11-27T00:01:00Z', verification:{observed:'raw-evidence-test-value'},
    trigger:'unlisted-trigger-test-value'};
  render(<AgentRunHandoff {...context} run={run} />);
  expect(screen.queryByRole('textbox',{name:'Plain-text handoff'})).toBeNull();
  const disclosure = screen.getByText('Handoff draft');
  expect(disclosure.tagName).toBe('SUMMARY');
  await user.tab();
  expect(document.activeElement).toBe(disclosure);
  fireEvent.click(disclosure);
  const preview = await screen.findByRole<HTMLTextAreaElement>('textbox',{name:'Plain-text handoff'});
  const expected = [
    'Agent — Security Agent',
    'Execution ID — security-job-12',
    'Run link — https://steel.example/app/#/observability?agent=security&execution=security-job-12',
    'Execution status — Timed out',
    'Verification outcome — Partially successful',
    'Started (UTC) — 2026-11-27T00:00:00.000Z',
    'Finished (UTC) — 2026-11-27T00:01:00.000Z',
    'Last recorded activity (UTC) — 2026-11-27T00:01:00.000Z',
    'Summary — One of six targets had incomplete coverage.',
    'Cloud Run signal — Cloud Run reported a timeout.',
    'Signal observed (UTC) — 2026-11-27T00:01:03.000Z',
  ].join('\n');
  expect(preview.value).toBe(expected);
  expect(preview.readOnly).toBe(true);
  await user.click(screen.getByRole('button',{name:'Copy handoff draft'}));
  expect(writeText).toHaveBeenCalledWith(expected);
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Handoff draft copied.'));
});

it.each([
  'Bearer handoff-secret-test-value',
  'Check was queued for analyst@example.test',
  'Recorded result for account user-12345',
  'password: example-password',
  'Review returned {"outputs":"raw-evidence-test-value"}',
])('omits private or structured summary text from the draft', async summary => {
  render(<AgentRunHandoff {...context} run={{...context.run,summary}} />);
  fireEvent.click(screen.getByText('Handoff draft'));
  const preview = await screen.findByRole<HTMLTextAreaElement>('textbox',{name:'Plain-text handoff'});
  expect(preview.value).toContain('Summary — No shareable execution summary is available. Review the evidence timeline.');
  expect(preview.value).not.toContain(summary);
});

it('selects the plain text when clipboard access fails and labels missing context', async () => {
  vi.stubGlobal('navigator', {clipboard:{writeText:vi.fn().mockRejectedValue(new Error('Denied'))}});
  render(<AgentRunHandoff {...context} run={{...context.run,summary:undefined}} cloudSignal={undefined} />);
  fireEvent.click(screen.getByText('Handoff draft'));
  const preview = await screen.findByRole<HTMLTextAreaElement>('textbox',{name:'Plain-text handoff'});
  expect(preview.value).toContain('Finished (UTC) — Not recorded');
  expect(preview.value).toContain('Summary — No execution summary was recorded. Review the evidence timeline.');
  expect(preview.value).not.toContain('Cloud Run signal');
  fireEvent.click(screen.getByRole('button',{name:'Copy handoff draft'}));
  await waitFor(() => expect(document.activeElement).toBe(preview));
  expect(preview.selectionStart).toBe(0);
  expect(preview.selectionEnd).toBe(preview.value.length);
  expect(screen.getByRole('status').textContent).toBe('Draft selected. Use your device’s copy shortcut.');
});
