import { expect, it } from 'vitest';
import {
  AGENT_HUB_URL,
  PUBLISHED_AGENT_WORKFLOW_IDS,
  publishedAgentWorkflowRows,
} from './agentWorkflowLibrary';

it('publishes the seven Cloud Run agent workflows with stable ids', () => {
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
    expect(row.definition.steps?.length).toBeGreaterThanOrEqual(3);
  }
  const evaluator = rows.find((row) => row.workflow_id === 'evaluator');
  expect(evaluator?.definition.inputs?.some((input) => input.name === 'prUrl' && input.required)).toBe(
    true,
  );
  const manager = rows.find((row) => row.workflow_id === 'project-manager');
  expect(manager?.definition.description).toMatch(/does not implement product code/i);
});
