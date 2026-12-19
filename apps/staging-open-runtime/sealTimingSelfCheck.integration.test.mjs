/**
 * Infra self-check integration (run-c2bef23c / run-f97e177e).
 * Boots local open-runtime and requires scripts/seal-timing-self-check.mjs to PASS.
 */

import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { runSealTimingSelfCheck } from '../../scripts/seal-timing-self-check.mjs';
import { createOpenRuntimeServer, resetOpenRuntimeState } from './server.mjs';

let server;
let baseUrl;

before(async () => {
  server = createOpenRuntimeServer();
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

beforeEach(() => {
  resetOpenRuntimeState();
});

test('infra self-check seal timing PASSes against local open-runtime', async () => {
  const prevOpen = process.env.OPEN_RUNTIME_ORIGIN;
  const prevPortal = process.env.STAGING_PORTAL_ORIGIN;
  process.env.OPEN_RUNTIME_ORIGIN = baseUrl;
  delete process.env.STAGING_PORTAL_ORIGIN;
  try {
    const report = await runSealTimingSelfCheck(baseUrl);
    assert.equal(report.ok, true, report.results.map((row) => `${row.name}:${row.detail}`).join(' | '));
    assert.ok(report.results.some((row) => row.name === 'health' && row.ok));
    assert.ok(report.results.some((row) => row.name === 'run:infra-agent' && row.ok));
    assert.ok(report.results.some((row) => row.name === 'run:product-tester' && row.ok));
    assert.ok(report.results.some((row) => row.name === 'run:project-manager' && row.ok));
  } finally {
    if (prevOpen === undefined) delete process.env.OPEN_RUNTIME_ORIGIN;
    else process.env.OPEN_RUNTIME_ORIGIN = prevOpen;
    if (prevPortal === undefined) delete process.env.STAGING_PORTAL_ORIGIN;
    else process.env.STAGING_PORTAL_ORIGIN = prevPortal;
  }
});
