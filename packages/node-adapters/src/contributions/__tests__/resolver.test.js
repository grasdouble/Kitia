import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { createSourceInspection } from '../../source-inspection/index.js';
import { createContributionAdapter } from '../index.js';
import { createContributionResolver } from '../resolver.js';

const run = promisify(execFile);
const repository = 'https://github.com/acme/team.git';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-contribution-resolution-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const put = async (path, text) => {
    const file = join(root, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
    return file;
  };
  const upstreamDirectory = join(root, 'github/acme/team.git');
  await run('git', ['init', '-q', '-b', 'main', upstreamDirectory]);
  const git = async (...args) => (await run('git', ['-C', upstreamDirectory, ...args])).stdout.trim();
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid'];
  const commit = async (files = {}) => {
    for (const [path, text] of Object.entries(files)) await put(`github/acme/team.git/${path}`, text);
    await git('add', '.');
    await git(...identity, 'commit', '--no-gpg-sign', '--allow-empty', '-qm', 'base');
    return git('rev-parse', 'HEAD');
  };
  const base = await commit();
  const settings = {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `url.${pathToFileURL(join(root, 'github')).href}/.insteadOf`,
    GIT_CONFIG_VALUE_0: 'https://github.com/',
  };
  const previous = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  Object.assign(process.env, settings);
  t.after(() => {
    for (const [key, value] of Object.entries(previous))
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  });
  const index = await put(
    'catalog.json',
    JSON.stringify({
      catalog_version: 1,
      catalog_name: 'Team',
      source_repository: repository,
      source_ref: base,
      resources: [],
    }),
  );
  const manifests = new Map();
  const calls = [];
  const runGithubCommand = async (args) => {
    calls.push(args);
    if (args[1] === 'user') return { stdout: JSON.stringify({ login: 'me' }) };
    if (args[1] === 'repos/acme/team') {
      const upstream = {
        full_name: 'acme/team',
        visibility: 'public',
        default_branch: 'main',
        permissions: { push: true },
      };
      return { stdout: JSON.stringify(upstream) };
    }
    if (args[0] === 'auth' && args[1] === 'status') return { stdout: '' };
    assert.equal(args[0], 'api');
    const manifest = manifests.get(args[1]);
    if (!manifest) throw new Error('404 Not Found');
    return {
      stdout: JSON.stringify({ type: 'file', content: Buffer.from(JSON.stringify(manifest)).toString('base64') }),
    };
  };
  const context = {
    cwd: root,
    home: join(root, 'home'),
    catalogDefinitions: { list: async () => [{ id: 'team', name: 'Team', url: repository, setup: 'basic' }] },
    catalogIndex: { read: async () => ({ resources: [], unavailable: [] }) },
    indexFileFor: () => index,
    runGithubCommand,
    runGitCommand: async (args) => {
      assert.deepEqual(args, ['ls-remote', '--heads', repository, 'refs/heads/main']);
      return { stdout: `${await git('rev-parse', 'HEAD')}\trefs/heads/main\n` };
    },
  };
  const resolverFor = (overrides = {}) => createContributionResolver({ ...context, ...overrides });
  const adapter = (overrides = {}) => {
    const resolver = resolverFor(overrides);
    return createContributionAdapter({ resolveRequest: resolver.resolveRequest, runGithubCommand });
  };
  return { root, put, index, base, git, commit, manifests, calls, adapter, resolverFor };
}

