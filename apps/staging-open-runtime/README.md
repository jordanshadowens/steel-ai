# Staging open runtime (login-off)

Minimal Cloud Run stub behind staging portal `/cloud-runtime/*` while auth stays `mode=local`.

## Expected staging behavior

| Surface | Behavior under login-off |
| --- | --- |
| Landing **Create workspace** | Opens `/signup` → `/app/#/signup`. AccountGate explains signup is unavailable on staging and links into the shared workspace. Production signup stays on steelai.dev. |
| Data Designer | `GET/POST /api/designer/types` succeed (empty list or in-memory models). Library UI loads without 404. |
| Runner approvals | `GET /api/approvals` returns `{ "approvals": [] }` so the inbox shows **No pending approvals** instead of hard failure. |
| Connections / provider / database | `GET/PUT/POST/DELETE /api/connections*` succeed without auth (in-memory). Client also keeps an in-tab store when portal still 401s. |
| API keys | `GET/POST /api/account/keys` succeed without auth. Client uses walkthrough tokens when `/cloud-keys` still requires Bearer. |
| Observability + eval | `/api/observability/*` and this stub’s `/api/agent/v1/transactions` return usable empty/demo JSON without auth **on the open-runtime service only**. Portal unprefixed `GET /api/agent/v1/transactions` is DEF-07 (steel-web + steel-ai-core) and must 401 without a workspace session — do not route the portal eval path here. Creator `mode=local` falls back to in-tab samples when the portal returns non-OK. |
| Billing | `/api/billing/checkout|portal|onboarding` return a staging stub notice (no Stripe charge). Production still requires sign-in. |
| Agent workflows | Seven published staging-local walkthrough workflows (`project-manager`, `coding-agent`, `frontend-agent`, `marketing-agent`, `infra-agent`, `product-tester`, `evaluator`) seeded for Runner/Creator. `POST /api/runs` seals locally (`status=sealed`, `execution=staging-local`) within a few seconds. Hub URL `https://steel-cursor-agents-yl3vqnwyta-uc.a.run.app` is reference/health only — open-runtime does not dispatch to it. |

### product-tester hang (DEF-STG-01 / DEF-B647-01 / DEF-821D-01)

Live staging previously left `product-tester` at `local_running` / `current_step=hub` while awaiting a hub dispatch that the public hub does not expose (health JSON only). `project-manager` sealed quickly because it never entered that wait. This service **never** awaits hub dispatch: required inputs fail fast with `400`; valid runs seal as `sealed` with `execution=staging-local`. Redeploy this image to clear the hang on Cloud Run.

### QA 16s long-sync boundary (run-5facbb46 / run-5d873dca / DEF-QA-16S-01)

QA long-sync gate uses `CLIENT_LONG_SYNC_BOUNDARY_MS` (16s), with a stricter `CLIENT_SYNC_BOUNDARY_MS` (14s) and observed client TimeoutError (~15s). Open-runtime enforces `AGENT_RUN_BUDGET_MS` (5s) via `withAgentRunBudget` so product-tester (and infra-agent) cannot hang into those windows. Lab spot-check: `qa16sBoundarySpotCheck.test.mjs`. Infra deploy checklist + post-deploy smoke: `docs/staging-qa16s-boundary-deploy.md`, `scripts/staging-qa16s-boundary-smoke.mjs` (task `run-b9d94bdb` / `run-fd6cbfb1`).

Do **not** re-enable staging login from this service. Production auth is unchanged. Do **not** treat this PR as a production release.

## Deploy note (infra)

1. Build and push this image to `steelai-staging-2026`, then point the portal open-runtime Cloud Run service at the new revision. Follow `docs/staging-qa16s-boundary-deploy.md` for DEF-QA-16S-01 preflight, deploy, 16s smoke, and rollback. Do **not** set `DATABASE_URL`; keep `mode=local`.
2. After deploy, run `npm run smoke:staging-qa16s` (direct open-runtime) and optionally the portal `/cloud-runtime/api/runs` variant. Gate must PASS under 16s with `execution=staging-local` — never `local_running`/`hub`.
3. **Portal residual:** steel-web currently 401s `/cloud-runtime/api/connections`, `/cloud-runtime/api/billing/*`, `/cloud-runtime/api/observability/*`, and `/cloud-keys/*` before proxying. Until portal allows `mode=local` through, the Creator client walkthrough stubs cover those surfaces. Designer/approvals already proxy without session.
