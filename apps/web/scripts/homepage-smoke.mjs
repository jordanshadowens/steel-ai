import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { firefox } from 'playwright';

const [url, directory = 'homepage-evidence', ...flags] = process.argv.slice(2);
assert(url, 'Usage: node apps/web/scripts/homepage-smoke.mjs <homepage URL> <evidence directory> [--live]');
const origin = new URL(url).origin;
const evidence = resolve(directory);
const live = flags.includes('--live');
const axeScript = process.env.STEEL_AXE_SCRIPT;
const viewports = [
  ['desktop', 1440, 900],
  ['landscape', 1024, 768],
  ['tablet', 768, 1024],
  ['mobile', 390, 844],
  ['reflow', 320, 640],
];
const guides = new Map([
  ['/blog/support-chat.html', 'Build a support chat agent.'],
  ['/blog/lead-qualification.html', 'Build a lead qualification agent.'],
  ['/blog/document-processing.html', 'Build a document processing agent.'],
]);
const report = { origin, viewports: [], links: [] };
await mkdir(evidence, { recursive: true });

async function audit(page, name, outcome) {
  if (!axeScript) return [];
  if (!await page.evaluate(() => Boolean(window.axe))) {
    await page.addScriptTag({ path: axeScript });
  }
  const result = await page.evaluate(async () => {
    const findings = await window.axe.run({ runOnly: { type: 'tag', values: [
      'wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa',
    ] } });
    return findings.violations.map(({ id, impact, nodes }) => ({
      id, impact, targets: nodes.map(node => node.target),
    }));
  });
  assert.deepEqual(result, [], `${name} ${outcome} WCAG axe findings: ${JSON.stringify(result)}`);
  return result;
}

async function ready(page) {
  let response = await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  // Removing the demo fragment can be a same-document navigation.
  if (!response) response = await page.reload({ waitUntil: 'domcontentloaded' });
  assert(response && (response.ok() || response.status() === 304),
    `Homepage did not load: HTTP ${response?.status() ?? 'none'}`);
  await page.getByRole('heading', { name: 'Learn to build your first AI agent for free.' }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.locator('.workflow-picture img').evaluate(image => image.decode());
}

const browser = await firefox.launch({ headless: true });
const links = new Set();
async function collectLinks(page) {
  for (const link of await page.locator('a[href]').evaluateAll(elements => elements.map(link => link.href))) {
    links.add(link);
  }
}

async function verifyGuide(page, path, width) {
  await page.getByRole('heading', { name: guides.get(path), exact: true }).waitFor();
  assert.equal(new URL(page.url()).pathname, path);
  await page.evaluate(() => document.fonts.ready);
  await page.locator('.blog-cover').evaluate(image => image.decode());
  await page.locator('.blog-test').getByText('Test input', { exact: true }).waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth) <= width + 1,
    `${path}: horizontal overflow at ${width}px`);
}

