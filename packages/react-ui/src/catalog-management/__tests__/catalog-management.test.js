import assert from 'node:assert/strict';
import test from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { createCatalogManager } from '../index.js';

const component = createCatalogManager({
  Section: 'section',
  Heading: 'h1',
  Search: ({ value }) => createElement('label', null, `Search ${value}`),
  Sort: ({ value }) => createElement('p', null, `Sort ${value}`),
  Actions: ({ children }) => createElement('nav', null, children),
  CatalogLayout: ({ children }) => createElement('main', { className: 'catalog-columns' }, children),
  List: ({ children }) => createElement('ul', null, children),
  Option: ({ label }) => createElement('li', null, label),
  Details: ({ title, children }) => createElement('aside', null, title, children),
  Detail: ({ label, value }) => createElement('p', null, `${label}: ${value}`),
  Action: ({ label }) => createElement('button', null, label),
});
const catalogs = [
  {
    id: 'z',
    name: 'Zulu',
    url: 'https://z',
    freshness: 'stale',
    resourceCount: 4,
    installedCount: 2,
    entries: [
      { kind: 'skill', path: 'my-skill' },
      { kind: 'skill', path: 'other-skill' },
    ],
  },
  {
    id: 'a',
    name: 'Alpha',
    url: 'https://a',
    unavailable: true,
    error: 'offline',
    resourceCount: 0,
    installedCount: 0,
  },
];

test('shared catalog manager orders information, keeps unavailable distinct, and places controls before details', () => {
  const html = renderToStaticMarkup(createElement(component, { catalogs, selectedId: 'z' }));
  assert.ok(html.indexOf('Alpha · https://a · Unavailable: offline') < html.indexOf('Zulu · https://z · stale'));
  assert.ok(html.indexOf('Search') < html.indexOf('Add catalog'));
  assert.ok(html.indexOf('Add catalog') < html.indexOf('Zulu · https://z'));
  assert.ok(html.includes('4 resources · 2 installed · 2 custom mappings'));
  assert.ok(html.includes('Details') && html.includes('my-skill'));
});
test('shared catalog manager groups the connected list and selected details into a layout', () => {
  const html = renderToStaticMarkup(createElement(component, { catalogs, selectedId: 'z' }));
  assert.match(html, /<main class="catalog-columns">.*<ul>.*<aside>Details/s);
});

test('shared catalog manager filters by query without converting unavailable catalogs into empty status', () => {
  const html = renderToStaticMarkup(createElement(component, { catalogs, query: 'zulu' }));
  assert.ok(html.includes('Zulu'));
  assert.ok(!html.includes('Alpha'));
});
test('shared catalog manager searches names and repositories, not internal identifiers', () => {
  const html = renderToStaticMarkup(
    createElement(component, { catalogs: [{ ...catalogs[0], id: 'c0ffee' }], query: 'ffee' }),
  );
  assert.ok(!html.includes(catalogs[0].name));
});
test('shared catalog manager exposes custom, preset, import, and export setup actions in order', () => {
  const html = renderToStaticMarkup(
    createElement(component, {
      catalogs: [],
      onAdd: () => {},
      onAddPreset: () => {},
      onImportConfiguration: () => {},
      onExportConfiguration: () => {},
    }),
  );
  const labels = ['Add catalog', 'Add from preset', 'Import configuration', 'Export configuration'];
  assert.ok(labels.every((label) => html.includes(label)));
  assert.ok(labels.every((label, index) => index === 0 || html.indexOf(labels[index - 1]) < html.indexOf(label)));
});

test('shared catalog manager details list the custom entries of the selected catalog', () => {
  const html = renderToStaticMarkup(createElement(component, { catalogs, selectedId: 'z' }));
  assert.match(html, /Custom mappings: \{\s+&quot;skill&quot;: \[\s+&quot;my-skill&quot;,\s+&quot;other-skill&quot;/);
});
