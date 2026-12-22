import assert from 'node:assert/strict';
import test from 'node:test';

import { createCatalogManagementRoute } from '../index.js';

function setup() {
  const calls = [];
  const definitions = [{ id: 'alpha', name: 'Alpha', url: 'https://example.test' }];
  const route = createCatalogManagementRoute({
    catalogDefinitions: {
      async list() {
        calls.push('list');
        return definitions;
      },
      async add(value) {
        calls.push(['add', value]);
        definitions.push(value);
      },
      async edit(id, changes) {
        calls.push(['edit', id, changes]);
        Object.assign(
          definitions.find((item) => item.id === id),
          changes,
        );
      },
      async remove(id) {
        calls.push(['remove', id]);
        definitions.splice(
          definitions.findIndex((item) => item.id === id),
          1,
        );
      },
    },
    catalogIndex: {
      async status(id) {
        if (id === 'broken') throw new Error('offline');
        return { freshness: 'fresh', resourceCount: 2, installedCount: 1 };
      },
      async refresh(id) {
        calls.push(['refresh', id]);
        return { added: 1, updated: 0, removed: 0 };
      },
    },
  });
  return { calls, definitions, route };
}

test('same-origin catalog GET reports statuses without refreshing the index', async () => {
  const { calls, route } = setup();
  const response = await route(new Request('http://kitia.local/api/catalog-management?q=alp'));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    catalogs: [
      {
        id: 'alpha',
        name: 'Alpha',
        url: 'https://example.test',
        freshness: 'fresh',
        resourceCount: 2,
        installedCount: 1,
      },
    ],
    unavailable: [],
  });
  assert.deepEqual(calls, ['list']);
});
test('same-origin preset list returns shared domain defaults without changing catalogs', async () => {
  const { calls, route } = setup();
  const response = await route(new Request('http://kitia.local/api/catalog-management/presets'));
  assert.equal(response.status, 200);
  const presets = await response.json();
  assert.ok(presets.some(({ id, name }) => id === 'anthropics' && name === 'Anthropics'));
  assert.deepEqual(calls, []);
});

test('same-origin catalog GET keeps per-catalog unavailable status distinct from empty data', async () => {
  const { route } = setup();
  await route(
    new Request('http://kitia.local/api/catalog-management', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'broken', name: 'Broken', url: 'https://broken.test' }),
    }),
  );
  const response = await route(new Request('http://kitia.local/api/catalog-management'));
  const { catalogs } = await response.json();
  assert.equal(catalogs.find(({ id }) => id === 'broken').unavailable, true);
  assert.equal(catalogs.find(({ id }) => id === 'broken').error, 'offline');
});

test('same-origin catalog route adds presets and imports or exports versioned configuration', async () => {
  const { definitions, route } = setup();
  const send = (path, method, body) =>
    route(
      new Request(`http://kitia.local${path}`, {
        method,
        ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
      }),
    );
  const preset = await send('/api/catalog-management/preset', 'POST', { id: 'anthropics' });
  assert.equal(preset.status, 200);
  assert.deepEqual(await preset.json(), [
    { id: 'alpha', name: 'Alpha', url: 'https://example.test' },
    {
      id: 'anthropics',
      name: 'Anthropics',
      url: 'https://github.com/anthropics/skills',
      setup: 'basic',
      entries: [],
    },
  ]);
  const exported = await send('/api/catalog-management/configuration', 'GET');
  assert.deepEqual(await exported.json(), { version: 1, catalogs: definitions });
  const imported = await send('/api/catalog-management/configuration', 'POST', {
    version: 1,
    catalogs: [{ id: 'new', name: 'New', url: 'https://new.test' }],
  });
  assert.deepEqual(await imported.json(), { imported: ['new'], conflicts: [] });
});

test('same-origin catalog route supports CRUD and selected/all refresh operations', async () => {
  const { calls, route } = setup();
  const send = (path, method, body) =>
    route(
      new Request(`http://kitia.local${path}`, {
        method,
        ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
      }),
    );
  assert.equal(
    (await send('/api/catalog-management', 'POST', { id: 'beta', name: 'Beta', url: 'https://beta.test' })).status,
    200,
  );
  assert.equal((await send('/api/catalog-management', 'PATCH', { id: 'beta', changes: { name: 'B' } })).status, 200);
  assert.equal((await send('/api/catalog-management/refresh', 'POST', { id: 'alpha' })).status, 200);
  assert.equal((await send('/api/catalog-management/refresh-all', 'POST', {})).status, 200);
  assert.equal((await send('/api/catalog-management', 'DELETE', { id: 'beta' })).status, 200);
  assert.deepEqual(
    calls.filter((call) => Array.isArray(call)).map((call) => call[0]),
    ['add', 'edit', 'refresh', 'refresh', 'refresh', 'remove'],
  );
  assert.deepEqual((await send('/api/nope', 'GET')).status, 404);
  assert.equal((await send('/api/catalog-management', 'PUT')).status, 405);
});
