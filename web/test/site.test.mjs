import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { preview } from 'vite';

// The built site in a real browser. `pnpm run test:site` builds it first.

const require = createRequire(import.meta.url);
const { launchBrowser, openTerminal } = require('@grasdouble/kitia/scripts/browser-terminal.js');

const measurement = 'patoune.grasdouble.fr';
const server = await preview({
  configFile: fileURLToPath(new URL('../vite.config.mts', import.meta.url)),
  logLevel: 'silent',
  preview: { host: '127.0.0.1', port: 0 },
});
after(() => server.close());
const address = (path) => new URL(path, server.resolvedUrls.local[0]);

// A browser that reaches nothing but the site. `requests` lists what was asked elsewhere, except for the audience
// measurement script.
async function visitor(t) {
  const context = await launchBrowser(t);
  const requests = [];
  await context.route(
    ({ hostname }) => hostname !== '127.0.0.1',
    (route) => {
      const { hostname, href } = new URL(route.request().url());
      if (hostname !== measurement) requests.push(href);
      return route.fulfill({ body: '' });
    },
  );
  return { context, requests };
}

test('every page loads the audience measurement and offers its privacy window', async (t) => {
  const { context, requests } = await visitor(t);
  for (const path of ['/', '/changelog/', '/demo', '/docs/']) {
    const page = await context.newPage();
    await page.goto(address(path).href);
    await page.locator('footer [data-patoune-privacy]').waitFor({ timeout: 5000 });
    const script = page.locator('script[src="https://patoune.grasdouble.fr/patoune.js"]');
    assert.equal(await script.getAttribute('data-site'), 'kitia', path);
    await page.close();
  }
  assert.deepEqual(requests, [], 'nothing else is asked outside the site');
});

async function demo(t) {
  const { context, requests } = await visitor(t);
  const terminal = await openTerminal(context, address('/demo'));
  // Without a transition, a click lands where the text was found.
  await terminal.page.emulateMedia({ reducedMotion: 'reduce' });
  await terminal.wait('INSTALLED RESOURCES');
  await terminal.page.getByRole('button', { name: 'Focus terminal' }).click();
  // A click reaches nothing outside the window, and the fonts of the system decide how far down the terminal starts.
  await terminal.page.locator('.xterm').evaluate((element) => element.scrollIntoView({ block: 'end' }));
  // The terminal underlines what it can open with dashes.
  const links = () => terminal.page.locator('.xterm-rows .xterm-underline-5').allTextContents();
  const deadLinks = [];
  // Each step is a key, a list of keys, or a text to click after `click:`, then the text that the screen shows after it.
  const follow = async (steps) => {
    for (const [action, expected, without] of steps) {
      if (typeof action === 'string' && action.startsWith('click:'))
        await terminal.click(action.slice('click:'.length));
      else await terminal.press(...[action].flat());
      await terminal.wait(expected, without);
      deadLinks.push(...(await links()).filter((text) => /grasdouble|demo-/.test(text)));
    }
  };
  const settled = () => {
    assert.deepEqual(deadLinks, [], 'no sample repository exists');
    assert.deepEqual(terminal.failures, []);
    assert.deepEqual(requests, []);
  };
  return { ...terminal, links, follow, settled };
}

