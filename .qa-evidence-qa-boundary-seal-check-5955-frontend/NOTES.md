# QA boundary seal check (run-5955d9fb) — frontend evidence

Task: `run-ea0247ea`  
Upstream: `run-5955d9fb` QA boundary seal check  
Date: 2026-12-19

## User problem

QA boundary seal check (`run-5955d9fb`) requires `sealed` under **14s** (BVA: adjacent-below 13s, TimeoutError ~15s). Runner hung through hub waits without matching system status, so operators could not see the same gate the seal check enforces.

## Proposed solution

1. Abort `createRun` at **14s** (`CLIENT_SYNC_BOUNDARY_MS`).
2. Encode BVA ladder constants: **13s** adjacent-below, **14s** accept, **15s** timeout, **16s** observe.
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
