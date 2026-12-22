import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { JSDOM } from 'jsdom';
import { act } from 'react';

import { renderCatalogList } from '../index.js';

const resource = {
  catalog: 'community',
  kind: 'agent',
  id: 'reviewer',
  name: 'Reviewer',
  sourceRepository: 'example/team',
  sourceRef: 'pinned',
  path: 'agents/reviewer',
  entry: 'reviewer.agent.md',
};

async function startRouteFixture(root) {
  const fixture = fileURLToPath(
    new URL('../../../server/installations/__tests__/catalog-installation.fixture.js', import.meta.url),
  );
  const child = spawn(process.execPath, [fixture, root], { stdio: ['ignore', 'pipe', 'inherit'] });
  let output = '';
  const baseUrl = await new Promise((resolve, reject) => {
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      output += chunk;
      const match = output.match(/READY (\d+)/);
      if (match) resolve(`http://127.0.0.1:${match[1]}`);
    });
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(`Web route fixture exited before ready (${code}): ${output}`)));
  });
  return { baseUrl, child };
}

async function stopRouteFixture(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  await exited;
}

async function waitForBody(document, expected) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (document.body.textContent.includes(expected)) return;
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
  }
  assert.fail(`Expected Web catalog UI to contain: ${expected}`);
}

test('Web catalog Install reviews then applies through a real loopback route', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-web-catalog-install-'));
  const { baseUrl, child } = await startRouteFixture(root);
  const dom = new JSDOM('<div id="root"></div>');
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const previousActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let reactRoot;
  const fetcher = (url, init) => fetch(new URL(url, baseUrl), init);

  try {
    const { createRoot } = await import('react-dom/client');
    reactRoot = createRoot(dom.window.document.querySelector('#root'));
    await act(async () =>
      reactRoot.render(
        renderCatalogList({
          title: 'Catalogs',
          resources: [resource],
          pluginGroups: [],
          installationScope: 'project',
          fetcher,
          onFilterChange() {},
        }),
      ),
    );
    await act(async () => {
      [...dom.window.document.querySelectorAll('button')].find(({ textContent }) => textContent === 'Install').click();
    });
    await waitForBody(dom.window.document, 'agents/reviewer/reviewer.agent.md');
    assert.match(dom.window.document.body.textContent, /Review Install agent: reviewer/);
    await act(async () => {
      [...dom.window.document.querySelectorAll('button')].find(({ textContent }) => textContent === 'Install').click();
    });
    await waitForBody(dom.window.document, 'Operation completed.');
    assert.equal(
      await readFile(join(root, '.agents/agents/reviewer/reviewer.agent.md'), 'utf8'),
      'installed from Web catalog',
    );
  } finally {
    if (reactRoot) await act(async () => reactRoot.unmount());
    dom.window.close();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousActEnvironment === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    await stopRouteFixture(child);
    await rm(root, { recursive: true, force: true });
  }
});