test('the demo installs, inspects, updates and removes sample resources, and says that they are samples', async (t) => {
  const { page, follow, settled } = await demo(t);
  await page.getByText('Nothing real happens here.').waitFor();
  await follow([
    ['click:code-review', 'Update resource'],
    ['Shift+U', 'user: Updated Toolkit catalog skill: code-review', 'LOADING'],
    ['Delete', 'CONFIRM UNINSTALL'],
    ['y', '2 results', 'CONFIRM UNINSTALL'],
    ['click:local-notes', 'Sample skill that Kitia did not'],
    ['Delete', 'CONFIRM REMOVE'],
    ['y', 'CONFIRM PERMANENT REMOVAL'],
    ['y', '1 results', 'CONFIRM'],
    ['a', 'ADD FROM CATALOG'],
    [
      'Enter',
      ['INSTALL OPTIONS', 'Target: Demo home (only in this page)', 'This demo runs no audit'],
      'Kitia audits the pinned source before',
    ],
    ['click:VALIDATE', ['CONFIRM INSTALL', 'This demo runs no audit'], 'safeguards apply'],
    ['y', /* installed in both scopes */ 'both', 'INSTALLING'],
    ['p', ['SOURCE TREE · testing/', 'Skipped the audit: the demo runs none']],
    ['Escape', 'ADD FROM CATALOG', 'SOURCE TREE'],
    ['v', 'Select a commit, then choose the installation scope.'],
    ['Escape', 'ADD FROM CATALOG', 'Select a commit'],
    ['Escape', 'INSTALLED RESOURCES'],
    ['2', 'typescript'],
    ['click:  testing', 'Write focused tests for what a'],
    ['v', 'Select a commit to update'],
    ['Enter', 'CONFIRM UPDATE'],
    ['y', 'LOCAL CONFLICT'],
    ['y', '0 warning(s)', 'LOCAL CONFLICT'],
  ]);
  settled();
});

test('the demo proposes a local change without sending anything', async (t) => {
  const { follow, settled } = await demo(t);
  await follow([
    ['2', 'typescript'],
    ['click:  testing', 'Write focused tests for what a'],
    ['click:│ Propose local', 'Choose what to publish'],
    ['click:REVIEW FILES', '+Name a test after the behavior it protects.'],
    ['click:CONTINUE', 'Confirm publication'],
    ['click:CREATE PR', 'Demo only: no pull request was created, and nothing was sent.'],
    ['click:CLOSE', 'INSTALLED RESOURCES'],
    ['1', 'local-notes'],
    ['click:│ Contribute', '.agents/skills/local-notes/SKILL.md'],
    ['click:REVIEW FILES', 'skills/local-notes/SKILL.md'],
    ['click:CONTINUE', 'Confirm publication'],
    ['click:CREATE PR', 'Demo only: no pull request was created, and nothing was sent.'],
  ]);
  settled();
});

test('the demo manages sample catalogs, and copies their configuration', async (t) => {
  const { page, follow, settled } = await demo(t);
  await follow([
    ['g', 'OUTDATED'],
    ['Shift+R', 'Refreshed 2 catalogs · 7 resources indexed.'],
    ['Enter', 'UP TO DATE', 'OUTDATED'],
    ['p', 'Anthropics'],
    ['Enter', 'Catalog added: Anthropics · 2 resources indexed.'],
    ['Enter', 'CONNECTED CATALOGS 3', 'Catalog added'],
    ['x', 'EXPORT CATALOGS'],
    ['Enter', 'Configuration copied to clipboard.'],
    ['Enter', 'CONNECTED CATALOGS 3', 'EXPORT CATALOGS'],
  ]);
  const { sources } = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  assert.deepEqual(
    sources.map(({ name }) => name),
    ['Toolkit', 'Team', 'Anthropics'],
  );
  await follow([
    ['Delete', 'Anthropics (https://github.com/anthropics/skills)'],
    [['ArrowDown', 'ArrowDown', 'Enter'], 'Remove catalog Anthropics?'],
    ['y', 'Removed catalog Anthropics.'],
    ['Enter', 'CONNECTED CATALOGS 2', 'Removed catalog'],
    ['Shift+I', 'CTRL+S REVIEW'],
    // What the export has copied.
    ['ControlOrMeta+V', '"entries": []'],
    ['Control+S', 'Choose which catalogs to import'],
    ['Control+S', 'Imported 1, ignored 0'],
    ['Enter', 'CONNECTED CATALOGS 3'],
  ]);
  settled();
});

