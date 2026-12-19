# Staging deploy checklist — QA 16s long-sync boundary (DEF-QA-16S-01)

**Task:** `run-b9d94bdb` QA 16s boundary infra (`run-fd6cbfb1`)  
**Coding sibling:** [PR #48](https://github.com/jordanshadowens/steel-ai/pull/48) (`CLIENT_LONG_SYNC_BOUNDARY_MS` + lab spot-check)  
**Staging path readiness:** NOT READY until `steel-staging-open-runtime` is redeployed with hub-less seal + run budget and the 16s smoke PASSes.

## Why this gate exists

QA `run-5facbb46` / evidence `.qa-evidence-run-ac4241a5/` showed live portal `product-tester` exceeding the **16s** long-sync boundary (`TimeoutError` ~16002ms; also ~15s client abort; ~30s upstream 504) while stuck at `status=local_running` / `current_step=hub`. Lab open-runtime seals in ≤134ms. Raising the QA boundary from 14s→16s does **not** clear a hub hang — only a redeploy of hub-less open-runtime does.

## Service map

| Component | URL / name | Role |
| --- | --- | --- |
| Portal gateway | `steel-portal-staging` → `https://steel-portal-staging-yl3vqnwyta-uc.a.run.app` | Proxies `/cloud-runtime/*` |
| Open runtime | `steel-staging-open-runtime` → `https://steel-staging-open-runtime-yl3vqnwyta-uc.a.run.app` | Must seal `POST /api/runs` under 16s |
| Agent hub | `steel-cursor-agents` → `https://steel-cursor-agents-yl3vqnwyta-uc.a.run.app` | Reference/health only — **must not** be awaited |

## Constraints (unchanged)

- `DATABASE_URL` is **not** available in cloud — leave unset.
- Staging login stays **off** (`mode=local`) — do not enable account login.
- **No production release** recommendation from this checklist.
- Hub URL is health/reference only.

## Preflight

1. Merge or deploy a revision that includes:
   - `completeStagingLocalAgentRun` (never awaits hub)
   - `withAgentRunBudget` / `AGENT_RUN_BUDGET_MS` (5s) on `POST /api/runs`
   - `CLIENT_LONG_SYNC_BOUNDARY_MS` (16s) documented + lab spot-check
2. Confirm Dockerfile COPY includes `agentRunExecution.mjs`.
3. Capture current Ready revision for rollback:
   ```bash
   gcloud run services describe steel-staging-open-runtime \
     --project=steelai-staging-2026 --region=us-central1 \
     --format='value(status.latestReadyRevisionName)'
   ```

## Deploy (manual — repo Actions do not deploy Cloud Run)

```bash
cd apps/staging-open-runtime
gcloud run deploy steel-staging-open-runtime \
  --project=steelai-staging-2026 \
  --region=us-central1 \
  --source=. \
  --allow-unauthenticated
```

Do **not** set `DATABASE_URL`. Do **not** enable staging login.

## Post-deploy validation (must PASS)

Lab (before/after image build):

```bash
npm test --prefix apps/staging-open-runtime
node --test scripts/staging-qa16s-boundary-gate.test.mjs
```

Live / direct (16s AbortSignal per case):

```bash
# Direct open-runtime (preferred for DEF-QA-16S-01)
node scripts/staging-qa16s-boundary-smoke.mjs

# Portal proxy path
STAGING_RUNS_BASE=https://steel-portal-staging-yl3vqnwyta-uc.a.run.app \
  STAGING_RUNS_PATH=/cloud-runtime/api/runs \
  node scripts/staging-qa16s-boundary-smoke.mjs
```

Required outcomes for each 200 case:

- HTTP 200, `status=sealed`, `execution=staging-local`
- `current_step` ≠ `hub`, status ≠ `local_running`
- Wall clock **&lt; 16000ms** (and ideally &lt; 14s / &lt; 5s seal budget)

Also: missing product-tester `scope` → 400 under 16s; `GET …/api/runtime-config` → `mode=local`.

## Rollback

```bash
gcloud run services update-traffic steel-staging-open-runtime \
  --project=steelai-staging-2026 --region=us-central1 \
  --to-revisions=PREVIOUS_READY=100
```

## Known blockers

1. Runtime deploy SA may lack `run.services.*` / Artifact Registry / Cloud Build on `steelai-staging-2026`.
2. Until redeploy, live portal continues to FAIL the 16s gate (hub hang / Rate exceeded / TimeoutError).
3. Portal residual 401s on connections/billing/observability under login-off are separate (client walkthrough stubs).
