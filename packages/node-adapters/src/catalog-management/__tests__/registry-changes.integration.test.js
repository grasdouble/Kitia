import assert from 'node:assert/strict';
import { lstat, mkdir, mkdtemp, readFile, rm, stat, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { importCollection } from '@grasdouble/kitia-application/collections';

import { createCollectionAdapter } from '../../collections/index.js';
import { createCatalogWorkspace, readImportText } from '../index.js';

const collection = (name) => ({
  collection_version: 1,
  catalogs: [
    {
      name,
      repository: `https://github.com/acme/${name}`,
      source_ref: 'a'.repeat(40),
      resources: [{ kind: 'agent', id: 'a', source_path: 'agents/a.md', description: 'A', license_status: 'MIT' }],
    },
  ],
});

async function configuration(t) {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-registry-changes-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  // Each command of a user has its own.
  const command = () => {
    const workspace = createCatalogWorkspace(join(directory, 'config'));
    const ports = { ...createCollectionAdapter(workspace), catalogDefinitions: workspace.catalogDefinitions };
    return { ...workspace, importNamed: (name) => importCollection(collection(name), ports) };
  };
  const names = async () => (await command().catalogDefinitions.list()).map(({ name }) => name).sort();
  return { directory, command, names };
}

test('changes of the catalogs made at the same time are all kept', async (t) => {
  const { command, names } = await configuration(t);
  const wanted = ['one', 'two', 'three', 'four', 'five', 'six'];
  await Promise.all(
    wanted.map((name, index) => {
      if (index % 2) return command().importNamed(name);
      const definition = { id: name, name, url: `https://github.com/acme/${name}`, setup: 'basic', entries: [] };
      return command().catalogDefinitions.add(definition);
    }),
  );
  assert.deepEqual(await names(), wanted.sort());

  const results = await Promise.allSettled([1, 2, 3].map(() => command().importNamed('seven')));
  assert.deepEqual(results.map(({ status }) => status).sort(), ['fulfilled', 'rejected', 'rejected']);
  assert.deepEqual(await names(), [...wanted, 'seven'].sort());
});

test(
  'a configuration that is a symbolic link stays one, with its permissions',
  { skip: process.platform === 'win32' },
  async (t) => {
    const { directory, command, names } = await configuration(t);
    const [file, link] = [join(directory, 'dotfiles.json'), join(directory, 'config/catalogSources.json')];
    await mkdir(join(directory, 'config'));
    await writeFile(file, '{"catalog_version":1,"sources":[]}', { mode: 0o600 });
    await symlink('../dotfiles.json', link);
    await command().importNamed('one');
    await command().catalogDefinitions.add({ id: 'two', name: 'two', url: 'https://github.com/acme/two' });
    assert.equal((await lstat(link)).isSymbolicLink(), true);
    assert.equal(JSON.parse(await readFile(file, 'utf8')).sources.length, 2);
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    assert.deepEqual(await names(), ['one', 'two']);
  },
);

test(
  'a configuration linked to a file that is missing is refused, and stays a link',
  { skip: process.platform === 'win32' },
  async (t) => {
    const { directory, command } = await configuration(t);
    const link = join(directory, 'config/catalogSources.json');
    await mkdir(join(directory, 'config'));
    await symlink('../unmounted/dotfiles.json', link);
    const definition = { id: 'one', name: 'one', url: 'https://github.com/acme/one' };
    for (const change of [() => command().importNamed('one'), () => command().catalogDefinitions.add(definition)]) {
      await assert.rejects(change(), /catalogSources\.json is a link to .*unmounted\/dotfiles\.json, which is missing/);
      assert.equal((await lstat(link)).isSymbolicLink(), true);
    }
    await assert.rejects(lstat(join(directory, 'unmounted')), { code: 'ENOENT' });
  },
);

test(
  'an import that is too large is refused before it is read',
  { skip: process.platform === 'win32' && 'NTFS would allocate the whole file.' },
  async (t) => {
    const { directory } = await configuration(t);
    const file = join(directory, 'large.json');
    await writeFile(file, '');
    // More than Node can read at once.
    await truncate(file, 2 ** 34);
    await assert.rejects(readImportText(file, 'Collection'), /no larger than 2 MiB/);
  },
);
