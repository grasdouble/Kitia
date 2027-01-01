import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createCollectionAdapter } from '../../collections/index.js';
import { createCatalogWorkspace } from '../workspace.js';

const registry = {
  catalog_version: 1,
  sources: [
    { name: 'Team', repository: 'https://github.com/acme/team', mode: 'basic', entries: [] },
    { name: 'Other', repository: 'https://github.com/acme/other', mode: 'basic', entries: [] },
  ],
};

async function workspaceFixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-registry-write-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const file = join(root, 'catalogSources.json');
  await writeFile(file, JSON.stringify(registry));
  const workspace = createCatalogWorkspace(root);
  return { file, workspace, bytes: () => readFile(file, 'utf8') };
}

const fresh = { id: 'new', name: 'New', url: 'https://github.com/acme/new' };

test('the registry refuses every write that would make it unreadable, byte for byte', async (t) => {
  const { workspace, bytes } = await workspaceFixture(t);
  const before = await bytes();
  const { catalogDefinitions } = workspace;
  const [team] = await catalogDefinitions.list();
  const writes = [
    [() => catalogDefinitions.add({ ...fresh, url: 'notaurl' }), /HTTPS GitHub URL/],
    [() => catalogDefinitions.add({ ...fresh, name: 'team' }), /Duplicate catalog/],
    [() => catalogDefinitions.add({ ...fresh, url: 'https://github.com/ACME/Team.git' }), /Duplicate catalog/],
    [() => catalogDefinitions.add({ ...fresh, name: 'a/b' }), /Invalid catalog name/],
    [() => catalogDefinitions.add({ ...fresh, setup: 'custom', mappings: { skill: '../up' } }), /Unsafe catalog/],
    [() => catalogDefinitions.edit(team.id, { url: 'notaurl' }), /HTTPS GitHub URL/],
    [() => catalogDefinitions.edit(team.id, { name: 'Other' }), /Duplicate catalog/],
  ];
  for (const [write, refusal] of writes) {
    await assert.rejects(write, refusal);
    assert.equal(await bytes(), before);
  }
});

test('a Custom definition with blank kinds saves only the filled ones', async (t) => {
  const { workspace } = await workspaceFixture(t);
  await workspace.catalogDefinitions.add({
    ...fresh,
    setup: 'custom',
    mappings: { skill: ['skills', 'more/skills'], agent: '', instruction: '' },
  });
  const added = (await workspace.catalogDefinitions.list()).find(({ name }) => name === 'New');
  assert.deepEqual(added.entries, [
    { kind: 'skill', path: 'skills' },
    { kind: 'skill', path: 'more/skills' },
  ]);
});

test('collection publication refuses an unreadable registry before writing any file', async (t) => {
  const { file, workspace, bytes } = await workspaceFixture(t);
  const before = await bytes();
  const publisher = createCollectionAdapter({
    catalogDefinitionsFile: file,
    indexDirectory: workspace.indexDirectory,
    indexWriteFileFor: workspace.indexWriteFileFor,
    catalogDefinitions: workspace.catalogDefinitions,
    encodeDefinitions: workspace.encodeDefinitions,
  }).collectionPublisher;
  await assert.rejects(
    publisher.publish({
      definitions: [{ ...fresh, name: 'catalogSources' }],
      indexes: [{ id: 'new', index: { catalog_name: 'catalogSources' } }],
    }),
    /Invalid catalog name/,
  );
  assert.equal(await bytes(), before);
  await assert.rejects(readFile(workspace.indexWriteFileFor({ name: 'catalogSources' })), { code: 'ENOENT' });
});