test('dashboard standalone reviews select the exact scoped copy and only the catalog layout', async (t) => {
  const { put, index, base, adapter, calls } = await fixture(t);
  const contribution = adapter();
  const cases = [
    ['skill', 'project', '.vibe/skills/demo/SKILL.md', 'skills/demo/SKILL.md'],
    ['skill', 'user', '.copilot/skills/demo/SKILL.md', 'skills/demo/SKILL.md'],
    ['agent', 'project', '.github/agents/demo.agent.md', 'agents/demo.agent.md'],
    ['agent', 'user', '.claude/agents/demo.md', 'agents/demo.md'],
    ['instruction', 'project', '.github/instructions/demo.instructions.md', 'instructions/demo.instructions.md'],
  ];
  for (const [kind, scope, copy, destination] of cases) {
    await put(scope === 'user' ? `home/${copy}` : copy, `---\nname: demo\ndescription: ${scope} ${kind}\n---\n`);
    const review = await contribution.inspect({ kind, scope, mode: 'unmanaged', id: 'demo' });
    assert.deepEqual(
      review.files.map(({ path, text }) => [path, text]),
      [[destination, `---\nname: demo\ndescription: ${scope} ${kind}\n---\n`]],
    );
  }
  const request = { kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'demo' };
  await put('.agents/skills/demo/SKILL.md', '# Another copy\n');
  await assert.rejects(contribution.inspect(request), /Multiple local copies/);
  await assert.rejects(contribution.inspect({ ...request, copy: '.vibe/skills/other/SKILL.md' }), /this identifier/);
  await assert.rejects(
    contribution.inspect({ ...request, copy: '.vibe/skills/demo/SKILL.md', destination: 'elsewhere' }),
    /Basic layout/,
  );
  const previousCalls = calls.length;
  for (const source of ['other/team', 'https://example.invalid/acme/team.git']) {
    await writeFile(
      index,
      JSON.stringify({
        catalog_version: 1,
        catalog_name: 'Team',
        source_repository: source,
        source_ref: base,
        resources: [],
      }),
    );
    await assert.rejects(contribution.inspect(request), /index provenance/);
  }
  assert.equal(calls.length, previousCalls);
});

test('a new skill or agent whose frontmatter is not strict YAML can be proposed as it is', async (t) => {
  const { put, adapter } = await fixture(t);
  const text = '---\nname: demo\ndescription: Use when: it breaks\n---\n';
  for (const [kind, copy] of [
    ['skill', '.agents/skills/demo/SKILL.md'],
    ['agent', '.github/agents/demo.agent.md'],
  ]) {
    await put(copy, text);
    const review = await adapter().inspect({ kind, scope: 'project', mode: 'unmanaged', id: 'demo' });
    assert.deepEqual(
      review.files.map((file) => file.text),
      [text],
    );
  }
});

test('a proposal that the catalog could not index says why, and is blocked', async (t) => {
  const { put, commit, adapter } = await fixture(t);
  const inspect = (kind, options) =>
    adapter().inspect({ kind, scope: 'project', mode: 'unmanaged', id: 'demo', ...options });
  const messages = ({ findings }) => findings.map(({ code, message, blocking }) => [code, message, blocking]);

  await put('.agents/skills/demo/SKILL.md', '# No frontmatter\n');
  await put('.github/agents/demo.agent.md', '---\ndescription: No name\n---\n');
  assert.deepEqual(messages(await inspect('skill')), [
    ['catalog', 'skills/demo/SKILL.md must define a non-empty name', true],
  ]);
  assert.deepEqual(messages(await inspect('agent')), [
    ['catalog', 'agents/demo.agent.md must define a non-empty name', true],
  ]);

  await put('.github/agents/demo.agent.md', '---\nname: demo\n---\n');
  assert.deepEqual(messages(await inspect('agent')), []);
  await commit({ '.github/agents/Demo.md': '---\nname: demo\n---\n' });
  assert.match(messages(await inspect('agent'))[0][1], /already contains agent:demo/);
});

