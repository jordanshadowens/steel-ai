import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completeProvider } from '../src/provider.ts';
import { modelCatalog, estimateModelCost } from '../src/modelPricing.ts';

for (const row of modelCatalog.models) {
  test(row.family + ' provider contract and reported usage', async () => {
    const nativeClaude = row.family === 'Claude';
    const result = await completeProvider({
      base: row.base, model: row.model, apiKey: 'fixture-provider-key',
      messages: [{role:'system', content:'Guide'}, {role:'user', content:'Hello'}], maxTokens: 128,
      fetchImpl: async (url, init) => {
        assert.equal(url, row.base + (nativeClaude ? '/messages' : '/chat/completions'));
        const headers = new Headers(init.headers);
        const body = JSON.parse(String(init.body));
        assert.equal(body.model, row.model);
        if (nativeClaude) {
          assert.equal(headers.get('x-api-key'), 'fixture-provider-key');
          assert.equal(headers.get('anthropic-version'), '2023-06-01');
          assert.equal(headers.get('authorization'), null);
          assert.equal(body.system, 'Guide');
          assert.deepEqual(body.messages, [{role:'user', content:'Hello'}]);
          return Response.json({content:[{type:'text', text:'OK'}], usage:{input_tokens:1000, output_tokens:250}});
        }
        assert.equal(headers.get('authorization'), 'Bearer fixture-provider-key');
        assert.equal(body[row.family === 'GPT' ? 'max_completion_tokens' : 'max_tokens'], 128);
        assert.equal(body.messages.length, 2);
        return Response.json({choices:[{message:{content:'OK'}}], usage:{prompt_tokens:1000, completion_tokens:250}});
      },
    });
    assert.equal(result.text, 'OK');
    assert.equal(result.inputTokens, 1000);
    assert.equal(result.outputTokens, 250);
    assert.equal(result.costUsd, (row.inputUsd * 1000 + row.outputUsd * 250) / 1_000_000);
    assert.ok(result.durationMs >= 0);
  });
}

test('self-hosted inference keeps missing usage and unknown pricing absent', async () => {
  const response = await completeProvider({
    base:'http://127.0.0.1:11434/v1', model:'llama3.2', messages:[{role:'user', content:'Hello'}],
    maxTokens:64, fetchImpl: async (url, init) => {
      assert.equal(url, 'http://127.0.0.1:11434/v1/chat/completions');
      assert.equal(new Headers(init.headers).get('authorization'), null);
      return Response.json({choices:[{message:{content:'OK'}}]});
    },
  });
  assert.equal(response.inputTokens, null);
  assert.equal(response.outputTokens, null);
  assert.equal(response.costUsd, null);
  assert.equal(estimateModelCost('https://unlisted.example/v1', modelCatalog.models[1].model, 50, 25), null);
});

test('provider errors retain HTTP status without exposing the response body', async () => {
  await assert.rejects(completeProvider({
    base:'https://api.openai.com/v1', model:'gpt-5.4-mini', messages:[{role:'user', content:'Hello'}], maxTokens:64,
    apiKey:'fixture-key', fetchImpl: async () => new Response('private response', {status:429}),
  }), error => error.status === 429 && !error.message.includes('private response'));
});
