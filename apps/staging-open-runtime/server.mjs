import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import {
  AGENT_RUN_BUDGET_MS,
  CLIENT_SEAL_BOUNDARY_MS,
  SEAL_POLICY,
  completeStagingLocalAgentRun,
  withAgentRunBudget,
} from './agentRunExecution.mjs';
import { seedPublishedAgentWorkflows } from './agentWorkflows.mjs';

const port = Number(process.env.PORT || 8080);

/** @type {Map<string, object>} */
const designerTypes = new Map();

/** @type {{ ai: object | null, database: object | null }} */
let connections = { ai: null, database: null };

/** @type {object[]} */
let accountKeys = [];

/** @type {object[]} */
let workflowRows = seedPublishedAgentWorkflows();

/** In-memory staging-local runs. Never dispatched to the Cloud Run hub. */
/** @type {Map<string, object>} */
const runsById = new Map();

function send(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

function slugify(name) {
  const base = String(name || 'model')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'model';
}

function draftSha(fields) {
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}

function typeRow(type) {
  return {
    type_id: type.type_id,
    workspace_id: type.workspace_id,
    name: type.name,
    status: type.status,
    version: type.version,
    created_at: type.created_at,
    updated_at: type.updated_at,
  };
}

function typeDetail(type) {
  return {
    ...typeRow(type),
    json_schema: type.json_schema,
    fields: type.fields,
    relationships: type.relationships,
    draft_sha256: type.draft_sha256,
    validated: type.validated,
  };
}

function createType(name) {
  const now = new Date().toISOString();
  const typeId = `${slugify(name)}-${randomUUID().slice(0, 8)}`;
  const fields = [];
  const type = {
    type_id: typeId,
    workspace_id: 'staging-open',
    name: String(name).trim() || 'Untitled model',
    status: 'active',
    version: 0,
    created_at: now,
    updated_at: now,
    json_schema: { type: 'object', properties: {} },
    fields,
    relationships: [],
    draft_sha256: draftSha(fields),
    validated: null,
  };
  designerTypes.set(typeId, type);
  return type;
}

async function handleDesigner(req, res, path) {
  if (req.method === 'GET' && path === '/api/designer/types') {
    send(res, 200, {
      types: [...designerTypes.values()].map(typeRow),
      backend: 'sqlite',
    });
    return true;
  }
  if (req.method === 'POST' && path === '/api/designer/types') {
    const body = await readJson(req);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      send(res, 400, { error: 'Model name is required.' });
      return true;
    }
    const type = createType(name);
    send(res, 200, { ok: true, type: typeRow(type) });
    return true;
  }
  const typeMatch = /^\/api\/designer\/types\/([^/]+)$/.exec(path);
  if (req.method === 'GET' && typeMatch) {
    const type = designerTypes.get(decodeURIComponent(typeMatch[1]));
    if (!type) {
      send(res, 404, { error: 'Model not found.' });
      return true;
    }
    send(res, 200, { type: typeDetail(type) });
    return true;
  }
  if (req.method === 'GET' && path === '/api/designer/workspace') {
    send(res, 200, {
      workspace_id: 'staging-open',
      types: [...designerTypes.values()].map(typeRow),
    });
    return true;
  }
  return false;
}

async function handleConnections(req, res, path) {
  if (req.method === 'GET' && path === '/api/connections') {
    send(res, 200, connections);
    return true;
  }
  const match = /^\/api\/connections\/(ai|database)$/.exec(path);
  if (!match) return false;
  const kind = match[1];
  if (req.method === 'DELETE') {
    connections = { ...connections, [kind]: null };
    send(res, 200, {});
    return true;
  }
  if (req.method === 'POST') {
    await readJson(req);
    send(res, 200, { ok: true });
    return true;
  }
  if (req.method === 'PUT') {
    const body = await readJson(req);
    if (kind === 'ai') {
      connections = {
        ...connections,
        ai: {
          baseUrl: String(body.baseUrl || ''),
          model: String(body.model || ''),
        },
      };
    } else {
      connections = {
        ...connections,
        database: {
          host: String(body.host || ''),
          port: Number(body.port || 5432),
          database: String(body.database || ''),
          user: String(body.user || ''),
          sslMode: 'verify-full',
          customCa: Boolean(body.ca && String(body.ca).trim()),
        },
      };
    }
    send(res, 200, {});
    return true;
  }
  return false;
}