for (const [name, repo] of [
  ['the address that the GitHub CLI writes', 'https://github.com/Acme/Team'],
  ['the name that older versions wrote', 'acme/team'],
]) {
  test(`the changes of a skill installed without a commit, by a tool that recorded ${name}, can be proposed`, async (t) => {
    const { root, put, index, git, commit, adapter } = await fixture(t);
    const header = '---\nname: demo\ndescription: Demo\n';
    await commit({ 'skills/demo/SKILL.md': `${header}---\n\n# Demo`, 'skills/demo/ref.md': 'ref\n' });
    const tree = await git('rev-parse', 'HEAD:skills/demo');
    const head = await commit({ 'skills/demo/ref.md': 'newer ref\n' });
    const native = [
      'metadata:',
      '  github-path: skills/demo',
      '  github-ref: refs/heads/main',
      `  github-repo: ${repo}`,
      `  github-tree-sha: ${tree}`,
    ];
    const installed = `${header}${native.join('\n')}\n---\n# Demo\n`;
    const digest = (text) => createHash('sha256').update(text).digest('hex');
    const entry = '.agents/skills/demo/SKILL.md';
    const file = (text) => ({ sha256: digest(text), executable: false });
    const record = {
      source_repository: 'acme/team',
      source_path: 'skills/demo',
      installed_skill_trees: { [entry]: tree },
      verified_skill_copies: [entry],
      files: { [entry]: file(installed), '.agents/skills/demo/ref.md': file('ref\n') },
    };
    await put(entry, installed);
    await put('.agents/skills/demo/ref.md', 'ref\n');
    await put(
      '.agents/kitia-lock.json',
      JSON.stringify({
        lock_version: 1,
        catalog: 'grasdouble/Kitia',
        sources: { Team: { skills: { demo: record } } },
      }),
    );
    const { resources: _none, ...identity } = JSON.parse(await readFile(index, 'utf8'));
    const resource = {
      kind: 'skill',
      id: 'demo',
      source_path: 'skills/demo',
      description: 'Demo',
      license_status: 'MIT',
    };
    await writeFile(index, JSON.stringify({ ...identity, source_ref: head, resources: [resource] }));
    const cataloged = {
      ...{ catalog: 'Team', kind: 'skill', id: 'demo', path: 'skills/demo', entry: 'SKILL.md' },
      ...{ sourceRepository: 'acme/team', sourceRef: head },
    };
    const contribution = adapter({
      catalogIndex: { read: async () => ({ resources: [cataloged], unavailable: [] }) },
      sourceFor: () => createSourceInspection({ repositoryRoot: join(root, 'github/acme/team.git') }),
    });
    const request = { kind: 'skill', scope: 'project', mode: 'installed', id: 'demo' };
    await assert.rejects(contribution.inspect(request), /No local changes/);

    await put('.agents/skills/demo/extra.md', 'extra\n');
    const review = await contribution.inspect(request);
    assert.deepEqual(review.findings, []);
    assert.deepEqual(
      review.files.map(({ path, change }) => [path, change]),
      [['skills/demo/extra.md', 'add']],
    );
    await put(entry, installed.replace('# Demo', '# Better demo'));
    const edited = await contribution.inspect({ ...request, exclude: ['extra.md'] });
    assert.deepEqual(
      edited.files.map(({ path, text }) => [path, text]),
      [['skills/demo/SKILL.md', `${header}---\n# Better demo\n`]],
    );
  });
}

test('the caches of tools are left out of a new skill', async (t) => {
  const { put, adapter } = await fixture(t);
  await put('.agents/skills/demo/SKILL.md', '---\nname: demo\n---\n');
  for (const path of ['.cache/a', '.pytest_cache/b', '.svn/c', '.hg/d', 'node_modules/e/f.js', 'lib/__pycache__/g'])
    await put(`.agents/skills/demo/${path}`, 'cached\n');
  const review = await adapter().inspect({ kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'demo' });
  assert.deepEqual(
    review.files.map(({ path }) => path),
    ['skills/demo/SKILL.md'],
  );
});

