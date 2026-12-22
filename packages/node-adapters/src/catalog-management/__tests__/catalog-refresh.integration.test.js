import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { createCatalogIndexRefresher } from '../../catalogs/index.js';
import { createCatalogManagementAdapter } from '../index.js';

async function put(file, content) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

test('persisted Custom setup mappings drive a real index refresh for every standalone kind', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-custom-catalog-'));
  const checkout = join(directory, 'repo');
  const indexDirectory = join(directory, 'indexes');
  try {
    await put(
      join(checkout, 'outside', 'skills', 'meteor', 'SKILL.md'),
      '---\nname: Meteor\ndescription: Custom skill\n---\n',
    );
    await put(
      join(checkout, 'outside', 'agents', 'reviewer.agent.md'),
      '---\nname: Reviewer\ndescription: Custom agent\n---\n',
    );
    await put(
      join(checkout, 'outside', 'instructions', 'rules.instructions.md'),
      '---\nname: Rules\ndescription: Custom instruction\n---\n',
    );
    execFileSync('git', ['init', '-q', checkout]);
    execFileSync('git', ['-C', checkout, '-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'add', '.']);
    execFileSync('git', [
      '-C',
      checkout,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.test',
      'commit',
      '-qm',
      'custom catalog',
    ]);
    const refreshIndex = createCatalogIndexRefresher({ indexDirectory });
    const adapter = createCatalogManagementAdapter({
      filePath: join(directory, 'catalog-definitions.json'),
      refreshIndex,
      readStatus: async () => ({ freshness: 'current' }),
    });
    await adapter.catalogDefinitions.add({
      id: 'custom',
      name: 'Custom',
      url: checkout,
      setup: 'basic',
    });
    await adapter.catalogDefinitions.edit('custom', {
      setup: 'custom',
      mappings: {
        skill: 'outside/skills',
        agent: 'outside/agents',
        instruction: 'outside/instructions',
      },
    });
    const result = await adapter.catalogIndex.refresh('custom');
    const snapshot = JSON.parse(await readFile(join(indexDirectory, 'custom.json'), 'utf8'));
    assert.equal(result.resources, 3);
    assert.deepEqual(
      snapshot.resources.map(({ kind, source_path }) => [kind, source_path]),
      [
        ['skill', 'outside/skills/meteor'],
        ['agent', 'outside/agents/reviewer.agent.md'],
        ['instruction', 'outside/instructions/rules.instructions.md'],
      ],
    );
    const tree = execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD:outside/skills/meteor'], { encoding: 'utf8' });
    assert.equal(snapshot.resources[0].source_tree, tree.trim());
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