async function handleAccountKeys(req, res, path) {
  if (path === '/api/account/keys' && req.method === 'GET') {
    send(res, 200, { keys: accountKeys });
    return true;
  }
  if (path === '/api/account/keys' && req.method === 'POST') {
    const body = await readJson(req);
    const days = Math.max(1, Number(body.expiresInDays) || 30);
    const issued = {
      id: 'stg_' + randomUUID().slice(0, 8),
      kind: 'developer',
      personal: true,
      name: String(body.name || 'Staging token').trim() || 'Staging token',
      expiresAt: Math.floor(Date.now() / 1000) + days * 86400,
      workflowIds: Array.isArray(body.workflowIds) ? body.workflowIds : [],
      key: 'steel_stg_' + randomUUID().replace(/-/g, ''),
    };
    const { key, ...meta } = issued;
    accountKeys = [meta, ...accountKeys];
    send(res, 200, issued);
    return true;
  }
  return false;
}

function handleBilling(req, res, path) {
  if (path === '/api/billing/usage' && req.method === 'GET') {
    send(res, 200, { plan: 'BASIC', source: 'staging-local', usage: {} });
    return true;
  }
  if (
    (path === '/api/billing/checkout' || path === '/api/billing/portal' || path === '/api/billing/onboarding') &&
    req.method === 'POST'
  ) {
    send(res, 200, {
      notice: 'Staging login-off billing stub (no Stripe charge).',
      url: '/app/#/settings?section=billing&stagingCheckout=1',
    });
    return true;
  }
  return false;
}

function handleObservability(req, res, path) {
  if (!path.startsWith('/api/observability')) return false;
  if (path.includes('/traffic')) {
    send(res, 200, { source: 'staging-local', exchanges: [] });
    return true;
  }
  if (path.includes('/usage')) {
    send(res, 200, { source: 'staging-local', conversations: [] });
    return true;
  }
  if (path.includes('/events')) {
    send(res, 200, { source: 'staging-local', events: [] });
    return true;
  }
  if (path.includes('/agent-runs')) {
    send(res, 200, { agents: [], source: 'staging-local' });
    return true;
  }
  send(res, 200, { ok: true, source: 'staging-local' });
  return true;
}

function libraryRow(row) {
  return {
    workflow_id: row.workflow_id,
    name: row.name,
    version: row.version,
    status: row.status,
    created_at: row.created_at,
  };
}

