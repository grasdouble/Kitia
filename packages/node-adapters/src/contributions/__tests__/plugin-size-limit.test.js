import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createContributionAdapter } from '../index.js';

test('native plugin contribution rejects a file above the contribution size limit', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-plugin-size-'));
  try {
    await mkdir(join(root, '.claude-plugin'));
    await writeFile(join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'review', version: '1.0.0' }));
    await writeFile(join(root, 'large.md'), Buffer.alloc(2 * 1024 * 1024 + 1, 0x61));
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
        marketplaceManifest: { path: '.claude-plugin/marketplace.json', value: { name: 'team-tools', plugins: [] } },
      }),
    });
    await assert.rejects(
      adapter.inspect({ kind: 'plugin', mode: 'add', packagePath: 'plugins/review', pluginName: 'review' }),
      (error) => error.code === 'size-limit',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
