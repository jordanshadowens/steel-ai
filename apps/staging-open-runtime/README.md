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
| Agent workflows | Seven published staging-local walkthrough workflows (`project-manager`, `coding-agent`, `frontend-agent`, `marketing-agent`, `infra-agent`, `product-tester`, `evaluator`) seeded for Runner/Creator. `POST /api/runs` seals locally (`status=sealed`, `execution=staging-local`) under **14s** (spot-check acceptance; typically <2s). `GET /api/health` reports `seal_policy=sync-staging-local`. Hub URL `https://steel-cursor-agents-yl3vqnwyta-uc.a.run.app` is reference/health only — open-runtime does not dispatch to it. |

### QA boundary seal check (run-5955d9fb / run-efc07d24)

Acceptance is `http200 + status=sealed + execution=staging-local + elapsed<14s` (not hub/local_running). Missing `execution` on a sealed body is a FAIL — matching live staging where project-manager sealed without staging-local markers. The seven-agent matrix helper `evaluateQaBoundarySealMatrix` / `QA_BOUNDARY_AGENT_INPUTS` covers all seeded roles.

### QA boundary seal check (run-5955d9fb)

`qaBoundarySealCheck.mjs` encodes the QA acceptance matrix: health must advertise `seal_policy=sync-staging-local`, workflow defs must be `execution=staging-local` (no hub-routing copy), and `POST /api/runs` must return terminal `sealed` under 14s — elapsed alone is insufficient (staging previously returned `failed`/`hub` + `Rate exceeded` inside 14s). Run `npm test` or `npm run test:qa-boundary` in this package.

### Seal timing spot-check (run-c55fb6cd / under 14s)

`sealTimingSpotCheck.test.mjs` mirrors the QA seal-timing matrix: 5× `product-tester`, project-manager control, control-vs-peer parity, marketing-agent GTM gate, and missing-scope fail-fast — all under `CLIENT_SYNC_BOUNDARY_MS` (14s). `POST /api/runs` is raced with `withAgentRunBudget()` so regressions fail closed (504) instead of hanging toward TimeoutError. Run `npm run test:seal-timing`.

### Seal timing spot-check (under 14s)

`product-tester` (and the other six agent workflows) must return `status=sealed` from `POST /api/runs` in under 14 seconds — below the ~15s client TimeoutError window. Live staging that still returns `local_running` / `current_step=hub` is an undeployed revision; rebuild and point the portal open-runtime service at this image. Confirm with `GET /cloud-runtime/api/health` → `seal_policy: "sync-staging-local"` and a timed `POST .../api/runs` for `product-tester`.

### product-tester hang (DEF-STG-01 / DEF-B647-01 / DEF-821D-01)

Live staging previously left `product-tester` at `local_running` / `current_step=hub` while awaiting a hub dispatch that the public hub does not expose (health JSON only). `project-manager` sealed quickly because it never entered that wait. This service **never** awaits hub dispatch: required inputs fail fast with `400`; valid runs seal as `sealed` with `execution=staging-local`. Redeploy this image to clear the hang on Cloud Run.

Do **not** re-enable staging login from this service. Production auth is unchanged. Do **not** treat this PR as a production release.

## Deploy note (infra)

1. Build and push this image to `steelai-staging-2026`, then point the portal open-runtime Cloud Run service at the new revision.
2. **Portal residual:** steel-web currently 401s `/cloud-runtime/api/connections`, `/cloud-runtime/api/billing/*`, `/cloud-runtime/api/observability/*`, and `/cloud-keys/*` before proxying. Until portal allows `mode=local` through, the Creator client walkthrough stubs cover those surfaces. Designer/approvals already proxy without session.
