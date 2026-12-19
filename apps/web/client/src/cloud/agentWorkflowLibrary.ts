import type { WorkflowDefinition, WorkflowVersionRow } from '../api/contracts';
// Single source of truth for the seven agent roles (shared with staging-open-runtime).
import specsDocument from '../../../../staging-open-runtime/agentWorkflowSpecs.json';

type AgentSpec = {
  workflow_id: string;
  name: string;
  hubAgent: string;
  role: string;
  assignment: string;
  inputs: Array<{ name: string; type: string; required?: boolean }>;
  goal: string;
};

/** Reference Cloud Run agent hub (health only; not dispatched from staging-local runs). */
export const AGENT_HUB_URL: string = specsDocument.AGENT_HUB_URL;

function buildAgentWorkflow(spec: AgentSpec): WorkflowDefinition {
  const hub = AGENT_HUB_URL;
  const fieldNames = spec.inputs.map((input) => input.name);
  const mapping: Record<string, { from: string }> = Object.fromEntries(
    spec.inputs.map((input) => [input.name, { from: `inputs.${input.name}` }]),
  );
  // Reference fields only — open-runtime POST /api/runs does not call the hub host.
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
      ...spec.inputs.map((input) => [input.name, input.type] as const),
      ['agent_hub', 'string'] as const,
      ['hub_agent', 'string'] as const,
      ['execution', 'string'] as const,
      ['summary', 'string'] as const,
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

const SPECS = specsDocument.specs as AgentSpec[];

export const PUBLISHED_AGENT_WORKFLOW_IDS = SPECS.map((spec) => spec.workflow_id);

/** Published library rows for Creator/Runner under staging login-off. */
export function publishedAgentWorkflowRows(now = new Date().toISOString()): WorkflowVersionRow[] {
  return SPECS.map((spec) => {
    const definition = buildAgentWorkflow(spec);
    return {
      workflow_id: definition.workflow_id,
      name: definition.name,
      version: 1,
      status: 'published',
      created_at: now,
      definition: { ...definition, version: 1, status: 'published' },
    };
  });
}
