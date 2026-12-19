import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const landingRoot = join(webRoot, 'hosting-landing');
const redirectsRoot = join(webRoot, 'hosting-redirects');

it('ships the approved launch landing copy and anchors', () => {
  const html = readFileSync(join(landingRoot, 'index.html'), 'utf8');
  expect(html).toContain('class="landing-v2"');
  expect(html).toContain('hero-brand');
  expect(html).toContain('hero-plane');
  expect(html).toContain('AI workflows you can author, run, and prove.');
  expect(html).toContain('evaluation transactions and production activity');
  expect(html).toContain('not live production telemetry');
  expect(html).toContain('Create workspace');
  expect(html).toContain('See how it works');
  expect(html).toContain('id="how-it-works"');
  expect(html).toContain('id="pricing"');
  expect(html).toContain('BASIC');
  expect(html).toContain('$29.99');
  expect(html).toContain('Open Evaluation');
  expect(html).not.toContain('purple');
});

it('uses the light industrial redesign instead of the navy slab hero', () => {
  const css = readFileSync(join(landingRoot, 'landing.css'), 'utf8');
  expect(css).toContain('body.landing-v2');
  expect(css).toContain('--bg-page: #e6edf5');
  expect(css).toContain('.hero-plane');
  expect(css).toContain('.hero-brand');
  expect(css).not.toContain('--bg-deep: #0b1220');
});

it('routes create-workspace through signup and surfaces into the app shell', () => {
  const script = readFileSync(join(landingRoot, 'landing.js'), 'utf8');
  expect(script).toContain('steel-portal-staging');
  expect(script).toContain("primary: '/signup'");
  expect(script).toContain("observability: '/app/#/observability?view=eval-monitor'");
  expect(script).toContain("designer: '/app/#/designer'");
});

it('keeps the signup bridge on landing-v2 light tokens (control continuity)', () => {
  const html = readFileSync(join(redirectsRoot, 'signup/index.html'), 'utf8');
  expect(html).toContain('color-scheme: light');
  expect(html).toContain('--bg-page: #e6edf5');
  expect(html).toContain('--accent: #1f6fbf');
  expect(html).toContain('Archivo');
  expect(html).toContain('Source Sans 3');
  expect(html).toContain('Skip to content');
  expect(html).toContain('Steel AI');
  expect(html).toContain('Create your workspace');
  expect(html).toContain('role="status"');
  expect(html).toContain('Continue to signup');
  expect(html).toContain("location.replace('/app/#/signup')");
  expect(html).toContain('href="/app/"');
  expect(html).toContain('prefers-reduced-motion');
  expect(html).toContain(':focus-visible');
  expect(html).not.toContain('color-scheme: dark');
  expect(html).not.toContain('--bg: #0b1220');
  expect(html).not.toContain('purple');
});

it('keeps the billing bridge readable with a status and deep link', () => {
  const html = readFileSync(join(redirectsRoot, 'billing/index.html'), 'utf8');
  expect(html).toContain('color-scheme: light');
  expect(html).toContain('Opening workspace billing');
  expect(html).toContain('/app/#/settings?section=billing');
  expect(html).toContain('role="status"');
  expect(html).toContain(':focus-visible');
});
