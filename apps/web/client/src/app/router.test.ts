import { afterEach, expect, it, vi } from 'vitest';
import { parseRoute } from './router';

const originalLocation = window.location.href;
afterEach(() => {
  vi.unstubAllEnvs();
  window.history.replaceState(null, '', originalLocation);
});

it.each(['/app/#/monitoring', '/monitoring'])('opens Data Designer from the retired monitoring URL %s', path => {
  vi.stubEnv('VITE_STEEL_CLOUD', '1');
  window.history.replaceState(null, '', path);
  expect(parseRoute()).toBe('designer');
});

it('continues to route platform observability through its own page', () => {
  vi.stubEnv('VITE_STEEL_CLOUD', '1');
  window.history.replaceState(null, '', '/app/#/observability');
  expect(parseRoute()).toBe('observability');
});
