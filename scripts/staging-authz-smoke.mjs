#!/usr/bin/env node
/**
 * Staging portal authz smoke for launch surfaces (DEF-06/07/08).
 *
 * Unauthenticated checks only — no cookies, no Authorization header.
 * Each path must pass evaluateUnauthorizedJsonGate: status 401, JSON.parse OK,
 * error object, and no transactions array.
 *
 * Usage: node scripts/staging-authz-smoke.mjs
 * Optional: STAGING_PORTAL_ORIGIN=https://… node scripts/staging-authz-smoke.mjs
 */

import { evaluateUnauthorizedJsonGate } from './staging-authz-gate.mjs';

const origin = (
  process.env.STAGING_PORTAL_ORIGIN ||
  'https://steel-portal-staging-yl3vqnwyta-uc.a.run.app'
).replace(/\/$/, '');

/** @typedef {{ path: string, label: string }} SmokeCheck */

/** @type {SmokeCheck[]} */
const checks = [
  {
    path: '/api/agent/v1/transactions',
    label: 'DEF-07 eval transactions (portal)',
  },
  {
    path: '/cloud-runtime/api/observability/traffic',
    label: 'DEF-08 observability traffic',
  },
  {
    path: '/cloud-runtime/api/observability/usage',
    label: 'DEF-08 observability usage',
  },
  {
    path: '/cloud-runtime/api/observability/events',
    label: 'DEF-08 observability events',
  },
  {
    path: '/cloud-keys/api/account/keys',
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
  const bodyText = await response.text();
  const gate = evaluateUnauthorizedJsonGate({
    status: response.status,
    contentType,
    bodyText,
  });

  let sampleTaskId = null;
  let transactionCount = null;
  if (gate.hasTransactionsArray && gate.json && Array.isArray(gate.json.transactions)) {
    transactionCount = gate.json.transactions.length;
    sampleTaskId = gate.json.transactions[0]?.task_id ?? null;
  }

  return {
    ok: gate.ok,
    label: check.label,
    path: check.path,
    expectStatus: 401,
    status: gate.status,
    contentType: gate.contentType,
    parseOk: gate.parseOk,
    errorField: gate.errorField,
    hasTransactionsArray: gate.hasTransactionsArray,
    reasons: gate.reasons,
    transactionCount,
    sampleTaskId,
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
        ownership: [
          'steel-web: 401 without valid workspace cookie; cookie→Bearer when cookie valid',
          'steel-ai-core: 401 when identity is absent',
        ],
        steelAiNote:
          'Creator client + checklist only. CREATOR_REF redeploy does not close the portal leak.',
      }
    : null,
};

console.log(JSON.stringify(report, null, 2));
process.exit(failed.length === 0 ? 0 : 1);