test('dashboard native package reviews require a verified client-specific marketplace and reject stale identities', async (t) => {
  const { put, manifests, calls, adapter } = await fixture(t);
  const clients = [
    ['claude', '.claude-plugin/marketplace.json', '.claude-plugin/plugin.json'],
    ['copilot', '.plugin/marketplace.json', '.plugin/plugin.json'],
    ['omp', '.omp-plugin/marketplace.json', 'package.json'],
  ];
  for (const [client, marketplacePath, pluginPath] of clients) {
    const sourcePath = `plugins/${client}-review`;
    const name = `${client}-review`;
    const directory = `packages/${name}`;
    const market = { name: `${client}-market`, source: repository };
    const oldManifest = { name, version: '1.0.0' };
    await put(`${directory}/${pluginPath}`, JSON.stringify({ name, version: '2.0.0' }));
    manifests.set(`repos/acme/team/contents/${marketplacePath}?ref=main`, {
      name: market.name,
      owner: { name: 'Acme' },
      plugins: [{ name, version: '1.0.0', source: `./${sourcePath}`, category: 'review' }],
    });
    const contribution = adapter({
      marketplaceClients: {
        [client]: {
          listMarketplaces: async () => [market],
          browseOffers: async (registration) => {
            assert.equal(registration, market.name);
            return [{ plugin: { id: `${name}@${market.name}` } }];
          },
        },
      },
      sourceFor: () => ({
        inspect: async () => ({
          audit: { complete: true },
          files: [{ path: `${sourcePath}/${pluginPath}`, contents: JSON.stringify(oldManifest) }],
        }),
      }),
    });
    const request = {
      kind: 'plugin',
      mode: 'update',
      client,
      marketplace: market.name,
      pluginName: name,
      packagePath: sourcePath,
      sourceDirectory: directory,
    };
    const review = await contribution.inspect(request);
    const nextMarketplace = JSON.parse(review.files.find(({ path }) => path === marketplacePath).text);
    assert.equal(nextMarketplace.plugins[0].version, '2.0.0');
    assert.equal(nextMarketplace.plugins[0].source, `./${sourcePath}`);
    assert.equal(nextMarketplace.plugins[0].category, 'review');
    await assert.rejects(contribution.inspect({ ...request, packagePath: 'plugins/wrong' }), /identity changed/);
    for (const source of ['acme/team', 'GitHub: acme/team']) {
      Object.assign(market, { source, builtIn: client === 'copilot' });
      assert.equal((await contribution.inspect(request)).repositoryName, 'acme/team', source);
    }
    for (const unsupported of [
      { source: '/opt/team' },
      { source: 'https://example.com/acme/team' },
      { source: 'acme/team', unsupportedContributionSource: true },
    ]) {
      Object.assign(market, unsupported);
      await assert.rejects(contribution.inspect(request), /Select one configured GitHub repository marketplace/);
    }
    delete market.unsupportedContributionSource;
    market.source = repository;
    market.source += '#pinned';
    await assert.rejects(contribution.inspect(request), /Pinned marketplace registrations/);
  }
  assert.ok(calls.every(([command]) => ['auth', 'api'].includes(command)));
});

// Git commands on a local repository that stands for the one of the catalog.
async function catalogGit(root, files) {
  const origin = join(root, 'origin');
  await mkdir(origin);
  await run('git', ['-C', origin, 'init', '--quiet', '-b', 'main']);
  for (const path of files) {
    await mkdir(dirname(join(origin, path)), { recursive: true });
    await writeFile(join(origin, path), '{"name":"review","version":"1.0.0"}\n');
  }
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid'];
  await run('git', ['-C', origin, 'add', '.']);
  await run('git', ['-C', origin, ...identity, 'commit', '--quiet', '-m', 'base']);
  const { stdout: head } = await run('git', ['-C', origin, 'rev-parse', 'HEAD']);
  const runGitCommand = async (args, options) => {
    if (args[0] === 'ls-remote') return { stdout: `${head.trim()}\trefs/heads/main\n` };
    const local = args.map((argument) => (argument === repository ? `file://${origin}` : argument));
    return run('git', local, { maxBuffer: options?.maxBuffer });
  };
  return { head: head.trim(), runGitCommand };
}

test('the options of a new artifact are its local copies and every catalog', async (t) => {
  const { put, resolverFor } = await fixture(t);
  await put('.agents/skills/demo/SKILL.md', '---\nname: demo\ndescription: Demo.\n---\n');
  await put('.claude/skills/demo/SKILL.md', '---\nname: demo\ndescription: Demo.\n---\n');
  const options = await resolverFor().options({ kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'demo' });
  assert.deepEqual(options.catalogs, [{ name: 'Team', repository }]);
  assert.deepEqual(options.copies.sort(), ['.agents/skills/demo/SKILL.md', '.claude/skills/demo/SKILL.md']);
});

