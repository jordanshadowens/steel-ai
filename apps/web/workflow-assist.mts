import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { completeWithConfiguredProvider } from './assist-provider.mjs';

const instructions = `You author draft workflows and data models for Steel.
Return one JSON object with no surrounding commentary.
For a request to create a data model, return {"dataModel":{"name":"Purchase Request","fields":[{"name":"amount","ftype":"decimal","required":true}]}}.
Model fields use name (an ASCII identifier), ftype (text, integer, decimal, boolean, date, timestamp, or enum), and optional boolean required, unique, and repeated. For enum fields provide validation.options as an array of strings. Repeated fields cannot be unique. Create one model with fields per response. Ask which model to create first if more than one is requested. Do not generate records, relationships, or changes to existing data models. An explicit request for a data model takes precedence over earlier workflow context.
When given a previous draft, apply the user's requested revisions. Preserve its workflow ID and unrelated steps.
If an essential detail is missing, ask one focused question with {"message":"Your question"}.
When the user asks about the draft without requesting changes, answer with {"message":"Your answer"}.
Use the context from previous clarification turns to interpret short answers.
Use this example as the wire format:
{
  "workflow_id": "review-request",
  "name": "Review request",
  "inputs": [{"name":"request","type":"string","required":true}],
  "steps": [
    {"step_id":"collect","type":"input_collection","name":"Collect request","config":{"fields":["request"]},"on_success":"review"},
    {"step_id":"review","type":"human_approval","name":"Review request","config":{"prompt":"Approve this request?"},"on_success":"result","on_failure":"end"},
    {"step_id":"result","type":"output_composition","name":"Return request","config":{"mapping":{"request":{"from":"collect.request"}}},"on_success":"end"}
  ],
  "outputs": {"request":{"from":"result.request"}}
}
Use stable lowercase IDs with letters, numbers, hyphens or underscores. The first listed step is the entry.
Every route must point to a step_id or "end". Bind outputs to declared results using {"from":"step_id.field"}.
Every input_collection field must be declared in inputs. Every output binding must name a value that its source step emits.
For reasoning use model_reasoning with config.goal, tools_allowed:[], max_rounds:3.
For an approval use human_approval with config.prompt, on_success for approval and on_failure for rejection.
For a branch use conditional_routing with config.rules, for example [{"when":{"ref":"collect.amount","op":"gte","value":1000},"goto":"review"}]. Use on_success as the fallback when no rule matches. Valid operators are eq, ne, gt, gte, lt, lte, contains, and exists.
For a loop use iteration with config.over set to a list reference, config.max_iterations, and config.body containing the steps run per item. Body steps route only within the body or to "end". Keep approvals and nested loops outside the body.
For a deferred calculation use skill_execution with config.calculation_nl, deferred:true, inputs_mapping and on_miss:"propose".
Use input_collection and output_composition as shown. Never invent a saved skill, data source, credential or integration. If unsupported external actions are essential, explain the limitation in a message instead of generating fake steps.
An external incident trigger, fetching Cloud Logging or Monitoring data, durable incident deduplication, and sending notifications require a configured integration. When those are essential, identify the missing integration and keep the requested sequence intact in your explanation.
For a workflow, return workflow_id, name, inputs, steps and outputs. When the user provides a YAML or JSON alert_rules section, include it as a top-level alert_rules array. Preserve the supplied id, source_id, trigger, threshold, notify and dedup_key values. Merge rules into the existing array by id and preserve unrelated rules. These declarations are stored workflow metadata. Do not claim that Steel subscribes to an external trigger or delivers notifications from them. For a metadata-only change, copy the existing inputs, steps and outputs. Do not call tools, run, or publish the workflow.`;

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function parseModelObject(text: string) {
  const json = text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1');
  const value: unknown = JSON.parse(json);
  if (!isObject(value)) throw new Error('Expected a workflow object.');
  return value;
}

function parseAlertRules(value: unknown) {
  if (!Array.isArray(value)) throw new Error('alert_rules must be an array.');
  const ids = new Set<string>();
  for (const rule of value) {
    if (!isObject(rule) || typeof rule.id !== 'string' || !rule.id.trim() || ids.has(rule.id)) {
      throw new Error('Each alert rule needs a unique id.');
    }
    ids.add(rule.id);
  }
  return value;
}

