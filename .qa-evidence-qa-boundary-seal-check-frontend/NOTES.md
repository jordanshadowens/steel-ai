# QA boundary seal check — frontend evidence

Task: `run-4ba909c9`  
Upstream: `run-fd415b75` QA boundary seal check  
Date: 2026-12-19

## User problem

QA boundary seal check requires `sealed` + `execution=staging-local` under **14s**. Operators starting agent workflows saw indefinite Starting/Running through hub hangs until ~15s TimeoutError, **16s** observe abort, or ~30s 504 — without system status that matched the QA gate.

## Proposed solution

1. Abort `createRun` at **14s** (`CLIENT_SYNC_BOUNDARY_MS`) — QA acceptance ceiling.
2. Document BVA ladder: 14s accept < ~15s TimeoutError < **16s** `CLIENT_OBSERVE_MS` observe window (observe ≠ success).
3. RunMonitor warns on hub wait, past-14s, and past-16s observe; suppresses “Running…” on hub wait.
4. Operator timeout copy names the 14s/15s/16s ladder and open-runtime redeploy.

## Accessibility (lab)

- Start failures: `role="alert"`
- Hub / past-boundary / observe warnings: `role="status"`
- **Not** a full WCAG 2.2 AA audit pass

## Performance (lab)

- createRun aborts at 14s vs waiting on 16s observe / ~30s 504
- No RUM CWV

## Tests

```text
npm run check -w apps/web
npm run test -w apps/web -- src/api/runSyncBoundary.test.ts
```
