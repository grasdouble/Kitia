import assert from 'node:assert/strict';
import test from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { createCatalogList } from '../index.js';

const CatalogList = createCatalogList(
  {
    Layout: ({ controls, options }) => createElement('main', null, controls, createElement('ul', null, options)),
    Controls: 'nav',
    Filter: ({ value }) => createElement('i', null, `Search ${value}`),
    Facet: ({ label, options }) => createElement('i', null, `${label}: ${options.join()}`),
    Sort: ({ value }) => createElement('i', null, `Sort ${value}`),
    Option: ({ resource, selected, onInstall }) =>
      createElement('li', null, `${resource.name}${selected ? ' selected' : ''}${onInstall ? ' installable' : ''}`),
  },
  ({ licenseSpdx, licenseStatus }, license) => [licenseSpdx, licenseStatus].includes(license),
);
const resources = [
  { id: 'skill', kind: 'skill', name: 'Skill', catalog: 'Team', tags: ['release'], status: 'stable' },
  { id: 'agent', kind: 'agent', name: 'Agent', catalog: 'Team', tags: ['release'], licenseSpdx: 'MIT' },
  { id: 'rule', kind: 'instruction', name: 'Rule', catalog: 'Other', status: 'stable' },
];
const offer = { catalog: 'Team', client: 'claude', licenseStatus: 'MIT', tags: ['release'], status: 'stable' };
const pluginGroups = [{ id: 'kit', name: 'Kit', offers: [{ ...offer, catalog: 'Other' }, offer] }];
const all = (rows) => rows;
const markup = (props) =>
  renderToStaticMarkup(createElement(CatalogList, { filter: '', resources, pluginGroups, arrange: all, ...props }));
const rows = (props) => [...markup(props).matchAll(/<li>([^<]*)<\/li>/g)].map(([, row]) => row);

test('the facets keep the resources and the plugins that match all of them', () => {
  assert.deepEqual(rows(), ['Skill', 'Agent', 'Rule', 'Kit']);
  assert.deepEqual(rows({ kindFilter: 'agent' }), ['Agent']);
  assert.deepEqual(rows({ kindFilter: 'plugin' }), ['Kit']);
  assert.deepEqual(rows({ catalogFilter: 'Team', tagFilter: 'release', statusFilter: 'stable' }), ['Skill', 'Kit']);
  assert.deepEqual(rows({ licenseFilter: 'MIT' }), ['Agent', 'Kit']);
  assert.deepEqual(rows({ catalogFilter: 'Missing' }), []);
});

test('each facet offers the values of the resources and of the plugins', () => {
  const html = markup();
  for (const facet of [
    'Catalog: Other,Team',
    'Kind: agent,instruction,plugin,skill',
    'License: MIT',
    'Tag: release',
    'Status: stable',
  ])
    assert.ok(html.includes(`<i>${facet}</i>`), html);
});

test('the host arranges the rows with the query and the order, and tells what can be installed', () => {
  const arrange = (found, { filter, sort }) => {
    assert.deepEqual([filter, sort], ['a', 'name']);
    return found.toReversed();
  };
  const props = { filter: 'a', sort: 'name', arrange, selected: resources[1], onInstall() {} };
  assert.deepEqual(rows({ ...props, canInstall: ({ offers }) => !offers }), [
    'Kit',
    'Rule installable',
    'Agent selected installable',
    'Skill installable',
  ]);
});
