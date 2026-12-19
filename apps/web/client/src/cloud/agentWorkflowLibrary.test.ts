import { expect, it } from 'vitest';
import {
  AGENT_HUB_URL,
  PUBLISHED_AGENT_WORKFLOW_IDS,
  publishedAgentWorkflowRows,
} from './agentWorkflowLibrary';
import specsDocument from '../../../../staging-open-runtime/agentWorkflowSpecs.json';

it('publishes the seven staging-local agent workflows with stable ids', () => {
  expect(PUBLISHED_AGENT_WORKFLOW_IDS).toEqual([
    'project-manager',
    'coding-agent',
    'frontend-agent',
    'marketing-agent',
    'infra-agent',
    'product-tester',
    'evaluator',
  ]);
  const rows = publishedAgentWorkflowRows('2026-12-18T00:00:00.000Z');
  expect(rows).toHaveLength(7);
  for (const row of rows) {
    expect(row.status).toBe('published');
    expect(row.version).toBe(1);
    expect(row.definition.agent_hub_url).toBe(AGENT_HUB_URL);
    expect(row.definition.hub_agent).toBeTruthy();
    expect(row.definition.execution).toBe('staging-local');
    expect(String(row.definition.description)).toMatch(/Does not dispatch to Cloud Run/i);
    expect(String(row.definition.description)).not.toMatch(/Routes through Cloud Run agent hub/i);
    expect(row.definition.steps?.length).toBeGreaterThanOrEqual(3);
  }
  const evaluator = rows.find((row) => row.workflow_id === 'evaluator');
  expect(evaluator?.definition.inputs?.some((input) => input.name === 'prUrl' && input.required)).toBe(
    true,
  );
  const manager = rows.find((row) => row.workflow_id === 'project-manager');
  expect(String(manager?.definition.description)).toMatch(/does not implement product code/i);
});

it('shares one JSON definition source with staging-open-runtime', () => {
  expect(AGENT_HUB_URL).toBe(specsDocument.AGENT_HUB_URL);
  expect(PUBLISHED_AGENT_WORKFLOW_IDS).toEqual(
    specsDocument.specs.map((spec) => spec.workflow_id),
  );
  expect(specsDocument.specs).toHaveLength(7);
});
