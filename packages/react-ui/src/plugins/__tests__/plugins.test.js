import assert from 'node:assert/strict';
import test from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  createCatalogPluginTargets,
  createNativeMarketplaceList,
  createNativeMarketplaceOfferResult,
  createNativePluginInventory,
  nativePluginNotice,
} from '../index.js';

const NativePluginInventory = createNativePluginInventory({
  Section: ({ children }) => createElement('section', null, children),
  Heading: ({ children }) => createElement('h2', null, children),
  List: ({ children }) => createElement('ul', null, children),
  Group: ({ label, children }) => createElement('li', null, label, createElement('ul', null, children)),
  Row: ({ label, children }) => createElement('li', null, label, children),
  Action: ({ label }) => createElement('button', { type: 'button' }, label),
  State: ({ label }) => createElement('p', null, label),
});

const CatalogPluginTargets = createCatalogPluginTargets({
  Section: ({ children }) => createElement('section', null, children),
  Heading: ({ children }) => createElement('h2', null, children),
  List: ({ children }) => createElement('ul', null, children),
  Row: ({ label, children }) => createElement('li', null, label, children),
  Choice: ({ checked, label }) => createElement('label', null, label, checked ? ' selected' : ''),
  Select: ({ label, value, options }) => createElement('label', null, `${label} ${value} ${options.join(' ')}`),
  Action: ({ label, disabled }) => createElement('button', { type: 'button', disabled }, label),
  State: ({ label }) => createElement('p', null, label),
});

const NativeMarketplaceList = createNativeMarketplaceList({
  Section: ({ children }) => createElement('section', null, children),
  Heading: ({ children }) => createElement('h2', null, children),
  Filter: ({ value }) => createElement('label', null, `Search marketplaces ${value}`),
  Sort: ({ value }) => createElement('label', null, `Sort marketplaces ${value}`),
  Choice: ({ client, checked }) =>
    createElement('span', null, `Select ${client} ${checked ? 'selected' : 'not selected'}`),
  Reload: () => createElement('button', { type: 'button' }, 'Reload marketplaces'),
  List: ({ children }) => createElement('ul', null, children),
  Row: ({ label, actions }) => createElement('li', null, label, actions),
  Action: ({ label }) => createElement('button', { type: 'button' }, label),
  State: ({ label }) => createElement('p', null, label),
});

const props = {
  title: 'Marketplaces',
  registrations: [{ client: 'claude', registrationId: 'reg-c', recognizedId: 'vendor:tools', name: 'Tools' }],
  clients: ['claude', 'copilot', 'omp'],
  discovered: [
    { catalog: 'team', recognizedId: 'vendor:tools', name: 'Tools' },
    { catalog: 'team', recognizedId: 'vendor:new', name: 'New Source' },
  ],
  unavailable: [{ client: 'copilot' }],
  empty: ['omp'],
  onRegister() {},
  onRefresh() {},
  onRemove() {},
  onBrowse() {},
  onReload() {},
};

test('shared native offer result filters offers and renders empty, unavailable, loading, and error states', () => {
  const NativeMarketplaceOfferResult = createNativeMarketplaceOfferResult({
    Section: ({ children }) => createElement('section', null, children),
    Heading: ({ children }) => createElement('h2', null, children),
    List: ({ children }) => createElement('ul', null, children),
    Row: ({ label }) => createElement('li', null, label),
    State: ({ label }) => createElement('p', null, label),
  });
  const result = {
    offers: [
      { id: 'one', name: 'Review Tools' },
      { id: 'two', name: 'Deploy Tools' },
    ],
    empty: [{ client: 'omp', name: 'Empty' }],
    unavailable: [{ client: 'copilot', name: 'Unavailable', error: 'offline' }],
  };
  const html = renderToStaticMarkup(createElement(NativeMarketplaceOfferResult, { result, filter: 'Review' }));
  assert.match(html, /Review Tools/);
  assert.doesNotMatch(html, /Deploy Tools/);
  assert.match(html, /Oh My Pi: Empty/);
  assert.match(html, /Copilot: Unavailable · offline/);
  assert.match(
    renderToStaticMarkup(createElement(NativeMarketplaceOfferResult, { result: { offers: [] } })),
    /No native marketplace offers found/,
  );
  assert.match(
    renderToStaticMarkup(createElement(NativeMarketplaceOfferResult, { loading: true })),
    /Loading native marketplace offers/,
  );
  assert.match(
    renderToStaticMarkup(createElement(NativeMarketplaceOfferResult, { error: new Error('offline') })),
    /Marketplace offers failed: offline/,
  );
});

