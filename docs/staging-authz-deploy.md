# Staging authz deploy checklist (`steelai-staging-2026`)

Portal: `https://steel-portal-staging-yl3vqnwyta-uc.a.run.app`

These three server changes must be **merged and deployed** with the Creator client. Client-only merges do not clear DEF-06/07/08.

## Required PRs (merge + deploy)

| Order | Repository | PR / branch | Commit (known good) | Defect |
| --- | --- | --- | --- | --- |
| 1 | [steel-api](https://github.com/jordanshadowens/steel-api) | [#6](https://github.com/jordanshadowens/steel-api/pull/6) / [#9](https://github.com/jordanshadowens/steel-api/pull/9) (`cursor/launch-authz-complete-11`, includes `76e718d`) | `76e718d`+ | DEF-06 keys identity |
| 2 | [steel-ai-core](https://github.com/jordanshadowens/steel-ai-core) | [#58](https://github.com/jordanshadowens/steel-ai-core/pull/58) (`cursor/launch-authz-complete-11`) | `portalEvalTransactions` | DEF-07 eval session |
| 3 | [steel-web](https://github.com/jordanshadowens/steel-web) | [#9](https://github.com/jordanshadowens/steel-web/pull/9) base `staging/steel-pro` | `ops-observability.mjs` + cookie bridge | DEF-07 gateway + DEF-08 ops JSON |
| 4 | [steel-ai](https://github.com/jordanshadowens/steel-ai) | [#16](https://github.com/jordanshadowens/steel-ai/pull/16) | pin as gateway `CREATOR_REF` | client paths/credentials |

Redeploy order: **keys service → account runtime → portal gateway (with new `CREATOR_REF`)**.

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

| Env | Value / rule |
| --- | --- |
| `STEEL_CLOUD_PUBLIC_ORIGIN` | `https://steel-portal-staging-yl3vqnwyta-uc.a.run.app` |
| `STEEL_CLOUD_RUNTIME_ORIGIN` / worker map | Staging account runtime origin(s) |
| `STEEL_CLOUD_SESSION_KEY` | Existing 32-byte base64url session secret |
| `STEEL_WORKSPACE_KEYS_ORIGIN` | HTTPS origin of the keys revision that has the env above |
| `STEEL_WORKSPACE_FIREBASE_PROJECT` | `steelai-staging-2026` |
| `STEEL_API_ORIGIN` | Existing API origin (non-workspace paths) |
| `CREATOR_REF` | Git SHA of the merged steel-ai Creator commit |

Gateway must ship `ops-observability.mjs` in the image (`Dockerfile` COPY list) so these return JSON (auth-gated), not SPA HTML:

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
