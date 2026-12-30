import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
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

test('native plugin contribution accepts useful package assets above the standalone file limit', async () => {
  const { root, adapter } = await pluginFixture(3 * 1024 * 1024);
  try {
    const review = await adapter.inspect(request);
    assert.ok(review.files.some(({ path, size }) => path === 'plugins/review/large.md' && size === 3 * 1024 * 1024));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('native plugin contribution rejects a file above the plugin package file limit', async () => {
  const { root, adapter } = await pluginFixture(8 * 1024 * 1024 + 1);
  try {
    await assert.rejects(adapter.inspect(request), (error) => error.code === 'size-limit');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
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
