import assert from 'node:assert/strict';
import test from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { createNativeMarketplaceList, createNativeMarketplaceOfferResult } from '../index.js';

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
