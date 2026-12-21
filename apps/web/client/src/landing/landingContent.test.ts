import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const landingRoot = join(webRoot, 'hosting-landing');
const redirectsRoot = join(webRoot, 'hosting-redirects');
const html = readFileSync(join(landingRoot, 'index.html'), 'utf8');
const page = () => new DOMParser().parseFromString(html, 'text/html');
const blogPage = (slug: string) => new DOMParser().parseFromString(
  readFileSync(join(landingRoot, 'blog', `${slug}.html`), 'utf8'), 'text/html',
);

it('positions Steel as a client workflow platform with working public navigation', () => {
  const doc = page();
  expect(html).toContain('class="landing-v2"');
  expect(doc.querySelector('h1')?.textContent).toBe('Learn to build your first AI agent for free.');
  expect(doc.querySelector('.hero-sub')?.textContent).toBe('Create workflows, test model responses, troubleshoot failures, and understand operating costs before delivering AI solutions to your clients.');
  expect(doc.querySelector('.hero')?.textContent).toContain('Shadow Runtime');
  expect(doc.querySelector('.hero-note')).toBeNull();
  expect(doc.querySelector('.hero')?.textContent).not.toContain('Bring your own model API key');
  expect(doc.querySelector('.hero-proof')?.children).toHaveLength(2);
  expect([...doc.querySelectorAll('.hero-proof a')].map(link => link.textContent)).toEqual([
    'Public source code', 'Developer quickstart',
  ]);
  const nav = [...doc.querySelectorAll('header nav a')];
  expect(nav.map(link => link.textContent?.trim())).toEqual([
    'Product', 'Blog', 'Documentation', 'Pricing', 'GitHub',
  ]);
  expect(nav[1].getAttribute('href')).toBe('#blog');
  expect(doc.querySelector('header .sign-in')?.getAttribute('href')).toBe('/app/#/signin');
  expect(doc.querySelector('header .nav-cta')?.getAttribute('href')).toBe('/signup');
  expect(doc.querySelector('.hero-actions .btn-primary')?.getAttribute('href')).toBe('/signup');
  expect(doc.querySelector('.hero-actions .btn-secondary')?.getAttribute('href')).toBe('#product-demo');
  for (const link of doc.querySelectorAll('a')) expect(link.textContent).not.toMatch(/[↗→]/);
  for (const link of doc.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
    expect(doc.getElementById(link.getAttribute('href')!.slice(1)), link.textContent ?? '').not.toBeNull();
  }
});

it('uses Steel’s editorial palette and a clear support chat workflow picture', () => {
  const css = readFileSync(join(landingRoot, 'landing.css'), 'utf8');
  expect(css).toContain('body.landing-v2');
  expect(css).toContain('--paper: #f6f3e9');
  expect(css).toContain('--ink: #19372f');
  expect(css).toContain('Instrument Serif');
  expect(css).toContain('prefers-reduced-motion');
  const doc = page();
  expect(doc.querySelector('#preview-title')?.textContent).toBe('Support chat workflow');
  expect(doc.querySelector('.workflow-picture figcaption')?.textContent).toContain('Illustrated');
  const image = doc.querySelector<HTMLImageElement>('.workflow-picture img')!;
  expect(image.getAttribute('src')).toBe('/support-chat-workflow.png');
  expect(image.alt).toMatch(/customer asks.*draft a reply.*check your email/i);
  const bytes = readFileSync(join(landingRoot, 'support-chat-workflow.png'));
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  expect(bytes.readUInt32BE(16)).toBe(Number(image.getAttribute('width')));
  expect(bytes.readUInt32BE(20)).toBe(Number(image.getAttribute('height')));
  expect(doc.body.textContent).not.toMatch(/client[- ]intake/i);
  const canvas = blogPage('support-chat').querySelector<HTMLImageElement>('.blog-canvas img')!;
  expect(canvas.alt).toContain('Actual Steel Creator canvas');
  expect(readFileSync(join(landingRoot, canvas.getAttribute('src')!.slice(1))).subarray(1, 4).toString()).toBe('PNG');
});

it('labels both simulated outcomes and derives the displayed cost from the existing model reference', () => {
  const doc = blogPage('support-chat');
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
  document.body.innerHTML = blogPage('support-chat').body.innerHTML;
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
  const load = (hostname: string, doc = page()) => {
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
  const blog = load('steel-portal-staging-yl3vqnwyta-uc.a.run.app', blogPage('support-chat'));
  expect(blog.querySelector('.blog-actions .btn-primary')?.getAttribute('href')).toBe(accountOrigin + '/signup');
  const production = load('steelai.dev');
  expect(production.querySelector('.nav-cta')?.getAttribute('href')).toBe('/signup');
  expect(production.querySelector('.sign-in')?.getAttribute('href')).toBe('/app/#/signin');
  expect(production.querySelector('header nav a[href*="/blob/main/docs/"]')).not.toBeNull();
});

it('links to published blog guides, workflow surfaces, SDK and free signup paths', () => {
  const doc = page();
  const examples = [...doc.querySelectorAll('.workflow-example')];
  const slugs = ['support-chat', 'lead-qualification', 'document-processing'];
  expect(examples).toHaveLength(slugs.length);
  expect(examples.map(row => row.querySelector('a')?.getAttribute('href'))).toEqual([
    '/blog/support-chat.html', '/blog/lead-qualification.html', '/blog/document-processing.html',
  ]);
  for (const [index, slug] of slugs.entries()) {
    const image = examples[index].querySelector('img')!;
    expect(image.getAttribute('src')).toBe(`/blog/${slug}.webp`);
    expect(readFileSync(join(landingRoot, 'blog', `${slug}.webp`)).subarray(8, 12).toString()).toBe('WEBP');
    expect(examples[index].querySelector('p')?.textContent?.length).toBeGreaterThan(35);
    const guide = blogPage(slug);
    expect(guide.querySelector('h1')?.textContent).toContain('agent');
    expect(guide.querySelector('.blog-test pre code')?.textContent).toMatch(/^\{.*\}$/);
    expect(guide.querySelector('.blog-actions a[href="/app/"]')).not.toBeNull();
    expect(guide.querySelector('a[href="/#blog"]')).not.toBeNull();
  }
  expect(doc.querySelectorAll('.process-list li')).toHaveLength(5);
  expect(doc.querySelector('pre code')?.textContent).toContain('SteelAgentClient');
  expect(doc.querySelector('pre code')?.textContent).toContain('process.env.STEEL_AGENT_KEY');
  expect(doc.querySelector('pre code')?.textContent).toContain('agent.getRun(run.run_id)');
  expect(doc.querySelector('pre code')?.textContent).toContain("'support-chat'");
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
