// Local provider client: OpenAI-compatible chat completions, loopback-first.
//
// PUBLIC Apache-2.0 candidate. Zero dependencies (global fetch). Sends ONLY
// the job's request-scoped messages to the developer-owned LLM. Never sends
// the Steel API key anywhere except the configured Steel Server (enforced by
// construction: this module never receives it).

import { LIMITS, ERROR_CODES } from './protocol.ts';
import { estimateModelCost } from './modelPricing.ts';

function providerError(code, message, status?: number) {
  return Object.assign(new Error(message), { code, status });
}

async function readProviderJson(response: Response, maxBytes: number) {
  const body = response.body;
  if (!body) throw new Error('Missing response body.');
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        void reader.cancel().catch(() => {});
        throw providerError(ERROR_CODES.PAYLOAD_TOO_LARGE, 'provider response exceeded its byte limit');
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

// One chat completion. `apiKey` is the LOCAL model credential (or null for
// daemons without auth). Rejects tool-call answers: the connector has no
// tool authority, so a provider that answers with tool_calls is an
// actionable failure, never a silent fallback.
export async function completeProvider({
  base,
  model,
  apiKey = null,
  messages,
  maxTokens,
  timeoutMs = LIMITS.PROVIDER_TIMEOUT_MS_DEFAULT,
  maxResponseChars = LIMITS.MAX_OUTPUT_CHARS,
  fetchImpl = fetch,
  signal = undefined as AbortSignal | undefined,
}) {
  base = base.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  const endpoint = new URL(base);
  const anthropic = endpoint.origin === 'https://api.anthropic.com' && endpoint.pathname === '/v1';
  const openAI = endpoint.origin === 'https://api.openai.com' && endpoint.pathname === '/v1';
  const systemMessages = anthropic ? messages.filter(message => message.role === 'system' || message.role === 'developer') : [];
  const started = performance.now();
  const body = anthropic
    ? {
        model, max_tokens: maxTokens,
        ...(systemMessages.length ? {system: systemMessages.map(message => message.content).join('\n\n')} : {}),
        messages: messages.filter(message => message.role !== 'system' && message.role !== 'developer'),
      }
    : {model, messages, ...(openAI && /^gpt-[56](?:[.-]|$)/.test(model) ? {max_completion_tokens: maxTokens} : {max_tokens: maxTokens})};
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const completionSignal = signal ? AbortSignal.any([signal, ctrl.signal]) : ctrl.signal;
  let data;
  try {
    const res = await fetchImpl(base + (anthropic ? '/messages' : '/chat/completions'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(anthropic ? {'anthropic-version': '2023-06-01', ...(apiKey ? {'x-api-key': apiKey} : {})}
          : apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify(body),
      signal: completionSignal,
      redirect: 'error',
    });
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      throw providerError(ERROR_CODES.PROVIDER_BAD_RESPONSE, `provider HTTP ${res.status}`, res.status);
    }
    try {
      // A JSON escape can use six bytes per character. Allow room for the
      // provider's response envelope, including when the body is chunked.
      data = await readProviderJson(res, maxResponseChars * 6 + 131072);
    } catch (error) {
      if (completionSignal.aborted || error?.code === ERROR_CODES.PAYLOAD_TOO_LARGE) throw error;
      throw providerError(ERROR_CODES.PROVIDER_BAD_RESPONSE, 'provider answer was not JSON');
    }
  } catch (err) {
    if (ctrl.signal.aborted) {
      throw providerError(
        ERROR_CODES.PROVIDER_TIMEOUT,
        `provider did not answer within ${timeoutMs}ms`,
      );
    }
    if (err?.code === ERROR_CODES.PROVIDER_BAD_RESPONSE || err?.code === ERROR_CODES.PAYLOAD_TOO_LARGE) throw err;
    throw providerError(
      ERROR_CODES.PROVIDER_UNAVAILABLE,
      `provider unreachable: ${shortCause(err)}`,
    );
  } finally {
    clearTimeout(timer);
  }
  const msg = anthropic && Array.isArray(data?.content)
    ? {
        content: data.content.filter(block => block?.type === 'text').map(block => block.text).join('\n'),
        tool_calls: data.content.filter(block => block?.type === 'tool_use'),
      }
    : data?.choices?.[0]?.message;
  if (!msg || typeof msg !== 'object') {
    throw providerError(
      ERROR_CODES.PROVIDER_BAD_RESPONSE,
      'provider answer has no choices[0].message',
    );
  }
  if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
    throw providerError(
      ERROR_CODES.PROVIDER_TOOL_CALL_UNSUPPORTED,
      'provider answered with tool_calls; this connector cannot run tools (unsupported path, no fallback attempted)',
    );
  }
  const text = msg.content;
  if (typeof text !== 'string' || text.trim() === '') {
    throw providerError(
      ERROR_CODES.PROVIDER_BAD_RESPONSE,
      'provider gave an empty answer',
    );
  }
  if (text.length > maxResponseChars) {
    throw providerError(
      ERROR_CODES.PAYLOAD_TOO_LARGE,
      `provider answer exceeds ${maxResponseChars} chars`,
    );
  }
  const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
  const cacheReadTokens = count(anthropic ? data?.usage?.cache_read_input_tokens : data?.usage?.prompt_tokens_details?.cached_tokens);
  const cacheWriteTokens = count(anthropic ? data?.usage?.cache_creation_input_tokens : undefined);
  const rawInput = count(anthropic ? data?.usage?.input_tokens : data?.usage?.prompt_tokens);
  const inputTokens = rawInput === null ? null : rawInput + (anthropic ? (cacheReadTokens ?? 0) + (cacheWriteTokens ?? 0) : 0);
  const outputTokens = count(anthropic ? data?.usage?.output_tokens : data?.usage?.completion_tokens);
  const finishReason = anthropic
    ? (data?.stop_reason === 'max_tokens' ? 'length' : data?.stop_reason)
    : data?.choices?.[0]?.finish_reason;
  return {
    text, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens,
    finishReason: typeof finishReason === 'string' ? finishReason : null,
    reasoningTokens: count(data?.usage?.completion_tokens_details?.reasoning_tokens),
    costUsd: estimateModelCost(base, model, inputTokens, outputTokens),
    durationMs: Math.round(performance.now() - started),
  };
}

/** Backward-compatible text-only helper for the connector loop. */
export async function chatCompletions(options: Parameters<typeof completeProvider>[0]) {
  return (await completeProvider(options)).text;
}

// Compatibility probe: GET {base}/models with a short timeout. 200 with a
// JSON body means an OpenAI-compatible local daemon; anything else is
// reported, not fatal — `compat` decides.
export async function probeProvider({
  base,
  apiKey = null,
  timeoutMs = 5000,
  fetchImpl = fetch,
}) {
  base = base.replace(/\/+$/, '');
  const anthropic = base === 'https://api.anthropic.com/v1';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${base}/models`, {
      headers: anthropic ? {'anthropic-version': '2023-06-01', ...(apiKey ? {'x-api-key': apiKey} : {})}
        : apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
      signal: ctrl.signal,
      redirect: 'error',
    });
    const bodyText = await res.text().catch(() => '');
    return {
      http: res.status,
      openai_compatible: res.ok && looksJson(bodyText),
    };
  } catch (err) {
    return { http: null, openai_compatible: false, error: shortCause(err) };
  } finally {
    clearTimeout(timer);
  }
}

function looksJson(t) {
  try {
    JSON.parse(t);
    return true;
  } catch {
    return false;
  }
}

function shortCause(err) {
  return String(err?.cause?.message ?? err?.message ?? err).slice(0, 160);
}
