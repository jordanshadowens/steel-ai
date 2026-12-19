# QA 16s boundary — frontend evidence

Task: `run-b6c56ea9`  
Upstream QA: `run-8f38a0e1` (scope: run-5facbb46 portal long sync 16s boundary)  
Date: 2026-12-19

## User problem

Operators starting staging agent workflows (notably product-tester) waited through a hub hang until the portal returned **504 ~30s**. QA’s portal long-sync gate now requires seal within **16s** (`TIMEOUT_AT_16S` @ 16004ms). The Runner showed indefinite “Starting…” / “Running…” with no boundary explanation.

## Proposed solution

1. Cap `POST /api/runs` create-run at **16s** (`CLIENT_SYNC_BOUNDARY_MS`).
2. Map timeout/abort/504 errors to an actionable alert naming staging-local seal + open-runtime redeploy.
3. Detect `local_running` + `current_step=hub` in RunMonitor and stop polling with a clear alert.

Server-side DEF-STG-01 redeploy remains required for live staging seal; this PR makes the client respect the 16s QA boundary and surface the defect instead of hanging.

## Accessibility (lab)

- Timeout and hub-stuck copy use `role="alert"` / `role="status"`
- Existing Runner keyboard paths unchanged
- **Not** a full WCAG 2.2 AA audit pass

## Performance (lab)

- createRun aborts at 16s (lab); avoids waiting on ~30s portal 504
- No RUM / field Core Web Vitals collected

## Tests

```text
npm run check -w apps/web
npm run test -w apps/web -- src/api/runSyncBoundary.test.ts
```

## Supporting QA artifacts

- `summary.json` — pt16 TIMEOUT_AT_16S
- `round1-surfaces.json` / `ui-blocked.json` — launch surface lab notes
