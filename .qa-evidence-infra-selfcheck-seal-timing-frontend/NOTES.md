# Infra self-check seal timing — frontend evidence

Task: `run-3c5257ba`  
Upstream: `run-c2bef23c` infra self-check seal timing  
Date: 2026-12-19

## User problem

Infra seal-timing self-checks (and operators) need the Runner to fail closed at the same **14s** sync ceiling open-runtime advertises. Without a client budget, Start hung until browser TimeoutError (~15s) or portal 504 (~30s) with opaque errors, and `local_running`/`hub` looked like normal progress.

## Proposed solution

1. Cap `createRun` at `CLIENT_SYNC_BOUNDARY_MS` (14s) — same ceiling as infra/open-runtime seal timing.
2. Map timeout/abort/504 to an operator message that names the infra seal-timing self-check.
3. RunMonitor warns on unexpected hub wait and when a run stays active past 14s; suppresses optimistic “Running…” during hub wait.

## Accessibility (lab)

- Start failures: `role="alert"`
- Hub / past-boundary warnings: `role="status"`
- **Not** a full WCAG 2.2 AA audit pass

## Performance (lab)

- createRun aborts at 14s vs waiting on ~30s portal 504
- No RUM / field Core Web Vitals

## Tests

```text
npm run check -w apps/web
npm run test -w apps/web -- src/api/runSyncBoundary.test.ts src/runner/RunMonitor.test.tsx
```