function parseWorkflowDraft(value: Record<string, unknown>, existingId?: string) {
  const workflow_id = existingId ?? value.workflow_id;
  const { name, inputs, steps, outputs } = value;
  if (typeof workflow_id !== 'string' || (!existingId && !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(workflow_id)) ||
    typeof name !== 'string' || !name.trim() || !Array.isArray(inputs) ||
    !Array.isArray(steps) || !steps.length || !isObject(outputs)) {
    throw new Error('The workflow is missing required fields.');
  }
  return {
    workflow_id, name, inputs, steps, outputs,
    ...(value.alert_rules !== undefined ? { alert_rules: parseAlertRules(value.alert_rules) } : {}),
    version: 1,
    status: 'draft',
    policy: { execution_approval: 'first_run', skill_approval: 'new_names', four_eyes: false },
    limits: { max_rounds: 40, max_iterations: 100 },
  };
}

function parsePreviousWorkflow(value: unknown) {
  if (!isObject(value) || typeof value.workflow_id !== 'string' || !value.workflow_id.trim() ||
    (value.inputs !== undefined && !Array.isArray(value.inputs)) ||
    (value.steps !== undefined && !Array.isArray(value.steps)) ||
    (value.outputs !== undefined && !isObject(value.outputs))) {
    throw new Error('Invalid previous draft.');
  }
  return {
    workflow_id: value.workflow_id,
    name: typeof value.name === 'string' && value.name.trim() ? value.name : value.workflow_id,
    inputs: value.inputs ?? [],
    steps: value.steps ?? [],
    outputs: value.outputs ?? {},
    ...(value.alert_rules !== undefined ? { alert_rules: parseAlertRules(value.alert_rules) } : {}),
  };
}

function parseClarifications(value: unknown) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 4) throw new Error('Invalid clarification history.');
  return value.map((turn: unknown) => {
    if (!isObject(turn) || typeof turn.prompt !== 'string' || !turn.prompt.trim() ||
      turn.prompt.length > 4000 || typeof turn.reply !== 'string' || !turn.reply.trim() || turn.reply.length > 2000) {
      throw new Error('Invalid clarification turn.');
    }
    return [
      { role: 'user' as const, content: turn.prompt },
      { role: 'assistant' as const, content: JSON.stringify({ message: turn.reply }) },
    ];
  }).flat();
}

function parseDataModel(value: unknown) {
  if (!isObject(value) || typeof value.name !== 'string' || !value.name.trim() ||
    value.name.trim().length > 80 || !Array.isArray(value.fields) || !value.fields.length || value.fields.length > 50) {
    throw new Error('Invalid data model.');
  }
  const names = new Set<string>();
  const fields = value.fields.map((field: unknown) => {
    if (!isObject(field) || typeof field.name !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(field.name) ||
      names.has(field.name) || typeof field.ftype !== 'string' ||
      !['text', 'integer', 'decimal', 'boolean', 'date', 'timestamp', 'enum'].includes(field.ftype) ||
      [field.required, field.unique, field.repeated].some((flag) => flag !== undefined && typeof flag !== 'boolean') ||
      (field.unique && field.repeated)) {
      throw new Error('Invalid data model field.');
    }
    names.add(field.name);
    const options: unknown = isObject(field.validation) ? field.validation.options : undefined;
    if (field.ftype === 'enum' && (!Array.isArray(options) || !options.length || options.length > 50 ||
      options.some((option) => typeof option !== 'string' || !option.trim() || option.length > 120) ||
      new Set(options).size !== options.length)) {
      throw new Error('Invalid enum choices.');
    }
    return {
      name: field.name, ftype: field.ftype, required: field.required === true, unique: field.unique === true,
      repeated: field.repeated === true, default: null, validation: field.ftype === 'enum' ? { options } : {},
    };
  });
  return { format: 'steel-schema/1', types: [{ name: value.name.trim(), fields, relationships: [] }] };
}

