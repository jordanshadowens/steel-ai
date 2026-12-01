import { useId, useRef, useState } from 'react';
import { outcomeCheckLabels, outcomeCheckStatusLabels } from './AgentOutcomeChecks';
import type { AgentOutcomeCheck, AgentRun } from './agentActivityApi';
import { approved } from './RunData';
import './agent-run-handoff.css';

type HandoffContext = {
  agentName: string;
  executionHref: string;
  executionStatus: string;
  verificationStatus: string;
  run: Pick<AgentRun, 'id' | 'started' | 'finished' | 'timestamp' | 'summary'>;
  outcomeChecks?: AgentOutcomeCheck[];
  cloudSignal?: {detail: string; at?: string};
};

const emailAddress = /[\w.+%-]+@[\w.-]+\.[a-z]{2,}\b/i;
const privateAssignment = /\b(?:password|secret|credential|authorization|(?:api|access|refresh|private)[ _-]?(?:token|key)|(?:account|customer|principal|user)(?:[ _-]*(?:id|identifier|email|name))?)\s*[:=]/i;
const accountNumber = /\b(?:account|customer|principal|user)[ _-]+(?:id[ _-]+)?(?=[\w.-]*\d)[\w.-]{4,}\b/i;

function shareableSummary(summary?: string) {
  const text = summary?.trim();
  if (!text) return 'No execution summary was recorded. Review the evidence timeline.';
  const safe = approved(text);
  // The draft is intended for handoff. Leave potentially private or structured text in the timeline.
  if (typeof safe !== 'string' || safe === '[redacted]' || /[\r\n]|```|^(?:\[|\{)|\{\s*"/.test(safe)
    || emailAddress.test(safe) || privateAssignment.test(safe) || accountNumber.test(safe)) {
    return 'No shareable execution summary is available. Review the evidence timeline.';
  }
  return safe.length > 500 ? safe.slice(0, 499).trimEnd() + '…' : safe;
}

function utc(value?: string) {
  return value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : 'Not recorded';
}

function plainText({agentName, executionHref, executionStatus, verificationStatus, run, outcomeChecks, cloudSignal}: HandoffContext) {
  return [
    `Agent — ${agentName}`,
    `Execution ID — ${run.id}`,
    `Run link — ${executionHref}`,
    `Execution status — ${executionStatus}`,
    `Verification outcome — ${verificationStatus}`,
    ...(outcomeChecks?.length ? [`Outcome checks — ${outcomeChecks.map(check =>
      `${outcomeCheckLabels[check.id]} (${outcomeCheckStatusLabels[check.status]})`).join(' · ')}`] : []),
    `Started (UTC) — ${utc(run.started)}`,
    `Finished (UTC) — ${utc(run.finished)}`,
    `Last recorded activity (UTC) — ${utc(run.timestamp)}`,
    `Summary — ${shareableSummary(run.summary)}`,
    ...(cloudSignal ? [`Cloud Run signal — ${cloudSignal.detail}`,
      ...(cloudSignal.at ? [`Signal observed (UTC) — ${utc(cloudSignal.at)}`] : [])] : []),
  ].join('\n');
}

export function AgentRunHandoff(context: HandoffContext) {
  const id = useId();
  const preview = useRef<HTMLTextAreaElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [feedback, setFeedback] = useState('');
  const draft = expanded ? plainText(context) : '';

  async function copyDraft() {
    try {
      await navigator.clipboard.writeText(draft);
      setFeedback('Handoff draft copied.');
    } catch {
      const field = preview.current;
      field?.focus();
      field?.select();
      setFeedback(field ? 'Draft selected. Use your device’s copy shortcut.' : 'Clipboard unavailable. Select the draft to copy it.');
    }
  }

  return <details className="agent-run-handoff" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>Handoff draft</summary>
    {expanded && <div className="agent-run-handoff-preview">
      <label htmlFor={id}>Plain-text handoff</label>
      <textarea id={id} ref={preview} rows={10} value={draft} readOnly />
      <div className="agent-run-handoff-actions">
        <button type="button" className="run-link" onClick={() => void copyDraft()}>Copy handoff draft</button>
        <span role="status">{feedback}</span>
      </div>
    </div>}
  </details>;
}
