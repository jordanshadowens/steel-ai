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
| Observability + eval | `/api/observability/*` and `/api/agent/v1/transactions` return usable empty/demo JSON without auth. |
| Billing | `/api/billing/checkout|portal|onboarding` return a staging stub notice (no Stripe charge). Production still requires sign-in. |
| Agent workflows | Seven published staging-local walkthrough workflows (`project-manager`, `coding-agent`, `frontend-agent`, `marketing-agent`, `infra-agent`, `product-tester`, `evaluator`) seeded for Runner/Creator. `POST /api/runs` completes locally (`execution=staging-local`). Hub URL `https://steel-cursor-agents-yl3vqnwyta-uc.a.run.app` is reference/health only — open-runtime does not dispatch to it. |

Do **not** re-enable staging login from this service. Production auth is unchanged.

## Deploy note (infra)

1. Build and push this image to `steelai-staging-2026`, then point the portal open-runtime Cloud Run service at the new revision.
2. **Portal residual:** steel-web currently 401s `/cloud-runtime/api/connections`, `/cloud-runtime/api/billing/*`, `/cloud-runtime/api/observability/*`, and `/cloud-keys/*` before proxying. Until portal allows `mode=local` through, the Creator client walkthrough stubs cover those surfaces. Designer/approvals already proxy without session.
