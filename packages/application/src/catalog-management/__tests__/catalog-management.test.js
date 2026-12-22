import assert from 'node:assert/strict';
import test from 'node:test';

import * as management from '../index.js';

test('application catalog management persists source changes and refreshes independently with counts', async () => {
  const calls = [];
  let definitions = [
    { id: 'one', name: 'One', url: 'one' },
    { id: 'two', name: 'Two', url: 'two' },
  ];
  const catalogDefinitions = {
    async list() {
      return definitions;
    },
    async add(definition) {
      definitions = [...definitions, definition];
      return definitions;
    },
    async edit(id, changes) {
      definitions = definitions.map((item) => (item.id === id ? { ...item, ...changes } : item));
      return definitions;
    },
    async remove(id) {
      definitions = definitions.filter((item) => item.id !== id);
      return definitions;
    },
  };
  const catalogIndex = {
    async refresh(id) {
      calls.push(id);
      if (id === 'two') throw new Error('offline');
      return { added: 2, updated: 1, removed: 0 };
    },
  };

  assert.deepEqual(
    (await management.listCatalogs({ query: 'on' }, { catalogDefinitions })).catalogs.map(({ id }) => id),
    ['one'],
  );
  await management.addCatalog({ id: 'three', name: 'Three', url: 'three' }, { catalogDefinitions });
  await management.editCatalog('three', { name: 'Third' }, { catalogDefinitions });
  const refreshed = await management.refreshAllCatalogs({}, { catalogDefinitions, catalogIndex });
  assert.deepEqual(calls, ['one', 'two', 'three']);
  assert.deepEqual(refreshed.counts, { succeeded: 2, failed: 1, added: 4, updated: 2, removed: 0 });
  assert.deepEqual(refreshed.errors, [{ catalog: 'two', message: 'offline' }]);
  assert.deepEqual(refreshed.results, [
    { catalog: 'one', added: 2, updated: 1, removed: 0 },
    { catalog: 'three', added: 2, updated: 1, removed: 0 },
  ]);
  await management.removeCatalog('three', { catalogDefinitions });
  assert.deepEqual(
    definitions.map(({ id }) => id),
    ['one', 'two'],
  );
});

test('refreshing one catalog reports its indexed resource counts', async () => {
  const result = await management.refreshCatalog('one', {
    catalogDefinitions: {
      async list() {
        return [{ id: 'one' }];
      },
    },
    catalogIndex: {
      async refresh(id) {
        return { id, added: 1, updated: 0, removed: 2 };
      },
    },
  });
  assert.deepEqual(result, { catalog: 'one', added: 1, updated: 0, removed: 2 });
});

test('default presets add a normalized catalog definition without preset injection', async () => {
  const definitions = [];
  await management.addCatalogFromPreset('anthropics', {
    catalogDefinitions: {
      async list() {
        return definitions;
      },
      async add(definition) {
        definitions.push(definition);
      },
    },
  });
  assert.deepEqual(definitions, [
    {
      id: 'anthropics',
      name: 'Anthropics',
      url: 'https://github.com/anthropics/skills',
      setup: 'basic',
      entries: [],
    },
  ]);
});

test('preset setup, custom mappings, freshness, and versioned configuration preserve conflicts', async () => {
  let definitions = [{ id: 'existing', name: 'Existing', url: 'https://example.test/repo' }];
  const catalogDefinitions = {
    async list() {
      return definitions;
    },
    async add(item) {
      definitions = [...definitions, item];
    },
    async edit(id, changes) {
      definitions = definitions.map((item) => (item.id === id ? { ...item, ...changes } : item));
    },
    async remove(id) {
      definitions = definitions.filter((item) => item.id !== id);
    },
  };
  let refreshes = 0;
  const catalogIndex = {
    async status(id) {
      return { id, freshness: 'stale', unavailable: false, resources: 4, installed: 1 };
    },
    async refresh() {
      refreshes += 1;
      return { added: 0, updated: 0, removed: 0 };
    },
  };
  const presets = [
    { id: 'community', name: 'Community', url: 'https://community.test/catalog', discoveryPath: 'catalog' },
  ];
  await management.addCatalogFromPreset('community', { catalogDefinitions, catalogPresets: presets });
  await management.editCatalog(
    'community',
    { setup: 'custom', mappings: { skill: 'skills', agent: 'agents' } },
    { catalogDefinitions },
  );
  const statuses = await management.getCatalogStatuses({}, { catalogDefinitions, catalogIndex });
  assert.deepEqual(
    statuses.catalogs.map(({ id }) => id),
    ['community', 'existing'],
  );
  assert.equal(statuses.catalogs[0].name, 'Community');
  assert.equal(refreshes, 0);
  const exported = await management.exportCatalogConfiguration({}, { catalogDefinitions });
  assert.equal(exported.version, 1);
  const imported = await management.importCatalogConfiguration(
    {
      version: 1,
      catalogs: [
        { id: 'duplicate', name: 'Other', url: 'https://example.test/repo' },
        { id: 'new', name: 'New', url: 'https://new.test/repo' },
      ],
    },
    { catalogDefinitions },
  );
  assert.deepEqual(imported.imported, ['new']);
  assert.equal(imported.conflicts.length, 1);
});
test('catalog status failures stay unavailable and invalid configuration versions are rejected', async () => {
  const result = await management.getCatalogStatuses(
    {},
    {
      catalogDefinitions: {
        async list() {
          return [{ id: 'offline', name: 'Offline', url: 'offline' }];
        },
      },
      catalogIndex: {
        async status() {
          throw new Error('network down');
        },
      },
    },
  );
  assert.deepEqual(result.catalogs[0], {
    id: 'offline',
    name: 'Offline',
    url: 'offline',
    unavailable: true,
    error: 'network down',
  });
  await assert.rejects(
    management.importCatalogConfiguration(
      { version: 2, catalogs: [] },
      {
        catalogDefinitions: {
          async list() {
            return [];
          },
        },
      },
    ),
    /Unsupported catalog configuration/,
  );
});
