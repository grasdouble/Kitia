import assert from 'node:assert/strict';
import test from 'node:test';

import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

import { mountDashboard } from '../mount.js';
import { createSessionFetch, workspaceActions } from '../transport.js';
import { createViews } from '../views.js';

function installBrowserGlobals(dom, fetcher) {
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    fetch: globalThis.fetch,
    actEnvironment: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.fetch = fetcher;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  return () => {
    if (previous.window === undefined) delete globalThis.window;
    else globalThis.window = previous.window;
    if (previous.document === undefined) delete globalThis.document;
    else globalThis.document = previous.document;
    if (previous.fetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = previous.fetch;
    if (previous.actEnvironment === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previous.actEnvironment;
    dom.window.close();
  };
}

async function flushReact() {
  await new Promise((resolve) => setImmediate(resolve));
}

function dashboardResponse(action) {
  switch (action) {
    case 'session':
      return { version: '1.0.0', roots: {}, firstRun: false };
    case 'migrations':
      return [];
    case 'checkVersion':
      return { status: 'current' };
    case 'inventory':
      return { resources: [], plugins: [], errors: [] };
    case 'browse':
      return { offers: [] };
    default:
      return {};
  }
}

async function mountBrowserHost(fetcher) {
  const dom = new JSDOM('<main id="root"></main>');
  const restore = installBrowserGlobals(dom, fetcher);
  await act(async () => {
    mountDashboard(dom.window.document.getElementById('root'), 'browser-session-secret', createViews);
    await flushReact();
  });
  return { dom, restore };
}

test('browser session transport overrides authorization and enforces same-origin requests', async () => {
  let requested;
  const fetcher = createSessionFetch('private-token', async (url, options) => {
    requested = { url, options };
    return Response.json({ accepted: true });
  });
  const response = await fetcher('/api/dashboard', {
    method: 'POST',
    headers: { Authorization: 'Bearer untrusted', 'Content-Type': 'application/json' },
    body: '{"action":"session"}',
    credentials: 'include',
  });

  assert.deepEqual(await response.json(), { accepted: true });
  assert.equal(requested.url, '/api/dashboard');
  assert.equal(requested.options.method, 'POST');
  assert.equal(requested.options.headers.get('authorization'), 'Bearer private-token');
  assert.equal(requested.options.headers.get('content-type'), 'application/json');
  assert.equal(requested.options.credentials, 'same-origin');
  assert.equal(requested.options.body, '{"action":"session"}');
});

test('dashboard action transport posts JSON and reports API failures', async () => {
  const requests = [];
  const actions = workspaceActions(async (url, options) => {
    requests.push({ url, options, body: JSON.parse(options.body) });
    if (requests.length === 1) return Response.json({ result: ['ready'] });
    return Response.json({ error: 'workspace unavailable' }, { status: 503 });
  });

  assert.deepEqual(await actions.session(), { result: ['ready'] });
  await assert.rejects(actions.inventory({ scope: 'project', sequence: 3 }), /workspace unavailable/);
  assert.equal(requests[0].url, '/api/dashboard');
  assert.equal(requests[0].options.method, 'POST');
  assert.equal(requests[0].options.headers['Content-Type'], 'application/json');
  assert.deepEqual(
    requests.map(({ body }) => body),
    [{ action: 'session' }, { action: 'inventory', payload: { scope: 'project', sequence: 3 } }],
  );
});

test('mounted browser dashboard loads a marketplace through visible navigation and Add actions', async () => {
  const requests = [];
  const fetcher = async (url, options = {}) => {
    requests.push({ url, options });
    if (url === '/api/dashboard') {
      const { action } = JSON.parse(options.body);
      return Response.json(dashboardResponse(action));
    }
    if (url === '/api/plugins/marketplaces') return Response.json({ registrations: [] });
    if (url === '/api/plugins/native') return Response.json({ plugins: [] });
    if (url.startsWith('/api/plugins/native/offers?')) return Response.json({ offers: [] });
    return Response.json({ error: `Unexpected request ${url}` }, { status: 404 });
  };
  const { dom, restore } = await mountBrowserHost(fetcher);

  try {
    await act(async () => {
      [...dom.window.document.querySelectorAll('button')]
        .find((button) => button.textContent === 'Marketplace')
        .click();
      await flushReact();
    });
    assert.match(dom.window.document.body.textContent, /Marketplace/);
    assert.ok([...dom.window.document.querySelectorAll('button')].some((button) => button.textContent === 'Add'));

    await act(async () => {
      [...dom.window.document.querySelectorAll('button')].find((button) => button.textContent === 'Add').click();
      await flushReact();
    });
    assert.match(dom.window.document.body.textContent, /Available plugin offers/);
    assert.equal(dom.window.document.querySelector('[role="alert"]'), null);

    const offerCall = requests.find(({ url }) => url.startsWith('/api/plugins/native/offers?'));
    assert.ok(offerCall, 'Add should load registered marketplace offers through the browser view');
    assert.ok(requests.length > 0);
    for (const { options } of requests) {
      assert.equal(options.headers.get('authorization'), 'Bearer browser-session-secret');
      assert.equal(options.credentials, 'same-origin');
    }
  } finally {
    restore();
  }
});

test('mounted browser dashboard renders a failed offer request as an alert', async () => {
  const fetcher = async (url, options = {}) => {
    if (url.startsWith('/api/plugins/native/offers?')) {
      return Response.json({ error: 'Offer service unavailable' }, { status: 503 });
    }
    if (url !== '/api/dashboard') return Response.json({ registrations: [], plugins: [] });
    const { action } = JSON.parse(options.body);
    return Response.json(dashboardResponse(action));
  };
  const { dom, restore } = await mountBrowserHost(fetcher);

  try {
    await act(async () => {
      [...dom.window.document.querySelectorAll('button')]
        .find((button) => button.textContent === 'Marketplace')
        .click();
      await flushReact();
    });
    await act(async () => {
      [...dom.window.document.querySelectorAll('button')].find((button) => button.textContent === 'Add').click();
      await flushReact();
    });
    assert.equal(dom.window.document.querySelector('[role="alert"]')?.textContent, 'Offer service unavailable');
  } finally {
    restore();
  }
});

test('packaged dashboard keeps inventory and catalog rows selectable with details', async () => {
  const resources = [
    {
      key: 'skill-key',
      id: 'skill',
      name: 'Installed skill',
      kind: 'skill',
      status: 'Installed',
      catalog: 'Team',
      paths: [],
      issues: [],
      managed: true,
    },
    {
      key: 'agent-key',
      id: 'agent',
      name: 'Installed agent',
      kind: 'agent',
      status: 'Installed',
      catalog: 'Team',
      paths: [],
      issues: [],
      managed: true,
    },
    {
      key: 'instruction-key',
      id: 'instruction',
      name: 'Installed instruction',
      kind: 'instruction',
      status: 'Installed',
      catalog: 'Team',
      paths: [],
      issues: [],
      managed: true,
    },
  ];
  const browse = {
    resources: [
      { id: 'browse-skill', name: 'Browse skill', kind: 'skill', catalog: 'Team', description: 'Skill details' },
      { id: 'browse-agent', name: 'Browse agent', kind: 'agent', catalog: 'Team', description: 'Agent details' },
      {
        id: 'browse-instruction',
        name: 'Browse instruction',
        kind: 'instruction',
        catalog: 'Team',
        description: 'Instruction details',
      },
    ],
    pluginGroups: [
      {
        id: 'release-plugin',
        name: 'Release plugin',
        description: 'Grouped plugin details',
        catalog: 'Team',
        offers: [{ client: 'claude', catalog: 'Team', status: 'Available' }],
      },
    ],
    errors: [],
  };
  const fetcher = async (url, options = {}) => {
    if (url !== '/api/dashboard') return Response.json({ registrations: [], plugins: [] });
    const { action } = JSON.parse(options.body);
    if (action === 'inventory') return Response.json({ resources, errors: [] });
    if (action === 'browse') return Response.json(browse);
    return Response.json(dashboardResponse(action));
  };
  const { dom, restore } = await mountBrowserHost(fetcher);

  try {
    const document = dom.window.document;
    const inventoryRows = [...document.querySelectorAll('.dashboard-resource-row')];
    assert.equal(inventoryRows.length, 3);
    assert.match(inventoryRows[0].querySelector('.dashboard-resource-name').textContent, /Installed skill/);
    assert.match(inventoryRows[0].querySelector('.dashboard-resource-meta').textContent, /Installed/);
    assert.equal(inventoryRows[0].getAttribute('aria-pressed'), 'true');
    const inventoryWorkspace = document.querySelector('.dashboard-workspace');
    const inventoryList = inventoryWorkspace.querySelector('.dashboard-resource-list');
    const inventoryDetails = inventoryWorkspace.querySelector('.dashboard-resource-details');
    assert.ok(inventoryList);
    assert.ok(inventoryDetails);
    assert.ok(inventoryList.compareDocumentPosition(inventoryDetails) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
    await act(async () => {
      inventoryRows[1].click();
      await flushReact();
    });
    assert.equal(
      document.querySelector('.dashboard-resource-row[aria-pressed="true"]').textContent.includes('Installed agent'),
      true,
    );
    assert.match(document.querySelector('.dashboard-resource-details').textContent, /Installed agent/);

    await act(async () => {
      [...document.querySelectorAll('button')].find((button) => button.textContent === 'Add').click();
      await flushReact();
    });
    const catalogRows = [...document.querySelectorAll('.catalog-resource-select')];
    assert.equal(catalogRows.length, 4);
    assert.ok(catalogRows.some((button) => button.textContent.includes('Browse skill')));
    assert.ok(catalogRows.some((button) => button.textContent.includes('Browse agent')));
    assert.ok(catalogRows.some((button) => button.textContent.includes('Browse instruction')));
    const pluginRow = catalogRows.find((button) => button.textContent.includes('Release plugin'));
    assert.ok(pluginRow);
    assert.match(document.querySelector('.dashboard-resource-details').textContent, /Browse skill/);
    await act(async () => {
      pluginRow.click();
      await flushReact();
    });
    assert.equal(pluginRow.getAttribute('aria-pressed'), 'true');
    assert.match(document.querySelector('.dashboard-resource-details').textContent, /Release plugin · plugin/);
    assert.match(document.querySelector('.dashboard-resource-details').textContent, /Grouped plugin details/);
  } finally {
    restore();
  }
});

test('catalog plugin install names the marketplace, client and source it asks to register', async () => {
  const requests = [];
  const registration = {
    client: 'claude',
    marketplace: 'acme',
    source: 'https://github.com/acme/plugins',
    id: 'acme from https://github.com/acme/plugins',
    notice: 'Registers marketplace acme in Claude Code, to install tool@acme from it.',
  };
  const fetcher = async (_url, options) => {
    if (options.method === 'GET') return Response.json({ plugins: [], clients: [] });
    const body = JSON.parse(options.body);
    requests.push(body.registrations);
    if (!body.registrations) return Response.json({ registrationsRequired: [registration] }, { status: 409 });
    return Response.json({ result: [{ client: 'claude', scope: 'user', cancelled: true }] });
  };
  const dom = new JSDOM('<main id="root"></main>');
  const restore = installBrowserGlobals(dom, fetcher);
  const prompts = [];
  dom.window.confirm = (text) => {
    prompts.push(text);
    return prompts.length === 1;
  };
  const root = createRoot(dom.window.document.getElementById('root'));
  try {
    const { NativeInstall } = createViews(fetcher);
    const resource = { id: 'tool@acme', name: 'tool', offers: [{ id: 'tool@acme', name: 'tool', client: 'claude' }] };
    await act(async () => root.render(NativeInstall({ resource, onBack() {} })));
    await act(async () => dom.window.document.querySelector('input[type="checkbox"]').click());
    const install = [...dom.window.document.querySelectorAll('button')].find(
      ({ textContent }) => textContent === 'Install selected targets',
    );
    await act(async () => {
      install.click();
      await flushReact();
    });
    assert.deepEqual(prompts, [
      'Confirm install tool for claude: user?',
      'Registers marketplace acme in Claude Code, to install tool@acme from it.\nSource: https://github.com/acme/plugins\n\nRegister this marketplace?',
    ]);
    const { client, marketplace, source } = registration;
    assert.deepEqual(requests, [undefined, [{ client, marketplace, source, approved: false }]]);
  } finally {
    await act(async () => root.unmount());
    restore();
  }
});

test('uninstalling a Claude plugin warns about its saved data before it is confirmed', async () => {
  const methods = [];
  const plugin = { client: 'claude', id: 'tool@acme', scope: 'user', installed: true, operations: ['uninstall'] };
  const fetcher = async (url, options) => {
    methods.push(options.method);
    return Response.json(
      String(url).includes('/marketplaces')
        ? { registrations: [], discovered: [], unavailable: [], empty: [] }
        : { plugins: [plugin], clients: [{ client: 'claude', issues: [] }] },
    );
  };
  const dom = new JSDOM('<main id="root"></main>');
  const restore = installBrowserGlobals(dom, fetcher);
  const prompts = [];
  dom.window.confirm = (text) => {
    prompts.push(text);
    return false;
  };
  const root = createRoot(dom.window.document.getElementById('root'));
  try {
    const { Marketplace } = createViews(fetcher);
    await act(async () => {
      root.render(createElement(Marketplace, { scope: 'user', switchScope() {}, active: true }));
      await flushReact();
    });
    const uninstall = [...dom.window.document.querySelectorAll('button')].find(
      ({ textContent }) => textContent === 'uninstall',
    );
    await act(async () => {
      uninstall.click();
      await flushReact();
    });
    assert.deepEqual(prompts, [
      'Native uninstall can delete saved plugin data.\n\nConfirm uninstall tool@acme for claude: user?',
    ]);
    assert.ok(!methods.includes('POST'));
  } finally {
    await act(async () => root.unmount());
    restore();
  }
});