async function handleWorkflows(req, res, path, url) {
  if (path === '/api/workflows' && req.method === 'GET') {
    const status = url.searchParams.get('status');
    const trash = url.searchParams.get('trash');
    let rows = workflowRows;
    if (trash === '1') rows = rows.filter((row) => row.deleted_at);
    else rows = rows.filter((row) => !row.deleted_at);
    if (status) rows = rows.filter((row) => row.status === status);
    // Library lists latest row per workflow_id.
    const latest = new Map();
    for (const row of rows) {
      const current = latest.get(row.workflow_id);
      if (!current || row.version > current.version) latest.set(row.workflow_id, row);
    }
    send(res, 200, { workflows: [...latest.values()].map(libraryRow) });
    return true;
  }

  if (path === '/api/workflows' && req.method === 'POST') {
    const body = await readJson(req);
    const definition = body.definition;
    if (!definition?.workflow_id) {
      send(res, 400, { error: 'workflow_id is required.' });
      return true;
    }
    if (workflowRows.some((row) => row.workflow_id === definition.workflow_id && !row.deleted_at)) {
      send(res, 409, { ok: false, error: 'Workflow ID already exists.' });
      return true;
    }
    const row = {
      workflow_id: definition.workflow_id,
      name: definition.name,
      version: 1,
      status: 'draft',
      created_at: new Date().toISOString(),
      definition: { ...definition, version: 1, status: 'draft' },
    };
    workflowRows = [row, ...workflowRows];
    send(res, 200, { ok: true, row });
    return true;
  }

  const versionsMatch = /^\/api\/workflows\/([^/]+)\/versions$/.exec(path);
  if (versionsMatch && req.method === 'POST') {
    const id = decodeURIComponent(versionsMatch[1]);
    const body = await readJson(req);
    const definition = body.definition;
    if (!definition) {
      send(res, 400, { error: 'definition is required.' });
      return true;
    }
    const current = workflowRows.filter((row) => row.workflow_id === id && !row.deleted_at);
    if (!current.length) {
      send(res, 404, { error: 'Workflow not found.' });
      return true;
    }
    const version = Math.max(...current.map((row) => row.version)) + 1;
    const row = {
      workflow_id: id,
      name: definition.name ?? current[0].name,
      version,
      status: 'draft',
      created_at: new Date().toISOString(),
      definition: { ...definition, workflow_id: id, version, status: 'draft' },
    };
    workflowRows = [row, ...workflowRows];
    send(res, 200, { ok: true, row });
    return true;
  }

  const publishMatch = /^\/api\/workflows\/([^/]+)\/publish$/.exec(path);
  if (publishMatch && req.method === 'POST') {
    const id = decodeURIComponent(publishMatch[1]);
    const body = await readJson(req);
    const version = Number(body.version);
    const row = workflowRows.find(
      (item) => item.workflow_id === id && item.version === version && !item.deleted_at,
    );
    if (!row) {
      send(res, 404, { error: 'Workflow version not found.' });
      return true;
    }
    row.status = 'published';
    row.definition = { ...row.definition, status: 'published', version: row.version };
    // Login-off open runtime auto-approves publish so Runner can use the workflow.
    send(res, 200, { approval_id: 0, status: 'approved' });
    return true;
  }

  const oneMatch = /^\/api\/workflows\/([^/]+)$/.exec(path);
  if (oneMatch && req.method === 'GET') {
    const id = decodeURIComponent(oneMatch[1]);
    const versionParam = url.searchParams.get('version');
    const version = versionParam ? Number(versionParam) : null;
    const versions = workflowRows.filter(
      (row) =>
        row.workflow_id === id &&
        !row.deleted_at &&
        (version === null || row.version === version),
    );
    send(res, 200, { versions });
    return true;
  }

  return false;
}

function libraryRunRow(run) {
  return {
    run_id: run.run_id,
    workflow_id: run.workflow_id,
    version: run.version,
    status: run.status,
    current_step: run.current_step,
    created_at: run.created_at,
    updated_at: run.updated_at,
  };
}

async function handleRuns(req, res, path) {
  if (path === '/api/runs' && req.method === 'GET') {
    send(res, 200, { runs: [...runsById.values()].map(libraryRunRow) });
    return true;
  }

  if (path === '/api/runs' && req.method === 'POST') {
    const body = await readJson(req);
    const workflowId = typeof body.workflow_id === 'string' ? body.workflow_id.trim() : '';
    if (!workflowId) {
      send(res, 400, { error: 'workflow_id is required.' });
      return true;
    }
    const version = body.version == null ? null : Number(body.version);
    const candidates = workflowRows.filter(
      (row) => row.workflow_id === workflowId && row.status === 'published' && !row.deleted_at,
    );
    const row = version == null
      ? candidates.sort((left, right) => right.version - left.version)[0]
      : candidates.find((item) => item.version === version);
    if (!row) {
      send(res, 404, { error: 'Published workflow not found on staging open runtime.' });
      return true;
    }
    const inputs = body.inputs && typeof body.inputs === 'object' && !Array.isArray(body.inputs)
      ? body.inputs
      : {};
    // Seals staging-local immediately under AGENT_RUN_BUDGET_MS.
    // Never awaits hub (product-tester hang DEF-STG-01); budget race blocks regressions.
    // Spot-check (run-c55fb6cd): sealed under CLIENT_SEAL_BOUNDARY_MS (14s).
    const budgeted = await withAgentRunBudget(() => completeStagingLocalAgentRun({
      workflowId,
      version: row.version,
      definition: row.definition,
      inputs,
    }));
    if (!budgeted.ok) {
      send(res, 504, {
        error: budgeted.error,
        elapsed_ms: budgeted.elapsed_ms,
        execution: 'staging-local',
        seal_policy: SEAL_POLICY,
      });
      return true;
    }
    const completed = budgeted.value;
    if (completed.run) runsById.set(completed.run.run_id, completed.run);
    const responseBody = completed.body && typeof completed.body === 'object'
      ? { ...completed.body, seal_elapsed_ms: budgeted.elapsed_ms }
      : completed.body;
    send(res, completed.httpStatus, responseBody);
    return true;
  }

  const oneMatch = /^\/api\/runs\/([^/]+)$/.exec(path);
  if (oneMatch && req.method === 'GET') {
    const run = runsById.get(decodeURIComponent(oneMatch[1]));
    if (!run) {
      send(res, 404, { error: 'Run not found.' });
      return true;
    }
    send(res, 200, { run });
    return true;
  }

  return false;
}