test('the demo changes the plugins of sample clients, and says that no client was started', async (t) => {
  const { follow, settled } = await demo(t);
  await follow([
    ['m', 'docs-kit@demo-team [claude]'],
    ['Enter', 'MANAGE PLUGIN'],
    ['click:REVIEW', 'CONFIRM UPDATE'],
    ['y', 'Demo only: Claude Code was not started.'],
    ['Enter', 'PLUGINS', 'PLUGIN ACTION'],
    ['a', 'MARKETPLACE OFFERS'],
    ['p', 'SOURCE TREE · demo-team/plugins/release-kit/'],
    ['Escape', 'MARKETPLACE OFFERS', 'SOURCE TREE'],
    ['Enter', 'Choose a client'],
    ['Enter', 'Choose install scope'],
    ['Enter', 'CONFIRM INSTALL'],
    ['y', 'Demo only: Claude Code was not started.'],
    ['Escape', 'MARKETPLACE OFFERS', 'ACTION COMPLETE'],
    ['Escape', 'release-kit@demo-team [claude]'],
    ['g', 'MANAGE MARKETPLACES'],
    ['Shift++', 'REGISTER MARKETPLACE'],
    ['Space', 'Continue to review'],
    [['ArrowDown', 'Enter'], 'CONFIRM REGISTRATION'],
    ['y', 'Oh My Pi — Registered: Demo only: Oh My Pi was not started.'],
  ]);
  settled();
});

test('the demo copies the selected text, and only links to a repository that exists, after a question', async (t) => {
  const { page, press, locate, lines, links, select, wait, follow, settled } = await demo(t);
  await follow([['click:code-review', '›  code-review']]);
  await select('code-review');
  await press('Control+C');
  await page.waitForFunction(async () => (await navigator.clipboard.readText()) === 'code-review');
  const clickSource = async (selected, address) => {
    // The details have as many pages as the fonts of the system make of them.
    for (let count = 0; count < 20 && !(await lines()).join('\n').includes(address); count += 1) {
      await press('PageDown');
      await wait(selected);
    }
    const { left, y } = await locate(address);
    // The terminal looks for a link in each cell that the pointer enters.
    await page.mouse.move(left + 40, y);
    await page.mouse.move(left + 6, y);
    await page.mouse.down();
    await page.mouse.up();
  };
  const question = page.getByRole('dialog', { name: 'Open a link' });
  await clickSource('›  code-review', 'https://github.com/grasdouble/');
  await wait('›  code-review');
  assert.deepEqual(await links(), []);
  assert.equal(await question.count(), 0);

  await follow([
    ['g', 'OUTDATED'],
    ['p', 'Anthropics'],
    ['Enter', 'Catalog added: Anthropics'],
    ['Enter', 'CONNECTED CATALOGS 3', 'Catalog added'],
    ['Escape', 'INSTALLED RESOURCES'],
    ['a', 'ADD FROM CATALOG'],
    ['click:  sample-skill', '›  sample-skill'],
    ['Enter', 'INSTALL OPTIONS'],
    ['click:VALIDATE', 'CONFIRM INSTALL'],
    ['y', '3 managed · 1 unmanaged', 'LOADING'],
    ['Escape', 'INSTALLED RESOURCES'],
    ['click:  sample-skill', '›  sample-skill'],
  ]);
  await clickSource('›  sample-skill', 'https://github.com/anthropics/');
  await question.getByText('https://github.com/anthropics/skills').waitFor();
  await question.getByRole('button', { name: 'Cancel' }).click();
  await press('2');
  await wait('typescript');
  settled();
});