test('shared marketplace UI groups source rows and orders search/sort ahead of actions', () => {
  const html = renderToStaticMarkup(createElement(NativeMarketplaceList, props));
  assert.equal((html.match(/<li/g) ?? []).length, 2);
  assert.match(html, /Tools · team · Claude/);
  assert.match(html, /New Source · team · unregistered/);
  assert.ok(html.indexOf('Search marketplaces') < html.indexOf('Sort marketplaces'));
  assert.ok(html.indexOf('Sort marketplaces') < html.indexOf('Reload marketplaces'));
  assert.match(html, /Select Claude/);
  assert.match(html, /Register selected clients/);
  assert.doesNotMatch(html, /Register New Source with Claude/);
  assert.match(html, /Copilot unavailable/);
  assert.match(html, /Oh My Pi has no registered marketplaces/);
});

test('marketplace removal carries what the client does with its plugins, and is not offered for a built-in one', () => {
  const actions = [];
  const removed = [];
  const List = createNativeMarketplaceList({
    Section: 'section',
    Heading: 'h2',
    Filter: () => null,
    Sort: () => null,
    Choice: () => null,
    List: 'ul',
    Row: ({ label, actions }) => createElement('li', null, label, actions),
    Action: ({ label, onActivate }) => {
      actions.push({ label, onActivate });
      return null;
    },
    State: 'p',
  });
  const registrations = [
    { client: 'claude', registrationId: 'team', recognizedId: 'github:acme/team', name: 'team' },
    { client: 'copilot', registrationId: 'team', recognizedId: 'github:acme/team', name: 'team' },
    { client: 'omp', registrationId: 'team', recognizedId: 'github:acme/team', name: 'team' },
    { client: 'copilot', registrationId: 'core', recognizedId: 'github:github/core', name: 'core', builtIn: true },
  ];
  renderToStaticMarkup(
    createElement(List, { ...props, registrations, discovered: [], onRemove: (...args) => removed.push(args) }),
  );
  assert.deepEqual(
    actions.map(({ label }) => label).filter((label) => /^(Refresh|Remove)/.test(label)),
    [
      'Refresh Copilot',
      'Refresh Claude',
      'Remove Claude',
      'Refresh Copilot',
      'Remove Copilot',
      'Refresh Oh My Pi',
      'Remove Oh My Pi',
    ],
  );
  for (const { label, onActivate } of actions) if (label.startsWith('Remove')) onActivate();
  assert.deepEqual(
    removed.map(([client, id]) => [client, id]),
    [
      ['claude', 'team'],
      ['copilot', 'team'],
      ['omp', 'team'],
    ],
  );
  assert.match(removed[0][2], /Claude can uninstall plugins and delete their saved data\./);
  assert.match(removed[1][2], /Copilot can refuse removal while plugins from this marketplace are installed\./);
  assert.match(removed[2][2], /Installed plugins are retained\./);
});

