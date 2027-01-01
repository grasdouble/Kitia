import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { runCli } from '../../command-line/index.js';

const first = 'https://github.com/acme/first';
const second = 'https://github.com/acme/second';

async function put(path, contents) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, contents);
}

async function repository(directory, skill) {
  await put(join(directory, 'skills', skill, 'SKILL.md'), `---\nname: ${skill}\n---\n`);
  const git = (...args) => execFileSync('git', ['-C', directory, ...args]);
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--no-gpg-sign', '-qm', 'base');
}

// Git reads both URLs from local repositories, allows no other protocol, and ignores the user's configuration.
async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'kitia-cli-catalog-files-'));
  t.after(() => rm(cwd, { force: true, recursive: true }));
  let rules = '';
  for (const [url, skill] of [
    [first, 'alpha'],
    [second, 'beta'],
  ]) {
    const directory = join(cwd, 'upstream', skill);
    await repository(directory, skill);
    rules += `[url "${pathToFileURL(directory).href}"]\n\tinsteadOf = ${url}\n`;
  }
  await writeFile(join(cwd, 'gitconfig'), rules);
  const settings = { GIT_ALLOW_PROTOCOL: 'file', GIT_CONFIG_GLOBAL: join(cwd, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  const previous = Object.keys(settings).map((name) => [name, process.env[name]]);
  Object.assign(process.env, settings);
  t.after(() => {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  const configDir = join(cwd, 'config');
  const invoke = async (...args) => {
    let out = '';
    let err = '';
    const code = await runCli(['catalog', ...args], {
      version: '4.2.0',
      cwd,
      home: cwd,
      configDir,
      stdout: { write: (text) => (out += text) },
      stderr: { write: (text) => (err += text) },
    });
    return { code, out, err };
  };
  return {
    cwd,
    invoke,
    registry: join(configDir, 'catalogSources.json'),
    clones: join(configDir, 'source-catalogs', 'repositories'),
  };
}

test('catalog remove drops the clone, so its name can take another repository', async (t) => {
  const { cwd, invoke, clones } = await fixture(t);
  assert.equal((await invoke('add', 'Team', first)).code, 0);
  const installed = join(cwd, '.agents', 'skills', 'alpha', 'SKILL.md');
  await put(installed, 'local installed bytes');

  assert.deepEqual(await invoke('remove', 'team'), { code: 0, out: 'Removed user catalog Team.\n', err: '' });
  assert.deepEqual(await readdir(clones), []);
  assert.equal(await readFile(installed, 'utf8'), 'local installed bytes');
  assert.deepEqual(await invoke('add', 'Team', second), {
    code: 0,
    out: 'Added catalog Team (acme/second).\n',
    err: '',
  });
});

test('catalog add replaces a clone of another repository left under its name', async (t) => {
  const { invoke, registry } = await fixture(t);
  assert.equal((await invoke('add', 'Team', first)).code, 0);
  // The definition goes without its files, as when the registry is edited by hand.
  await rm(registry);

  const added = await invoke('add', 'Team', second);
  assert.equal(added.code, 0, added.err);
});

test('catalog import replaces a clone of another repository left under an imported name', async (t) => {
  const { cwd, invoke, registry } = await fixture(t);
  assert.equal((await invoke('add', 'Team', first)).code, 0);
  await rm(registry);
  await put(
    join(cwd, 'configuration.json'),
    JSON.stringify({ catalog_version: 1, sources: [{ name: 'Team', repository: second }] }),
  );

  assert.deepEqual(await invoke('import', 'configuration.json'), {
    code: 0,
    out: 'Catalog import: 1 added, 0 ignored.\nAdded: Team\nRefreshed catalog Team · 1 resources indexed.\n',
    err: '',
  });
});

test('catalog import accepts a file of up to 2 MiB and refuses a larger one before any change', async (t) => {
  const { cwd, invoke, registry } = await fixture(t);
  const limit = 2 * 1024 * 1024;
  const importOf = async (name, repository, size) => {
    const document = JSON.stringify({ catalog_version: 1, sources: [{ name, repository }] });
    await put(join(cwd, 'configuration.json'), document.padEnd(size));
    return invoke('import', 'configuration.json');
  };

  const refused = await importOf('Above', first, limit + 1);
  assert.equal(refused.code, 1);
  assert.equal(refused.out, '');
  assert.match(refused.err, /Catalog configuration must be a JSON file no larger than 2 MiB/);
  await assert.rejects(readFile(registry), { code: 'ENOENT' });

  for (const [name, repository, size] of [
    ['Below', first, limit - 1],
    ['At', second, limit],
  ]) {
    const imported = await importOf(name, repository, size);
    assert.equal(imported.code, 0, `${name}: ${imported.err}`);
  }
});
