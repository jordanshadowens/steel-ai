import { afterEach, expect, it } from 'vitest';
import { parseRoute, routeSearch } from './router';

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

it('maps #/billing and #/settings?section=billing to Settings without VITE_STEEL_CLOUD', () => {
  // vitest define sets VITE_STEEL_CLOUD to '' unless process.env.VITE_STEEL_CLOUD=1.
  expect(import.meta.env.VITE_STEEL_CLOUD).not.toBe('1');

  window.history.replaceState(null, '', '/app/#/billing');
  expect(parseRoute()).toBe('settings');

  window.history.replaceState(null, '', '/app/#/settings?section=billing');
  expect(parseRoute()).toBe('settings');
  expect(routeSearch().get('section')).toBe('billing');
});

it('keeps #/settings on Settings when VITE_STEEL_CLOUD is unset', () => {
  expect(import.meta.env.VITE_STEEL_CLOUD).not.toBe('1');
  window.history.replaceState(null, '', '/app/#/settings');
  expect(parseRoute()).toBe('settings');
});

it('keeps billing aliases on Settings after #/billing normalizes to section=billing', () => {
  expect(import.meta.env.VITE_STEEL_CLOUD).not.toBe('1');
  // useRoute replaceState target must still parse as Settings without the cloud flag.
  window.history.replaceState(null, '', '/app/#/settings?section=billing');
  expect(parseRoute()).toBe('settings');
  expect(routeSearch().get('section')).toBe('billing');
});
