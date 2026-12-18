/** Published Cloud Run agent workflows for staging login-off (mode=local). */
export const AGENT_HUB_URL = 'https://steel-cursor-agents-yl3vqnwyta-uc.a.run.app';

const hub = AGENT_HUB_URL;

/**
 * @param {{
 *   workflow_id: string,
 *   name: string,
 *   hubAgent: string,
 *   role: string,
 *   assignment: string,
 *   inputs: Array<{ name: string, type: string, required?: boolean }>,
 *   goal: string,
 * }} spec
 */
function buildAgentWorkflow(spec) {
  const fieldNames = spec.inputs.map((input) => input.name);
  const mapping = Object.fromEntries(
    spec.inputs.map((input) => [input.name, { from: `inputs.${input.name}` }]),
  );
  mapping.agent_hub = { from: `'${hub}'` };
  mapping.hub_agent = { from: `'${spec.hubAgent}'` };
  return {
    workflow_id: spec.workflow_id,
    name: spec.name,
    description: `${spec.role} Routes through Cloud Run agent hub ${hub} (agent=${spec.hubAgent}).`,
    objective: spec.assignment,
    agent_hub_url: hub,
    hub_agent: spec.hubAgent,
    policy: { execution_approval: 'none' },
    inputs: spec.inputs,
    outputs: Object.fromEntries([
      ...spec.inputs.map((input) => [input.name, input.type]),
      ['agent_hub', 'string'],
      ['hub_agent', 'string'],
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
        name: 'Apply agent role',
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
        name: 'Publish agent result',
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

export const AGENT_WORKFLOW_DEFINITIONS = [
  buildAgentWorkflow({
    workflow_id: 'project-manager',
    name: 'Project Manager',
    hubAgent: 'project_manager',
    role: 'Coordinates Steel AI agents; assigns work; does not implement product code.',
    assignment:
      'Breaks goals into assignments for coding, frontend, marketing, infra, product-tester, and evaluator agents via the Cloud Run agent hub.',
    inputs: [
      { name: 'goal', type: 'string', required: true },
      { name: 'context', type: 'string', required: false },
    ],
    goal: `You are the project manager. Coordinate agents only — do not write application code. Assign clear work packages and route them through ${hub} (hub agent project_manager).`,
  }),
  buildAgentWorkflow({
    workflow_id: 'coding-agent',
    name: 'Coding Agent',
    hubAgent: 'coding',
    role: 'Implements product changes in the Steel AI repository and opens pull requests.',
    assignment:
      'Receives implementation tasks from the project manager; delivers code via PR. Hub agent: coding.',
    inputs: [
      { name: 'task', type: 'string', required: true },
      { name: 'acceptance', type: 'string', required: false },
    ],
    goal: `You are the coding agent. Implement the assigned product work and open a PR. Do not change staging login policy. Hub: ${hub} agent coding.`,
  }),
  buildAgentWorkflow({
    workflow_id: 'frontend-agent',
    name: 'Frontend Agent',
    hubAgent: 'frontend',
    role: 'Owns UI and landing surfaces; opens pull requests for frontend changes.',
    assignment:
      'Receives UI/landing tasks from the project manager; ships UI via PR. Hub agent: frontend.',
    inputs: [
      { name: 'task', type: 'string', required: true },
      { name: 'surface', type: 'string', required: false },
    ],
    goal: `You are the frontend agent. Deliver UI/landing changes and open a PR. Hub: ${hub} agent frontend.`,
  }),
  buildAgentWorkflow({
    workflow_id: 'marketing-agent',
    name: 'Marketing Agent',
    hubAgent: 'marketing',
    role: 'Researches positioning and landing strategy; does not publish externally unless asked.',
    assignment:
      'Receives research/positioning briefs from the project manager. Hub agent: marketing.',
    inputs: [
      { name: 'brief', type: 'string', required: true },
      { name: 'audience', type: 'string', required: false },
    ],
    goal: `You are the marketing agent. Produce research and positioning guidance. Do not publish externally unless the brief explicitly asks. Hub: ${hub} agent marketing.`,
  }),
  buildAgentWorkflow({
    workflow_id: 'infra-agent',
    name: 'Infra Agent',
    hubAgent: 'infra',
    role: 'Operates GitHub, GCP, Cloud Run, and Actions for staging/production delivery.',
    assignment:
      'Receives deploy/infra tasks from the project manager. Hub agent: infra.',
    inputs: [
      { name: 'task', type: 'string', required: true },
      { name: 'environment', type: 'string', required: false },
    ],
    goal: `You are the infra agent. Handle GitHub/GCP/Cloud Run/Actions work for the assignment. Keep staging login off. Hub: ${hub} agent infra.`,
  }),
  buildAgentWorkflow({
    workflow_id: 'product-tester',
    name: 'Product Tester',
    hubAgent: 'tester',
    role: 'Independently tests launch surfaces and issues a release recommendation.',
    assignment:
      'Receives test plans from the project manager; returns pass/fail evidence and GO/NO-GO. Hub agent: tester.',
    inputs: [
      { name: 'scope', type: 'string', required: true },
      { name: 'build_ref', type: 'string', required: false },
    ],
    goal: `You are the product tester. Independently validate the assigned scope and recommend release GO or NO-GO with evidence. Hub: ${hub} agent tester.`,
  }),
  buildAgentWorkflow({
    workflow_id: 'evaluator',
    name: 'Evaluator',
    hubAgent: 'evaluator',
    role: 'Reviews pull requests for correctness, risk, and launch fit. Requires prUrl.',
    assignment:
      'Receives PR review requests from the project manager. Hub agent: evaluator.',
    inputs: [
      { name: 'prUrl', type: 'string', required: true },
      { name: 'focus', type: 'string', required: false },
    ],
    goal: `You are the evaluator. Review the pull request at prUrl for correctness, security, and launch fit. Hub: ${hub} agent evaluator.`,
  }),
];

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