export function createOpenRuntimeServer() {
  return createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const path = url.pathname;

      if (req.method === 'GET' && path === '/api/runtime-config') {
        return send(res, 200, { mode: 'local', label: 'Staging open workspace' });
      }
      if (req.method === 'GET' && path === '/api/workspace') {
        return send(res, 200, {
          mode: 'local',
          label: 'Staging open workspace',
          skillsScope: 'workspace',
          sharedCatalog: false,
          notice: 'Staging login is disabled. Shared temporary workspace.',
        });
      }
      if (req.method === 'GET' && (path === '/api/health' || path === '/health')) {
        // seal_policy + budgets let deploy spot-checks confirm sync seal (under 14s) is live.
        return send(res, 200, {
          ok: true,
          mode: 'local',
          service: 'steel-staging-open-runtime',
          seal_policy: SEAL_POLICY,
          client_seal_boundary_ms: CLIENT_SEAL_BOUNDARY_MS,
          client_sync_boundary_ms: CLIENT_SEAL_BOUNDARY_MS,
          agent_run_budget_ms: AGENT_RUN_BUDGET_MS,
        });
      }
      if (req.method === 'GET' && path === '/api/skills') {
        return send(res, 200, { skills: [] });
      }
      if (req.method === 'GET' && path === '/api/templates') {
        return send(res, 200, { templates: [] });
      }
      // Empty approvals inbox keeps Runner usable under login-off walkthrough.
      if (req.method === 'GET' && path === '/api/approvals') {
        return send(res, 200, { approvals: [] });
      }
      // Demo rows for this open-runtime service only. Portal unprefixed
      // GET /api/agent/v1/transactions is DEF-07 (steel-web + steel-ai-core) and
      // must 401 without a workspace session — do not point the portal eval path here.
      if (req.method === 'GET' && path === '/api/agent/v1/transactions') {
        return send(res, 200, {
          transactions: [
            {
              id: 'stg-eval-1',
              created_ms: Date.now(),
              task_id: 'staging-walkthrough',
              role: 'assistant',
              provider: 'staging-local',
              model: 'walkthrough-stub',
              time_ms: 500,
              first_answer_ms: 100,
              cost_usd: 0,
              matched_slug: null,
              matched_name: null,
              mean_time_to_first_answer_token_seconds: 0.1,
              mean_output_tokens_per_second: 40,
              reference_cost_per_task: null,
              prompt: 'Staging login-off evaluation sample',
              response: 'Usable eval path without account auth.',
            },
          ],
        });
      }

      try {
        if (await handleRuns(req, res, path)) return;
        if (await handleWorkflows(req, res, path, url)) return;
        if (await handleDesigner(req, res, path)) return;
        if (await handleConnections(req, res, path)) return;
        if (await handleAccountKeys(req, res, path)) return;
        if (handleBilling(req, res, path)) return;
        if (handleObservability(req, res, path)) return;
      } catch {
        return send(res, 400, { error: 'Invalid open-runtime request.' });
      }

      return send(res, 404, { error: 'Not found on staging open runtime.' });
    })();
  });
}

export function resetOpenRuntimeState() {
  designerTypes.clear();
  connections = { ai: null, database: null };
  accountKeys = [];
  workflowRows = seedPublishedAgentWorkflows();
  runsById.clear();
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const server = createOpenRuntimeServer();
  server.listen(port, '0.0.0.0', () => {
    console.log(JSON.stringify({ event: 'staging_open_runtime_listening', port }));
  });
}
