import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { createCatalogIndexReader, createCatalogIndexRefresher } from '../../catalogs/index.js';

const sourceRef = '0123456789abcdef0123456789abcdef01234567';
const catalog = { id: 'team', name: 'Team' };

function index(overrides = {}) {
  return {
    catalog_version: 1,
    catalog_name: 'Team',
    source_repository: 'org/team',
    source_ref: sourceRef,
    resources: [],
    ...overrides,
  };
}

async function put(file, value) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, typeof value === 'string' ? value : JSON.stringify(value));
}
function git(root, ...args) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
}

test('rejects traversal catalog IDs before creating a repository checkout', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-catalog-id-'));
  try {
    const refresh = createCatalogIndexRefresher({ indexDirectory: join(directory, 'indexes') });
    await assert.rejects(refresh({ id: '..', name: 'Escape', url: join(directory, 'missing') }), /Invalid catalog id/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('refuses an exact checkout whose origin differs from the configured repository', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-mismatched-origin-'));
  const configured = join(directory, 'configured');
  const unrelated = join(directory, 'unrelated');
  const checkout = join(directory, 'repositories', 'team');
  const localFile = join(checkout, 'local.txt');
  try {
    await mkdir(configured, { recursive: true });
    await mkdir(unrelated, { recursive: true });
    execFileSync('git', ['init', '-q', '-b', 'main', configured]);
    execFileSync('git', ['init', '-q', '-b', 'main', unrelated]);
    for (const repository of [configured, unrelated]) {
      git(repository, 'config', 'user.name', 'Test');
      git(repository, 'config', 'user.email', 'test@example.test');
    }
    await writeFile(join(configured, 'catalog.txt'), 'configured\n');
    await writeFile(join(unrelated, 'base.txt'), 'unrelated\n');
    git(configured, 'add', '.');
    git(configured, 'commit', '-qm', 'configured base');
    git(unrelated, 'add', '.');
    git(unrelated, 'commit', '-qm', 'unrelated base');
    await mkdir(dirname(checkout), { recursive: true });
    execFileSync('git', ['clone', '--quiet', unrelated, checkout]);
    git(checkout, 'config', 'user.name', 'Test');
    git(checkout, 'config', 'user.email', 'test@example.test');
    await writeFile(localFile, 'local state\n');
    git(checkout, 'add', '.');
    git(checkout, 'commit', '-qm', 'local state');
    const originalHead = git(checkout, 'rev-parse', 'HEAD');
    const refresh = createCatalogIndexRefresher({
      indexDirectory: join(directory, 'indexes'),
      repositoryDirectory: dirname(checkout),
    });
    await assert.rejects(
      refresh({ id: 'team', name: 'Team', url: configured, setup: 'basic' }),
      /origin does not match/,
    );
    assert.equal(git(checkout, 'rev-parse', 'HEAD'), originalHead);
    assert.equal(await readFile(localFile, 'utf8'), 'local state\n');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

function setConfig(file, key, value) {
  execFileSync('git', ['config', '--file', file, key, value]);
}

async function commitFile(directory, file) {
  execFileSync('git', ['init', '-q', '-b', 'main', directory]);
  await writeFile(join(directory, file), `${file}\n`);
  git(directory, 'add', '.');
  git(directory, '-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '--no-gpg-sign', '-qm', file);
}

// Git fetches the first URL configured for a remote: system, global, then the checkout, with their included files.
const earlierOriginUrls = {
  'the checkout': ({ checkout, configured, unrelated }) => {
    git(checkout, 'config', '--replace-all', 'remote.origin.url', unrelated);
    git(checkout, 'config', '--add', 'remote.origin.url', configured);
  },
  'the global configuration': ({ globalConfig, unrelated }) => {
    setConfig(globalConfig, 'remote.origin.url', unrelated);
  },
  'a file the global configuration includes': ({ directory, globalConfig, unrelated }) => {
    const included = join(directory, 'included');
    setConfig(included, 'remote.origin.url', unrelated);
    setConfig(globalConfig, 'include.path', included);
  },
};

for (const [source, addEarlierUrl] of Object.entries(earlierOriginUrls)) {
  test(`refuses a checkout that ${source} makes fetch from another origin URL`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'kitia-several-origins-'));
    const configured = join(directory, 'configured');
    const unrelated = join(directory, 'unrelated');
    const checkout = join(directory, 'repositories', 'team');
    const globalConfig = join(directory, 'gitconfig');
    const previousGlobal = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = globalConfig;
    t.after(async () => {
      if (previousGlobal === undefined) delete process.env.GIT_CONFIG_GLOBAL;
      else process.env.GIT_CONFIG_GLOBAL = previousGlobal;
      await rm(directory, { recursive: true, force: true });
    });
    await writeFile(globalConfig, '');
    await commitFile(configured, 'catalog.txt');
    await commitFile(unrelated, 'base.txt');
    execFileSync('git', ['clone', '--quiet', configured, checkout]);
    const originalHead = git(checkout, 'rev-parse', 'HEAD');
    addEarlierUrl({ directory, checkout, configured, unrelated, globalConfig });
    const refresh = createCatalogIndexRefresher({
      indexDirectory: join(directory, 'indexes'),
      repositoryDirectory: dirname(checkout),
    });
    await assert.rejects(
      refresh({ id: 'team', name: 'Team', url: configured, setup: 'basic' }),
      /origin does not match/,
    );
    assert.equal(git(checkout, 'rev-parse', 'HEAD'), originalHead);
  });
}

test('refuses a child directory of an unrelated worktree without resetting its parent', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-nested-worktree-'));
  const parent = join(directory, 'parent');
  const repositoryDirectory = join(parent, 'repositories');
  const checkout = join(repositoryDirectory, 'team');
  const remote = join(directory, 'remote');
  const localFile = join(parent, 'personal.txt');
  try {
    await mkdir(checkout, { recursive: true });
    await mkdir(remote, { recursive: true });
    execFileSync('git', ['init', '-q', '-b', 'main', parent]);
    execFileSync('git', ['init', '-q', '-b', 'main', remote]);
    git(parent, 'config', 'user.name', 'Test');
    git(parent, 'config', 'user.email', 'test@example.test');
    git(remote, 'config', 'user.name', 'Test');
    git(remote, 'config', 'user.email', 'test@example.test');
    await writeFile(localFile, 'local user data\n');
    await writeFile(join(remote, 'remote.txt'), 'catalog data\n');
    git(parent, 'add', '.');
    git(parent, 'commit', '-qm', 'user state');
    git(remote, 'add', '.');
    git(remote, 'commit', '-qm', 'catalog state');
    git(parent, 'remote', 'add', 'origin', remote);
    git(parent, 'fetch', '--quiet', 'origin');
    git(parent, 'remote', 'set-head', 'origin', 'main');
    const originalHead = git(parent, 'rev-parse', 'HEAD');
    const refresh = createCatalogIndexRefresher({
      indexDirectory: join(directory, 'indexes'),
      repositoryDirectory,
    });
    await assert.rejects(
      refresh({ id: 'team', name: 'Team', url: remote, setup: 'basic' }),
      /owned checkout|repository root|Git root|origin/,
    );
    assert.equal(git(parent, 'rev-parse', 'HEAD'), originalHead);
    assert.equal(await readFile(localFile, 'utf8'), 'local user data\n');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('refreshes a pinned repository snapshot with configured resources and native plugin offers', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-catalog-refresh-'));
  const checkout = join(directory, 'repo');
  const indexDirectory = join(directory, 'indexes');
  try {
    await put(
      join(checkout, 'skills', 'guide', 'SKILL.md'),
      '---\nname: guide\ndescription: A guide\nlicense: MIT\n---\n',
    );
    await put(
      join(checkout, 'agents', 'reviewer.agent.md'),
      '---\nname: Reviewer\ndescription: Review changes\nlicense: Apache-2.0\n---\n',
    );
    await put(
      join(checkout, 'instructions', 'rules.instructions.md'),
      '---\r\nname: Rules\r\ndescription: |\r\n  Rules for JavaScript files.\r\n  Keep changes local.\r\napplyTo: \"**/*.js\"\r\n---\r\nUse care.\r\n',
    );
    await put(
      join(checkout, '.claude-plugin', 'marketplace.json'),
      JSON.stringify({
        name: 'team-market',
        owner: { name: 'Team' },
        plugins: [{ name: 'review', source: './plugins/review', description: 'Review plugin', version: '1.2.0' }],
      }),
    );
    await put(join(checkout, 'plugins', 'review', '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'review' }));
    execFileSync('git', ['init', '-q', checkout]);
    execFileSync('git', ['-C', checkout, 'add', '.']);
    execFileSync('git', [
      '-C',
      checkout,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.test',
      'commit',
      '-qm',
      'snapshot',
    ]);
    const definition = { id: 'team', name: 'Team', url: checkout, setup: 'basic' };
    const refresh = createCatalogIndexRefresher({ indexDirectory });
    const result = await refresh(definition);
    const expectedRef = execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    assert.deepEqual(result, { catalog: 'Team', sourceRef: expectedRef, resources: 6, empty: false });
    const snapshot = JSON.parse(await readFile(join(indexDirectory, 'team.json'), 'utf8'));
    assert.equal(snapshot.catalog_name, 'Team');
    assert.equal(
      snapshot.source_ref,
      execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    );
    assert.deepEqual(
      snapshot.resources.map(({ kind, id }) => [kind, id]),
      [
        ['skill', 'guide'],
        ['agent', 'reviewer'],
        ['instruction', 'rules'],
      ],
    );
    assert.deepEqual(
      snapshot.resources.map(({ license_status, license_spdx }) => [license_status, license_spdx]),
      [
        ['MIT', 'MIT'],
        ['Apache-2.0', 'Apache-2.0'],
        ['not-declared', undefined],
      ],
    );
    assert.deepEqual(snapshot.resources[2].apply_to, ['**/*.js']);
    assert.equal(snapshot.resources[2].description, 'Rules for JavaScript files. Keep changes local.');
    assert.deepEqual(
      snapshot.plugins.map(({ client }) => client),
      ['claude', 'copilot', 'omp'],
    );
    assert.ok(
      snapshot.plugins.some(
        ({ id, marketplace, client }) =>
          id === 'review@team-market' && marketplace === 'team-market' && client === 'claude',
      ),
    );
    assert.ok(result.resources >= 4);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
test('custom setup mappings refresh artifacts outside Basic discovery roots for all standalone kinds', async () => {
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
    const catalogIndexRefresher = createCatalogIndexRefresher({ indexDirectory });
    const result = await catalogIndexRefresher({
      id: 'custom',
      name: 'Custom',
      url: checkout,
      setup: 'custom',
      mappings: {
        skill: 'outside/skills',
        agent: 'outside/agents',
        instruction: 'outside/instructions',
      },
    });
    const snapshot = JSON.parse(await readFile(join(indexDirectory, 'custom.json'), 'utf8'));
    assert.equal(result.resources, 3);
    assert.deepEqual(
      snapshot.resources.map(({ kind, id, source_path }) => [kind, id, source_path]),
      [
        ['skill', 'meteor', 'outside/skills/meteor'],
        ['agent', 'reviewer', 'outside/agents/reviewer.agent.md'],
        ['instruction', 'rules', 'outside/instructions/rules.instructions.md'],
      ],
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('writes a valid empty snapshot separately from an unavailable repository', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-catalog-empty-'));
  const checkout = join(directory, 'repo');
  const indexDirectory = join(directory, 'indexes');
  try {
    await mkdir(checkout, { recursive: true });
    execFileSync('git', ['init', '-q', checkout]);
    execFileSync('git', [
      '-C',
      checkout,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.test',
      'commit',
      '--allow-empty',
      '-qm',
      'empty',
    ]);
    const definition = { id: 'empty', name: 'Empty', url: checkout, setup: 'basic' };
    await createCatalogIndexRefresher({ indexDirectory })(definition);
    const reader = createCatalogIndexReader({
      catalogDefinitions: {
        list: async () => [
          definition,
          { ...definition, id: 'missing', name: 'Missing', url: join(directory, 'absent') },
        ],
      },
      indexDirectory,
    });
    const result = await reader.read();
    assert.deepEqual(result.resources, []);
    assert.deepEqual(result.empty, ['Empty']);
    assert.deepEqual(
      result.unavailable.map(({ catalog: name }) => name),
      ['Missing'],
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
test('reads skill, agent, and instruction records with pinned source and entry paths', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-catalog-index-'));
  try {
    await put(
      join(directory, 'team.json'),
      index({
        resources: [
          {
            id: 'team/guide',
            kind: 'skill',
            source_path: 'skills/guide',
            description: 'Guide',
            license_status: 'MIT  OR Apache-2.0',
            tags: ['release'],
            status: 'stable',
          },
          {
            id: 'team/agent',
            kind: 'agent',
            source_path: 'agents/reviewer.md',
            description: 'Reviewer',
            license_status: 'unknown',
            tags: ['review'],
            status: 'experimental',
          },
          {
            id: 'team/instruction',
            kind: 'instruction',
            source_path: 'instructions/rules.md',
            description: 'Rules',
            license_status: 'approved',
            applyTo: ['**/*.js', '**/*.ts'],
            tags: ['policy'],
            status: 'deprecated',
          },
        ],
      }),
    );
    const result = await createCatalogIndexReader({
      catalogDefinitions: { list: async () => [catalog] },
      indexDirectory: directory,
    }).read();
    assert.deepEqual(result, {
      resources: [
        {
          catalog: 'Team',
          kind: 'skill',
          id: 'team/guide',
          name: 'guide',
          description: 'Guide',
          licenseStatus: 'MIT  OR Apache-2.0',
          licenseSpdx: 'MIT OR Apache-2.0',
          tags: ['release'],
          status: 'stable',
          sourceRepository: 'org/team',
          sourceRef,
          ref: sourceRef,
          path: 'skills/guide',
          entry: 'SKILL.md',
        },
        {
          catalog: 'Team',
          kind: 'agent',
          id: 'team/agent',
          name: 'agent',
          description: 'Reviewer',
          licenseStatus: 'unknown',
          tags: ['review'],
          status: 'experimental',
          sourceRepository: 'org/team',
          sourceRef,
          ref: sourceRef,
          path: 'agents',
          entry: 'reviewer.md',
        },
        {
          catalog: 'Team',
          kind: 'instruction',
          id: 'team/instruction',
          name: 'instruction',
          description: 'Rules',
          licenseStatus: 'approved',
          sourceRepository: 'org/team',
          sourceRef,
          ref: sourceRef,
          path: 'instructions',
          entry: 'rules.md',
          applyTo: ['**/*.js', '**/*.ts'],
          tags: ['policy'],
          status: 'deprecated',
        },
      ],
      unavailable: [],
      empty: [],
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('reads plugin offers and keeps offers without preview paths', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-catalog-index-'));
  try {
    await put(
      join(directory, 'team.json'),
      index({
        plugins: [
          {
            client: 'claude',
            id: 'review@market',
            marketplace: 'market',
            sourcePath: 'plugins/review',
            description: 'Review',
            version: '1.2.0',
            tags: ['release'],
            status: 'stable',
          },
          { client: 'copilot', id: 'review@market', marketplace: 'market' },
        ],
      }),
    );
    const { resources } = await createCatalogIndexReader({
      catalogDefinitions: { list: async () => [catalog] },
      indexDirectory: directory,
    }).read();
    assert.deepEqual(resources, [
      {
        kind: 'plugin',
        catalog: 'Team',
        client: 'claude',
        id: 'review@market',
        name: 'review',
        marketplace: 'market',
        repository: 'org/team',
        sourceRepository: 'org/team',
        sourceRef,
        ref: sourceRef,
        packagePath: 'plugins/review',
        version: '1.2.0',
        description: 'Review',
        tags: ['release'],
        status: 'stable',
      },
      {
        kind: 'plugin',
        catalog: 'Team',
        client: 'copilot',
        id: 'review@market',
        name: 'review',
        marketplace: 'market',
        repository: 'org/team',
        sourceRepository: 'org/team',
        sourceRef,
        ref: sourceRef,
      },
    ]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('separates empty catalogs from unavailable and malformed indexes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-catalog-index-'));
  try {
    await put(join(directory, 'empty.json'), index({ catalog_name: 'Empty' }));
    await put(join(directory, 'bad.json'), '{');
    const definitions = [
      { id: 'empty', name: 'Empty' },
      { id: 'bad', name: 'Bad' },
      { id: 'missing', name: 'Missing' },
    ];
    const result = await createCatalogIndexReader({
      catalogDefinitions: { list: async () => definitions },
      indexDirectory: directory,
    }).read();
    assert.deepEqual(
      result.unavailable.map(({ catalog: name }) => name),
      ['Bad', 'Missing'],
    );
    assert.ok(result.unavailable.every(({ error }) => error instanceof Error));
    assert.deepEqual(result.resources, []);
    assert.deepEqual(result.empty, ['Empty']);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('supports a composition-provided index path and propagates definition-list errors', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-catalog-index-'));
  try {
    const file = join(directory, 'custom', 'snapshot.json');
    await put(file, index());
    const reader = createCatalogIndexReader({
      catalogDefinitions: { list: async () => [catalog] },
      indexDirectory: directory,
      indexFileFor: (definition) =>
        join(directory, 'custom', `${definition.id === 'team' ? 'snapshot' : 'other'}.json`),
    });
    assert.deepEqual(await reader.read(), { resources: [], unavailable: [], empty: ['Team'] });
    await assert.rejects(
      createCatalogIndexReader({
        catalogDefinitions: {
          list: async () => {
            throw new Error('definitions failed');
          },
        },
        indexDirectory: directory,
      }).read(),
      /definitions failed/,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
