import assert from 'node:assert/strict';
import test from 'node:test';

import { JSDOM } from 'jsdom';
import { act } from 'react';

import { catalogManagementApi, renderCatalogManager } from '../index.js';

const catalog = {
  id: 'alpha',
  name: 'Alpha',
  url: 'https://example.test',
  freshness: 'fresh',
  resourceCount: 3,
  installedCount: 1,
  entries: [{ kind: 'skill', path: 'local' }],
};

test('web catalog manager exposes native search, sort, selection, and per-catalog actions', async () => {
  const calls = [];
  const dom = new JSDOM('<div id="root"></div>');
  const previous = [globalThis.window, globalThis.document, globalThis.IS_REACT_ACT_ENVIRONMENT];
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  try {
    const { createRoot } = await import('react-dom/client');
    root = createRoot(dom.window.document.querySelector('#root'));
    await act(async () =>
      root.render(
        renderCatalogManager({
          catalogs: [catalog],
          onSelect: (id) => calls.push(['select', id]),
          onEdit: () => calls.push(['edit']),
          onRemove: (id) => calls.push(['remove', id]),
          onRefresh: (id) => calls.push(['refresh', id]),
          onAddPreset: () => calls.push(['preset']),
          onImportConfiguration: () => calls.push(['import']),
          onExportConfiguration: () => calls.push(['export']),
        }),
      ),
    );
    const search = dom.window.document.querySelector('input[type="search"]');
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
    await act(async () => {
      setter.call(search, 'alp');
      search.dispatchEvent(new dom.window.InputEvent('input', { bubbles: true }));
    });
    const sort = dom.window.document.querySelector('select');
    await act(async () => {
      sort.value = 'url';
      sort.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    const button = (label) =>
      [...dom.window.document.querySelectorAll('button')].find((item) => item.textContent === label);
    await act(async () => {
      button('Alpha · https://example.test · fresh · 3 resources · 1 installed · 1 custom mappings').click();
      button('Remove').click();
      button('Refresh').click();
      button('Export configuration').click();
    });
    assert.deepEqual(calls, [['select', 'alpha'], ['remove', 'alpha'], ['refresh', 'alpha'], ['export']]);
    const html = dom.window.document.body.textContent;
    const labels = ['Add catalog', 'Add from preset', 'Import configuration', 'Export configuration'];
    assert.ok(labels.every((label, index) => index === 0 || html.indexOf(labels[index - 1]) < html.indexOf(label)));
    assert.match(
      dom.window.document.body.textContent,
      /Alpha · https:\/\/example.test · fresh · 3 resources · 1 installed · 1 custom mappings/,
    );
  } finally {
    if (root) await act(async () => root.unmount());
    dom.window.close();
    if (previous[0] === undefined) delete globalThis.window;
    else globalThis.window = previous[0];
    if (previous[1] === undefined) delete globalThis.document;
    else globalThis.document = previous[1];
    if (previous[2] === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previous[2];
  }
});
test('web catalog management API adds presets and exchanges versioned configuration', async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (path, options = {}) => {
    calls.push([path, options.method ?? 'GET', options.body]);
    return Response.json({ ok: true });
  };
  try {
    assert.deepEqual(await catalogManagementApi.addFromPreset('community'), { ok: true });
    assert.deepEqual(await catalogManagementApi.listPresets(), { ok: true });
    assert.deepEqual(await catalogManagementApi.exportConfiguration(), { ok: true });
    assert.deepEqual(await catalogManagementApi.importConfiguration({ version: 1, catalogs: [] }), { ok: true });
    assert.deepEqual(calls, [
      ['/api/catalog-management/preset', 'POST', JSON.stringify({ id: 'community' })],
      ['/api/catalog-management/presets', 'GET', undefined],
      ['/api/catalog-management/configuration', 'GET', undefined],
      ['/api/catalog-management/configuration', 'POST', JSON.stringify({ version: 1, catalogs: [] })],
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
test('web Custom setup form submits explicit paths for skills, agents, and instructions', async () => {
  const calls = [];
  const dom = new JSDOM('<div id="root"></div>');
  const previous = [globalThis.window, globalThis.document, globalThis.IS_REACT_ACT_ENVIRONMENT];
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  try {
    const { createRoot } = await import('react-dom/client');
    root = createRoot(dom.window.document.querySelector('#root'));
    await act(async () =>
      root.render(renderCatalogManager({ catalogs: [], onAdd: (definition) => calls.push(definition) })),
    );
    const button = (label) =>
      [...dom.window.document.querySelectorAll('button')].find((item) => item.textContent === label);
    await act(async () => button('Add catalog').click());
    const setInput = async (label, value) => {
      const field = [...dom.window.document.querySelectorAll('label')]
        .find((item) => item.textContent.includes(label))
        ?.querySelector('input,select');
      assert.ok(field, `missing ${label} field`);
      await act(async () => {
        const prototype =
          field instanceof dom.window.HTMLSelectElement
            ? dom.window.HTMLSelectElement.prototype
            : field instanceof dom.window.HTMLTextAreaElement
              ? dom.window.HTMLTextAreaElement.prototype
              : dom.window.HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, 'value').set.call(field, value);
        field.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
        field.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
      });
    };
    await setInput('Catalog ID', 'custom-source');
    await setInput('Catalog name', 'Custom source');
    await setInput('Repository URL', 'https://github.com/example/custom');
    await setInput('Setup', 'custom');
    await setInput('Skill paths', 'skills');
    await setInput('Agent paths', 'agents');
    await setInput('Instruction paths', 'instructions');
    await act(async () => button('Save catalog').click());
    assert.deepEqual(calls, [
      {
        id: 'custom-source',
        name: 'Custom source',
        url: 'https://github.com/example/custom',
        setup: 'custom',
        mappings: { skill: 'skills', agent: 'agents', instruction: 'instructions' },
      },
    ]);
  } finally {
    if (root) await act(async () => root.unmount());
    dom.window.close();
    if (previous[0] === undefined) delete globalThis.window;
    else globalThis.window = previous[0];
    if (previous[1] === undefined) delete globalThis.document;
    else globalThis.document = previous[1];
    if (previous[2] === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previous[2];
  }
});

test('web preset selector submits the chosen preset ID', async () => {
  const calls = [];
  const dom = new JSDOM('<div id="root"></div>');
  const previous = [globalThis.window, globalThis.document, globalThis.IS_REACT_ACT_ENVIRONMENT];
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  try {
    const { createRoot } = await import('react-dom/client');
    root = createRoot(dom.window.document.querySelector('#root'));
    await act(async () =>
      root.render(
        renderCatalogManager({
          catalogs: [],
          presets: [
            { id: 'first', name: 'First', url: 'https://github.com/example/first' },
            { id: 'second', name: 'Second', url: 'https://github.com/example/second' },
          ],
          onAddPreset: (id) => calls.push(id),
        }),
      ),
    );
    const button = (label) =>
      [...dom.window.document.querySelectorAll('button')].find((item) => item.textContent === label);
    await act(async () => button('Add from preset').click());
    const preset = [...dom.window.document.querySelectorAll('select')].find(
      (item) => item.getAttribute('aria-label') === 'Catalog preset',
    );
    assert.ok(preset);
    await act(async () => {
      preset.value = 'second';
      preset.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await act(async () => button('Use preset').click());
    assert.deepEqual(calls, ['second']);
  } finally {
    if (root) await act(async () => root.unmount());
    dom.window.close();
    if (previous[0] === undefined) delete globalThis.window;
    else globalThis.window = previous[0];
    if (previous[1] === undefined) delete globalThis.document;
    else globalThis.document = previous[1];
    if (previous[2] === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previous[2];
  }
});
test('web preset selector loads built-in presets from the same-origin server', async () => {
  const calls = [];
  const requests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (path) => {
    requests.push(path);
    return Response.json([{ id: 'anthropics', name: 'Anthropics' }]);
  };
  const dom = new JSDOM('<div id="root"></div>');
  const previous = [globalThis.window, globalThis.document, globalThis.IS_REACT_ACT_ENVIRONMENT];
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  try {
    const { createRoot } = await import('react-dom/client');
    root = createRoot(dom.window.document.querySelector('#root'));
    await act(async () => root.render(renderCatalogManager({ catalogs: [], onAddPreset: (id) => calls.push(id) })));
    const button = [...dom.window.document.querySelectorAll('button')].find(
      (item) => item.textContent === 'Add from preset',
    );
    await act(async () => {
      button.click();
      await new Promise((resolve) => setImmediate(resolve));
    });
    const select = dom.window.document.querySelector('select[aria-label="Catalog preset"]');
    assert.ok(select);
    assert.ok([...select.options].some((option) => option.value === 'anthropics'));
    const usePreset = [...dom.window.document.querySelectorAll('button')].find(
      (item) => item.textContent === 'Use preset',
    );
    await act(async () => usePreset.click());
    assert.deepEqual(calls, ['anthropics']);
    assert.deepEqual(requests, ['/api/catalog-management/presets']);
  } finally {
    globalThis.fetch = originalFetch;
    if (root) await act(async () => root.unmount());
    dom.window.close();
    if (previous[0] === undefined) delete globalThis.window;
    else globalThis.window = previous[0];
    if (previous[1] === undefined) delete globalThis.document;
    else globalThis.document = previous[1];
    if (previous[2] === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previous[2];
  }
});
test('web configuration import submits the chosen catalogs and lists what the import did', async () => {
  const calls = [];
  const dom = new JSDOM('<div id="root"></div>');
  const previous = [globalThis.window, globalThis.document, globalThis.IS_REACT_ACT_ENVIRONMENT];
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  try {
    const { createRoot } = await import('react-dom/client');
    root = createRoot(dom.window.document.querySelector('#root'));
    await act(async () =>
      root.render(
        renderCatalogManager({
          catalogs: [{ id: 'existing', name: 'Existing', url: 'https://github.com/example/existing' }],
          onImportConfiguration: (configuration) => {
            calls.push(configuration);
            return {
              added: ['New'],
              ignored: [{ name: 'Existing', reason: 'Catalog name already exists.' }],
              refreshed: [],
              refreshFailures: [{ name: 'New', message: 'Repository not found' }],
            };
          },
        }),
      ),
    );
    const button = (label) =>
      [...dom.window.document.querySelectorAll('button')].find((item) => item.textContent === label);
    await act(async () => button('Import configuration').click());
    const textarea = [...dom.window.document.querySelectorAll('textarea')].find((item) =>
      item.labels?.[0]?.textContent.includes('Catalog configuration JSON'),
    );
    assert.ok(textarea);
    const config = {
      catalog_version: 1,
      sources: [
        { name: 'Existing', repository: 'https://github.com/example/other' },
        { name: 'Skipped', repository: 'https://github.com/example/skipped' },
        {
          name: 'New',
          repository: 'https://github.com/example/new',
          mode: 'custom',
          entries: [{ kind: 'skill', path: 'catalog/skills' }],
        },
      ],
    };
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value').set.call(
        textarea,
        JSON.stringify(config),
      );
      textarea.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await act(async () => button('Review import').click());
    const choices = [...dom.window.document.querySelectorAll('input[type="checkbox"]')];
    assert.equal(choices.length, 3);
    assert.equal(choices[0].disabled, true);
    assert.equal(choices[0].checked, false);
    assert.equal(choices[2].checked, true);
    assert.match(dom.window.document.body.textContent, /New · https:\/\/github\.com\/example\/new/);
    await act(async () => choices[1].click());
    await act(async () => button('Import selected catalogs').click());
    await act(async () => new Promise((resolve) => setImmediate(resolve)));
    // The already configured catalog is sent along, so that the import reports why it was ignored.
    assert.deepEqual(calls, [{ catalog_version: 1, sources: [config.sources[0], config.sources[2]] }]);
    const result = dom.window.document.body.textContent;
    assert.match(result, /Imported 1, ignored 1, refreshed 0, refresh failed 1\./);
    assert.match(result, /Added \(1\): New/);
    assert.match(result, /Existing: Catalog name already exists\./);
    assert.match(result, /New: Repository not found/);
  } finally {
    if (root) await act(async () => root.unmount());
    dom.window.close();
    if (previous[0] === undefined) delete globalThis.window;
    else globalThis.window = previous[0];
    if (previous[1] === undefined) delete globalThis.document;
    else globalThis.document = previous[1];
    if (previous[2] === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previous[2];
  }
});
test('web editor loads existing Custom mappings and saves an in-place change', async () => {
  const calls = [];
  const dom = new JSDOM('<div id="root"></div>');
  const previous = [globalThis.window, globalThis.document, globalThis.IS_REACT_ACT_ENVIRONMENT];
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  try {
    const { createRoot } = await import('react-dom/client');
    root = createRoot(dom.window.document.querySelector('#root'));
    await act(async () =>
      root.render(
        renderCatalogManager({
          catalogs: [
            {
              id: 'legacy-id',
              name: 'Existing Custom',
              url: 'https://github.com/example/existing',
              setup: 'custom',
              entries: [
                { kind: 'skill', path: 'skills' },
                { kind: 'agent', path: 'agents' },
                { kind: 'instruction', path: 'instructions' },
              ],
            },
          ],
          onEdit: (id, changes) => calls.push({ id, changes }),
        }),
      ),
    );
    const button = (label) =>
      [...dom.window.document.querySelectorAll('button')].find((item) => item.textContent === label);
    await act(async () => button('Edit').click());
    const skill = [...dom.window.document.querySelectorAll('label')]
      .find((item) => item.textContent.includes('Skill paths'))
      ?.querySelector('input');
    assert.equal(skill?.value, 'skills');
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(skill, 'new-skills');
      skill.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await act(async () => button('Save changes').click());
    assert.deepEqual(calls, [
      {
        id: 'legacy-id',
        changes: {
          id: 'legacy-id',
          name: 'Existing Custom',
          url: 'https://github.com/example/existing',
          setup: 'custom',
          mappings: { skill: 'new-skills', agent: 'agents', instruction: 'instructions' },
        },
      },
    ]);
  } finally {
    if (root) await act(async () => root.unmount());
    dom.window.close();
    if (previous[0] === undefined) delete globalThis.window;
    else globalThis.window = previous[0];
    if (previous[1] === undefined) delete globalThis.document;
    else globalThis.document = previous[1];
    if (previous[2] === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previous[2];
  }
});
test('web export offers JSON download and reports clipboard failure without hiding the file', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const previous = [globalThis.window, globalThis.document, globalThis.navigator, globalThis.IS_REACT_ACT_ENVIRONMENT];
  const copied = [];
  Object.defineProperty(dom.window.navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async (text) => {
        copied.push(text);
        throw new Error('clipboard denied');
      },
    },
  });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  try {
    const { createRoot } = await import('react-dom/client');
    root = createRoot(dom.window.document.querySelector('#root'));
    await act(async () =>
      root.render(
        renderCatalogManager({
          catalogs: [],
          onExportConfiguration: () => ({
            catalog_version: 1,
            sources: [{ name: 'One', repository: 'https://github.com/example/one' }],
          }),
        }),
      ),
    );
    const button = (label) =>
      [...dom.window.document.querySelectorAll('button')].find((item) => item.textContent === label);
    await act(async () => button('Export configuration').click());
    await act(async () => new Promise((resolve) => setImmediate(resolve)));
    const exported = dom.window.document.querySelector('textarea[aria-label="Exported catalog JSON"]');
    assert.ok(exported?.value.includes('"repository": "https://github.com/example/one"'));
    const download = dom.window.document.querySelector('a[download="catalog-configuration.json"]');
    assert.ok(download?.href.startsWith('data:application/json'));
    await act(async () => button('Copy JSON').click());
    assert.match(dom.window.document.body.textContent, /Clipboard unavailable/);
    assert.deepEqual(copied, [exported.value]);
    assert.ok(dom.window.document.querySelector('a[download="catalog-configuration.json"]'));
  } finally {
    if (root) await act(async () => root.unmount());
    dom.window.close();
    if (previous[0] === undefined) delete globalThis.window;
    else globalThis.window = previous[0];
    if (previous[1] === undefined) delete globalThis.document;
    else globalThis.document = previous[1];
    if (previous[2] === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, 'navigator', { configurable: true, value: previous[2] });
    if (previous[3] === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previous[3];
  }
});
