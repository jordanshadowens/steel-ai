import type { WorkflowDefinition } from '../api/contracts';

export const INCIDENT_INTAKE_EXAMPLE = 'incident-intake';

type StarterUi = NonNullable<WorkflowDefinition['ui']> & { starter_example: typeof INCIDENT_INTAKE_EXAMPLE };

export function isIncidentIntakeExample(definition: WorkflowDefinition): boolean {
  return (definition.ui as StarterUi | undefined)?.starter_example === INCIDENT_INTAKE_EXAMPLE;
}

export function incidentIntakeExample(workflowId: string): WorkflowDefinition & { ui: StarterUi } {
  return {
    workflow_id: workflowId,
    name: 'Incident intake',
    objective: 'Package a service incident as a structured handoff.',
    version: 1,
    status: 'draft',
    policy: { execution_approval: 'first_run', skill_approval: 'new_names', four_eyes: false },
    inputs: [
      { name: 'service', type: 'string', required: true },
      { name: 'severity', type: 'string', required: true },
      { name: 'summary', type: 'string', required: true },
    ],
    steps: [
      { step_id: 'collect', name: 'Collect incident details', type: 'input_collection',
        config: { fields: ['service', 'severity', 'summary'] }, on_success: 'handoff' },
      { step_id: 'handoff', name: 'Build incident handoff', type: 'output_composition',
        config: { mapping: {
          service: { from: 'collect.service' },
          severity: { from: 'collect.severity' },
          summary: { from: 'collect.summary' },
        } }, on_success: 'end' },
    ],
    limits: { max_rounds: 10, max_iterations: 10 },
    outputs: { incident: { from: 'handoff' } },
    ui: {
      starter_example: INCIDENT_INTAKE_EXAMPLE,
      input_presentation: {
        version: 1,
        fields: {
          service: { label: 'Affected service', example: 'checkout-api' },
          severity: { label: 'Severity', example: 'high' },
          summary: { label: 'Incident summary', example: 'Checkout requests started timing out after a deploy.' },
        },
      },
    },
  };
}
