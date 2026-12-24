import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createCatalogWorkspace } from '@grasdouble/kitia-node-adapters/catalog-management';

import { createCatalogManagementRoute } from '../index.js';

function setup() {
  const calls = [];
  const definitions = [{ id: 'alpha', name: 'Alpha', url: 'https://example.test' }];
  const route = createCatalogManagementRoute({
    catalogIdForName: (name) => name.toLowerCase(),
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
  const document = await exported.json();
  assert.equal(document.catalog_version, 1);
  assert.deepEqual(
    document.sources.map(({ repository }) => repository),
    definitions.map(({ url }) => url),
  );
  const imported = await send('/api/catalog-management/configuration', 'POST', {
    catalog_version: 1,
    sources: [{ name: 'New', repository: 'https://github.com/new/repo' }],
  });
  assert.deepEqual(await imported.json(), {
    added: [{ id: 'new', name: 'New', url: 'https://github.com/new/repo', setup: 'basic', entries: [] }],
    ignored: [],
  });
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

async function persistedRoute(t) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-web-registry-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const file = join(root, 'catalogSources.json');
  const sources = [
    { name: 'Anthropics', repository: 'https://github.com/anthropics/skills', mode: 'basic', entries: [] },
    {
      name: 'Team',
      repository: 'https://github.com/acme/team',
      mode: 'custom',
      entries: [{ kind: 'skill', path: 'skills', id: 'team-skills' }],
    },
  ];
  await writeFile(file, JSON.stringify({ catalog_version: 1, sources }));
  const workspace = createCatalogWorkspace(root);
  const { catalogDefinitions, catalogIdForName } = workspace;
  const route = createCatalogManagementRoute({ catalogDefinitions, catalogIdForName });
  const send = async (path, method, body) => {
    const response = await route(
      new Request(`http://kitia.local/api/catalog-management${path}`, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
    return { status: response.status, body: await response.json() };
  };
  const team = (await workspace.catalogDefinitions.list()).find(({ name }) => name === 'Team');
  return { send, team, workspace, bytes: () => readFile(file, 'utf8') };
}

test('Web catalog routes never save a registry that cannot be read back', async (t) => {
  const { send, team, bytes } = await persistedRoute(t);
  const before = await bytes();
  const fresh = { id: 'new', name: 'New', url: 'https://github.com/acme/new' };
  const requests = [
    ['', 'POST', { ...fresh, url: 'notaurl' }],
    ['', 'POST', { ...fresh, name: 'team' }],
    ['/preset', 'POST', { id: 'anthropics' }],
    [
      '/configuration',
      'POST',
      {
        catalog_version: 1,
        sources: [
          { name: 'New', repository: 'https://github.com/acme/new' },
          { name: 'Bad', repository: 'notaurl' },
        ],
      },
    ],
    ['', 'PATCH', { id: team.id, changes: { name: 'Anthropics' } }],
    ['', 'PATCH', { id: team.id, changes: { url: 'notaurl' } }],
  ];
  for (const request of requests) {
    const response = await send(...request);
    assert.equal(response.status, 500, JSON.stringify(request));
    assert.ok(response.body.error);
    assert.equal(await bytes(), before, JSON.stringify(request));
  }
});

test('Web catalog edits apply Custom mappings and a switch to Basic', async (t) => {
  const { send, team, workspace } = await persistedRoute(t);
  const saved = async () => (await workspace.catalogDefinitions.list()).find(({ name }) => name === 'Team');
  const mappings = { skill: ['skills', 'more'], agent: '', instruction: '' };
  assert.equal((await send('', 'PATCH', { id: team.id, changes: { setup: 'custom', mappings } })).status, 200);
  assert.deepEqual((await saved()).entries, [
    { kind: 'skill', path: 'skills', id: 'team-skills' },
    { kind: 'skill', path: 'more' },
  ]);
  assert.equal((await send('', 'PATCH', { id: team.id, changes: { setup: 'basic' } })).status, 200);
  assert.deepEqual([(await saved()).setup, (await saved()).entries], ['basic', []]);
});