test('a catalog offers the directories where it finds new artifacts', async (t) => {
  const { root, resolverFor } = await fixture(t);
  const files = ['skills/one/SKILL.md', '.github/agents/a.md', 'tools/kit/SKILL.md', 'tools/more/readme.md'];
  const { runGitCommand } = await catalogGit(root, files);
  const basic = resolverFor({ runGitCommand });
  assert.deepEqual(await basic.directories('Team', 'skill'), ['skills']);
  assert.deepEqual(await basic.directories('Team', 'agent'), ['.github/agents']);
  // The usual directory of a Basic catalog can be created.
  assert.deepEqual(await basic.directories('Team', 'instruction'), ['instructions']);
  const entries = ['tools/kit', 'tools/more', 'tools/gone'].map((path) => ({ kind: 'skill', path }));
  const definition = { id: 'team', name: 'Team', url: repository, setup: 'custom', entries };
  const custom = resolverFor({ runGitCommand, catalogDefinitions: { list: async () => [definition] } });
  // A directory that is a skill cannot take another one.
  assert.deepEqual(await custom.directories('Team', 'skill'), ['tools/more']);
});

test('an existing destination is a problem of the review only when the request keeps it', async (t) => {
  const { put, manifests, resolverFor } = await fixture(t);
  await put('.vibe/skills/demo/SKILL.md', '# Demo\n');
  manifests.set('repos/acme/team/contents/skills/demo?ref=main', {});
  const request = { kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'demo' };
  const resolver = resolverFor();
  await assert.rejects(resolver.select(request), /Contribution destination already exists: skills\/demo/);
  const { context } = await resolver.select({ ...request, keepProblems: true });
  assert.equal(context.problem, 'The catalog already contains skills/demo. Nothing can be overwritten.');
});

test('a plugin update reads its baseline over Git when the public API does not serve the repository', async (t) => {
  const { root, put, manifests, resolverFor } = await fixture(t);
  const { runGitCommand } = await catalogGit(root, ['plugins/review/.claude-plugin/plugin.json']);
  await put('edit/.claude-plugin/plugin.json', '{"name":"review","version":"2.0.0"}');
  manifests.set('repos/acme/team/contents/.claude-plugin/marketplace.json?ref=main', {
    name: 'team',
    owner: { name: 'Acme' },
    plugins: [{ name: 'review', source: './plugins/review' }],
  });
  const claude = {
    listMarketplaces: async () => [{ name: 'team', source: repository }],
    browseOffers: async () => [{ plugin: { id: 'review@team' } }],
  };
  const resolver = resolverFor({
    runGitCommand,
    marketplaceClients: { claude },
    sourceFor: () => ({ inspect: async () => ({ files: [], audit: { complete: false } }) }),
  });
  const request = { kind: 'plugin', mode: 'update', client: 'claude', marketplace: 'team', pluginName: 'review' };
  const { context } = await resolver.select({ ...request, sourceDirectory: 'edit' });
  assert.deepEqual(Object.keys(context.baseline), ['.claude-plugin/plugin.json']);

  await symlink(join(root, 'edit'), join(root, 'linked'));
  await put('.omp/plugins/review/plugin.json', '{"name":"review"}');
  for (const [sourceDirectory, message] of [
    ['nowhere', /Select an existing editable plugin directory\./],
    ['linked', /not a symbolic link/],
    ['.omp/plugins/review', /not a native plugin installation or marketplace cache/],
  ])
    await assert.rejects(resolver.select({ ...request, sourceDirectory }), message);
});

test('a copy in a hidden directory of a client cannot be proposed', async (t) => {
  const { put, adapter } = await fixture(t);
  const text = '---\nname: demo\ndescription: Old copy\n---\n';
  for (const [kind, id, copy] of [
    ['skill', '.demo', '.claude/skills/.demo/SKILL.md'],
    ['agent', 'demo', '.claude/agents/.trash/demo.md'],
    ['agent', 'demo', 'agents/.trash/demo.md'],
    ['instruction', 'demo', '.claude/rules/.trash/demo.md'],
  ]) {
    await put(copy, text);
    const request = { kind, scope: 'project', mode: 'unmanaged', id };
    await assert.rejects(adapter().inspect({ ...request, copy }), /hidden directory/);
    // The identifier alone only finds the one of a skill.
    if (kind === 'skill') await assert.rejects(adapter().inspect(request), /hidden directory/);
  }
});
