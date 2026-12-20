# Steel Agent SDK

The TypeScript SDK calls an authorized Steel API from Node.js. From the Steel AI repository, run `npm ci --ignore-scripts` and `npm run build`. The SDK is available as a local workspace package.

```js
import { SteelAgentClient } from '@steel-ai/sdk';

const client = new SteelAgentClient({
  baseUrl: 'https://steelai.dev/cloud-runtime/api/agent/v1',
  apiKey: process.env.STEEL_AGENT_KEY,
});

const run = await client.run(
  'your-workflow-id', 1, { request: 'Example client request' }, 'client-request-0001',
);
console.log(await client.getRun(run.run_id));
```

Publish a workflow first and grant your expiring personal access token the workflow scope. Use a unique, stable idempotency key for each intended run. A repeated submission with the same key and inputs retrieves the same run according to the server's idempotency contract.

To send prompts to a model endpoint you control, use the companion `@steel-ai/dev-connector` package and the [provider setup guide](../../docs/providers.md).

License: Apache-2.0.