test('leaving the dashboard or resetting the demo starts again from the first samples', async (t) => {
  const { page, press, follow, wait, settled } = await demo(t);
  await follow([
    ['click:local-notes', 'Sample skill that Kitia did not'],
    ['Delete', 'CONFIRM REMOVE'],
    ['y', 'CONFIRM PERMANENT REMOVAL'],
    ['y', '2 results', 'CONFIRM'],
  ]);
  await press('q');
  await page.getByRole('heading', { name: 'Session ended.' }).waitFor();
  assert.equal(await page.locator('.xterm').count(), 0);
  await page.getByRole('button', { name: 'Restart terminal' }).click();
  await wait('3 results');
  for (let count = 0; count < 3; count += 1) await page.getByRole('button', { name: 'Reset demo' }).click();
  await wait('3 results');
  assert.equal(await page.locator('.xterm').count(), 1);
  await page.getByRole('button', { name: 'Send Down arrow to terminal' }).click();
  await wait('Turn a request into a small plan');
  await page.getByRole('link', { name: 'Go to the home page' }).click();
  await page.getByRole('heading', { level: 1, name: /Find and manage/ }).waitFor();
  assert.equal(await page.locator('.xterm').count(), 0);
  settled();
});

test('a small screen gets a picture instead of the terminal, and a larger window the demo, which it keeps', async (t) => {
  const { context, requests } = await visitor(t);
  const page = await context.newPage();
  const scripts = [];
  page.on('request', (request) => scripts.push(new URL(request.url()).pathname));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(address('/demo').href);
  await page.getByText('This screen is too small for the live demo.').waitFor();
  const picture = page.getByRole('img', { name: /terminal dashboard/ });
  await picture.scrollIntoViewIfNeeded();
  assert.ok(await picture.evaluate((image) => image.decode().then(() => image.naturalWidth > 0)));
  assert.equal(
    scripts.some((path) => path.includes('browserTerminal')),
    false,
    'the terminal is not downloaded',
  );
  assert.equal(await page.locator('.xterm').count(), 0);

  const font = () => page.locator('.xterm-rows').evaluate((rows) => getComputedStyle(rows).fontSize);
  const text = () => page.locator('.xterm-rows').innerText();
  await page.setViewportSize({ width: 768, height: 1000 });
  await page.locator('.xterm-rows', { hasText: 'INSTALLED RESOURCES' }).waitFor();
  assert.equal(await font(), '8px', 'the smallest page with a terminal has just enough room for the dashboard');
  assert.doesNotMatch(await text(), /too small/);
  await page.getByRole('button', { name: 'Focus terminal' }).click();
  await page.keyboard.press('2');
  await page.locator('.xterm-rows', { hasText: 'typescript' }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText('This screen is too small for the live demo.').waitFor();
  assert.equal(await page.locator('.xterm').isVisible(), false);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('.xterm').waitFor();
  assert.match(await text(), /typescript/);
  assert.deepEqual(requests, []);
});

for (const [device, viewport] of [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844 }],
])
  test(`every page shows its text and its pictures on a ${device}, without scrolling sideways`, async (t) => {
    const { context, requests } = await visitor(t);
    const page = await context.newPage();
    const failures = [];
    page.on('pageerror', ({ message }) => failures.push(message));
    page.on('console', (message) => message.type() === 'error' && failures.push(message.text()));
    await page.setViewportSize(viewport);
    for (const path of ['/', '/demo', '/docs', '/changelog']) {
      await page.goto(address(path).href);
      await page.getByRole('heading', { level: 1 }).waitFor();
      const [scrolled, broken, icon] = await page.evaluate(async () => {
        const { documentElement: root, images } = document;
        const pictures = [...images].map((image) => {
          image.loading = 'eager';
          return image.decode().then(
            () => [],
            () => [image.src],
          );
        });
        const drawing = document.querySelector('link[rel=icon]').href;
        const type = (await fetch(drawing)).headers.get('content-type');
        return [root.scrollWidth - root.clientWidth, (await Promise.all(pictures)).flat(), type];
      });
      assert.deepEqual([path, scrolled, broken, icon], [path, 0, [], 'image/svg+xml']);
    }
    assert.deepEqual(failures, []);
    assert.deepEqual(requests, []);
  });
