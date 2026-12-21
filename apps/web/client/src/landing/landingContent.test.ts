import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const landingRoot = join(webRoot, 'hosting-landing');
const redirectsRoot = join(webRoot, 'hosting-redirects');
const html = readFileSync(join(landingRoot, 'index.html'), 'utf8');
const page = () => new DOMParser().parseFromString(html, 'text/html');

it('positions Steel as a client workflow platform with working public navigation', () => {
  const doc = page();
  expect(html).toContain('class="landing-v2"');
  expect(doc.querySelector('h1')?.textContent).toBe('Build AI agents your clients can rely on.');
  expect(doc.querySelector('.hero')?.textContent).toContain('Shadow Runtime');
  expect(doc.querySelector('.hero-note')?.textContent).toContain('No credit card required');
  expect(doc.querySelector('.hero-note')?.textContent).toContain('Bring your own model');
  const nav = [...doc.querySelectorAll('header nav a')];
  expect(nav.map(link => link.textContent?.replace('↗', '').trim())).toEqual([
    'Product', 'Templates', 'Documentation', 'Pricing', 'GitHub',
  ]);
  expect(doc.querySelector('header .sign-in')?.getAttribute('href')).toBe('/app/#/signin');
  expect(doc.querySelector('header .nav-cta')?.getAttribute('href')).toBe('/signup');
  expect(doc.querySelector('.hero-actions .btn-primary')?.getAttribute('href')).toBe('/signup');
  expect(doc.querySelector('.hero-actions .btn-secondary')?.getAttribute('href')).toBe('#product-demo');
  for (const link of doc.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
    expect(doc.getElementById(link.getAttribute('href')!.slice(1)), link.textContent ?? '').not.toBeNull();
  }
});

it('uses Steel’s editorial palette and a real workflow canvas image with accessible alternative text', () => {
  const css = readFileSync(join(landingRoot, 'landing.css'), 'utf8');
  expect(css).toContain('body.landing-v2');
  expect(css).toContain('--paper: #f6f3e9');
  expect(css).toContain('--ink: #19372f');
  expect(css).toContain('Instrument Serif');
  expect(css).toContain('prefers-reduced-motion');
  const image = page().querySelector<HTMLImageElement>('.preview-canvas img')!;
  expect(image.getAttribute('src')).toBe('/landing-workflow.png');
  expect(image.alt).toMatch(/Client request.*Draft the brief.*Project brief/);
  const bytes = readFileSync(join(landingRoot, 'landing-workflow.png'));
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  expect(bytes.readUInt32BE(16)).toBe(Number(image.getAttribute('width')));
  expect(bytes.readUInt32BE(20)).toBe(Number(image.getAttribute('height')));
});

it('labels both simulated outcomes and derives the displayed cost from the existing model reference', () => {
  const doc = page();
  expect(doc.querySelector('.preview-label')?.textContent).toBe('Illustrative demo');
  expect(doc.querySelector('.preview-caption')?.textContent).toContain('sends no inference requests');
  const metrics = [...doc.querySelectorAll('#demo-success .run-metrics dd')].map(row => row.textContent);
  const catalog = JSON.parse(readFileSync(join(webRoot, '../../packages/connector/src/model-catalog.json'), 'utf8'));
  const rate = catalog.models.find((model: { model: string }) => model.model === 'gpt-5.4-mini');
  const cost = (1000 * rate.inputUsd + 250 * rate.outputUsd) / 1_000_000;
  const formatted = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 }).format(cost);
  expect(metrics).toEqual(['1,000', '250', '1.2 s', formatted]);
  expect(doc.querySelector('#demo-failure')?.textContent).toContain('Provider HTTP 429');
});

