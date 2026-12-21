import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const landingRoot = join(webRoot, 'hosting-landing');
const redirectsRoot = join(webRoot, 'hosting-redirects');

it('ships the beginner client-agent journey and pricing links', () => {
  const html = readFileSync(join(landingRoot, 'index.html'), 'utf8');
  expect(html).toContain('class="landing-v2"');
  expect(html).toContain('Build your first <em>client-ready agent.');
  expect(html).toContain('Practice project');
  expect(html).toContain('Illustrative practice examples');
  expect(html).toContain('/app/#/learn');
  expect(html).toContain('/app/#/models');
  expect(html).toContain('Create workspace');
  expect(html).toContain('Explore the first project');
  expect(html).toContain('id="how-it-works"');
  expect(html).toContain('id="pricing"');
  expect(html).toContain('BASIC');
  expect(html).toContain('$29.99');
  expect(html).toContain('Open observability');
  expect(html).not.toContain('purple');
});

it('uses Steel’s editorial teaching layout', () => {
  const css = readFileSync(join(landingRoot, 'landing.css'), 'utf8');
  expect(css).toContain('body.landing-v2');
  expect(css).toContain('--paper: #f6f3e9');
  expect(css).toContain('.exercise');
  expect(css).toContain('.lesson-list');
});

it('routes create-workspace through signup and surfaces into the app shell', () => {
  const script = readFileSync(join(landingRoot, 'landing.js'), 'utf8');
  expect(script).toContain('steel-portal-staging');
  expect(script).toContain("primary: '/signup'");
  expect(script).toContain("observability: '/app/#/observability'");
  expect(script).toContain("designer: '/app/#/designer'");
});

it('keeps the signup bridge on landing-v2 light tokens (control continuity)', () => {
  const html = readFileSync(join(redirectsRoot, 'signup/index.html'), 'utf8');
  expect(html).toContain('color-scheme: light');
  expect(html).toContain('--bg-page: #f6f3e9');
  expect(html).toContain('--accent: #276253');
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
