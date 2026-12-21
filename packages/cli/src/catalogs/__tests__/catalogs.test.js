import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { createCatalogIndexReader, createCatalogIndexRefresher } from '@grasdouble/kitia-node-adapters/catalogs';

import { runCatalogListCommand } from '../../catalogs/index.js';

test('CLI catalog listing covers each standalone kind and returns one native result per client offer', async () => {
  const resources = [
    { id: 'skill-a', kind: 'skill', name: 'Skill', licenseStatus: 'approved', licenseSpdx: 'MIT OR Apache-2.0' },
    { id: 'agent-a', kind: 'agent', name: 'Agent' },
    { id: 'instruction-a', kind: 'instruction', name: 'Instruction' },
    { id: 'plugin@claude', kind: 'plugin', name: 'Plugin', client: 'claude', packagePath: 'plugins/x', ref: 'a1' },
    { id: 'plugin@copilot', kind: 'plugin', name: 'Plugin', client: 'copilot', packagePath: 'plugins/x', ref: 'a1' },
    { id: 'plugin@omp', kind: 'plugin', name: 'Plugin', client: 'omp', packagePath: 'plugins/x', ref: 'a1' },
  ];
  const catalogIndex = {
    async read() {
      return { resources, unavailable: [], empty: [] };
    },
  };

  for (const kind of ['skill', 'agent', 'instruction']) {
    const result = await runCatalogListCommand({ kind }, { catalogIndex });
    assert.deepEqual(
      result.resources.map(({ id }) => id),
      [`${kind}-a`],
    );
  }
  const licensed = await runCatalogListCommand({ license: 'Apache-2.0' }, { catalogIndex });
  assert.deepEqual(
    licensed.resources.map(({ id }) => id),
    ['skill-a'],
  );
  const plugins = await runCatalogListCommand({ kind: 'plugin' }, { catalogIndex });
  assert.deepEqual(
    plugins.resources.map(({ client }) => client),
    ['claude', 'copilot', 'omp'],
  );
});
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
    const result = await runCatalogListCommand({ tag: 'release', status: 'stable' }, { catalogIndex });

    assert.deepEqual(
      result.resources.map(({ kind, client }) => `${kind}:${client ?? ''}`),
      ['skill:', 'agent:', 'instruction:', 'plugin:claude', 'plugin:copilot', 'plugin:omp'],
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
