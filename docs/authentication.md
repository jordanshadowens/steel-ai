# Authentication

## Sign in and create a key

1. Open [https://steelai.dev/signin](https://steelai.dev/signin) and enter the email address for your account.
2. Open the newest message in the same browser. The link works once. You land on [https://steelai.dev/dashboard](https://steelai.dev/dashboard).
3. Create an account key, copy the `steel_api_` value, and store it on the server that will call the API. The website shows it once.
4. Revoke a key from the dashboard when you no longer want it used. A new key does not replace an older one.

The website session is an HttpOnly cookie. Do not send it to `GET /api/v1/identity`. From PowerShell, paste the next command as a single line. A trailing `\` does not continue a line there, and `curl` is an alias for `Invoke-WebRequest`, so `-H` and `-d` are not accepted:

```powershell
Invoke-RestMethod -Method Post -Uri https://steelai.dev/api/dev-keys -Headers @{ Authorization = 'Bearer YOUR_ACCOUNT_KEY' } -ContentType 'application/json' -Body '{"workflowIds":["workflow-id"]}'
```

Call the identity route with the developer key that response returns:

```powershell
Invoke-RestMethod -Uri https://steelai.dev/api/v1/identity -Headers @{ Authorization = 'Bearer YOUR_DEVELOPER_KEY' }
```

Those two names are placeholders. `https://steelai.dev` issues the keys. `https://api.steelai.dev` is the cloud runtime those keys call.


## Configure local credentials

Copy `.env.example` to `.env` at the repository root. Keep the file local.

- Use your browser session when working in the web app.
- Set `STEEL_AGENT_KEY` to a workflow-scoped `steel_dev_` key for the developer CLI.
- Set `STEEL_API_KEY` to the connector key issued by your runtime operator. The connector endpoint must speak `steel-connector/1`.
- Set `STEEL_PROVIDER_KEY` only when the model endpoint requires a credential. It authenticates to the model provider.

## Hosted staging: workspace API keys

Staging portal: `https://steel-portal-staging-yl3vqnwyta-uc.a.run.app`.

Operators: see the full merge/deploy checklist and exact `steelai-staging-2026` env vars in [staging-authz-deploy.md](staging-authz-deploy.md). Client-only deploys do not clear DEF-06/07/08.

Personal access tokens in Settings call `/cloud-keys/api/account/keys`. The keys service must verify the **workspace** Firebase project. Operators set:

| Secret / env | Where | Purpose |
| --- | --- | --- |
| `STEEL_WORKSPACE_FIREBASE_WEB_API_KEY` | Keys service (`STEEL_WORKSPACE_KEYS_ORIGIN`) | **Required** Firebase Web API key for the workspace project when the primary key is not the workspace project |
| `STEEL_WORKSPACE_IDENTITY_ALLOW_PRIMARY_FIREBASE_KEY` | Keys service | Set to `1` only when `FIREBASE_WEB_API_KEY` is already the **workspace** project web API key; then that primary key may be used if the dedicated env is unset |
| `FIREBASE_WEB_API_KEY` | Keys service | Website or workspace Firebase Web API key; do not enable primary fallback unless this value is the workspace project key |
| `STEEL_WORKSPACE_KEYS_ORIGIN` | Portal gateway | Origin of that keys revision |
| `STEEL_WORKSPACE_FIREBASE_PROJECT` | Portal gateway routing | Workspace Firebase project id (e.g. staging `steelai-staging-2026`) |

If `STEEL_WORKSPACE_FIREBASE_WEB_API_KEY` is unset and primary fallback is not explicitly allowed, `/cloud-keys` returns `503 Workspace identity is not configured`.

Observability Traffic/Usage/Audit on `/cloud-runtime/api/observability/{traffic,usage,events}` require a signed-in workspace session and Developer-plan `features.observability` (entitlement is infra/billing, not a client toggle). Eval monitor uses unprefixed `/api/agent/v1/transactions` with the workspace session cookie (preferred) or Firebase Bearer when no cookie session exists.

**DEF-07:** Unauthenticated `GET /api/agent/v1/transactions` must return 401 JSON (`Sign in to your workspace.` or equivalent), never 200 with prompt/response bodies. **steel-web** returns 401 without a valid workspace cookie and performs cookie→Bearer when the cookie is valid; **steel-ai-core** returns 401 when identity is absent. A `CREATOR_REF` redeploy does **not** close the portal leak. This client only refuses unsigned sessions and prefers the cookie bridge. Under `mode=local`, HTTP 200 returns server rows; walkthrough samples apply only when the response is not OK. See [staging-authz-deploy.md](staging-authz-deploy.md) and `node scripts/staging-authz-smoke.mjs`.
