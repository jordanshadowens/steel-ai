import test from 'node:test';
import assert from 'node:assert/strict';
import { SteelAgentClient, SteelClient } from './index.ts';
test('preserves explicit inputs and safely encodes run identity', async () => {
  let seen;
  const client = new SteelClient({
    baseUrl: 'http://localhost:3100/api/',
    fetchImpl: async (url, init) => {
      seen = { url, init };
      return {
        ok: true,
        status: 200,
        json: async () => ({ run_id: 'synthetic', status: 'sealed' }),
      };
    },
  });
  await client.run({
    workflow_id: 'example',
    version: 2,
    inputs: { units: 7 },
  });
  assert.equal(seen.url, 'http://localhost:3100/api/runs');
  assert.deepEqual(JSON.parse(seen.init.body), {
    workflow_id: 'example',
    version: 2,
    inputs: { units: 7 },
  });
  await client.getRun('a/b');
  assert.ok(seen.url.endsWith('/runs/a%2Fb'));
});
test('does not include potentially sensitive server error bodies', async () => {
  const client = new SteelClient({
    baseUrl: 'http://localhost/api',
    fetchImpl: async () => new Response(null, { status: 403 }),
  });
  await assert.rejects(client.health(), /HTTP 403/);
});

test('agent SDK sends a scoped bearer and stable idempotency key to the machine run endpoint', async () => {
  const client = new SteelAgentClient({
    baseUrl: 'https://steel.example/cloud-runtime/api/agent/v1',
    apiKey: 'steel_dev_fixture',
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://steel.example/cloud-runtime/api/agent/v1/workflows/client-intake/versions/1/runs');
      assert.equal(init?.method, 'POST');
      assert.equal(init?.redirect, 'error');
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer steel_dev_fixture');
      assert.equal(new Headers(init?.headers).get('idempotency-key'), 'client-request-0001');
      assert.deepEqual(JSON.parse(String(init?.body)), {inputs:{request:'Synthetic example'}});
      return Response.json({run_id:'run-1', status:'sealed'});
    },
  });
  assert.equal((await client.run('client-intake', 1, {request:'Synthetic example'}, 'client-request-0001'))?.run_id, 'run-1');
  assert.throws(() => client.run('client-intake', 1, {}, 'short'), /idempotency key/);
  assert.throws(() => new SteelAgentClient({baseUrl:'http://steel.example', apiKey:'fixture'}), /HTTPS/);
});
