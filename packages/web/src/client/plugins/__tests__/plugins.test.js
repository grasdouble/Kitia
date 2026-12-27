import assert from 'node:assert/strict';
import test from 'node:test';

import { JSDOM } from 'jsdom';
import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  browseNativeMarketplaceOffers,
  loadNativeMarketplaces,
  registerNativeMarketplaceCommand,
  refreshNativeMarketplaceCommand,
  removeNativeMarketplaceCommand,
  renderNativeMarketplaces,
} from '../index.js';

test('Web client loads marketplace state, fetches offers on Browse, and sends exact-client mutations', async () => {
  const requests = [];
  const fetcher = async (url, options = {}) => {
    requests.push([url, options]);
    return Response.json(
      url.includes('/offers')
        ? [{ id: 'offer' }]
        : options.method === 'POST'
          ? [
              { client: 'claude', ok: true },
              { client: 'copilot', ok: false },
            ]
          : { registrations: [], discovered: [], empty: ['omp'], unavailable: [] },
    );
  };
  assert.deepEqual((await loadNativeMarketplaces(fetcher)).empty, ['omp']);
  const registration = { client: 'claude', registrationId: 'claude-team', recognizedId: 'vendor:one', name: 'Team' };
  assert.deepEqual(await browseNativeMarketplaceOffers('vendor:one', [registration], fetcher), [{ id: 'offer' }]);
  const result = await registerNativeMarketplaceCommand({ id: 'vendor:one' }, ['claude', 'copilot'], fetcher);
  assert.deepEqual(
    result.map(({ ok }) => ok),
    [true, false],
  );
  await refreshNativeMarketplaceCommand('omp', 'omp-1', fetcher);
  await removeNativeMarketplaceCommand('claude', 'claude-1', fetcher);
  assert.deepEqual(
    requests.map(([url, { method = 'GET' }]) => [url, method]),
    [
      ['/api/plugins/marketplaces', 'GET'],
      [
        `/api/plugins/marketplaces/offers?source=vendor%3Aone&registrations=${encodeURIComponent(JSON.stringify([registration]))}`,
        'GET',
      ],
      ['/api/plugins/marketplaces', 'POST'],
      ['/api/plugins/marketplaces', 'PATCH'],
      ['/api/plugins/marketplaces', 'DELETE'],
    ],
  );
  assert.deepEqual(JSON.parse(requests[3][1].body), { client: 'omp', registrationId: 'omp-1', consent: true });
  assert.deepEqual(JSON.parse(requests[4][1].body), { client: 'claude', registrationId: 'claude-1', consent: true });
});

test('Web marketplace screen uses shared grouped rows and keeps reload and registration actions visible', () => {
  const html = renderToStaticMarkup(
    renderNativeMarketplaces({
      data: {
        registrations: [{ client: 'claude', registrationId: 'reg-c', recognizedId: 'vendor:tools', name: 'Tools' }],
        discovered: [
          { recognizedId: 'vendor:tools', name: 'Tools', catalog: 'team' },
          { recognizedId: 'vendor:new', name: 'New', catalog: 'team' },
        ],
        unavailable: [{ client: 'copilot' }],
        empty: ['omp'],
      },
      clients: ['claude', 'copilot', 'omp'],
      async load() {
        return this.data;
      },
      register() {},
      refresh() {},
      remove() {},
      browse() {},
      onOffers() {},
    }),
  );
  assert.equal((html.match(/<li/g) ?? []).length, 2);
  assert.match(html, /Tools · team · Claude/);
  assert.match(html, /New · team · unregistered/);
  assert.match(html, /Reload marketplaces/);
  assert.match(html, /Select Claude/);
  assert.match(html, /Register selected clients/);
  assert.match(html, /Copilot unavailable/);
  assert.match(html, /Oh My Pi has no registered marketplaces/);
});

