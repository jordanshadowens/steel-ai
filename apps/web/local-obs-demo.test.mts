import assert from 'node:assert/strict';
import { createServer as createHttpServer } from 'node:http';
import { test } from 'node:test';
import { createServer } from 'vite';
import { localAccountSession } from './local-session.mts';
import { localObsDemo } from './local-obs-demo.mts';

/**
 * Proves localObsDemo no longer intercepts signup/health/workspace/runs/workflows,
 * so localAccountSession and the runtime proxy keep those launch paths working.
 */
test('local observability middleware only serves /api/observability/*', {
  timeout: 20000,
}, async () => {
  const runtimeHits: string[] = [];
  const runtime = createHttpServer((req, res) => {
    runtimeHits.push(`${req.method} ${req.url}`);
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/runtime-config') {
      res.end(JSON.stringify({
        mode: 'account',
        firebase: { apiKey: 'synthetic-public-key', authDomain: 'example.firebaseapp.com' },
      }));
      return;
    }
    if (req.url === '/api/health') {
      res.end(JSON.stringify({ ok: true, source: 'runtime' }));
      return;
    }
    if (req.url === '/api/workspace') {
      res.statusCode = 401;
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
    if (req.url === '/api/runs') {
      res.end(JSON.stringify({
        runs: [{
          run_id: 'runtime-run-1',
          workflow_id: 'wf-billing',
          version: 3,
          status: 'succeeded',
          created_at: '2026-12-18T15:00:00.000Z',
        }],
      }));
      return;
    }
    if (req.url === '/api/workflows') {
      res.end(JSON.stringify({
        workflows: [{ workflow_id: 'wf-billing', name: 'Billing report' }],
      }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'missing' }));
  });
  await new Promise<void>((resolve) => runtime.listen(0, '127.0.0.1', resolve));
  const address = runtime.address();
  assert.ok(address && typeof address === 'object');
  const runtimeUrl = `http://127.0.0.1:${address.port}`;

  const vite = await createServer({
    configFile: false,
    root: process.cwd(),
    server: {
      host: '127.0.0.1',
      port: 0,
      proxy: { '/api': runtimeUrl },
    },
    plugins: [
      // Same relative order as vite.config.ts: obs middleware registers first.
      localObsDemo({ STEEL_OBS_LOCAL: '1', VITE_OBS_DEMO: '0' }),
      localAccountSession(runtimeUrl),
    ],
  });
  await vite.listen();
  const viteAddress = vite.httpServer?.address();
  assert.ok(viteAddress && typeof viteAddress === 'object');
  const origin = `http://127.0.0.1:${viteAddress.port}`;

  try {
    const config = await fetch(`${origin}/api/runtime-config`);
    assert.equal(config.status, 200);
    const configBody = await config.json() as { mode?: string; firebase?: { apiKey?: string }; authMethod?: string; observability?: string };
    assert.equal(configBody.mode, 'account');
    assert.equal(configBody.firebase?.apiKey, 'synthetic-public-key');
    assert.equal(configBody.authMethod, 'session-cookie');
    assert.equal(configBody.observability, undefined, 'obs middleware must not synthesize runtime-config');

    const health = await fetch(`${origin}/api/health`);
    assert.equal(health.status, 200);
    const healthBody = await health.json() as { ok?: boolean; source?: string; localObs?: boolean };
    assert.equal(healthBody.ok, true);
    assert.equal(healthBody.source, 'runtime');
    assert.equal(healthBody.localObs, undefined);

    const workspace = await fetch(`${origin}/api/workspace`);
    assert.equal(workspace.status, 401);

    const runs = await fetch(`${origin}/api/runs`);
    assert.equal(runs.status, 200);
    const runsBody = await runs.json() as { runs?: { run_id: string }[] };
    assert.deepEqual(runsBody.runs?.map((run) => run.run_id), ['runtime-run-1']);

    const workflows = await fetch(`${origin}/api/workflows`);
    assert.equal(workflows.status, 200);
    const workflowsBody = await workflows.json() as { workflows?: { workflow_id: string }[] };
    assert.deepEqual(workflowsBody.workflows?.map((item) => item.workflow_id), ['wf-billing']);

    const agents = await fetch(`${origin}/api/observability/agent-runs`);
    assert.equal(agents.status, 200);
    const agentsBody = await agents.json() as { agents?: unknown[] };
    assert.ok(Array.isArray(agentsBody.agents));

    assert.ok(runtimeHits.includes('GET /api/runtime-config'));
    assert.ok(runtimeHits.includes('GET /api/health'));
    assert.ok(runtimeHits.includes('GET /api/runs'));
    assert.ok(runtimeHits.includes('GET /api/workflows'));

    // Prefix must not steal sibling routes such as /api/observability-extra.
    const sibling = await fetch(`${origin}/api/observability-extra`);
    assert.equal(sibling.status, 404);
    assert.ok(runtimeHits.includes('GET /api/observability-extra'));
  } finally {
    await vite.close();
    await new Promise<void>((resolve, reject) => runtime.close((error) => error ? reject(error) : resolve()));
  }
});
