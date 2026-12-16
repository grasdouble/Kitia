'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const {
  git,
  manifest,
  marketplace,
  repository,
  setupMarketplace,
  write,
} = require('../../../../test/fixtures/plugin-marketplace.cjs');
const { createPluginContributionWorkflow } = require('../../../application/plugin-contribution.ts');
const { GitHubContributionError } = require('../../catalogs/contribution-github.ts');

function fixture(t, options = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kitia-plugin-proposal-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { base, upstream, manifestPath } = setupMarketplace(dir, options);
  const client = options.client ?? 'claude';
  const request = { client, marketplace };
  const add = { ...request, action: 'add', source: './new', destination: 'plugins/fresh' };
  const update = { ...request, action: 'update', source: './edit', plugin: 'review' };
  const state = {
    revision: base,
    markets: [{ name: marketplace, client, source: `https://github.com/${repository}.git` }],
  };
  const writes = [];
  const uploaded = new Map();
  const url = `https://github.com/${repository}/pull/42`;
  const fork = `contributor/${repository.split('/')[1]}`;
  const metadata = {
    full_name: repository,
    visibility: 'private',
    default_branch: 'main',
    permissions: { push: !options.fork },
    allow_forking: true,
  };
  const forkMetadata = { ...metadata, full_name: fork, parent: { full_name: repository }, permissions: { push: true } };
  let checkout;
  let createdFork = false;
  const remoteCommit = 'f'.repeat(40);
  async function api(endpoint, method = 'GET', body) {
    if (endpoint === 'graphql') {
      assert.match(body.query, /^query\(/, 'fork lookup is a read');
      return { data: { viewer: { repositories: { nodes: [], pageInfo: { hasNextPage: false } } } } };
    }
    if (method === 'GET') {
      if (endpoint === `repos/${repository}`) return metadata;
      if (endpoint === `repos/${fork}` && createdFork) return forkMetadata;
      if (endpoint === `repos/${repository}/branches/main`) return { commit: { sha: state.revision } };
      if (endpoint === 'user') return { login: 'contributor' };
      if (endpoint.startsWith(`repos/${repository}/pulls?`)) return [];
      throw new GitHubContributionError(404, endpoint);
    }
    assert.equal(method, 'POST', 'publication never patches an existing branch or merges a PR');
    writes.push({ endpoint, body });
    if (endpoint === `repos/${repository}/forks`) {
      createdFork = true;
      return forkMetadata;
    }
    const pushRepo = options.fork ? fork : repository;
    if (endpoint === `repos/${pushRepo}/git/blobs`) {
      const content = Buffer.from(body.content, 'base64');
      const sha = createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');
      uploaded.set(sha, content);
      return { sha };
    }
    if (endpoint === `repos/${pushRepo}/git/trees`) {
      assert.equal(body.base_tree, git(upstream, 'rev-parse', 'HEAD^{tree}'));
      return { sha: git(checkout, 'write-tree') };
    }
    if (endpoint === `repos/${pushRepo}/git/commits`) {
      assert.deepEqual(body.parents, [base]);
      return { sha: remoteCommit };
    }
    if (endpoint === `repos/${pushRepo}/git/refs`) {
      assert.match(body.ref, /^refs\/heads\/kitia\/contribute-[a-f0-9]{32}$/);
      assert.equal(body.sha, remoteCommit);
      return {};
    }
    if (endpoint === `repos/${repository}/pulls`) return { html_url: url };
    assert.fail(`${method} ${endpoint}`);
  }
  const workflow = createPluginContributionWorkflow(
    dir,
    async () => state.markets,
    api,
    (target, plan) => {
      checkout = fs.mkdtempSync(path.join(dir, 'checkout-'));
      git(checkout, 'clone', '-q', '--', upstream, '.');
      assert.equal(target.baseCommit, git(checkout, 'rev-parse', 'HEAD'));
      return plan(checkout);
    },
  );
  return {
    dir,
    upstream,
    base,
    state,
    add,
    update,
    manifestPath,
    writes,
    uploaded,
    url,
    workflow,
    staged: (file) => git(checkout, 'show', `:${file}`),
  };
}

test('adds an intact Claude package, preserves marketplace bytes outside the appended entry, and can preview without a fork', async (t) => {
  const setup = fixture(t, { fork: true });
  const { review, submit } = await setup.workflow(setup.add);
  assert.equal(review.createFork, true);
  assert.equal(review.baseCommit, setup.base);
  assert.deepEqual(
    review.files.map(({ change, path }) => [change, path]),
    [
      ['add', 'plugins/fresh/.claude-plugin/plugin.json'],
      ['add', 'plugins/fresh/.gitignore'],
      ['add', 'plugins/fresh/README.md'],
      ['modify', setup.manifestPath],
    ],
  );
  assert.match(review.files.at(-1).patch, /"name":"fresh","source":"\.\/plugins\/fresh"/);
  assert.equal(
    setup
      .staged(setup.manifestPath)
      .replace(',\r\n\t\t{"name":"fresh","source":"./plugins/fresh","version":"1.0.0"}', ''),
    manifest.trim(),
  );
  assert.deepEqual(setup.writes, []);
  assert.equal(await submit(review.title, review.body), setup.url);
  assert.equal(setup.writes[0].endpoint, `repos/${repository}/forks`);
  assert.equal(setup.writes.at(-1).body.maintainer_can_modify, false);
});

test('updates a Copilot package with reviewed binary content, executable mode, manifest version and exact deletions', async (t) => {
  const setup = fixture(t, {
    client: 'copilot',
    manifestPath: '.github/plugin/marketplace.json',
    pluginManifest: 'plugin.json',
    manifest: manifest.replace('./plugins/review', 'plugins/review'),
  });
  const { review, submit } = await setup.workflow(setup.update);
  assert.deepEqual(
    review.files.map(({ path, change, executable }) => [path, change, executable]),
    [
      ['plugins/review/media.bin', 'add', false],
      ['plugins/review/plugin.json', 'modify', false],
      ['plugins/review/script.sh', 'modify', true],
      ['plugins/review/skills/review/SKILL.md', 'add', false],
      ['plugins/review/removed.txt', 'delete', false],
      [setup.manifestPath, 'modify', false],
    ],
  );
  assert.match(review.files.at(-2).patch, /-Obsolete content/);
  assert.equal(
    setup.staged(setup.manifestPath),
    manifest.replace('./plugins/review', 'plugins/review').replace('1.0.0', '2.0.0').trim(),
  );
  assert.equal(setup.staged('outside.txt'), 'Keep outside the package.');
  assert.deepEqual(setup.writes, []);
  assert.equal(await submit(review.title, review.body), setup.url);
  const tree = setup.writes.find(({ endpoint }) => endpoint.endsWith('/git/trees')).body.tree;
  assert.deepEqual(
    tree.map(({ path }) => path),
    review.files.map(({ path }) => path),
  );
  assert.deepEqual(setup.uploaded.get(tree[0].sha), Buffer.from([0, 0xf0, 0xf1]));
  assert.equal(tree[2].mode, '100755');
  assert.equal(tree[4].sha, null);
  assert.equal(fs.readFileSync(path.join(setup.dir, 'edit/script.sh'), 'utf8'), '#!/bin/sh\nexit 5\n');
  await assert.rejects(submit(review.title, review.body), { code: 'STALE_SOURCE' });
});

test('resolves an OMP bare source under pluginRoot, with package.json identity and version', async (t) => {
  const setup = fixture(t, {
    client: 'omp',
    manifestPath: '.omp-plugin/marketplace.json',
    pluginManifest: 'package.json',
    manifest: manifest
      .replace('"plugins":', '"metadata": {"pluginRoot":"./plugins"}, "plugins":')
      .replace('./plugins/review', 'review'),
  });
  const { review } = await setup.workflow(setup.update);
  assert.equal(review.sourcePath, 'plugins/review');
  assert.match(review.files.at(-1).patch, /"version": "2\.0\.0"/);
  assert.deepEqual(setup.writes, []);
});

test('rejects stale bytes, remote base changes and rebound marketplace before remote writes', async (t) => {
  const setup = fixture(t, { fork: true });
  const changed = await setup.workflow(setup.update);
  write(setup.dir, 'edit/new.txt', 'Not reviewed');
  await assert.rejects(changed.submit(changed.review.title, changed.review.body), { code: 'STALE_SOURCE' });
  const stale = await setup.workflow(setup.update);
  setup.state.revision = 'b'.repeat(40);
  await assert.rejects(stale.submit(stale.review.title, stale.review.body), { code: 'STALE_SOURCE' });
  setup.state.revision = setup.base;
  const rebound = await setup.workflow(setup.update);
  setup.state.markets[0].source = 'example/different';
  await assert.rejects(rebound.submit(rebound.review.title, rebound.review.body), { code: 'STALE_SOURCE' });
  assert.deepEqual(setup.writes, []);
});

test('rejects unsafe sources and paths without silently omitting files or touching the marketplace', async (t) => {
  const setup = fixture(t);
  await assert.rejects(setup.workflow({ ...setup.add, destination: '../outside' }), /unsafe/i);
  await assert.rejects(setup.workflow({ ...setup.add, destination: 'plugins/review/copied' }), /overlaps/i);
  await assert.rejects(setup.workflow({ ...setup.update, plugin: 'other' }), /dedicated directory/i);
  git(path.join(setup.dir, 'new'), 'init', '-q');
  write(setup.dir, 'new/draft.tmp', 'Local ignored development file\n');
  await assert.rejects(setup.workflow(setup.add), /Git-ignored files/i);
  fs.unlinkSync(path.join(setup.dir, 'new/draft.tmp'));
  if (process.platform !== 'win32') {
    fs.symlinkSync('README.md', path.join(setup.dir, 'new/link'));
    await assert.rejects(setup.workflow(setup.add), /only regular files/i);
    fs.unlinkSync(path.join(setup.dir, 'new/link'));
  }
  write(setup.dir, '.omp/plugins/cache/plugins/copied/.claude-plugin/plugin.json', '{"name":"cached"}');
  await assert.rejects(
    setup.workflow({ ...setup.add, source: './.omp/plugins/cache/plugins/copied' }),
    /not a native plugin installation/i,
  );
  write(setup.dir, 'new/.env', 'password="DoNotPublishThisValue"');
  const { review, submit } = await setup.workflow(setup.add);
  assert.deepEqual(review.blocked, ['Package: .env']);
  assert.doesNotMatch(JSON.stringify(review), /DoNotPublishThisValue/);
  await assert.rejects(submit(review.title, review.body), /potential secrets/i);
  setup.state.markets.push({ ...setup.state.markets[0], source: 'example/duplicate' });
  await assert.rejects(setup.workflow(setup.add), /ambiguous registrations/i);
  assert.deepEqual(setup.writes, []);
});

test('rejects missing prerequisites and Copilot sources that also resolve under pluginRoot', async (t) => {
  const ambiguous = fixture(t, {
    client: 'copilot',
    manifestPath: 'marketplace.json',
    pluginManifest: 'plugin.json',
    manifest: manifest
      .replace('"plugins":', '"metadata": {"pluginRoot":"./legacy"}, "plugins":')
      .replace('./plugins/review', 'plugins/review'),
    extraFiles: { 'legacy/plugins/review/plugin.json': '{"name":"review"}' },
  });
  await assert.rejects(ambiguous.workflow(ambiguous.update), /also resolves under pluginRoot/);
  const missing = fixture(t, { manifest: manifest.replace('./plugins/review', './plugins/missing') });
  await assert.rejects(missing.workflow(missing.update), /package directory is missing/);
  fs.unlinkSync(path.join(missing.dir, 'new/.claude-plugin/plugin.json'));
  await assert.rejects(missing.workflow(missing.add), /empty package directory/);
  fs.rmdirSync(path.join(missing.dir, 'new/.claude-plugin'));
  await assert.rejects(missing.workflow(missing.add), /needs a supported manifest/);
  assert.deepEqual([...ambiguous.writes, ...missing.writes], []);
});

test('rejects duplicate marketplace entries and ambiguous package ownership', async (t) => {
  const duplicate = fixture(t, { manifest: manifest.replace('"other"', '"Review"') });
  await assert.rejects(duplicate.workflow(duplicate.update), /ambiguous plugin entry/i);
  const shared = fixture(t, {
    manifest: manifest.replace('{ "source": "github", "repo": "example/other" }', '"./plugins/review/skills"'),
  });
  await assert.rejects(shared.workflow(shared.update), /overlaps another marketplace plugin/i);
  assert.deepEqual([...duplicate.writes, ...shared.writes], []);
});
