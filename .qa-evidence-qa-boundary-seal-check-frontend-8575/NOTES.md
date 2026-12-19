# QA boundary seal check — frontend evidence

Task: `run-8575d5ee`  
Upstream: `run-fd415b75` QA boundary seal check  
Date: 2026-12-19

## User problem

QA boundary seal check requires `sealed` + staging-local under **14s**. Runner hung through hub waits into opaque ~15s TimeoutError / **16s** observe aborts / ~30s 504 without matching system status.

## Proposed solution

1. Abort `createRun` at **14s** (`CLIENT_SYNC_BOUNDARY_MS`).
2. BVA ladder: 14s accept < ~15s TimeoutError < **16s** `CLIENT_OBSERVE_MS` (observe ≠ success).
3. RunMonitor warns on hub wait, past-14s, and past-16s observe; suppresses “Running…” on hub wait.

## Accessibility (lab)

- Start failures: `role="alert"`
- Hub / past-boundary warnings: `role="status"`
- **Not** a full WCAG 2.2 AA audit

## Performance (lab)

- createRun aborts at 14s; no RUM CWV

## Tests

```text
npm run check -w apps/web
npm run test -w apps/web -- src/api/runSyncBoundary.test.ts
```
