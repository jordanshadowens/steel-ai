# QA boundary repro #2 — coding evidence

Task: `run-08c30f36`  
Upstream QA: `run-bd9a3d26` (DEF-QA-BD9A-01)  
Date: 2026-12-19

## User problem

Live staging `POST /cloud-runtime/api/runs` for `product-tester`, `coding-agent`, `frontend-agent`, and `infra-agent` hung at `local_running`/`hub` until the QA 14s sync boundary aborted (or portal 504 ~30s). `project-manager` / missing-required-input paths failed fast.

## Coding solution

1. Keep staging-local sync seal (DEF-STG-01); never await the health-only hub.
2. Race completion with `withAgentRunBudget` (`AGENT_RUN_BUDGET_MS=5s`); fail closed 504 if exceeded.
3. Expose `seal_policy=sync-staging-local` and `client_sync_boundary_ms=14000` on health for deploy probes.
4. Spot-check the exact workflows that timed out in `stg-14s-boundary.json`.

## Tests

```text
cd apps/staging-open-runtime && npm test
```
