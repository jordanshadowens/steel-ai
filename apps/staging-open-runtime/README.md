# Staging open runtime (login-off)

Minimal Cloud Run stub behind staging portal `/cloud-runtime/*` while auth stays `mode=local`.

## Expected staging behavior

| Surface | Behavior under login-off |
| --- | --- |
| Landing **Create workspace** | Opens `/signup` → `/app/#/signup`. AccountGate explains signup is unavailable on staging and links into the shared workspace. Production still uses real email signup. |
| Data Designer | `GET/POST /api/designer/types` succeed (empty list or in-memory models). Library UI loads without 404. |
| Runner approvals | `GET /api/approvals` returns `{ "approvals": [] }` so the inbox shows **No pending approvals** instead of hard failure. |
| Billing / provider secrets / API keys | Remain limited without account auth — UI should stay clear, not invent charges. |

Do **not** re-enable staging login from this service. Production auth is unchanged.

## Deploy note (infra)

Build and push this image to `steelai-staging-2026`, then point the portal `STEEL_RUNTIME_ORIGIN` / open-runtime Cloud Run service at the new revision. Client PR alone does not clear Designer/Approvals 404s until this runtime is redeployed.
