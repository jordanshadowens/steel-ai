import { describe, expect, it } from 'vitest';
import { availableRefs, runPreflight } from './preflight';
import { blankDefinition } from './adapter';
import type { SkillRow, WorkflowDefinition } from '../api/contracts';

const materialCost: SkillRow = {
  name: 'material_cost',
  version: 2,
  status: 'verified',
  input_params: ['quantity', 'unit_price', 'tax_rate'],
};

function defWithCalc(mapping: Record<string, string>): WorkflowDefinition {
  const def = blankDefinition();
  def.inputs = [{ name: 'weight_lb', type: 'number', required: true }];
  def.steps = [
    {
      step_id: 'scope',
      type: 'input_collection',
      name: 'Scope',
      config: { fields: ['weight_lb'] },
      on_success: 'calc',
    },
    {
      step_id: 'calc',
      type: 'skill_execution',
      name: 'Calc',
      config: {
        skill: { name: 'material_cost', version: 2 },
        inputs_mapping: Object.fromEntries(
          Object.entries(mapping).map(([k, v]) => [k, { from: v }]),
        ),
      },
      on_success: 'end',
    },
  ];
  return def;
}

describe('runPreflight', () => {
  it('checks workspace SQL lookups and their result binding', () => {
    const lookup = {step_id:'read', type:'database_retrieval', on_success:'end',
      config:{managed_sql:{table:'notes', columns:['id','body'], limit:25}}};
    const definition = {...blankDefinition(), steps:[lookup]};
    expect(runPreflight(definition, []).filter(issue => issue.severity === 'error')).toEqual([]);
    expect(availableRefs(definition, 'end').map(item => item.ref)).toContain('read.rows');
    const invalid = {...lookup, config:{managed_sql:{table:'notes', columns:['id','ID'], limit:25}}};
    const loop = {step_id:'repeat', type:'iteration', on_success:'end', config:{over:'items', body:[invalid]}};
    expect(runPreflight({...definition, steps:[loop]}, [])).toContainEqual({
      stepId:'repeat', bodyStepId:'read', severity:'error', message:'List each column once.',
    });
    expect(runPreflight({...definition, steps:[{...lookup, config:{...lookup.config, table:'project'}}]}, [])).toContainEqual({
      stepId:'read', severity:'error', message:'Select one workspace SQL source.',
    });
  });
  it('catches the material_cost param mismatch before execution', () => {
    const issues = runPreflight(
      defWithCalc({
        weight_lb: 'scope.weight_lb',
        waste_pct: 'scope.waste_pct',
        price_per_ton: 'scope.price',
      }),
      [materialCost],
    );
    const errors = issues.filter((i) => i.severity === 'error');
    expect(
      errors.some(
        (e) =>
          e.message.includes('quantity') &&
          e.message.includes('unit_price') &&
          e.message.includes('tax_rate'),
      ),
    ).toBe(true);
    expect(errors.some((e) => e.message.includes('requires those exact parameter names'))).toBe(true);
  });

  it('passes a correctly bound skill', () => {
    const issues = runPreflight(
      defWithCalc({
        quantity: 'scope.weight_lb',
        unit_price: 'scope.weight_lb',
        tax_rate: 'scope.weight_lb',
      }),
      [materialCost],
    );
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('flags empty data sources and unknown refs distinctly', () => {
    const issues = runPreflight(
      defWithCalc({
        quantity: '',
        unit_price: 'nope.field',
        tax_rate: 'scope.weight_lb',
      }),
      [materialCost],
    );
    expect(
      issues.some(
        (i) => i.severity === 'error' && i.message.includes('no data source'),
      ),
    ).toBe(true);
    expect(
      issues.some(
        (i) => i.severity === 'warning' && i.message.includes('does not match a workflow input or an earlier step'),
      ),
    ).toBe(true);
  });

  it('flags unreachable steps without failing', () => {
    const def = blankDefinition();
    def.steps = [
      {
        step_id: 'a',
        type: 'input_collection',
        name: 'A',
        config: {},
        on_success: 'end',
      },
      {
        step_id: 'b',
        type: 'input_collection',
        name: 'B',
        config: {},
        on_success: 'end',
      },
    ];
    const issues = runPreflight(def, []);
    expect(issues).toEqual([
      {
        stepId: 'b',
        severity: 'warning',
        message: 'No route from "a" reaches "b". Connect it to a reachable step.',
      },
    ]);
  });
});

describe('availableRefs', () => {
  it('offers declared inputs and earlier step fields only', () => {
    const def = defWithCalc({});
    const refs = availableRefs(def, 'calc').map((r) => r.ref);
    expect(refs).toContain('weight_lb');
    expect(refs).toContain('scope.weight_lb');
    expect(refs).not.toContain('calc');
  });
});

it('sends missing workflow output sources to Finish', () => {
  const draft = blankDefinition();
  draft.outputs = {
    blank: { from: '' },
    removed: { from: 'deleted.value' },
    step: { from: 'start.item' },
    input: { from: 'item' },
  };
  const issues = runPreflight(draft, []);
  expect(issues).toEqual([
    { stepId: '__end__', outputName: 'blank', severity: 'error', message: 'Output "blank" needs a source.' },
    { stepId: '__end__', outputName: 'removed', severity: 'error', message: 'Output "removed" uses "deleted.value", which no longer points to a step or input.' },
  ]);
});


it('links incomplete loop setup to the loop step', () => {
  const def = blankDefinition();
  def.steps = [{ step_id: 'repeat', type: 'iteration', config: { body: [] } }];
  expect(runPreflight(def, [])).toEqual([
    { stepId: 'repeat', severity: 'error', message: 'Choose a list source for loop "repeat".' },
    { stepId: 'repeat', severity: 'error', message: 'Add at least one step inside loop "repeat".' },
  ]);
});


it('identifies a disconnected step inside its loop', () => {
  const def = blankDefinition();
  def.steps = [{
    step_id: 'repeat',
    type: 'iteration',
    config: { over: 'item', body: [
      { step_id: 'entry', type: 'input_collection', on_success: 'end' },
      { step_id: 'isolated', type: 'output_composition', on_success: 'missing' },
    ] },
  }];
  expect(runPreflight(def, [])).toMatchObject([
    { stepId: 'repeat', bodyStepId: 'isolated', severity: 'error', message: expect.stringContaining('missing') },
    { stepId: 'repeat', bodyStepId: 'isolated', severity: 'warning' },
  ]);
});


it('links loop branch rule errors to the branch inside the loop', () => {
  const def = blankDefinition();
  def.steps = [{
    step_id: 'repeat',
    type: 'iteration',
    config: { over: 'item', body: [{
      step_id: 'branch',
      type: 'conditional_routing',
      config: { rules: [{ when: { ref: '', op: 'exists' }, goto: 'missing' }] },
    }] },
  }];
  expect(runPreflight(def, [])).toMatchObject([
    { stepId: 'repeat', bodyStepId: 'branch', severity: 'error', message: expect.stringContaining('value source') },
    { stepId: 'repeat', bodyStepId: 'branch', severity: 'error', message: expect.stringContaining('missing') },
  ]);
});
