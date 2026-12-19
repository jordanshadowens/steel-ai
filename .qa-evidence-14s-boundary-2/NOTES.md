# QA 14s boundary #2 — coding evidence

Task: `run-30440ae0`  
Date: 2026-12-19

## Scope

End-to-end enforcement of the QA 14s sync seal boundary:

1. **Runtime** — staging-open-runtime seals under `AGENT_RUN_BUDGET_MS` with `seal_policy=sync-staging-local`.
2. **Runner** — `createRun` aborts at `CLIENT_SYNC_BOUNDARY_MS` (14s) and RunMonitor surfaces hub-stuck / past-boundary state.

## Tests

```text
cd apps/staging-open-runtime && npm test
npm run check -w apps/web
npm test -w apps/web -- src/api/runSyncBoundary.test.ts
```
