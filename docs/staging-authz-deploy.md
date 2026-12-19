# Staging authz deploy checklist (`steelai-staging-2026`)

Portal: `https://steel-portal-staging-yl3vqnwyta-uc.a.run.app`

These server changes must be **merged and deployed** with the Creator client. Client-only merges do not clear DEF-06/07/08/10.

**Service ownership:** DEF-06 → **steel-api** (keys). DEF-07 → **steel-web** (401 without a valid workspace cookie; cookie→Bearer when the cookie is valid) + **steel-ai-core** (401 when identity is absent). DEF-08 → **steel-web** (`ops-observability.mjs`). steel-api does **not** register `/api/agent/v1/transactions` or `/cloud-runtime/api/observability/*`. A `CREATOR_REF` redeploy does **not** close the portal transactions leak.

## CRITICAL — unauthenticated eval transactions (DEF-07 regression)

**Blocking release.** Unauthenticated `GET /api/agent/v1/transactions` on the staging portal must return **401 JSON**, never 200 with prompt/response bodies.

### Reproduction evidence (captured 2026-12-19, no cookies / no `Authorization`)

| Path | Observed | Required |
| --- | --- | --- |
| `GET /api/agent/v1/transactions` | **200** `application/json` with `transactions[]` including `prompt` / `response` (e.g. `task_id` `run-b6479c86`) | **401** JSON (`"Sign in to your workspace."` from gateway, or runtime 401 equivalent) |
| `GET /cloud-runtime/api/observability/traffic` | 401 `{"error":"Sign in to the workspace."}` | 401 JSON (OK) |
| `GET /cloud-runtime/api/observability/usage` | 401 JSON | 401 JSON (OK) |
| `GET /cloud-runtime/api/observability/events` | 401 JSON | 401 JSON (OK) |
| `GET /cloud-keys/api/account/keys` | 401 JSON | 401 JSON (OK) |

This is **not** the login-off open-runtime stub (`apps/staging-open-runtime/`), which returns demo rows such as `task_id: staging-walkthrough`. The portal leak is the real eval store.

Smoke gate (strict): each unauth path must be **401**, `Content-Type` `application/json`, `JSON.parse` success, an error object (`{ "error": "…" }`), and **no** `transactions` array. Unit coverage: `node --test scripts/staging-authz-gate.test.mjs`.

Re-run against staging (no credentials):

```bash
node scripts/staging-authz-smoke.mjs
```

### Sibling-repo fix requirements (steel-ai cannot close the gate alone)

