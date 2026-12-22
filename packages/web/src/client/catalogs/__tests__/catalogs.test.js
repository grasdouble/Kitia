import assert from 'node:assert/strict';
import test from 'node:test';

import { JSDOM } from 'jsdom';
import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { renderCatalogList } from '../index.js';

const props = {
  title: 'Catalogs',
  filter: '',
  onFilterChange() {},
  resources: [
    {
      id: 'skill:alpha',
      name: 'Alpha',
      kind: 'skill',
      catalog: 'core',
      licenseSpdx: 'MIT',
      tags: ['release'],
      status: 'stable',
    },
    {
      id: 'agent:beta',
      name: 'Beta',
      kind: 'agent',
      catalog: 'community',
      licenseSpdx: 'Apache-2.0',
      tags: ['review'],
      status: 'experimental',
    },
    {
      id: 'instruction:gamma',
      name: 'Gamma',
      kind: 'instruction',
      catalog: 'local',
      tags: ['release'],
      status: 'stable',
    },
  ],
  pluginGroups: [{ id: 'plugin:delta', name: 'Delta', offers: [{ client: 'Claude' }, { client: 'Codex' }] }],
  onSelect() {},
};

test('sort by catalog reorders visible results without resetting other facets', () => {
  const html = renderToStaticMarkup(renderCatalogList({ ...props, sort: 'catalog', tagFilter: 'release' }));
  assert.match(html, /Sort by<select[^>]*>.*<option value="catalog" selected="">Catalog<\/option>/);
  assert.doesNotMatch(html, /Beta · agent · community/);
  const sorted = renderToStaticMarkup(renderCatalogList({ ...props, sort: 'catalog' }));
  assert.ok(sorted.indexOf('Beta · agent · community') < sorted.indexOf('Alpha · skill · core'));
});

test('Web catalog adapter renders ordered shared labels and supports native filter and selection', async () => {
  const calls = [];
  const staticHtml = renderToStaticMarkup(renderCatalogList(props));
  assert.ok(staticHtml.indexOf('Alpha · skill · core') < staticHtml.indexOf('Beta · agent · community'));
  assert.ok(staticHtml.indexOf('Beta · agent · community') < staticHtml.indexOf('Gamma · instruction · local'));
  assert.ok(staticHtml.indexOf('Gamma · instruction · local') < staticHtml.indexOf('Delta · plugin · Claude, Codex'));
  assert.match(staticHtml, /<label[^>]*>Filter catalogs<input/);
  assert.match(staticHtml, /Catalog<select/);
  assert.match(staticHtml, /Kind<select/);
  assert.match(staticHtml, /License<select/);
  assert.match(staticHtml, /Tag<select/);
  assert.match(staticHtml, /Status<select/);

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
    await act(async () =>
      root.render(
        renderCatalogList({
          ...props,
          onFilterChange: (value) => calls.push(['filter', value]),
          onCatalogFilterChange: (value) => calls.push(['catalog', value]),
          onKindFilterChange: (value) => calls.push(['kind', value]),
          onLicenseFilterChange: (value) => calls.push(['license', value]),
          onTagFilterChange: (value) => calls.push(['tag', value]),
          onStatusFilterChange: (value) => calls.push(['status', value]),
          onSelect: (id) => calls.push(['select', id]),
          onInstall: (resource) => calls.push(['install', resource.id]),
        }),
      ),
    );
    const search = dom.window.document.querySelector('input[type="search"]');
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
    await act(async () => {
      setter.call(search, 'bet');
      search.dispatchEvent(new dom.window.InputEvent('input', { bubbles: true }));
    });
    await act(async () => dom.window.document.querySelector('button').click());
    await act(async () => {
      [...dom.window.document.querySelectorAll('button')].find(({ textContent }) => textContent === 'Install').click();
    });
    assert.ok(calls.some(([type, value]) => type === 'install' && value === 'agent:beta'));
    assert.deepEqual(
      calls.filter(([type]) => type === 'select'),
      [['select', 'agent:beta']],
    );
    assert.deepEqual(calls, [
      ['filter', 'bet'],
      ['select', 'agent:beta'],
      ['install', 'agent:beta'],
    ]);
    await act(async () => {
      setter.call(search, '');
      search.dispatchEvent(new dom.window.InputEvent('input', { bubbles: true }));
    });
    const [catalog, kind, license, tag, status] = dom.window.document.querySelectorAll('select');
    await act(async () => {
      catalog.value = 'community';
      catalog.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await act(async () => {
      kind.value = 'agent';
      kind.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await act(async () => {
      license.value = 'Apache-2.0';
      license.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await act(async () => {
      tag.value = 'review';
      tag.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await act(async () => {
      status.value = 'experimental';
      status.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    assert.deepEqual(calls, [
      ['filter', 'bet'],
      ['select', 'agent:beta'],
      ['install', 'agent:beta'],
      ['filter', ''],
      ['catalog', 'community'],
      ['kind', 'agent'],
      ['license', 'Apache-2.0'],
      ['tag', 'review'],
      ['status', 'experimental'],
    ]);
    assert.equal(dom.window.document.querySelectorAll('li').length, 1);
    assert.match(dom.window.document.querySelector('li').textContent, /Beta · agent · community/);
    await act(async () => {
      catalog.value = '';
      catalog.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
      kind.value = '';
      kind.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
      license.value = '';
      license.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
      tag.value = 'release';
      tag.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
      status.value = 'stable';
      status.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    assert.equal(dom.window.document.querySelectorAll('li').length, 2);
    assert.ok(!dom.window.document.body.textContent.includes('Beta · agent · community'));
  } finally {
    if (root) await act(async () => root.unmount());
    dom.window.close();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
