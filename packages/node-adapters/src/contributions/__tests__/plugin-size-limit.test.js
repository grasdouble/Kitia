import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { createContributionAdapter } from '../index.js';

async function pluginFixture(size) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-plugin-size-'));
  await mkdir(join(root, '.claude-plugin'));
  await writeFile(join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'review', version: '1.0.0' }));
  await writeFile(join(root, 'large.md'), Buffer.alloc(size, 0x61));
  const adapter = createContributionAdapter({
    runGithubCommand: async () => ({ stdout: '', stderr: '' }),
    resolveRequest: async () => ({
      directory: root,
      repository: 'https://github.com/acme/tools.git',
      repositoryName: 'acme/tools',
      baseBranch: 'main',
      base: 'a'.repeat(40),
      repositoryPath: 'plugins/review',
      client: 'claude',
      marketplaceManifest: {
        path: '.claude-plugin/marketplace.json',
        value: { name: 'team-tools', plugins: [] },
        text: '{"name":"team-tools","plugins":[]}',
      },
    }),
  });
  return { root, adapter };
}

const request = { kind: 'plugin', mode: 'add', packagePath: 'plugins/review', pluginName: 'review' };

const mebibyte = 1024 * 1024;

test('a plugin package has the limits of a skill: 2 MiB per file, 8 MiB in total and 512 entries', async (t) => {
  const { root, adapter } = await pluginFixture(2 * mebibyte);
  t.after(() => rm(root, { recursive: true, force: true }));
  const isRefused = () =>
    adapter.inspect(request).then(
      () => false,
      ({ code }) => code === 'size-limit' || assert.fail(code),
    );
  const file = (name, size) => writeFile(join(root, name), Buffer.alloc(size, 0x61));
  assert.equal(await isRefused(), false, 'a file of 2 MiB');
  await file('large.md', 2 * mebibyte + 1);
  assert.equal(await isRefused(), true, 'a larger file');

  const { size: manifest } = await stat(join(root, '.claude-plugin/plugin.json'));
  for (const name of ['large.md', 'b.md', 'c.md']) await file(name, 2 * mebibyte);
  await file('d.md', 2 * mebibyte - manifest);
  assert.equal(await isRefused(), false, '8 MiB in total');
  await file('e.md', 1);
  assert.equal(await isRefused(), true, 'one more byte');

  for (const name of ['large.md', 'b.md', 'c.md', 'd.md', 'e.md']) await rm(join(root, name));
  // The manifest, its directory and the one of the files are entries too.
  await mkdir(join(root, 'files'));
  for (let index = 0; index < 509; index += 1) await file(`files/${index}.md`, 1);
  assert.equal(await isRefused(), false, '512 entries');
  await file('files/last.md', 1);
  assert.equal(await isRefused(), true, '513 entries');
});

test('native plugin contribution refuses local dependencies and caches, which it would not publish', async () => {
  for (const path of ['node_modules/x/index.js', '.cache/x', 'lib/__pycache__/x.pyc']) {
    const { root, adapter } = await pluginFixture(10);
    try {
      const file = join(root, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, 'local');
      await assert.rejects(adapter.inspect(request), /Remove local metadata or dependencies before reviewing/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});
