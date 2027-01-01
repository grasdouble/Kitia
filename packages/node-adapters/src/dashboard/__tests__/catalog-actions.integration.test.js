import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { createDashboardWorkspace } from '../index.js';

async function repository(root, name, skills) {
  const directory = join(root, name);
  for (const skill of skills) {
    await mkdir(join(directory, 'skills', skill), { recursive: true });
    await writeFile(join(directory, 'skills', skill, 'SKILL.md'), `---\nname: ${skill}\n---\n`);
  }
  const git = (...args) => execFileSync('git', ['-C', directory, ...args]);
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--no-gpg-sign', '-qm', 'base');
  return directory;
}

// Git reads each GitHub URL of the fixtures from a local repository, and no other protocol is allowed.
function localRemotes(t, remotes) {
  const settings = { GIT_ALLOW_PROTOCOL: 'file', GIT_CONFIG_COUNT: String(remotes.length) };
  for (const [index, [url, directory]] of remotes.entries()) {
    settings[`GIT_CONFIG_KEY_${index}`] = `url.${pathToFileURL(directory).href}.insteadOf`;
    settings[`GIT_CONFIG_VALUE_${index}`] = url;
  }
  const previous = Object.keys(settings).map((name) => [name, process.env[name]]);
  Object.assign(process.env, settings);
  t.after(() => {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-catalog-actions-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const config = join(root, 'config');
  localRemotes(t, [
    ['https://github.com/acme/tools', await repository(root, 'tools', ['review', 'ship'])],
    ['https://github.com/fixture/other', await repository(root, 'other', ['plan'])],
  ]);
  const workspace = createDashboardWorkspace({
    project: join(root, 'project'),
    user: join(root, 'user'),
    env: { KITIA_CONFIG_DIR: config },
    version: '5.3.3',
    entry: join(root, 'kitia.js'),
  });
  t.after(workspace.close);
  const sources = join(config, 'source-catalogs');
  const listed = async () => (await workspace.actions.catalogs()).catalogs;
  return { actions: workspace.actions, config, sources, listed };
}

test('adding a catalog from the dashboard indexes it, so it is listed with its resources', async (t) => {
  const { actions, listed } = await fixture(t);
  const added = await actions.catalogAdd({ name: 'Tools', url: 'https://github.com/acme/tools' });
  assert.deepEqual(added, { catalog: 'Tools', resources: 2 });
  const [tools] = await listed();
  assert.equal(tools.resourceCount, 2);
  assert.equal(tools.freshness, 'current');
});

test('removing a catalog deletes its index and clone, so its name can serve another repository', async (t) => {
  const { actions, sources, listed } = await fixture(t);
  await actions.catalogAdd({ name: 'Tools', url: 'https://github.com/acme/tools' });
  const [{ id }] = await listed();
  await actions.catalogRemove({ id });
  assert.deepEqual(await readdir(join(sources, '.kitia-index')), []);
  await assert.rejects(access(join(sources, 'repositories', id)), { code: 'ENOENT' });
  const added = await actions.catalogAdd({ name: 'Tools', url: 'https://github.com/fixture/other' });
  assert.equal(added.resources, 1);
});

test('an import indexes the added catalogs and reports the ones it could not read', async (t) => {
  const { actions, config, listed } = await fixture(t);
  await mkdir(join(config, '..', 'user'));
  const result = await actions.catalogImport({
    catalog_version: 1,
    sources: [
      { name: 'Tools', repository: 'https://github.com/acme/tools' },
      { name: 'Missing', repository: 'https://github.com/nobody/missing' },
    ],
  });
  assert.deepEqual(result.added, ['Tools', 'Missing']);
  assert.deepEqual(result.refreshed, [{ name: 'Tools', count: 2 }]);
  assert.equal(result.refreshFailures[0].name, 'Missing');
  assert.equal((await listed()).length, 2);
  const inventory = await actions.inventory({ scope: 'user' });
  // Saved and never read: the host asks to refresh it.
  assert.deepEqual(
    inventory.unavailable.map(({ catalog, missing }) => [catalog, missing]),
    [['Missing', true]],
  );
  const registry = JSON.parse(await readFile(join(config, 'catalogSources.json'), 'utf8'));
  assert.deepEqual(await actions.catalogExport(), registry);
});

// Git configurations often rewrite GitHub URLs, as these fixtures do: the clone still belongs to its catalog.
test('editing a catalog reindexes its existing clone under a rewritten repository URL', async (t) => {
  const { actions, listed } = await fixture(t);
  await actions.catalogAdd({ name: 'Tools', url: 'https://github.com/acme/tools' });
  const [{ id }] = await listed();
  const changes = { setup: 'custom', mappings: { skill: 'skills/review' } };
  assert.deepEqual(await actions.catalogEdit({ id, changes }), { catalog: 'Tools', resources: 1 });
});
