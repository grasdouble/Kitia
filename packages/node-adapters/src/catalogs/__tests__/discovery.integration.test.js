import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { discoverCatalogResources } from '@grasdouble/kitia-application/catalogs';

import { createCatalogIndexReader, createCatalogIndexRefresher } from '../index.js';

test('refresh, read, and filter preserve validated metadata for all kinds and native clients', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-metadata-filter-'));
  const repository = join(directory, 'repo');
  const indexDirectory = join(directory, 'indexes');
  const definition = { id: 'team', name: 'Team', url: repository, setup: 'basic' };
  const git = (...args) => execFileSync('git', ['-C', repository, ...args], { encoding: 'utf8' }).trim();
  const write = async (path, content) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  };
  try {
    await write(
      join(repository, 'skills', 'ship', 'SKILL.md'),
      '---\nname: Ship\ndescription: Release helper\ntags:\n  - release\nstatus: stable\n---\n',
    );
    await write(
      join(repository, 'agents', 'reviewer.agent.md'),
      '---\nname: Reviewer\ndescription: Review changes\ntags:\n  - release\nstatus: stable\n---\n',
    );
    await write(
      join(repository, 'instructions', 'rules.instructions.md'),
      '---\nname: Rules\ndescription: Repository rules\ntags:\n  - release\nstatus: stable\n---\n',
    );
    await write(
      join(repository, '.claude-plugin', 'marketplace.json'),
      JSON.stringify({
        name: 'team-market',
        owner: { name: 'Team' },
        plugins: [{ name: 'native-tools', source: './plugins/native-tools', tags: ['release'], status: 'stable' }],
      }),
    );
    await mkdir(join(repository, 'plugins', 'native-tools'), { recursive: true });
    execFileSync('git', ['init', '-q', repository]);
    git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-qm', 'catalog metadata');
    await createCatalogIndexRefresher({ indexDirectory })(definition);
    const catalogIndex = createCatalogIndexReader({
      catalogDefinitions: { list: async () => [definition] },
      indexDirectory,
    });
    const result = await discoverCatalogResources({ tag: 'release', status: 'stable' }, { catalogIndex });

    assert.deepEqual(
      result.resources.map(({ kind, client }) => `${kind}:${client ?? ''}`),
      ['skill:', 'agent:', 'instruction:', 'plugin:claude', 'plugin:copilot', 'plugin:omp'],
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