try {
  for (const [name, width, height] of viewports) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    const errors = [];
    const inferenceRequests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (new URL(request.url()).pathname.includes('/cloud-runtime/')) inferenceRequests.push(request.url());
    });
    await ready(page);
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    for (const label of ['Product', 'Blog', 'Documentation', 'Pricing', 'GitHub']) {
      await nav.getByRole('link', { name: label, exact: true }).waitFor();
    }
    assert.equal(await page.locator('.hero-note').count(), 0);
    assert.deepEqual(await page.locator('.hero-proof a').allTextContents(), ['Public source code', 'Developer quickstart']);
    assert(!(await page.locator('a').allTextContents()).some(label => /[↗→]/u.test(label)));
    for (const image of await page.locator('.article-card img').all()) {
      await image.scrollIntoViewIfNeeded();
      await page.waitForFunction(element => element.complete && element.naturalWidth > 0,
        await image.elementHandle(), { timeout: 15_000 });
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    const metrics = await page.evaluate(() => {
      const bounds = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
      return {
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
        hero: bounds('.hero'),
        heading: bounds('h1'),
        primary: bounds('.hero-actions .btn-primary'),
        preview: bounds('.product-preview'),
        smallTargets: [...document.querySelectorAll('header a, .hero-actions a, .article-card, .plan a')]
          .map(el => ({ label: el.textContent.trim(), box: el.getBoundingClientRect() }))
          .filter(({ box }) => box.width < 24 || box.height < 24).map(({ label }) => label),
      };
    });
    assert(metrics.width <= width + 1, `${name} has horizontal overflow: ${metrics.width}px`);
    assert(metrics.primary.bottom <= height, `${name} primary action should appear within the first screen`);
    assert.deepEqual(metrics.smallTargets, [], `${name} has undersized primary controls`);
    const homepageAxe = await audit(page, name, 'homepage');
    await page.screenshot({ path: join(evidence, `after-${name}.jpg`), fullPage: true, type: 'jpeg', quality: 83 });
    await page.screenshot({ path: join(evidence, `after-${name}-viewport.png`) });

    if (name === 'desktop') {
      await collectLinks(page);
      await page.locator('#blog').screenshot({ path: join(evidence, 'blog-index.png') });
    }
    // The diagram links to the actual project guide and its read-only demo.
    await page.getByRole('link', { name: 'View support workflow' }).click();
    assert.equal(new URL(page.url()).hash, '#product-demo');
    await page.getByRole('link', { name: 'Read the support chat guide', exact: true }).click();
    await verifyGuide(page, '/blog/support-chat.html', width);
    await page.locator('.blog-canvas img').evaluate(image => image.decode());
    const success = await audit(page, name, 'support guide successful demo');
    if (name === 'desktop') {
      await collectLinks(page);
      await page.screenshot({ path: join(evidence, 'support-chat-guide.jpg'), fullPage: true, type: 'jpeg', quality: 83 });
    }
    await page.getByRole('button', { name: 'Failed run' }).click();
    assert.equal(await page.getByRole('button', { name: 'Failed run' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#demo-success').isVisible(), false);
    await page.locator('#demo-failure').getByText('Provider HTTP 429.', { exact: false }).waitFor();
    const failure = await audit(page, name, 'support guide failed demo');
    if (name === 'desktop') {
      await page.locator('.product-preview').screenshot({ path: join(evidence, 'after-failed-demo.png') });
    }
    await page.getByRole('button', { name: 'Successful run' }).click();
    assert.equal(await page.locator('#demo-success').isVisible(), true);
    const guideAxe = {};
    for (const [path, title] of guides) {
      if (path === '/blog/support-chat.html') continue;
      await ready(page);
      await page.getByRole('link', { name: title.slice(0, -1), exact: false }).click();
      await verifyGuide(page, path, width);
      guideAxe[path] = await audit(page, name, title);
      if (name === 'desktop') {
        await collectLinks(page);
        await page.screenshot({ path: join(evidence, path.split('/').pop().replace('.html', '-guide.jpg')), fullPage: true, type: 'jpeg', quality: 83 });
      }
      await page.getByRole('link', { name: 'All project guides', exact: true }).click();
      assert.equal(new URL(page.url()).hash, '#blog');
    }
    assert.deepEqual(inferenceRequests, [], 'The homepage demo made a runtime request');
    assert.deepEqual(errors, [], `${name} page errors`);
    if (name === 'desktop') {
      const keyboardPage = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
      await ready(keyboardPage);
      await keyboardPage.keyboard.press('Tab');
      assert.equal(await keyboardPage.evaluate(() => document.activeElement?.textContent?.trim()), 'Skip to content');
      await keyboardPage.keyboard.press('Enter');
      assert.equal(new URL(keyboardPage.url()).hash, '#main');
      await keyboardPage.close();
    }
    report.viewports.push({ name, width, height, metrics, axe: axeScript ? { homepage: homepageAxe, support: { success, failure }, guides: guideAxe } : null });
    console.log(`${name} passed homepage, project guides, CTA and demo checks${axeScript ? ' with zero axe findings' : ''}`);
    await page.close();
  }

  if (live) {
    const context = await browser.newContext();
    const config = await context.request.get(origin + '/cloud-runtime/api/runtime-config');
    assert(config.ok(), 'Workspace runtime configuration was unavailable');
    const mode = (await config.json()).mode;
    assert(['account', 'local'].includes(mode), `Unexpected runtime mode: ${mode}`);
    const page = await context.newPage();
    const accountOrigin = 'https://steel-web-staging-yl3vqnwyta-uc.a.run.app';
    const workspaces = new Map([
      ['/app/', 'Workflow Creator'],
      ['/app/#/settings?section=ai', 'AI provider'],
      ['/app/#/learn', 'Build your first client agent'],
      ['/app/#/runner', 'Runner'],
      ['/app/#/observability', 'Observability'],
      ['/app/#/models', 'Price a client workflow'],
      ['/app/#/learn?guide=providers', 'Connect an inference server you host'],
    ]);
    for (const link of links) {
      const destination = new URL(link);
      let result = 'passed';
      if (destination.origin === origin && destination.pathname === '/' && destination.hash) {
        await ready(page);
        assert(await page.locator(destination.hash).count(), `Invalid in-page link: ${link}`);
      } else if (destination.origin === origin && guides.has(destination.pathname)) {
        const response = await page.goto(link, { waitUntil: 'domcontentloaded' });
        assert(!response || response.ok() || response.status() === 304, `Guide failed to load: ${link}`);
        await verifyGuide(page, destination.pathname, page.viewportSize().width);
        if (destination.hash) assert(await page.locator(destination.hash).count(), `Invalid guide anchor: ${link}`);
      } else if (destination.origin === origin && destination.pathname === '/blog/support-chat-canvas.png') {
        const response = await context.request.get(link);
        assert(response.ok() && response.headers()['content-type'].startsWith('image/png'), `Canvas image unavailable: ${link}`);
      } else if (destination.hostname === 'github.com') {
        const response = await context.request.get(link, {
          headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 25_000,
        });
        if (response.status() === 429) {
          // GitHub may throttle requests from automated browser sessions.
          // Verify the same public repository or document through its API.
          const [, owner, repo] = destination.pathname.split('/');
          const api = new URL(`https://api.github.com/repos/${owner}/${repo}`);
          const document = destination.pathname.match(/\/blob\/(.+)\/(docs\/.+)$/);
          if (document) {
            api.pathname += `/contents/${document[2]}`;
            api.searchParams.set('ref', document[1]);
          } else {
            assert.equal(destination.pathname, `/${owner}/${repo}`);
          }
          const source = await context.request.get(api.href, { timeout: 25_000 });
          assert(source.ok(), `Public source API returned ${source.status()}: ${link}`);
          const info = await source.json();
          assert(document ? info.type === 'file' : info.private === false,
            `Expected public source was not available: ${link}`);
          result = 'public source verified via API (web host returned HTTP 429)';
        } else {
          assert(response.ok(), `Public documentation link returned ${response.status()}: ${link}`);
        }
      } else if ([origin, accountOrigin].includes(destination.origin) &&
          (destination.pathname === '/signup' || destination.hash === '#/signin')) {
        await ready(page);
        const label = destination.pathname === '/signup' ? 'Build your first agent' : 'Sign in';
        await page.getByRole('link', { name: label, exact: true }).first().click();
        if (destination.pathname === '/signup') await page.waitForURL('**/app/#/signup');
        await page.getByRole('heading', {
          name: destination.pathname === '/signup' ? 'Create your workspace' : 'Open your workspace', exact: true,
        }).waitFor({ timeout: 20_000 });
        const email = page.locator('input[type=email]');
        await email.waitFor();
        await email.fill('invalid-email');
        assert.equal(await email.evaluate(input => input.checkValidity()), false);
        await email.fill('');
        if (destination.pathname === '/signup') {
          await page.getByRole('button', { name: 'Send signup link' }).waitFor();
          await page.screenshot({ path: join(evidence, 'signup-entry.png') });
        }
      } else if (destination.origin === origin && workspaces.has(destination.pathname + destination.hash)) {
        // Each destination starts in a fresh workspace view.
        const workspace = await context.newPage();
        try {
          await workspace.goto(link, { waitUntil: 'domcontentloaded' });
          if (mode === 'local') {
            const expected = workspaces.get(destination.pathname + destination.hash);
            await workspace.getByText(expected, { exact: false }).filter({ visible: true }).first().waitFor({ timeout: 30_000 });
          } else {
            await workspace.getByRole('heading', { name: 'Open your workspace', exact: true }).waitFor({ timeout: 20_000 });
          }
        } finally {
          await workspace.close();
        }
      } else if (destination.origin === origin && destination.pathname === '/' && !destination.hash) {
        await ready(page);
      } else {
        throw new Error('Unexpected homepage destination: ' + link);
      }
      report.links.push({ href: link, result });
      console.log(`Link ${result}: ${link}`);
    }
    await context.close();
  }
} finally {
  await writeFile(join(evidence, 'homepage-smoke.json'), JSON.stringify(report, null, 2) + '\n');
  await browser.close();
}
