/**
 * Staging-open-runtime builder for the seven agent workflows.
 * Specs live in agentWorkflowSpecs.json (single source shared with the Creator client).
 *
 * Honest contract: staging-local walkthrough workflows. The Cloud Run hub URL is
 * reference metadata only. Public hub health does not offer unauthenticated dispatch,
 * so open-runtime never POSTs to that host.
 */

import specsDocument from './agentWorkflowSpecs.json' with { type: 'json' };

/** Reference Cloud Run agent hub (health only; not a dispatch target from staging). */
export const AGENT_HUB_URL = specsDocument.AGENT_HUB_URL;

/**
 * @typedef {{
 *   workflow_id: string,
 *   name: string,
 *   hubAgent: string,
 *   role: string,
 *   assignment: string,
 *   inputs: Array<{ name: string, type: string, required?: boolean }>,
 *   goal: string,
 * }} AgentSpec
 */

/**
 * @param {AgentSpec} spec
 */
export function buildAgentWorkflow(spec) {
  const hub = AGENT_HUB_URL;
  const fieldNames = spec.inputs.map((input) => input.name);
  const mapping = Object.fromEntries(
    spec.inputs.map((input) => [input.name, { from: `inputs.${input.name}` }]),
  );
  // Reference fields only — Runner/open-runtime do not call the hub host.
  mapping.agent_hub = { from: `'${hub}'` };
  mapping.hub_agent = { from: `'${spec.hubAgent}'` };
  mapping.execution = { from: `'staging-local'` };
  return {
    workflow_id: spec.workflow_id,
    name: spec.name,
    description:
      `${spec.role} Staging-local walkthrough workflow (mode=local). `
      + `Does not dispatch to Cloud Run; hub ${hub} is a reference for role `
      + `${spec.hubAgent} (health only).`,
    objective: spec.assignment,
    agent_hub_url: hub,
    hub_agent: spec.hubAgent,
    execution: 'staging-local',
    policy: { execution_approval: 'none' },
    inputs: spec.inputs,
    outputs: Object.fromEntries([
      ...spec.inputs.map((input) => [input.name, input.type]),
      ['agent_hub', 'string'],
      ['hub_agent', 'string'],
      ['execution', 'string'],
      ['summary', 'string'],
    ]),
    steps: [
      {
        step_id: 'collect',
        type: 'input_collection',
        name: 'Collect assignment',
        on_success: 'plan',
        config: {
          fields: fieldNames,
          prompt: `${spec.role} ${spec.assignment}`,
        },
      },
      {
        step_id: 'plan',
        type: 'model_reasoning',
        name: 'Apply agent role locally',
        on_success: 'finish',
        config: {
          goal: spec.goal,
          tools_allowed: [],
          max_rounds: 2,
        },
      },
      {
        step_id: 'finish',
        type: 'output_composition',
        name: 'Publish staging-local result',
        on_success: 'end',
        config: {
          mapping: {
            ...mapping,
            summary: { from: 'plan' },
          },
        },
      },
    ],
  };
}

/** @type {AgentSpec[]} */
export const AGENT_WORKFLOW_SPECS = specsDocument.specs;

export const AGENT_WORKFLOW_DEFINITIONS = AGENT_WORKFLOW_SPECS.map(buildAgentWorkflow);

export const PUBLISHED_AGENT_WORKFLOW_IDS = AGENT_WORKFLOW_SPECS.map((spec) => spec.workflow_id);

export function seedPublishedAgentWorkflows(now = new Date().toISOString()) {
  return AGENT_WORKFLOW_DEFINITIONS.map((definition) => ({
    workflow_id: definition.workflow_id,
    name: definition.name,
    version: 1,
    status: 'published',
    created_at: now,
    definition: { ...definition, version: 1, status: 'published' },
  }));
}

/** Build a staging-local run summary without contacting the Cloud Run hub. */
export function stagingLocalRunSummary(definition, inputs = {}) {
  const hubAgent = definition?.hub_agent || 'unknown';
  const inputPreview = Object.entries(inputs)
    .filter(([, value]) => value != null && String(value).trim())
    .map(([key, value]) => `${key}=${String(value).slice(0, 80)}`)
    .join('; ');
  return (
    `Staging-local walkthrough for ${definition?.workflow_id || 'workflow'} `
    + `(role ${hubAgent}). execution=staging-local. `
    + `Hub ${AGENT_HUB_URL} was not called. `
    + (inputPreview ? `Inputs: ${inputPreview}` : 'No inputs recorded.')
  );
}
