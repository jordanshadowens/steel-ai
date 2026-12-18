import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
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

async function hit(method, path, body) {
  const response = await fetch(baseUrl + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return {
    status: response.status,
    json: await response.json(),
  };
}

test('lists empty designer types for staging walkthrough', async () => {
  const result = await hit('GET', '/api/designer/types');
  assert.equal(result.status, 200);
  assert.deepEqual(result.json.types, []);
});

test('creates and fetches a designer type in memory', async () => {
  const created = await hit('POST', '/api/designer/types', { name: 'Orders' });
  assert.equal(created.status, 200);
  assert.equal(created.json.ok, true);
  assert.equal(created.json.type.name, 'Orders');

  const listed = await hit('GET', '/api/designer/types');
  assert.equal(listed.json.types.length, 1);
  assert.equal(listed.json.types[0].type_id, created.json.type.type_id);

  const detail = await hit('GET', `/api/designer/types/${created.json.type.type_id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.json.type.name, 'Orders');
  assert.deepEqual(detail.json.type.fields, []);
});

test('returns an empty approvals inbox', async () => {
  const result = await hit('GET', '/api/approvals?pending=1');
  assert.equal(result.status, 200);
  assert.deepEqual(result.json, { approvals: [] });
});

test('keeps local runtime-config for login-off staging', async () => {
  const result = await hit('GET', '/api/runtime-config');
  assert.equal(result.status, 200);
  assert.equal(result.json.mode, 'local');
});