test('Web warns what removing a marketplace does before consent, and offers no removal of a built-in one', async () => {
  const registrations = [
    { client: 'claude', registrationId: 'team', recognizedId: 'github:acme/team', name: 'team' },
    { client: 'copilot', registrationId: 'core', recognizedId: 'github:github/core', name: 'core', builtIn: true },
  ];
  const data = { registrations, discovered: [], unavailable: [], empty: [] };
  const labels = [];
  const removed = [];
  let consent = false;
  const dom = new JSDOM('<div id="root"></div>');
  const previous = { window: globalThis.window, document: globalThis.document };
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(dom.window.document.querySelector('#root'));
  try {
    const page = renderNativeMarketplaces({
      data,
      clients: ['claude', 'copilot'],
      load: async () => data,
      async confirm(label) {
        labels.push(label);
        return consent;
      },
      remove: async (...args) => removed.push(args),
    });
    await act(async () => root.render(page));
    const buttons = [...dom.window.document.querySelectorAll('button')].filter(({ textContent }) =>
      textContent.startsWith('Remove'),
    );
    assert.deepEqual(
      buttons.map(({ textContent }) => textContent),
      ['Remove Claude'],
    );
    await act(async () => buttons[0].click());
    assert.match(labels[0], /Claude can uninstall plugins and delete their saved data\.\s+Remove team \(claude\)$/);
    assert.deepEqual(removed, []);
    consent = true;
    await act(async () => buttons[0].click());
    assert.deepEqual(removed, [['claude', 'team']]);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('Web marketplace selects multiple clients once and renders every registration outcome', async () => {
  const calls = [];
  const browseCalls = [];
  const offerResults = [];
  const data = {
    registrations: [{ client: 'claude', registrationId: 'claude-team', recognizedId: 'vendor:tools', name: 'Tools' }],
    discovered: [
      { recognizedId: 'vendor:tools', name: 'Tools', catalog: 'team' },
      { recognizedId: 'vendor:world', name: 'World', catalog: 'public' },
    ],
    unavailable: [],
    empty: [],
  };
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
        renderNativeMarketplaces({
          data,
          clients: ['claude', 'copilot', 'omp'],
          async load() {
            calls.push(['reload']);
            return data;
          },
          async register(source, clients) {
            calls.push(['register', source.recognizedId, clients]);
            return clients.map((client) => ({
              client,
              ok: client !== 'copilot',
              error: client === 'copilot' ? 'denied' : undefined,
            }));
          },
          async refresh() {},
          async remove() {},
          async browse(sourceId, registrations) {
            browseCalls.push([sourceId, registrations]);
            return {
              offers: [
                { id: 'Review@Tools', name: 'Review Tools' },
                { id: 'Deploy@Tools', name: 'Deploy Tools' },
              ],
              empty: [{ client: 'omp', name: 'Empty' }],
              unavailable: [{ client: 'copilot', name: 'Unavailable', error: 'offline' }],
            };
          },
          onOffers(result) {
            offerResults.push(result);
          },
        }),
      ),
    );
    const sourceRow = dom.window.document.querySelector('li');
    const browse = [...sourceRow.querySelectorAll('button')].find(
      (button) => button.textContent === 'Browse Tools offers',
    );
    await act(async () => browse.click());
    assert.deepEqual(browseCalls, [
      [
        'vendor:tools',
        [{ client: 'claude', registrationId: 'claude-team', recognizedId: 'vendor:tools', name: 'Tools' }],
      ],
    ]);
    assert.deepEqual(offerResults, [
      {
        offers: [
          { id: 'Review@Tools', name: 'Review Tools' },
          { id: 'Deploy@Tools', name: 'Deploy Tools' },
        ],
        empty: [{ client: 'omp', name: 'Empty' }],
        unavailable: [{ client: 'copilot', name: 'Unavailable', error: 'offline' }],
      },
    ]);
    assert.match(dom.window.document.body.textContent, /Native marketplace offers/);
    assert.match(dom.window.document.body.textContent, /Review Tools/);
    assert.match(dom.window.document.body.textContent, /Deploy Tools/);
    assert.match(dom.window.document.body.textContent, /Oh My Pi: Empty/);
    assert.match(dom.window.document.body.textContent, /Copilot: Unavailable · offline/);
    const choices = sourceRow.querySelectorAll('input[type="checkbox"]');
    await act(async () => {
      choices[0].click();
      choices[1].click();
    });
    const register = [...sourceRow.querySelectorAll('button')].find(
      (button) => button.textContent === 'Register selected clients',
    );
    await act(async () => register.click());
    assert.deepEqual(calls, [['register', 'vendor:tools', ['copilot', 'omp']], ['reload']]);
    assert.match(sourceRow.textContent, /Copilot: failed: denied/);
    assert.match(sourceRow.textContent, /Oh My Pi: registered/);
    const search = dom.window.document.querySelector('input[type="search"]');
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
    await act(async () => {
      setter.call(search, 'Review');
      search.dispatchEvent(new dom.window.InputEvent('input', { bubbles: true }));
    });
    assert.equal(dom.window.document.querySelectorAll('li').length, 1);
    assert.match(dom.window.document.querySelector('li').textContent, /Review Tools/);
  } finally {
    if (root) await act(async () => root.unmount());
    dom.window.close();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
