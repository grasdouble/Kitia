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

test('one refresh and a refresh of all report the indexed resources', async () => {
  const ports = {
    catalogDefinitions: { list: async () => [{ id: 'one', name: 'One', url: 'https://github.com/acme/one' }] },
    catalogIndex: { refresh: async () => ({ resources: 4 }) },
  };
  assert.equal((await management.refreshCatalog('one', ports)).resources, 4);
  assert.equal((await management.refreshAllCatalogs({}, ports)).results[0].resources, 4);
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
  let definitions = [{ id: 'existing', name: 'Existing', url: 'https://github.com/example/repo' }];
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
  assert.equal(statuses.catalogs[0].freshness, 'stale');
  assert.equal(refreshes, 0);
  const exported = await management.exportCatalogConfiguration({}, { catalogDefinitions });
  assert.equal(exported.catalog_version, 1);
  assert.deepEqual(exported.sources[0], {
    name: 'Existing',
    repository: 'https://github.com/example/repo',
    mode: 'basic',
    entries: [],
  });
  const imported = await management.importCatalogConfiguration(
    registry(
      { name: 'Other', repository: 'https://github.com/example/repo' },
      { name: 'New', repository: 'https://github.com/new/repo' },
    ),
    { catalogDefinitions, catalogIdForName },
  );
  assert.deepEqual(
    imported.added.map(({ name }) => name),
    ['New'],
  );
  assert.deepEqual(imported.ignored, [
    { name: 'Other', reason: 'Repository already registered as another catalog (example/repo).' },
  ]);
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
      { catalog_version: 2, sources: [] },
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

const registry = (...sources) => ({ catalog_version: 1, sources });
const catalogIdForName = (name) => `id-${name.toLowerCase()}`;

function recordedDefinitions(definitions = []) {
  const writes = [];
  return {
    writes,
    catalogIdForName,
    catalogDefinitions: {
      async list() {
        return definitions;
      },
      async add(definition) {
        writes.push(['add', definition]);
      },
      async edit(id, changes) {
        writes.push(['edit', id, changes]);
      },
    },
  };
}

const team = { id: 'sha-team', name: 'Team', url: 'https://github.com/acme/team' };

test('an import with one invalid catalog saves none of them', async () => {
  const ports = recordedDefinitions();
  const document = registry(
    { name: 'Valid', repository: 'https://github.com/acme/valid' },
    { name: 'Invalid', repository: 'notaurl' },
  );
  await assert.rejects(management.importCatalogConfiguration(document, ports), /HTTPS GitHub URL/);
  assert.deepEqual(ports.writes, []);
});

test('an import ignores a configured name or repository, however it is written, and says why', async () => {
  const ports = recordedDefinitions([team]);
  const document = registry(
    { name: 'Copy', repository: 'https://github.com/Acme/Team.git' },
    { name: 'team', repository: 'https://github.com/acme/elsewhere' },
  );
  assert.deepEqual(await management.importCatalogConfiguration(document, ports), {
    added: [],
    ignored: [
      { name: 'Copy', reason: 'Repository already registered as another catalog (Acme/Team).' },
      { name: 'team', reason: 'Catalog name already exists.' },
    ],
  });
  assert.deepEqual(ports.writes, []);
});

// Definitions kept in memory, and the index operations asked for them.
function indexedPorts(definitions = [], { broken = [] } = {}) {
  const events = [];
  let stored = definitions;
  return {
    events,
    catalogIdForName,
    stored: () => stored.map(({ name }) => name),
    catalogDefinitions: {
      async list() {
        return stored;
      },
      async add(definition) {
        events.push(`save ${definition.name}`);
        stored = [...stored, definition];
      },
      async edit(id, changes) {
        events.push(`save ${id}`);
        stored = stored.map((item) => (item.id === id ? { ...item, ...changes } : item));
      },
      async remove(id) {
        events.push(`delete ${id}`);
        stored = stored.filter((item) => item.id !== id);
      },
    },
    catalogFiles: {
      async index({ name, url }) {
        events.push(`index ${name} ${url}`);
        if (broken.includes(name)) throw new Error(`cannot read ${name}`);
        return { resources: 3 };
      },
      async release({ id }) {
        events.push(`release ${id}`);
      },
      async forget({ id }) {
        events.push(`forget ${id}`);
      },
    },
  };
}

const registered = {
  id: 'id-team',
  name: 'Team',
  url: 'https://github.com/acme/team',
  setup: 'basic',
  entries: [],
};

test('an added catalog is indexed before it is saved and reports its resources', async () => {
  const ports = indexedPorts();
  const result = await management.addIndexedCatalog({ name: 'Team', url: registered.url }, ports);
  assert.deepEqual(result, { catalog: 'Team', resources: 3 });
  assert.deepEqual(ports.events, ['release id-team', `index Team ${registered.url}`, 'save Team']);
  assert.deepEqual(await ports.catalogDefinitions.list(), [registered]);
});

test('an added preset is indexed too, and a refused definition is not cloned', async () => {
  const ports = indexedPorts();
  assert.deepEqual(await management.addIndexedPreset('anthropics', ports), { catalog: 'Anthropics', resources: 3 });
  await assert.rejects(management.addIndexedPreset('anthropics', ports), /already exists/);
  await assert.rejects(management.addIndexedCatalog({ name: 'Bad', url: 'notaurl' }, ports), /HTTPS GitHub URL/);
  assert.equal(ports.events.filter((event) => event.startsWith('index')).length, 1);
});

test('a preset is saved under its legacy catalog name', async () => {
  const ports = indexedPorts();
  assert.deepEqual(await management.addIndexedPreset('matt-pocock', ports), { catalog: 'matt-pocock', resources: 3 });
});

test('a catalog that cannot be indexed is not saved', async () => {
  const ports = indexedPorts([], { broken: ['Team'] });
  await assert.rejects(management.addIndexedCatalog({ name: 'Team', url: registered.url }, ports), /cannot read Team/);
  assert.deepEqual(ports.stored(), []);
});

test('an edit indexes the new repository before saving it, and nothing is saved when that fails', async () => {
  const ports = indexedPorts([registered], { broken: ['Team'] });
  const url = 'https://github.com/acme/moved';
  await assert.rejects(management.editIndexedCatalog('id-team', { url }, ports), /cannot read Team/);
  assert.deepEqual(ports.events, ['release id-team', `index Team ${url}`]);
});

test('a renamed catalog leaves no index under its former name', async () => {
  const ports = indexedPorts([registered]);
  const result = await management.editIndexedCatalog('id-team', { name: 'Crew' }, ports);
  assert.deepEqual(result, { catalog: 'Crew', resources: 3 });
  assert.deepEqual(ports.events, ['release id-crew', `index Crew ${registered.url}`, 'save id-team', 'forget id-team']);
});

test('an edit that keeps the name and repository keeps its clone', async () => {
  const ports = indexedPorts([registered]);
  await management.editIndexedCatalog('id-team', { setup: 'custom', mappings: { skill: 'skills' } }, ports);
  assert.deepEqual(ports.events, [`index Team ${registered.url}`, 'save id-team']);
});

test('a removed catalog is forgotten with its index', async () => {
  const ports = indexedPorts([registered]);
  assert.deepEqual(await management.removeIndexedCatalog('id-team', ports), { catalog: 'Team' });
  assert.deepEqual(ports.events, ['delete id-team', 'forget id-team']);
  await assert.rejects(management.removeIndexedCatalog('id-team', ports), /Unknown catalog/);
});

test('an import indexes what it adds and keeps the catalogs whose index fails', async () => {
  const ports = indexedPorts([registered], { broken: ['Broken'] });
  const document = registry(
    { name: 'Team', repository: 'https://github.com/acme/team' },
    { name: 'Broken', repository: 'https://github.com/acme/broken' },
    { name: 'Good', repository: 'https://github.com/acme/good' },
  );
  assert.deepEqual(await management.importIndexedCatalogs(document, ports), {
    added: ['Broken', 'Good'],
    ignored: [{ name: 'Team', reason: 'Catalog name already exists.' }],
    refreshed: [{ name: 'Good', count: 3 }],
    refreshFailures: [{ name: 'Broken', message: 'cannot read Broken' }],
  });
  assert.deepEqual(ports.stored(), ['Team', 'Broken', 'Good']);
});

test('an edit saves the form mappings as entries', async () => {
  const ports = recordedDefinitions([{ ...team, setup: 'custom', entries: [{ kind: 'skill', path: 'skills' }] }]);
  await management.editCatalog('sha-team', { setup: 'custom', mappings: { skill: 'moved', agent: '' } }, ports);
  assert.deepEqual(ports.writes, [
    ['edit', 'sha-team', { setup: 'custom', entries: [{ kind: 'skill', path: 'moved' }] }],
  ]);
});

test('a preset whose repository is already registered is refused before saving', async () => {
  const ports = recordedDefinitions([{ id: 'sha', name: 'Mine', url: 'https://github.com/anthropics/skills' }]);
  await assert.rejects(management.addCatalogFromPreset('anthropics', ports), /already registered/);
  assert.deepEqual(ports.writes, []);
});