export async function handleWorkflowAssist(
  req: IncomingMessage,
  res: ServerResponse,
  {runtime, origin, env, requireBearer = false, authorization: forwardedAuthorization, complete = completeWithConfiguredProvider,
    configError = 'Check the model provider URL, model and key in your Steel configuration.'}: {
    runtime: string;
    origin: string | undefined;
    env: NodeJS.ProcessEnv;
    requireBearer?: boolean;
    authorization?: string;
    complete?: typeof completeWithConfiguredProvider;
    configError?: string;
  },
) {
  const request = new AbortController();
  res.once('close', () => request.abort());
  const reply = (status: number, body: object) => {
    if (res.destroyed) return;
    res.writeHead(status, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.method !== 'POST') return reply(405, { error: 'Use POST to create a draft.' });
  if (!origin || req.headers.origin !== origin ||
    req.headers['x-steel-csrf'] !== '1' || req.headers['sec-fetch-site'] === 'cross-site') {
    return reply(403, { error: 'Open Workflow Creator on this Steel Cloud origin to use AI Assist.' });
  }
  const authorization = forwardedAuthorization ?? req.headers.authorization;
  if (requireBearer && ((!forwardedAuthorization && req.headersDistinct.authorization?.length !== 1) || !/^Bearer \S+$/.test(authorization || ''))) {
    return reply(401, { error: 'Sign in to your Steel workspace to use AI Assist.' });
  }
  try {
    const workspace = await fetch(new URL('/api/workspace', runtime), {
      headers: authorization ? { Authorization: authorization } : {},
      redirect: 'error',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
    });
    if (workspace.status === 401 || workspace.status === 403) {
      return reply(workspace.status, { error: 'Sign in to your Steel workspace to use AI Assist.' });
    }
    if (!workspace.ok) throw new Error('Workspace unavailable.');
    await workspace.body?.cancel();
  } catch {
    if (request.signal.aborted) return;
    return reply(502, { error: 'Unable to verify access to the Steel workspace.' });
  }
  let prompt: string;
  let previous: ReturnType<typeof parsePreviousWorkflow> | undefined;
  let clarifications: ReturnType<typeof parseClarifications>;
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > 131072) return reply(413, { error: 'This request is too large to revise in AI Assist.' });
      chunks.push(chunk);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > 4000) throw new Error('Invalid prompt.');
    if (body.previous !== undefined) previous = parsePreviousWorkflow(body.previous);
    clarifications = parseClarifications(body.clarifications);
  } catch {
    return reply(400, { error: 'The message or draft context is invalid. Messages must be 1–4,000 characters.' });
  }
  if (request.signal.aborted) return;
  const result = await complete(env, [
    { role: 'system', content: instructions },
    ...(previous ? [{
      role: 'user' as const, content: 'Revise this existing draft in my next message.',
    }, {
      role: 'assistant' as const, content: JSON.stringify(previous),
    }] : []),
    ...clarifications,
    { role: 'user', content: prompt },
  ], request.signal);
  if (request.signal.aborted) return;
  if (result.kind === 'config-error') {
    return reply(503, { error: configError });
  }
  if (result.kind === 'provider-error') {
    return reply(502, { error: 'The configured model provider did not return a completion. Check its availability and try again.' });
  }
  if (result.kind === 'provider-timeout') {
    return reply(504, { error: 'The configured AI provider timed out. Try again or select a faster model in your provider settings.' });
  }
  try {
    const resultObject = parseModelObject(result.text);
    if (Object.keys(resultObject).length === 1 && typeof resultObject.message === 'string' &&
      resultObject.message.trim() && resultObject.message.length <= 2000) {
      return reply(200, { message: resultObject.message.trim() });
    }
    if (Object.hasOwn(resultObject, 'dataModel')) {
      return reply(200, { modelSchema: parseDataModel(resultObject.dataModel) });
    }
    const definition = parseWorkflowDraft(resultObject, previous?.workflow_id);
    return reply(200, { definition });
  } catch {
    return reply(502, { error: 'The provider returned an invalid draft. Try rephrasing the description.' });
  }
}

export function workflowAssist(runtime: string, env: NodeJS.ProcessEnv): Plugin {
  return {
    name: 'steel-workflow-assist',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== '/api/workflows/assist') return next();
        const host = req.headers.host ?? '';
        const protocol = server.config.server.https ? 'https' : 'http';
        const origin = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)
          ? `${protocol}://${host}` : undefined;
        return handleWorkflowAssist(req, res, { runtime, origin, env });
      });
    },
  };
}
