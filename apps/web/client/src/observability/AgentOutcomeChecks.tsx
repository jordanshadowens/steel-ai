import { useId } from 'react';
import type { AgentOutcomeCheck, Verification } from './agentActivityApi';

export const outcomeCheckLabels: Record<AgentOutcomeCheck['id'], string> = {
  runtime_receipt: 'Workflow receipt',
  notification_payload: 'Notification payload',
  log_evidence: 'Cloud Logging evidence',
  memory_evidence: 'Cloud Monitoring evidence',
  notification_delivery: 'Owner notification delivery',
};

export const outcomeCheckStatusLabels: Record<AgentOutcomeCheck['status'], string> = {
  confirmed: 'Confirmed',
  failed: 'Failed',
  inconclusive: 'Inconclusive',
  not_applicable: 'Not applicable',
};

export function receiptVerificationReason(agentId: string, verification?: Verification) {
  if (agentId === 'incident-triage' && verification?.status === 'unverified' &&
      verification.method === 'Steel Runtime receipt') {
    return 'The recorded verification covers workflow completion.';
  }
}

export function AgentOutcomeChecks({checks, fallback}: {checks?: AgentOutcomeCheck[]; fallback?: string}) {
  const heading = useId();
  if (!checks?.length && !fallback) return null;
  return <section className="agent-run-checks" aria-labelledby={heading}>
    <h4 id={heading}>Outcome checks</h4>
    {checks?.length ? <ul>{checks.map(check =>
      <li key={check.id}>
        <strong>{outcomeCheckLabels[check.id]}</strong>
        <span className="agent-run-check-status" data-check-status={check.status}>{outcomeCheckStatusLabels[check.status]}</span>
        <p>{check.reason}</p>
      </li>
    )}</ul> : <p>{fallback} Review the evidence timeline for recorded triage results.</p>}
  </section>;
}
