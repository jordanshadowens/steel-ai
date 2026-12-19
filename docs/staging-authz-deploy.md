# Staging authz deploy checklist (`steelai-staging-2026`)

Portal: `https://steel-portal-staging-yl3vqnwyta-uc.a.run.app`

These server changes must be **merged and deployed** with the Creator client. Client-only merges do not clear DEF-06/07/08/10.

**Service ownership:** DEF-06 → **steel-api** (keys). DEF-07 → **steel-ai-core** (runtime `verifyIdentity`) + **steel-web** (cookie→Bearer). DEF-08 → **steel-web** (`ops-observability.mjs`). steel-api does **not** register `/api/agent/v1/transactions` or `/cloud-runtime/api/observability/*`.

## Required PRs (merge + deploy)

| Order | Repository | PR / branch | Commit (known good) | Defect |
| --- | --- | --- | --- | --- |
| 1 | [steel-api](https://github.com/jordanshadowens/steel-api) | [#6](https://github.com/jordanshadowens/steel-api/pull/6) / [#9](https://github.com/jordanshadowens/steel-api/pull/9) (+ successor `cursor/fix-api-pr6-coding-01`) | `0d05fef`+ | DEF-06 keys identity |
| 2 | [steel-ai-core](https://github.com/jordanshadowens/steel-ai-core) | [#58](https://github.com/jordanshadowens/steel-ai-core/pull/58) (+ successor `cursor/fix-api-pr6-coding-01`) | `portalEvalTransactions` / `623c8de` | DEF-07 eval session |
| 3 | [steel-web](https://github.com/jordanshadowens/steel-web) | **[#10](https://github.com/jordanshadowens/steel-web/pull/10)** / [#9](https://github.com/jordanshadowens/steel-web/pull/9) (+ successor `cursor/fix-api-pr6-coding-01`, base `staging/steel-pro`) | **`efee8e9`** / ops + session bridge | DEF-07/08 + **DEF-10** agent-runs empty 200 |
| 4 | [steel-ai](https://github.com/jordanshadowens/steel-ai) | [#16](https://github.com/jordanshadowens/steel-ai/pull/16) / [#17](https://github.com/jordanshadowens/steel-ai/pull/17) (+ successor `cursor/fix-api-pr6-coding-01`) | pin Creator as gateway `CREATOR_REF` | client paths + deploy notes |

**DEF-10 gateway pin:** Deploy portal gateway from **steel-web@`efee8e9`** ([PR #10](https://github.com/jordanshadowens/steel-web/pull/10)). That revision returns **200** `{ "agents": [], "source": "unavailable" }` for authorized observability when `STEEL_OBSERVABILITY_WORKSPACE_HASH` or `STEEL_OBSERVABILITY_LOG_VIEWS` is unset. **Do not deploy steel-web [PR #9](https://github.com/jordanshadowens/steel-web/pull/9) alone for DEF-10** — PR #9 only covers ops JSON + eval cookie bridge; it still 503s agent-runs without Logging env.

Redeploy order: **keys service → account runtime → portal gateway (`steel-web@efee8e9` + new `CREATOR_REF`)**.

## Exact env vars for staging (`steelai-staging-2026`)

### Keys service (revision behind `STEEL_WORKSPACE_KEYS_ORIGIN`)

| Env | Value / rule |
| --- | --- |
| `STEEL_WORKSPACE_FIREBASE_WEB_API_KEY` | Firebase **Web API key** for project **`steelai-staging-2026`** (preferred) |
| `FIREBASE_WEB_API_KEY` | Same workspace Web API key **only** if this keys revision is workspace-only; otherwise leave as website project key and do **not** set the allow flag |
| `STEEL_WORKSPACE_IDENTITY_ALLOW_PRIMARY_FIREBASE_KEY` | Set to `1` **only** when `FIREBASE_WEB_API_KEY` is already the `steelai-staging-2026` Web API key; otherwise omit |
| `STEEL_PERSONAL_FIRESTORE_PROJECT` | Staging Firestore project used for personal tokens (existing) |
| `STEEL_WEB_ORIGIN` | Staging portal origin (`https://steel-portal-staging-yl3vqnwyta-uc.a.run.app`) |

Missing `STEEL_WORKSPACE_FIREBASE_WEB_API_KEY` without the allow flag → `503 Workspace identity is not configured` on `/cloud-keys/api/account/keys`.

### Portal gateway (`steel-web` / Cloud Run portal)

**Image / source pin (required for DEF-10):** build and deploy from **[steel-web PR #10](https://github.com/jordanshadowens/steel-web/pull/10) commit `efee8e9`**. Do not ship a gateway revision that stops at PR #9 (`e1280ef`).

| Env | Value / rule |
| --- | --- |
| `STEEL_CLOUD_PUBLIC_ORIGIN` | `https://steel-portal-staging-yl3vqnwyta-uc.a.run.app` |
| `STEEL_CLOUD_RUNTIME_ORIGIN` / worker map | Staging account runtime origin(s) |
| `STEEL_CLOUD_SESSION_KEY` | Existing 32-byte base64url session secret |
| `STEEL_WORKSPACE_KEYS_ORIGIN` | HTTPS origin of the keys revision that has the env above |
| `STEEL_WORKSPACE_FIREBASE_PROJECT` | `steelai-staging-2026` |
| `STEEL_API_ORIGIN` | Existing API origin (non-workspace paths) |
| `CREATOR_REF` | Git SHA of the merged **steel-ai** Creator commit (client bundle); separate from the **steel-web@`efee8e9`** gateway pin above |

Gateway must ship `ops-observability.mjs` and `agent-observability.mjs` in the image (`Dockerfile` COPY list) so these return JSON (auth-gated), not SPA HTML:

- `/cloud-runtime/api/observability/traffic`
- `/cloud-runtime/api/observability/usage`
- `/cloud-runtime/api/observability/events`

### Account runtime (`steel-ai-core`)

No new env for DEF-07. Runtime must include the `GET /api/agent/v1/transactions` portal-identity exception (`verifyIdentity` / Firebase Bearer from the gateway session bridge). Gateway converts `__Host-steel_workspace` → `Authorization: Bearer <Firebase id token>` before proxying.

## Smoke checks (after deploy)

Unauthenticated (expect JSON, not HTML):

```text
GET /cloud-keys/api/account/keys                         → 401 JSON
GET /api/agent/v1/transactions                           → 401 JSON ("Sign in to your workspace." from gateway, or runtime 401)
GET /cloud-runtime/api/observability/traffic             → 401 JSON
GET /cloud-runtime/api/observability/usage               → 401 JSON
GET /cloud-runtime/api/observability/events              → 401 JSON
```

Authenticated workspace session (cookie):

```text
GET|POST /cloud-keys/api/account/keys                    → 200/201 JSON (not 503 identity)
GET /api/agent/v1/transactions                           → 200 JSON { "transactions": [...] }
GET /cloud-runtime/api/observability/traffic|usage       → 200 JSON (or 403 DEVELOPER_REQUIRED)
POST /cloud-runtime/api/observability/events             → 201 JSON (or 403 DEVELOPER_REQUIRED)
```

`403` with `DEVELOPER_REQUIRED` is entitlement (DEF-09), not a routing failure.

## DEF-10 — Agent history (`/cloud-runtime/api/observability/agent-runs`)

Fleet / Audit / Executions call this route. Requires gateway **[steel-web PR #10](https://github.com/jordanshadowens/steel-web/pull/10) @ `efee8e9`**. With that revision, **missing Cloud Logging wiring must return HTTP 200** `{ "agents": [], "source": "unavailable" }` — never `503 Agent history is unavailable.` PR #9 alone is insufficient.

### Optional env (portal gateway) to populate live history

| Env | Purpose |
| --- | --- |
| `STEEL_OBSERVABILITY_WORKSPACE_HASH` | SHA-256 hex of the workspace owner Firebase UID allowed to read agent history |
| `STEEL_OBSERVABILITY_LOG_VIEWS` | Comma-separated Logging views (e.g. `steel-workspace-agent-triage,steel-workspace-agent-security,steel-workspace-agent-deployment`) |
| `STEEL_OBSERVABILITY_HEARTBEAT_EXPIRY_SECONDS` | Optional (default 60) |
| `STEEL_OBSERVABILITY_SCHEDULE_GRACE_SECONDS` | Optional (default 120) |
| `STEEL_OBSERVABILITY_ALERT_FAILURES` | Optional (default 3) |

Requires GCE/Cloud Logging writer + Logging read on those views (and related Scheduler / Run Job signals). Without these envs, empty 200 JSON is intentional and launch-safe.

Authenticated smoke:

```text
GET /cloud-runtime/api/observability/agent-runs → 200 JSON { "agents": [...] }  (empty list OK; 503 is a regression)
```

## Staging open runtime (login-off walkthrough)

Source: `apps/staging-open-runtime/`. Keep portal auth `mode=local` (do **not** restore staging account login). Redeploy this stub when walkthrough APIs 404 with `Not found on staging open runtime.`

| Path | Expected |
| --- | --- |
| `GET /cloud-runtime/api/designer/types` | `200` `{ "types": [...] }` (empty list OK) |
| `GET /cloud-runtime/api/approvals` | `200` `{ "approvals": [] }` |
| `GET/PUT /cloud-runtime/api/connections*` | `200` without sign-in (open-runtime stub) |
| `GET/POST` account keys (open-runtime `/api/account/keys`) | `200` walkthrough tokens |
| `GET /cloud-runtime/api/observability/*` | `200` empty/demo JSON |
| `POST /cloud-runtime/api/billing/checkout` | `200` staging stub (no Stripe charge) |
| Landing Create workspace → `/signup` → `/app/#/signup` | Staging explains login-off; continue into shared workspace. Do not require email signup. |
| `GET /cloud-runtime/api/workflows?status=published` | Includes seven staging-local agent walkthrough workflows (`project-manager` … `evaluator`) |
| `POST /cloud-runtime/api/runs` | Seals a staging-local run for a published agent workflow (`status=sealed`, `execution=staging-local`; does not call the Cloud Run hub). Must seal under **14s** (spot-check). `product-tester` must not linger at `local_running`/`hub` (DEF-STG-01). Confirm `GET /cloud-runtime/api/health` reports `seal_policy=sync-staging-local`. Use `sealTimingSpotCheck.test.mjs` (run-c55fb6cd) and `qaBoundarySealCheck.mjs` (run-5955d9fb / run-b9d94bdb / run-cf4e9461; 16s observe is not a success window) — sealed status required; `failed`/`hub`/`Rate exceeded` is a FAIL even if elapsed <14s. |

**Residual portal gate:** steel-web may still 401 connections/billing/observability/keys before proxy. Creator client `mode=local` walkthrough stubs keep those surfaces usable until portal allows local through. When `/api/workflows` returns 401/404 under `mode=local`, the client injects the seven seeded library rows so Creator/Runner still list them; execution still requires open-runtime `POST /api/runs`. Production (`api.steelai.dev`) account login remains required.

| Launch surface | Client `mode=local` behavior when portal residual-401s |
| --- | --- |
| Signup | AccountGate explains login-off; continue into shared workspace |
| Provider / database | In-tab `localConnectionRequest` (sessionStorage) |
| API keys | In-tab `localKeyRequest` (`steel_stg_…`) |
| Designer | Prefer open-runtime proxy when allowed; no client write fake |
| Observability ops | `authenticatedFetch` rewrites non-OK `/api/observability/*` to empty staging-local JSON; UI demos may fill empty lists |
| Eval monitor | Unprefixed `/api/agent/v1/transactions`: HTTP 200 keeps server rows; walkthrough samples **only** on non-OK. Does not use `/cloud-runtime/api/agent/v1/transactions` (404 expected) |
| Stripe | `localBillingResult` notice — no Stripe charge |
| Agent runs seal | Requires open-runtime image with `seal_policy=sync-staging-local`; lab seals all seven agents under 14s (infra deploy still required on live staging) |

### Residual infra-only blockers (coding cannot close)

| Blocker | Evidence / owner |
| --- | --- |
| **Cloud Run IAM / open-runtime redeploy** | Live staging health lacks `seal_policy`; product-tester hangs >14s. Infra must deploy `apps/staging-open-runtime` (DEF-STG-01 lineage). |
| **DEF-07** unauth portal `GET /api/agent/v1/transactions` → 200 + real prompt/response rows | Must be **401** JSON. **steel-web** + **steel-ai-core**. Redeploy required. |
| **Portal residual allowlist** | Staging still 401s `/cloud-runtime/api/connections`, `/billing/*`, `/observability/*`, `/cloud-keys/*` before open-runtime. |
| **Session 503** | `GET /cloud-runtime/api/session` → 503. Infra/gateway session bridge; login-off walkthrough does not restore account sessions. |


**Cloud Run agent hub (reference/health only, no secrets):** `https://steel-cursor-agents-yl3vqnwyta-uc.a.run.app` — keep staging login off. Public surface is health JSON; staging-local workflows do not dispatch there.
