import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateUnauthorizedJsonGate } from './staging-authz-gate.mjs';

test('fails on 200 JSON with transactions bodies', () => {
  const result = evaluateUnauthorizedJsonGate({
    status: 200,
    contentType: 'application/json',
    bodyText: JSON.stringify({
      transactions: [
        {
          id: 1,
          task_id: 'run-leak',
          prompt: 'secret prompt',
          response: 'secret response',
        },
      ],
    }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.hasTransactionsArray, true);
  assert.ok(result.reasons.some((reason) => /status 401/.test(reason)));
  assert.ok(result.reasons.some((reason) => /transactions array/.test(reason)));
});

test('passes on valid 401 JSON error object without transactions', () => {
  const result = evaluateUnauthorizedJsonGate({
    status: 401,
    contentType: 'application/json; charset=utf-8',
    bodyText: JSON.stringify({ error: 'Sign in to your workspace.' }),
  });
  assert.equal(result.ok, true);
  assert.equal(result.parseOk, true);
  assert.equal(result.errorField, 'Sign in to your workspace.');
  assert.equal(result.hasTransactionsArray, false);
  assert.deepEqual(result.reasons, []);
});

test('fails when content-type is not application/json even if body parses', () => {
  const result = evaluateUnauthorizedJsonGate({
    status: 401,
    contentType: 'text/plain',
    bodyText: JSON.stringify({ error: 'Sign in to your workspace.' }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.isJsonContentType, false);
  assert.ok(result.reasons.some((reason) => /content-type/.test(reason)));
});

test('fails when content-type claims application/json but body is not JSON', () => {
  const result = evaluateUnauthorizedJsonGate({
    status: 401,
    contentType: 'application/json',
    bodyText: '<!doctype html><html>SPA</html>',
  });
  assert.equal(result.ok, false);
  assert.equal(result.parseOk, false);
  assert.ok(result.reasons.some((reason) => /JSON\.parse/.test(reason)));
});

test('fails on 401 JSON that still includes a transactions array', () => {
  const result = evaluateUnauthorizedJsonGate({
    status: 401,
    contentType: 'application/json',
    bodyText: JSON.stringify({
      error: 'Sign in to your workspace.',
      transactions: [{ id: 9, prompt: 'should not leak', response: 'nope' }],
    }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.hasTransactionsArray, true);
  assert.equal(result.errorField, 'Sign in to your workspace.');
  assert.ok(result.reasons.some((reason) => /transactions array/.test(reason)));
});