it('switches the illustrative run state while keeping the initial markup usable', () => {
  document.body.innerHTML = page().body.innerHTML;
  const success = document.getElementById('demo-success')!;
  const failure = document.getElementById('demo-failure')!;
  const controls = document.querySelector<HTMLElement>('[data-demo-controls]')!;
  expect(success.hidden).toBe(false);
  expect(failure.hidden).toBe(true);
  expect(controls.hidden).toBe(true);
  const script = readFileSync(join(landingRoot, 'landing.js'), 'utf8');
  window.eval(script);
  const done = document.querySelector<HTMLButtonElement>('[data-demo-select="success"]')!;
  const failed = document.querySelector<HTMLButtonElement>('[data-demo-select="failure"]')!;
  expect(controls.hidden).toBe(false);
  failed.click();
  expect(success.hidden).toBe(true);
  expect(failure.hidden).toBe(false);
  expect(failed.getAttribute('aria-pressed')).toBe('true');
  expect(done.getAttribute('aria-pressed')).toBe('false');
  done.click();
  expect(success.hidden).toBe(false);
  expect(failure.hidden).toBe(true);
  expect(done.getAttribute('aria-pressed')).toBe('true');
  document.body.replaceChildren();
});

it('sends walkthrough visitors to the existing account staging portal and keeps production signup local', () => {
  const script = readFileSync(join(landingRoot, 'landing.js'), 'utf8');
  const load = (hostname: string) => {
    const doc = page();
    new Function('location', 'document', script)({ hostname }, doc);
    return doc;
  };
  const stage = load('homepage-review---steel-portal-staging-yl3vqnwyta-uc.a.run.app');
  const accountOrigin = 'https://steel-web-staging-yl3vqnwyta-uc.a.run.app';
  expect(stage.querySelector('.nav-cta')?.getAttribute('href')).toBe(accountOrigin + '/signup');
  expect(stage.querySelector('.hero-actions .btn-primary')?.getAttribute('href')).toBe(accountOrigin + '/signup');
  expect(stage.querySelector('.sign-in')?.getAttribute('href')).toBe(accountOrigin + '/app/#/signin');
  expect(stage.querySelector('a[href="/app/#/models"]')).not.toBeNull();
  expect(stage.querySelector('header nav a[href*="/blob/release/tim-production-review/docs/"]')).not.toBeNull();
  const production = load('steelai.dev');
  expect(production.querySelector('.nav-cta')?.getAttribute('href')).toBe('/signup');
  expect(production.querySelector('.sign-in')?.getAttribute('href')).toBe('/app/#/signin');
  expect(production.querySelector('header nav a[href*="/blob/main/docs/"]')).not.toBeNull();
});

it('links only implemented templates, workflow surfaces, SDK and free signup paths', () => {
  const doc = page();
  const examples = [...doc.querySelectorAll('.workflow-example')];
  expect(examples.map(row => row.querySelector('.example-kind')?.textContent)).toEqual([
    'Included starter', 'Project idea', 'Project idea',
  ]);
  expect(examples.map(row => row.querySelector('a')?.getAttribute('href'))).toEqual([
    '/app/#/?lesson=client-intake', '/app/', '/app/',
  ]);
  expect(doc.querySelectorAll('.process-list li')).toHaveLength(5);
  expect(doc.querySelector('pre code')?.textContent).toContain('SteelAgentClient');
  expect(doc.querySelector('pre code')?.textContent).toContain('process.env.STEEL_AGENT_KEY');
  expect(doc.querySelector('pre code')?.textContent).toContain('agent.getRun(run.run_id)');
  for (const href of ['/app/#/settings?section=ai', '/app/#/learn', '/app/#/runner', '/app/#/observability', '/app/#/models']) {
    expect(doc.querySelector(`a[href="${href}"]`), href).not.toBeNull();
  }
  const basic = doc.querySelector('.plan:not(.developer)')!;
  const developer = doc.querySelector('.plan.developer')!;
  expect(basic.textContent).toContain('5,000 standard API requests per month');
  expect(basic.textContent).toContain('60 workspace requests per minute');
  expect(developer.textContent).toContain('$29.99');
  expect(developer.textContent).toContain('100,000 standard workspace API requests per billing cycle');
  expect(developer.textContent).toContain('300 workspace requests per minute');
  expect([...doc.querySelectorAll('.plan a')].map(link => link.getAttribute('href'))).toEqual(['/signup', '/signup']);
  expect(doc.querySelector('.plan-footnote')?.textContent).toContain('Model inference charges are paid separately');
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