test('native plugin inventory separates installations by client and scope with independent actions', () => {
  const html = renderToStaticMarkup(
    createElement(NativePluginInventory, {
      clients: ['claude', 'copilot'],
      plugins: [
        { client: 'claude', id: 'review@team', scope: 'user', operations: ['update', 'disable'] },
        { client: 'claude', id: 'review@team', scope: 'project', operations: ['update', 'disable'] },
      ],
      onAction() {},
      onInspect() {},
    }),
  );
  assert.match(html, /Claude · user/);
  assert.match(html, /Claude · project/);
  assert.match(html, /update/);
  assert.match(html, /disable/);
  assert.match(html, /Inspect/);
  assert.match(html, /Copilot: no installed marketplace plugins/);
});

test('catalog plugin targets expose per-offer scope choices within a grouped package', () => {
  const html = renderToStaticMarkup(
    createElement(CatalogPluginTargets, {
      group: {
        name: 'Review',
        offers: [
          { id: 'review@claude', name: 'Review', client: 'claude' },
          { id: 'review@copilot', name: 'Review', client: 'copilot' },
        ],
      },
      targets: [
        { id: 'review@claude', client: 'claude', scope: 'user' },
        { id: 'review@copilot', client: 'copilot', scope: 'project' },
      ],
      onTargetsChange() {},
      onInspect() {},
      onInstall() {},
    }),
  );
  assert.match(html, /Review · package targets/);
  assert.match(html, /claude scope user user project local/);
  assert.match(html, /Review · Copilot/);
  assert.match(html, /copilot scope project user project/);
  assert.match(html, /Install selected targets/);
});

test('one source is one row for all its clients, found by its source, and a built-in one stays apart', () => {
  const rows = (registrations, extra) => {
    const listed = [];
    const List = createNativeMarketplaceList({
      Section: 'section',
      Heading: 'h2',
      Filter: () => null,
      Sort: () => null,
      Choice: () => null,
      List: 'ul',
      Row: ({ label, actions }) => {
        listed.push({ label, labels: actions.map(({ props }) => props.label) });
        return null;
      },
      Action: () => null,
      State: 'p',
    });
    renderToStaticMarkup(createElement(List, { ...props, registrations, discovered: [], ...extra }));
    return listed;
  };
  const market = (client, source, extra) => ({
    client,
    registrationId: 'team',
    name: 'team',
    source,
    recognizedId: 'github:acme/team',
    ...extra,
  });
  const shared = [
    market('claude', 'acme/team'),
    market('copilot', 'GitHub: acme/team'),
    market('omp', 'https://github.com/acme/team'),
  ];
  const discovered = [{ recognizedId: 'github:acme/team', name: 'team', catalog: 'Team', source: 'acme/team' }];
  const [row, ...others] = rows(shared, { discovered, filter: 'acme' });
  assert.deepEqual(others, []);
  assert.equal(row.label, 'team · Team · Claude, Copilot, Oh My Pi');
  assert.ok(!row.labels.includes('Register selected clients'));
  assert.deepEqual(rows(shared, { filter: 'elsewhere' }), []);

  const builtIn = rows([market('claude', 'acme/team'), market('copilot', 'GitHub: acme/team', { builtIn: true })]);
  assert.deepEqual(
    builtIn.map(({ label, labels }) => [label, labels.includes('Register selected clients')]),
    [
      ['team · Claude', true],
      ['team · Copilot', false],
    ],
  );
  const [pinned] = rows([market('claude', 'acme/team # v1', { recognizedId: 'github:acme/team # v1' })]);
  assert.ok(!pinned.labels.includes('Register selected clients'));
});

test('a change tells what it can delete or write', () => {
  assert.match(nativePluginNotice({ operation: 'uninstall', client: 'claude' }), /delete saved plugin data/);
  assert.equal(nativePluginNotice({ operation: 'uninstall', client: 'omp' }), undefined);
  const project = { operation: 'install', client: 'copilot', scope: 'project' };
  assert.match(nativePluginNotice(project), /\.github\/copilot\/settings\.json/);
  assert.equal(nativePluginNotice({ ...project, scope: 'user' }), undefined);
});
