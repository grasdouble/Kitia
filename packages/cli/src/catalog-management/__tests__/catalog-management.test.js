import assert from 'node:assert/strict';
import test from 'node:test';

import * as commands from '../../catalog-management/index.js';

test('CLI management wrappers expose application list, edit, refresh, and configuration use cases', async () => {
  let definitions = [{ id: 'team', name: 'Team', url: 'https://team.test/repo' }];
  const calls = [];
  const ports = {
    catalogDefinitions: {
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
    },
    catalogIndex: {
      async status(id) {
        return { id, freshness: 'current' };
      },
      async refresh(id) {
        calls.push(id);
        return { added: 1, updated: 0, removed: 0 };
      },
    },
  };
  assert.deepEqual(
    (await commands.listConfiguredCatalogs({ query: 'team' }, ports)).catalogs.map(({ id }) => id),
    ['team'],
  );
  await commands.addConfiguredCatalogFromPreset('anthropics', ports);
  await commands.editConfiguredCatalog('team', { setup: 'custom', mappings: { skill: 'skills' } }, ports);
  assert.equal((await commands.getConfiguredCatalogStatuses({}, ports)).catalogs[0].freshness, 'current');
  assert.deepEqual(await commands.refreshConfiguredCatalog('team', ports), {
    catalog: 'team',
    added: 1,
    updated: 0,
    removed: 0,
  });
  const configuration = await commands.exportConfiguredCatalogs({}, ports);
  assert.equal(configuration.version, 1);
  assert.deepEqual(
    configuration.catalogs.map(({ id }) => id),
    ['team', 'anthropics'],
  );
  assert.deepEqual(
    await commands.importConfiguredCatalogs(
      { version: 1, catalogs: [{ id: 'new', name: 'New', url: 'https://new.test/repo' }] },
      ports,
    ),
    { imported: ['new'], conflicts: [] },
  );
  assert.deepEqual(calls, ['team']);
});
