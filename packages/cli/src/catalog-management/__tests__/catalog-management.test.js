import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import * as commands from '../../catalog-management/index.js';
import { createCommandContext } from '../../command-line/context.js';

test('CLI management wrappers expose application list, edit, refresh, and configuration use cases', async () => {
  let definitions = [{ id: 'team', name: 'Team', url: 'https://team.test/repo' }];
  const calls = [];
  const ports = {
    catalogIdForName: (name) => name.toLowerCase(),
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
  assert.equal(configuration.catalog_version, 1);
  assert.deepEqual(
    configuration.sources.map(({ name }) => name),
    ['Team', 'Anthropics'],
  );
  const { added, ignored } = await commands.importConfiguredCatalogs(
    { catalog_version: 1, sources: [{ name: 'New', repository: 'https://github.com/new/repo' }] },
    ports,
  );
  assert.deepEqual(
    added.map(({ id }) => id),
    ['new'],
  );
  assert.deepEqual(ignored, []);
  assert.deepEqual(calls, ['team']);
});

test('CLI preset and import wrappers never save a registry that cannot be read back', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-cli-registry-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const file = join(root, 'catalogSources.json');
  const source = { name: 'Mine', repository: 'https://github.com/anthropics/skills', mode: 'basic', entries: [] };
  await writeFile(file, JSON.stringify({ catalog_version: 1, sources: [source] }));
  const ctx = createCommandContext({ cwd: root, home: root, configDir: root });
  const before = await readFile(file, 'utf8');

  await assert.rejects(commands.addConfiguredCatalogFromPreset('anthropics', ctx), /already registered/);
  const sources = [
    { name: 'Valid', repository: 'https://github.com/acme/valid' },
    { name: 'Invalid', repository: 'notaurl' },
  ];
  await assert.rejects(commands.importConfiguredCatalogs({ catalog_version: 1, sources }, ctx), /HTTPS GitHub URL/);
  assert.equal(await readFile(file, 'utf8'), before);
});
