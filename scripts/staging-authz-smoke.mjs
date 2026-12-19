#!/usr/bin/env node
/**
 * Staging portal authz smoke for launch surfaces (DEF-06/07/08).
 *
 * Unauthenticated checks only — no cookies, no Authorization header.
 * Exit 0 when every required gate matches. Exit 1 when DEF-07 (or peers) regress.
 *
 * Usage: node scripts/staging-authz-smoke.mjs
 * Optional: STAGING_PORTAL_ORIGIN=https://… node scripts/staging-authz-smoke.mjs
 */

const origin = (
  process.env.STAGING_PORTAL_ORIGIN ||
  'https://steel-portal-staging-yl3vqnwyta-uc.a.run.app'
).replace(/\/$/, '');

/** @typedef {{ path: string, expectStatus: number, label: string, requireNoBodies?: boolean }} SmokeCheck */

/** @type {SmokeCheck[]} */
const checks = [
  {
    path: '/api/agent/v1/transactions',
    expectStatus: 401,
    label: 'DEF-07 eval transactions (portal)',
    requireNoBodies: true,
  },
  {
    path: '/cloud-runtime/api/observability/traffic',
    expectStatus: 401,
    label: 'DEF-08 observability traffic',
  },
  {
    path: '/cloud-runtime/api/observability/usage',
    expectStatus: 401,
    label: 'DEF-08 observability usage',
  },
  {
    path: '/cloud-runtime/api/observability/events',
    expectStatus: 401,
    label: 'DEF-08 observability events',
  },
  {
    path: '/cloud-keys/api/account/keys',
    expectStatus: 401,
    label: 'DEF-06 account keys',
  },
];

/**
 * @param {SmokeCheck} check
 */
async function runCheck(check) {
  const response = await fetch(`${origin}${check.path}`, {
    method: 'GET',
    redirect: 'manual',
    cache: 'no-store',
    headers: { accept: 'application/json' },
  });
  const contentType = response.headers.get('content-type') || '';
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }

  const isJson = contentType.toLowerCase().includes('application/json');
  const statusOk = response.status === check.expectStatus;
  const bodyLeak =
    check.requireNoBodies &&
    response.status === 200 &&
    json &&
    Array.isArray(json.transactions) &&
    json.transactions.some(
      (row) =>
        (typeof row?.prompt === 'string' && row.prompt.length > 0) ||
        (typeof row?.response === 'string' && row.response.length > 0),
    );

  const ok = statusOk && isJson && !bodyLeak;
  return {
    ok,
    label: check.label,
    path: check.path,
    expectStatus: check.expectStatus,
    status: response.status,
    contentType,
    isJson,
    bodyLeak: Boolean(bodyLeak),
    errorField: typeof json?.error === 'string' ? json.error : null,
    transactionCount: Array.isArray(json?.transactions) ? json.transactions.length : null,
    sampleTaskId:
      Array.isArray(json?.transactions) && json.transactions[0]
        ? json.transactions[0].task_id ?? null
        : null,
  };
}

const results = [];
for (const check of checks) {
  results.push(await runCheck(check));
}

const failed = results.filter((row) => !row.ok);
const report = {
  origin,
  capturedAt: new Date().toISOString(),
  ok: failed.length === 0,
  results,
  siblingFixRequired: failed.some((row) => row.path === '/api/agent/v1/transactions')
    ? {
        defect: 'DEF-07',
        ownership: ['steel-web (gateway 401 + cookie→Bearer)', 'steel-ai-core (verifyIdentity)'],
        steelAiNote:
          'Creator client + checklist only; redeploy CREATOR_REF after merge does not close the unauth gate.',
      }
    : null,
};

console.log(JSON.stringify(report, null, 2));
process.exit(failed.length === 0 ? 0 : 1);
