import assert from 'node:assert/strict';
import test from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { createCatalogList } from '../index.js';

const primitives = {
  Section: ({ children }) => createElement('section', null, children),
  Heading: ({ children }) => createElement('h2', null, children),
  Filter: ({ value }) => createElement('input', { value, readOnly: true }),
  Facet: ({ label, value, options = [] }) =>
    createElement(
      'label',
      null,
      label,
      createElement(
        'select',
        { value, onChange() {} },
        options.map((option) => createElement('option', { key: option }, option)),
      ),
    ),
  List: ({ children }) => createElement('ul', null, children),
  Option: ({ label }) => createElement('li', null, label),
};
const CatalogList = createCatalogList(primitives);
const resources = [
  { id: 'skill', kind: 'skill', name: 'Skill', catalog: 'Team' },
  { id: 'agent', kind: 'agent', name: 'Agent', catalog: 'Team' },
  { id: 'instruction', kind: 'instruction', name: 'Instruction', catalog: 'Team' },
];

test('shared catalog browser preserves kind and source details and keeps marketplace offers grouped', () => {
  const output = renderToStaticMarkup(
    createElement(CatalogList, {
      title: 'Browse resources',
      filter: '',
      resources,
      pluginGroups: [
        { id: 'plug', name: 'Plugin', offers: [{ client: 'claude' }, { client: 'copilot' }, { client: 'omp' }] },
      ],
    }),
  );
  assert.ok(output.includes('Skill · skill · Team'));
  assert.ok(output.includes('Agent · agent · Team'));
  assert.ok(output.includes('Instruction · instruction · Team'));
  assert.ok(output.includes('Plugin · plugin · claude, copilot, omp'));
});

test('shared catalog browser exposes matching Tag and Status facets', () => {
  const output = renderToStaticMarkup(
    createElement(CatalogList, {
      title: 'Browse resources',
      filter: '',
      tagFilter: 'release',
      statusFilter: 'stable',
      resources: [
        { ...resources[0], tags: ['release'], status: 'stable' },
        { ...resources[1], tags: ['release'], status: 'experimental' },
        { ...resources[2], tags: ['policy'], status: 'stable' },
      ],
      pluginGroups: [
        {
          id: 'release-plugin',
          name: 'Release plugin',
          offers: [{ client: 'claude', catalog: 'Team', tags: ['release'], status: 'stable' }],
        },
      ],
    }),
  );

  assert.ok(output.includes('Skill · skill · Team'));
  assert.ok(!output.includes('Agent · agent · Team'));
  assert.ok(!output.includes('Instruction · instruction · Team'));
  assert.ok(output.includes('Release plugin · plugin · claude'));
  assert.match(output, /Tag<select/);
  assert.match(output, /Status<select/);
  assert.ok(output.includes('release'));
  assert.ok(output.includes('stable'));
});

test('shared catalog filter narrows every row without changing its source data', () => {
  const output = renderToStaticMarkup(
    createElement(CatalogList, {
      title: 'Browse resources',
      filter: '',
      catalogFilter: 'Team',
      kindFilter: 'agent',
      licenseFilter: 'MIT',
      resources: [
        { ...resources[0], licenseSpdx: 'MIT' },
        { ...resources[1], licenseSpdx: 'MIT' },
      ],
      pluginGroups: [],
    }),
  );
  assert.ok(output.includes('Agent · agent · Team'));
  assert.ok(!output.includes('Skill · skill · Team'));
  assert.match(output, /Catalog<select/);
  assert.match(output, /Kind<select/);
  assert.match(output, /License<select/);
  const filteredOut = renderToStaticMarkup(
    createElement(CatalogList, {
      title: 'Browse resources',
      filter: '',
      catalogFilter: 'Missing',
      kindFilter: '',
      licenseFilter: '',
      resources,
      pluginGroups: [],
    }),
  );
  assert.ok(!filteredOut.includes('Agent · agent · Team'));
  assert.ok(!filteredOut.includes('Skill · skill · Team'));
});

test('shared catalog browser lets hosts group controls without changing the default browser markup', () => {
  const props = { title: 'Browse resources', filter: '', resources, pluginGroups: [] };
  const defaultMarkup = renderToStaticMarkup(createElement(CatalogList, props));
  const HostCatalogList = createCatalogList({
    ...primitives,
    Controls: ({ children }) => createElement('div', { className: 'catalog-controls' }, children),
  });
  const hostMarkup = renderToStaticMarkup(createElement(HostCatalogList, props));

  assert.ok(!defaultMarkup.includes('catalog-controls'));
  assert.match(hostMarkup, /class="catalog-controls"/);
  assert.ok(hostMarkup.includes('Skill · skill · Team'));
});