| Repo | Required change | Acceptance |
| --- | --- | --- |
| **steel-web** (portal gateway) | Return **401** JSON without a valid `__Host-steel_workspace` cookie (prefer `{"error":"Sign in to your workspace."}`). When the cookie is valid, perform cookie→Bearer before proxying to the account runtime. Known pin: PR [#10](https://github.com/jordanshadowens/steel-web/pull/10) / [#9](https://github.com/jordanshadowens/steel-web/pull/9) (+ successor `cursor/fix-api-pr6-coding-01`, base `staging/steel-pro`) @ `efee8e9`. | Unauth → 401 JSON error object with **no** `transactions` array; valid cookie → Bearer bridge |
| **steel-ai-core** (account runtime) | Return **401** when identity is absent on `GET /api/agent/v1/transactions` (`verifyIdentity` / portal-identity path). Authenticated Firebase Bearer from the gateway bridge must still return 200 `{ "transactions": [...] }`. Known pin: PR [#58](https://github.com/jordanshadowens/steel-ai-core/pull/58) `portalEvalTransactions` / `623c8de` (+ successor `cursor/fix-api-pr6-coding-01`). | Unauth direct-to-runtime → 401; cookie-bridged session → 200 |

**steel-ai (this repo)** owns Creator client paths, session cookie preference (no Bearer override when cookie present), Observability UI (legacy ops + eval monitor), staging open-runtime walkthrough stubs, and this checklist. After merge, infra may set portal `CREATOR_REF` to the merge SHA (tip before this work: `3062dc8…`) to clear Creator pin drift — that redeploy does **not** close the portal leak. DEF-07 still requires steel-web + steel-ai-core deploy.

## Required PRs (merge + deploy)

| Order | Repository | PR / branch | Commit (known good) | Defect |
| --- | --- | --- | --- | --- |
| 1 | [steel-api](https://github.com/jordanshadowens/steel-api) | [#6](https://github.com/jordanshadowens/steel-api/pull/6) / [#9](https://github.com/jordanshadowens/steel-api/pull/9) (+ successor `cursor/fix-api-pr6-coding-01`) | `0d05fef`+ | DEF-06 keys identity |
| 2 | [steel-ai-core](https://github.com/jordanshadowens/steel-ai-core) | [#58](https://github.com/jordanshadowens/steel-ai-core/pull/58) (+ successor `cursor/fix-api-pr6-coding-01`) | `portalEvalTransactions` / `623c8de` | DEF-07 eval session |
| 3 | [steel-web](https://github.com/jordanshadowens/steel-web) | **[#10](https://github.com/jordanshadowens/steel-web/pull/10)** / [#9](https://github.com/jordanshadowens/steel-web/pull/9) (+ successor `cursor/fix-api-pr6-coding-01`, base `staging/steel-pro`) | **`efee8e9`** / ops + session bridge | DEF-07/08 + **DEF-10** agent-runs empty 200 |
| 4 | [steel-ai](https://github.com/jordanshadowens/steel-ai) | [#16](https://github.com/jordanshadowens/steel-ai/pull/16) / [#17](https://github.com/jordanshadowens/steel-ai/pull/17) (+ successor `cursor/tpm-5d5e0efb-coding-01` / `cursor/fix-api-pr6-coding-01`) | pin Creator as gateway `CREATOR_REF` (≥ `3062dc8` tip + merge) | client paths + DEF-07 checklist / smoke |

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
| `GET /cloud-runtime/api/observability/*` | `200` empty/demo JSON when open-runtime is reached; portal may still 401 until local mode is allowed through |
| `GET /api/agent/v1/transactions` (portal, unprefixed) | **Not** open-runtime. Must remain DEF-07 auth-gated (401 unauthenticated). Creator `mode=local` returns server rows on HTTP 200; in-tab walkthrough samples apply only when the response is not OK. |
| `POST /cloud-runtime/api/billing/checkout` | `200` staging stub (no Stripe charge) |
| Landing Create workspace → `/signup` → `/app/#/signup` | Staging explains login-off; continue into shared workspace. Do not require email signup. |
| `GET /cloud-runtime/api/workflows?status=published` | Includes seven staging-local agent walkthrough workflows (`project-manager` … `evaluator`) |
| `POST /cloud-runtime/api/runs` | Seals a staging-local run for a published agent workflow (`status=sealed`, `execution=staging-local`; does not call the Cloud Run hub). `product-tester` must not linger at `local_running`/`hub` (DEF-STG-01). |

**Residual portal gate:** steel-web may still 401 connections/billing/observability/keys before proxy. Creator client `mode=local` walkthrough stubs keep those surfaces usable until portal allows local through. When `/api/workflows` returns 401/404 under `mode=local`, the client injects the seven seeded library rows so Creator/Runner still list them; execution still requires open-runtime `POST /api/runs`. Production (`api.steelai.dev`) account login remains required.

**Cloud Run agent hub (reference/health only, no secrets):** `https://steel-cursor-agents-yl3vqnwyta-uc.a.run.app` — keep staging login off. Public surface is health JSON; staging-local workflows do not dispatch there.


## QA boundary seal check (run-fd415b75)

Lab acceptance: health `seal_policy=sync-staging-local`, workflow defs `execution=staging-local`, and all seven agents `status=sealed` + `execution=staging-local` under 14s. Use `apps/staging-open-runtime/qaBoundarySealCheck.mjs`. Live staging without the deploy marker (DEF-9C66-01) remains a release FAIL until Cloud Run is redeployed.
