// SPDX-License-Identifier: Apache-2.0
import type { RunRow, WorkflowLibraryRow } from './contracts.ts';
export * from './contracts.ts';

export type FetchImplementation = (
  input: string,
  init?: RequestInit,
) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>;

export interface ClientOptions {
  baseUrl: string;
  apiKey?: string;
  fetchImpl?: FetchImplementation;
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  idempotencyKey?: string;
}

export interface RunInput {
  workflow_id: string;
  version?: number;
  inputs: Record<string, unknown>;
}

export interface RunResponse {
  run_id: string;
  status: string;
  outputs?: Record<string, unknown>;
}

export type LocalRunEvent = {
  workflow_id: string;
  version: number;
  sequence: number;
  status: 'running' | 'step_started' | 'step_completed' | 'step_failed' | 'step_paused' |
    'provider_requested' | 'provider_completed' | 'provider_failed' | 'sealed' | 'failed';
  step_id?: string;
  duration_ms?: number;
  tokens?: number;
  input_tokens?: number;
  output_tokens?: number;
  cost_usd?: number;
  model?: string;
  http_status?: number;
};
/** HTTP client; responses still require validation by their consumers. */
export class SteelClient {
  private readonly baseUrl: string;
  private readonly fetch: FetchImplementation;
  private readonly apiKey?: string;

  constructor({ baseUrl, apiKey, fetchImpl = globalThis.fetch }: ClientOptions) {
    if (!baseUrl || typeof fetchImpl !== 'function') {
      throw new TypeError('baseUrl and fetch implementation required');
    }
    this.baseUrl = baseUrl.replace(/\/$/, '');
    if (apiKey) {
      const url = new URL(this.baseUrl);
      if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) || /\s/.test(apiKey)) {
        throw new TypeError('An authenticated client requires an HTTPS or loopback API base and a valid token');
      }
    }
    this.apiKey = apiKey;
    this.fetch = fetchImpl;
  }
  async request<T = unknown>(
    path: string,
    { method = 'GET', body, signal, idempotencyKey }: RequestOptions = {},
  ): Promise<T | undefined> {
    const response = await this.fetch(this.baseUrl + path, {
      method,
      signal,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(this.apiKey ? { Authorization: 'Bearer ' + this.apiKey } : {}),
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      ...(this.apiKey ? { redirect: 'error' } : {}),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      throw new Error(`Steel API request failed: HTTP ${response.status}`);
    }
    return response.status === 204 ? undefined : ((await response.json()) as T);
  }
  health() {
    return this.request<{ ok: boolean }>('/health');
  }
  workflows() {
    return this.request<{ workflows: WorkflowLibraryRow[] }>('/workflows');
  }
  run({ workflow_id, version, inputs }: RunInput) {
    return this.request<RunResponse>('/runs', {
      method: 'POST',
      body: {
        workflow_id,
        ...(version === undefined ? {} : { version }),
        inputs,
      },
    });
  }
  getRun(id: string) {
    return this.request<{ run: RunRow }>('/runs/' + encodeURIComponent(id));
  }
}

/** Client for the published, workflow-scoped agent API. Use its API base
 * (for example, https://steelai.dev/cloud-runtime/api/agent/v1) and a scoped token.
 */
export class SteelAgentClient {
  private readonly client: SteelClient;

  constructor(options: ClientOptions & { apiKey: string }) {
    if (!options.apiKey) throw new TypeError('A workflow-scoped agent token is required');
    this.client = new SteelClient(options);
  }

  workflows() {
    return this.client.request<{ workflows: WorkflowLibraryRow[] }>('/workflows');
  }

  run(workflowId: string, version: number, inputs: Record<string, unknown>, idempotencyKey: string, signal?: AbortSignal) {
    if (!Number.isSafeInteger(version) || version < 1 || !/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey)) {
      throw new TypeError('Provide a positive workflow version and a stable 16–128 character idempotency key');
    }
    return this.client.request<RunResponse>('/workflows/' + encodeURIComponent(workflowId) + '/versions/' + version + '/runs', {
      method: 'POST', body: {inputs}, idempotencyKey, signal,
    });
  }

  getRun(id: string, signal?: AbortSignal) {
    return this.client.request<RunResponse>('/runs/' + encodeURIComponent(id), {signal});
  }

  /** Send metadata for an agent executing a permitted, published workflow locally. */
  recordLocalRunEvent(runId: string, event: LocalRunEvent, signal?: AbortSignal) {
    if (!/^[a-f0-9]{32}$/.test(runId)) throw new TypeError('Use a 32-character hexadecimal local run ID');
    return this.client.request<{run_id: string; sequence: number}>('/local-runs/' + runId, {
      method: 'POST', body: event, signal,
    });
  }
}
