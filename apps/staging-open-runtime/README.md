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

### Seal timing spot-check (14s sync boundary) — run-0aaf2b34 / run-3357560a

QA treats `CLIENT_SYNC_BOUNDARY_MS` (14s) as the sync seal ceiling for `POST /api/runs`. Open-runtime enforces a tighter `AGENT_RUN_BUDGET_MS` (5s) via `withAgentRunBudget` so a regressing hub wait cannot hang until client TimeoutError (~15s) or upstream 504 (~30s). Lab spot-check: `npm test` includes `sealTimingSpotCheck.test.mjs` (repeated product-tester seals, project-manager control, missing-scope fail-fast).

Do **not** re-enable staging login from this service. Production auth is unchanged. Do **not** treat this PR as a production release.

## Deploy note (infra)

1. Build and push this image to `steelai-staging-2026`, then point the portal open-runtime Cloud Run service at the new revision.
2. **Portal residual:** steel-web currently 401s `/cloud-runtime/api/connections`, `/cloud-runtime/api/billing/*`, `/cloud-runtime/api/observability/*`, and `/cloud-keys/*` before proxying. Until portal allows `mode=local` through, the Creator client walkthrough stubs cover those surfaces. Designer/approvals already proxy without session.
