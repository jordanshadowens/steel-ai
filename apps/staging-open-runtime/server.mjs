import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const port = Number(process.env.PORT || 8080);

/** @type {Map<string, object>} */
const designerTypes = new Map();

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
        return send(res, 200, { ok: true, mode: 'local', service: 'steel-staging-open-runtime' });
      }
      if (req.method === 'GET' && path === '/api/workflows') {
        return send(res, 200, { workflows: [] });
      }
      if (req.method === 'GET' && path === '/api/skills') {
        return send(res, 200, { skills: [] });
      }
      if (req.method === 'GET' && path === '/api/templates') {
        return send(res, 200, { templates: [] });
      }
      if (req.method === 'GET' && path === '/api/runs') {
        return send(res, 200, { runs: [] });
      }
      // Empty approvals inbox keeps Runner usable under login-off walkthrough.
      if (req.method === 'GET' && path === '/api/approvals') {
        return send(res, 200, { approvals: [] });
      }

      try {
        if (await handleDesigner(req, res, path)) return;
      } catch {
        return send(res, 400, { error: 'Invalid designer request.' });
      }

      return send(res, 404, { error: 'Not found on staging open runtime.' });
    })();
  });
}

export function resetOpenRuntimeState() {
  designerTypes.clear();
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const server = createOpenRuntimeServer();
  server.listen(port, '0.0.0.0', () => {
    console.log(JSON.stringify({ event: 'staging_open_runtime_listening', port }));
  });
}
