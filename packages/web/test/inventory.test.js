import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createInventoryDirectory } from '@grasdouble/kitia-node-adapters/inventory';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { loadInventory, renderInventory } from '../src/client/inventory/index.js';
import { createInventoryRoute, scanWebInventory } from '../src/server/inventory/index.js';

test('Web inventory keeps scope, filter, rescan, and filtered items in TUI order', () => {
  const output = renderToStaticMarkup(
    renderInventory({
      scope: 'project',
      onScopeChange() {},
      filter: 'alp',
      onFilterChange() {},
      items: ['Alpha skill', 'Beta agent'],
      onRefresh() {},
      state: 'ready',
    }),
  );

  assert.ok(output.indexOf('Inventory') < output.indexOf('Scope'));
  assert.ok(output.indexOf('Scope') < output.indexOf('Filter inventory'));
  assert.ok(output.indexOf('Filter inventory') < output.indexOf('Rescan inventory'));
  assert.ok(output.indexOf('Rescan inventory') < output.indexOf('Alpha skill'));
  assert.ok(!output.includes('Beta agent'));
});
test('mounted Web inventory changes scope and filter and activates rescan', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const scopes = [];
  const filters = [];
  let rescans = 0;
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;

  try {
    const { createRoot } = await import('react-dom/client');
    root = createRoot(dom.window.document.querySelector('#root'));
    await act(async () => {
      root.render(
        renderInventory({
          scope: 'user',
          onScopeChange: (scope) => scopes.push(scope),
          filter: '',
          onFilterChange: (filter) => filters.push(filter),
          scan: async (scope) => ({ scope, items: ['Alpha skill', 'Beta agent'] }),
          items: ['Alpha skill', 'Beta agent'],
          onRefresh: () => (rescans += 1),
          state: 'ready',
        }),
      );
    });
    const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
    const search = dom.window.document.querySelector('input[type="search"]');
    const project = [...dom.window.document.querySelectorAll('input[type="radio"]')].find(
      (input) => input.value === 'project',
    );

    await act(async () => {
      project.click();
      setValue.call(search, 'alp');
      search.dispatchEvent(new dom.window.InputEvent('input', { bubbles: true }));
      dom.window.document.querySelector('button').click();
    });

    assert.deepEqual(scopes, ['project']);
    assert.deepEqual(filters, ['alp']);
    assert.equal(rescans, 1);
  } finally {
    if (root) await act(async () => root.unmount());
    dom.window.close();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
test('Web scope changes rescan the corresponding Project root', async () => {
  const rootPath = await mkdtemp(join(tmpdir(), 'kitia-web-scopes-'));
  const roots = { user: join(rootPath, 'user'), project: join(rootPath, 'project') };
  const dom = new JSDOM('<div id="root"></div>');
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;

  try {
    await mkdir(join(roots.user), { recursive: true });
    await mkdir(join(roots.project, 'project-entry'), { recursive: true });
    const { createRoot } = await import('react-dom/client');
    root = createRoot(dom.window.document.querySelector('#root'));
    const scan = (scope) => scanWebInventory(scope, createInventoryDirectory(), () => roots[scope]);

    await act(async () => {
      root.render(renderInventory({ scope: 'user', scan, filter: '', items: [], state: 'ready' }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    await act(async () => {
      const project = [...dom.window.document.querySelectorAll('input[type="radio"]')].find(
        (input) => input.value === 'project',
      );
      project.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    assert.equal(dom.window.document.querySelector('li')?.textContent, 'project-entry');
  } finally {
    if (root) await act(async () => root.unmount());
    dom.window.close();
    await rm(rootPath, { recursive: true, force: true });
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
test('Web hides a stale Project result after switching to User', async () => {
  let completeProjectScan;
  const projectScan = new Promise((resolve) => (completeProjectScan = resolve));
  const roots = { project: '/server/project', user: '/server/user' };
  const dom = new JSDOM('<div id="root"></div>');
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;

  try {
    const { createRoot } = await import('react-dom/client');
    root = createRoot(dom.window.document.querySelector('#root'));
    const route = createInventoryRoute({
      inventoryDirectory: {
        list(path) {
          return path === roots.project ? projectScan : Promise.resolve([{ name: 'user-only', isDirectory: true }]);
        },
      },
      resolveRoot: (scope) => roots[scope],
    });
    const fetcher = (url) => route(new Request(new URL(url, 'http://kitia.local')));

    await act(async () => {
      root.render(renderInventory({ scope: 'project', scan: (scope) => loadInventory(scope, fetcher), filter: '' }));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    await act(async () => {
      const user = [...dom.window.document.querySelectorAll('input[type="radio"]')].find(
        (input) => input.value === 'user',
      );
      user.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    completeProjectScan([{ name: 'project-only', isDirectory: true }]);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));

    const items = [...dom.window.document.querySelectorAll('li')].map((item) => item.textContent);
    assert.deepEqual(items, ['user-only']);
  } finally {
    if (root) await act(async () => root.unmount());
    dom.window.close();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
test('mounted Web rescan displays a new directory from the selected root', async () => {
  const rootPath = await mkdtemp(join(tmpdir(), 'kitia-web-inventory-'));
  const dom = new JSDOM('<div id="root"></div>');
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;

  try {
    await mkdir(join(rootPath, 'first'));
    const { createRoot } = await import('react-dom/client');
    root = createRoot(dom.window.document.querySelector('#root'));
    const route = createInventoryRoute({
      inventoryDirectory: createInventoryDirectory(),
      resolveRoot: () => rootPath,
    });
    const fetcher = async (url, options) =>
      route
        ? route(new Request(new URL(url, 'http://kitia.local'), options))
        : new Response(JSON.stringify({ error: 'Route not found' }), { status: 404 });
    const scan = (scope) => loadInventory(scope, fetcher);

    await act(async () => {
      root.render(
        renderInventory({
          scope: 'project',
          scan,
          filter: '',
          items: ['first'],
          state: 'ready',
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await mkdir(join(rootPath, 'second'));

    await act(async () => {
      dom.window.document.querySelector('button').click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    assert.ok([...dom.window.document.querySelectorAll('li')].some((item) => item.textContent.includes('second')));
  } finally {
    if (root) await act(async () => root.unmount());
    dom.window.close();
    await rm(rootPath, { recursive: true, force: true });
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
