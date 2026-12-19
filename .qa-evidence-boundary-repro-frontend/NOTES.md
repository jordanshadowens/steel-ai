# QA boundary repro #2 — frontend evidence

Task: `run-5125d4db`  
Upstream QA: `run-bd9a3d26` (scope: run-3917233a long sync 14s boundary repro #2)  
Date: 2026-12-19

## User problem

Operators starting staging agent workflows (notably product-tester) waited through a hub hang until the portal returned **504 ~30s**. QA’s long-sync gate requires seal within **14s**. The Runner showed indefinite “Starting…” / “Running…” with no boundary explanation.

## Proposed solution (frontend control of visible system status)

1. Cap `POST /api/runs` create-run at **14s** (`RUN_CREATE_SYNC_BUDGET_MS`) so the UI fails before the portal hang window.
2. Map timeout/abort errors to an actionable alert naming staging-local seal + open-runtime redeploy.
3. Detect `local_running` + `current_step=hub` in RunMonitor and stop polling with a clear alert.

Server-side DEF-STG-01 remains required for live staging seal; this PR makes the client respect the QA boundary and surface the defect instead of hanging.

## Accessibility (lab)

- Timeout and hub-stuck copy use `role="alert"` / `role="status"`
- Existing Runner keyboard paths unchanged
- **Not** a full WCAG 2.2 AA audit pass

## Performance (lab)

- createRun aborts at 14s (lab); avoids waiting on ~30s portal 504
- No RUM / field Core Web Vitals collected

## Tests

```text
npm run check -w apps/web
npm run test -w apps/web -- src/runner/runSyncBoundary.test.ts src/runner/RunMonitor.test.tsx
```

## Supporting QA artifacts

- `qa-bd9a3d26-final-matrix.json` — PT-14s-boundary FAIL
- `stg-14s-boundary.json` / `stg-pt-hang-60s.json` — hang evidence
