# Connect your model provider

Start in **Settings → AI provider**. Choose a provider, enter an API key issued by that provider, and select **Test connection**. Save after the test succeeds. Steel's workflow credential and your model provider credential are separate.

## Hosted providers

These examples use standard text inference. The model ID must be available to your own provider account.

| Family | Provider API base | Example model ID |
| --- | --- | --- |
| Gemini | https://generativelanguage.googleapis.com/v1beta/openai | gemini-4-hydrogen |
| GPT | https://api.openai.com/v1 | gpt-5.4-mini |
| Claude | https://api.anthropic.com/v1 | claude-sonnet-5-5 |
| Meta Llama | https://api.deepinfra.com/v1/openai | meta-llama/Llama-4-Scout-17B-16E-Instruct |

Steel uses Chat Completions for OpenAI-compatible endpoints and the native Messages API for Anthropic. Reference rates are available in the workspace Model prices view. Meta Llama pricing reflects the selected inference host.

- [Gemini API integration](https://aistudio.google.com/docs/openai)
- [OpenAI model and API](https://developers.openai.com/api/docs/models/gpt-5.4-mini)
- [Claude Messages API](https://platform.claude.com/docs/en/api/messages)
- [DeepInfra quickstart](https://docs.deepinfra.com/quickstart)

## Use a model on your own computer

Install [Ollama](https://ollama.com/), ensure it is running, and pull an example model:

```sh
ollama pull llama3.2
curl http://127.0.0.1:11434/v1/models
```

Set your local connector options in the terminal (or the ignored root `.env`):

```dotenv
STEEL_PROVIDER_URL=http://127.0.0.1:11434/v1
STEEL_PROVIDER_MODEL=llama3.2
STEEL_ALLOW_REMOTE_PROVIDER=0
```

Ollama's local listener does not require a model API key. Run `npm run connector -- compat` after setting your separately scoped Steel connector credential. See [Ollama's OpenAI compatibility documentation](https://docs.ollama.com/api/openai-compatibility).

## Make your inference API reachable from the hosted workspace

For a server you operate, [vLLM](https://docs.vllm.ai/en/latest/) can serve an OpenAI-compatible endpoint. Provision the GPU resources required by your model and obtain permission to use the model weights.

On the inference server, create a strong API key in your secret manager, expose it to the server process as `VLLM_API_KEY`, and start the model on loopback. For example:

```sh
vllm serve meta-llama/Llama-3.1-8B-Instruct --host 127.0.0.1 --port 8000 --api-key "$VLLM_API_KEY"
```

Set a DNS name for your server and terminate HTTPS with a trusted certificate. An example Caddy configuration for a domain you control:

```text
inference.example.com {
    handle /v1/* {
        reverse_proxy 127.0.0.1:8000
    }
    handle {
        respond 404
    }
}
```

Restrict access to the machine's public HTTPS port and keep the inference process bound to loopback. Configure your reverse proxy and provider with request size, timeout, and rate limits suitable for your available compute. Verify authentication and model availability over HTTPS:

```sh
curl https://inference.example.com/v1/models \
  -H "Authorization: Bearer $VLLM_API_KEY"
```

In Steel's hosted workspace select **Custom / self-hosted**. Use `https://inference.example.com/v1`, the exact model ID returned by the endpoint, and its API key. Test and save the connection. A private LAN or loopback address is reachable through the local connector on your machine.

## Provider SDK

Build the public repository first (`npm ci --ignore-scripts && npm run build`). Example from the repository root:

```js
import { completeProvider } from '@steel-ai/dev-connector';

const result = await completeProvider({
  base: 'https://api.openai.com/v1',
  model: 'gpt-5.4-mini',
  apiKey: process.env.STEEL_PROVIDER_KEY,
  messages: [{ role: 'user', content: 'Summarize this fictional client request.' }],
  maxTokens: 256,
});
console.log(result.text, result.inputTokens, result.outputTokens, result.costUsd, result.durationMs);
```

Change the model, base, and key using the table above. The cost returned by the SDK uses standard uncached rates when a matching rate and reported token counts exist. Unknown usage or pricing is represented by a null value.

Use `SteelAgentClient` from `@steel-ai/sdk` with a workflow-scoped token to start a published workflow and retrieve results. See [workflow instructions](workflows.md) and [authentication](authentication.md).
