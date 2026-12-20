// SPDX-License-Identifier: Apache-2.0
import catalog from './model-catalog.json' with { type: 'json' };

export const modelCatalog = catalog;
export function estimateModelCost(base: string, model: string, input: number | null, output: number | null): number | null {
  if (input === null || output === null || !Number.isSafeInteger(input) || !Number.isSafeInteger(output) || input < 0 || output < 0) return null;
  const rate = catalog.models.find(row => row.base === base.replace(/\/+$/, '') && (row.model === model || (row.family === 'GPT' && /^gpt-5\.4-mini-\d{4}-\d{2}-\d{2}$/.test(model))));
  return rate ? (input * rate.inputUsd + output * rate.outputUsd) / 1_000_000 : null;
}
