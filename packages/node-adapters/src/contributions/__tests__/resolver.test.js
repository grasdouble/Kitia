import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { createContributionAdapter } from '../index.js';
import { createContributionResolver } from '../resolver.js';

const repository = 'https://github.com/acme/team.git';
const base = '1'.repeat(40);

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-contribution-resolution-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const put = async (path, text) => {
    const file = join(root, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
    return file;
  };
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
    if (args[0] === 'repo' && args[1] === 'view') {
      assert.equal(args[2], 'acme/team');
      return {
        stdout: JSON.stringify({ nameWithOwner: 'acme/team', defaultBranchRef: { name: 'main' }, isPrivate: false }),
      };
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
      return { stdout: `${base}\trefs/heads/main\n` };
    },
  };
  const adapter = (overrides = {}) => {
    const resolver = createContributionResolver({ ...context, ...overrides });
    return createContributionAdapter({ resolveRequest: resolver.resolveRequest, runGithubCommand });
  };
  return { put, index, manifests, calls, adapter };
}

test('dashboard standalone reviews select the exact scoped copy and only the catalog layout', async (t) => {
  const { put, index, adapter, calls } = await fixture(t);
  const contribution = adapter();
  const cases = [
    ['skill', 'project', '.vibe/skills/demo/SKILL.md', 'skills/demo/SKILL.md'],
    ['skill', 'user', '.copilot/skills/demo/SKILL.md', 'skills/demo/SKILL.md'],
    ['agent', 'project', '.github/agents/demo.agent.md', 'agents/demo.agent.md'],
    ['agent', 'user', '.claude/agents/demo.md', 'agents/demo.md'],
    ['instruction', 'project', '.github/instructions/demo.instructions.md', 'instructions/demo.instructions.md'],
  ];
  for (const [kind, scope, copy, destination] of cases) {
    await put(scope === 'user' ? `home/${copy}` : copy, `# ${scope} ${kind}\n`);
    const review = await contribution.inspect({ kind, scope, mode: 'unmanaged', id: 'demo' });
    assert.deepEqual(
      review.files.map(({ path, text }) => [path, text]),
      [[destination, `# ${scope} ${kind}\n`]],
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
    market.source += '#pinned';
    await assert.rejects(contribution.inspect(request), /Pinned marketplace registrations/);
  }
  assert.ok(calls.every(([command]) => ['auth', 'repo', 'api'].includes(command)));
});
