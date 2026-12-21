const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { test } = require('node:test');
const { prepareMarketplaceRegistration } = require('../dist/application/marketplace-registration.js');
const { createPluginManager } = require('../dist/application/plugins.js');
const {
  fixtureTools,
  git,
  packageRepository,
  repository,
  setupMarketplace,
  write,
} = require('./fixtures/plugin-marketplace.cjs');

const output = (value) => ({ ok: true, stdout: JSON.stringify(value), stderr: '' });

test('registration preserves one result per client even when preparation or the native command throws', async () => {
  const calls = [];
  const manager = createPluginManager('/work', async (client, args) => {
    if (args[1] === 'list') {
      if (client === 'omp') throw new Error('Client unavailable');
      return output([]);
    }
    if (args.includes('--help')) return { ok: true, stdout: '--json --scope', stderr: '' };
    calls.push([client, args]);
    if (client === 'copilot') throw new Error('Native command interrupted');
    return output({ outcome: 'ok', message: 'Marketplace added' });
  });
  const prepared = await prepareMarketplaceRegistration(manager, {
    source: 'acme/tooling',
    clients: ['omp', 'copilot', 'claude'],
  });
  assert.deepEqual(prepared.review.clients, [
    { client: 'omp', ready: false, message: 'Client unavailable' },
    { client: 'copilot', ready: true, scope: undefined },
    { client: 'claude', ready: true, scope: 'user' },
  ]);
  assert.deepEqual(calls, []);
  assert.deepEqual(await prepared.apply(), [
    { client: 'omp', ok: false, message: 'Client unavailable' },
    { client: 'copilot', ok: false, message: 'Native command interrupted' },
    { client: 'claude', ok: true, message: 'Marketplace added' },
  ]);
  await assert.rejects(prepared.apply(), /already confirmed/);
  assert.deepEqual(calls.sort(), [
    ['claude', ['marketplace', 'add', 'acme/tooling', '--scope', 'user', '--json']],
    ['copilot', ['marketplace', 'add', 'acme/tooling']],
  ]);
});

test('Claude marketplace removal never falls back to deleting project or local declarations', async () => {
  const commands = [];
  const manager = createPluginManager('/work', async (client, args) => {
    assert.equal(client, 'claude');
    if (args[1] === 'list') return output([{ name: 'team', source: 'github', repo: 'acme/team' }]);
    if (args.includes('--help')) return { ok: true, stdout: '--json --scope', stderr: '' };
    commands.push(args);
    return { ...output({ outcome: 'failed', message: 'No user declaration found' }), ok: false };
  });
  const prepared = await manager.prepare({ client: 'claude', operation: 'marketplace-remove', target: 'team' });
  assert.equal(prepared.review.scope, 'user');
  assert.match(prepared.review.notice, /last declaration.*uninstall plugins/);
  assert.deepEqual(commands, []);
  const { result } = await prepared.apply();
  assert.equal(result.ok, false);
  assert.match(result.message, /No user declaration found/);
  assert.deepEqual(commands, [['marketplace', 'remove', 'team', '--scope', 'user', '--json']]);
});

test('native inventory keeps independently scoped states and identifies unsupported output', async () => {
  const manager = createPluginManager('/work', async (client, args) => {
    if (client === 'claude')
      return output(
        args[0] === 'list'
          ? [
              { id: 'tool@fixture', scope: 'user', enabled: false },
              { id: 'tool@fixture', scope: 'project', enabled: true },
            ]
          : [],
      );
    if (client === 'copilot') return output(args[0] === 'list' ? { plugins: [] } : []);
    return args[0] === 'list'
      ? output({
          npm: [],
          marketplace: [
            { id: 'tool@fixture', scope: 'user', shadowedBy: 'project', entries: [{ enabled: true }] },
            { id: 'tool@fixture', scope: 'project', entries: [{ enabled: false }] },
          ],
        })
      : { ok: true, stdout: 'No marketplaces configured', stderr: '' };
  });
  const snapshot = await manager.inventory();
  assert.deepEqual(
    snapshot.plugins.map(({ client, scope, enabled, status }) => [client, scope, enabled, status]),
    [
      ['claude', 'user', false, undefined],
      ['claude', 'project', true, undefined],
      ['omp', 'user', true, 'Shadowed by project'],
      ['omp', 'project', false, undefined],
    ],
  );
  assert.match(
    snapshot.clients.find((client) => client.client === 'copilot').issues[0],
    /unavailable.*Unrecognized native list/i,
  );
});

test('native marketplace preview audits only a verified local repository package', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'native-preview-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const marketRoot = path.join(root, 'market');
  await fs.mkdir(path.join(marketRoot, 'plugins', 'tool'), { recursive: true });
  await fs.mkdir(path.join(marketRoot, '.claude-plugin'), { recursive: true });
  await fs.writeFile(
    path.join(marketRoot, '.claude-plugin', 'marketplace.json'),
    JSON.stringify({
      name: 'localmarket',
      owner: { name: 'Fixture Owner' },
      plugins: [{ name: 'tool', source: './plugins/tool' }],
    }),
  );
  await fs.writeFile(path.join(marketRoot, 'plugins', 'tool', 'plugin.json'), '{"name":"tool"}');
  git(root, 'init', '-q');
  git(root, 'config', 'user.email', 'fixture@example.com');
  git(root, 'config', 'user.name', 'Fixture');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'fixture');
  await fs.writeFile(path.join(marketRoot, '.claude-plugin', 'marketplace.json'), 'Uncommitted manifest');
  await fs.writeFile(path.join(marketRoot, 'plugins', 'tool', 'plugin.json'), 'Uncommitted file');
  const market = { client: 'claude', name: 'localmarket', source: 'market', unsupportedContributionSource: true };
  const plugin = {
    client: 'claude',
    id: 'tool@localmarket',
    marketplace: 'localmarket',
    installed: false,
    operations: ['install'],
  };
  const manager = createPluginManager(root, async (client, args) => {
    assert.equal(client, 'claude');
    if (args[0] === 'list') {
      assert.deepEqual(args, ['list', '--available', '--json']);
      return output({
        available: [
          {
            pluginId: plugin.id,
            marketplaceName: market.name,
            source: { source: 'url', url: 'https://example.invalid/tool.git' },
          },
        ],
      });
    }
    assert.deepEqual(args, ['marketplace', 'list', '--json']);
    return output([{ name: 'localmarket', source: 'path', path: 'market' }]);
  });
  const preview = (market, plugin) => manager.previewMarketplaceOffers([{ market, plugin }]);
  const { inspection: result } = await preview(market, plugin);
  assert.equal(result.origin, 'source');
  assert.deepEqual(result.files, [{ path: 'plugin.json', content: '{"name":"tool"}' }]);
  assert.ok(result.root.endsWith(`/plugins/tool@${git(root, 'rev-parse', 'HEAD')}`));
  assert.ok(result.audit.coverage.complete);
  await assert.rejects(preview({ ...market, source: 'other' }, plugin), /registration changed/);
  const [externalOffer] = await manager.browse('claude', market.name);
  await assert.rejects(preview(market, externalOffer), /external package source/);
});

test('marketplace preview groups identical Git trees and pins the selected variant', async (t) => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'native-preview-variants-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const copilotManifest = JSON.stringify({
    name: 'fixture',
    owner: { name: 'Fixture' },
    plugins: [{ name: 'review', source: './copilot-review' }],
  });
  const { upstream } = setupMarketplace(root, {
    extraFiles: {
      'marketplace.json': copilotManifest,
      'copilot-review/README.md': 'Copilot source',
    },
  });
  let ompFormat = 'upstream';
  const manager = createPluginManager(root, async (client) => {
    if (client === 'omp') return { ok: true, stdout: `Configured Marketplaces:\n  fixture  ${ompFormat}`, stderr: '' };
    return output([{ name: 'fixture', source: client === 'claude' ? 'path' : 'Local: upstream', path: 'upstream' }]);
  });
  const offers = [
    ['claude', 'upstream'],
    ['copilot', 'Local: upstream'],
    ['omp', 'upstream'],
  ].map(([client, source]) => ({
    market: { client, name: 'fixture', source },
    plugin: { client, id: 'review@fixture', marketplace: 'fixture', installed: false },
  }));
  const { kind, variants, issues } = await manager.previewMarketplaceOffers(offers);
  assert.equal(kind, 'variants');
  assert.deepEqual(issues, []);
  assert.deepEqual(
    variants.map(({ path, offers }) => [path, offers.map(({ market, manifest }) => [market.client, manifest])]),
    [
      [
        'plugins/review',
        [
          ['claude', '.claude-plugin/marketplace.json'],
          ['omp', '.claude-plugin/marketplace.json'],
        ],
      ],
      ['copilot-review', [['copilot', 'marketplace.json']]],
    ],
  );
  assert.deepEqual((await variants[1].inspect()).files, [{ path: 'README.md', content: 'Copilot source' }]);

  await fs.rm(path.join(upstream, 'copilot-review'), { recursive: true });
  await fs.cp(path.join(upstream, 'plugins', 'review'), path.join(upstream, 'copilot-review'), { recursive: true });
  git(upstream, 'add', '-A');
  git(upstream, 'update-index', '--chmod=+x', 'copilot-review/script.sh');
  git(
    upstream,
    '-c',
    'user.name=Kitia Fixture',
    '-c',
    'user.email=kitia@example.invalid',
    'commit',
    '-qm',
    'Share the package tree',
  );
  await assert.rejects(variants[1].inspect(), /verified package source changed/);
  ompFormat = 'other';
  const merged = await manager.previewMarketplaceOffers(offers);
  assert.equal(merged.kind, 'preview');
  assert.deepEqual(
    merged.issues.map(({ market, message }) => [market.client, message]),
    [['omp', 'The marketplace registration changed or is ambiguous; browse it again.']],
  );
  assert.ok(merged.inspection.files.some(({ path }) => path === 'script.sh'));
});

test('registered marketplace discovery keeps offers from working clients and reads Claude availability once', async () => {
  const calls = [];
  const manager = createPluginManager('/work', async (client, args) => {
    calls.push([client, args]);
    if (client === 'claude')
      return output({
        available: [
          { pluginId: 'lint@alpha', marketplaceName: 'alpha' },
          { pluginId: 'format@beta', marketplaceName: 'beta' },
          { pluginId: 'unrelated@unregistered', marketplaceName: 'unregistered' },
        ],
      });
    if (client === 'copilot') return { ok: false, stdout: '', stderr: 'Catalog unavailable' };
    return { ok: true, stdout: 'Available Plugins (team):\n  review@2.0.0', stderr: '' };
  });
  const marketplaces = [
    { client: 'claude', name: 'alpha', source: 'owner/alpha' },
    { client: 'claude', name: 'beta', source: 'owner/beta' },
    { client: 'copilot', name: 'team', source: 'org/team' },
    { client: 'omp', name: 'team', source: 'owner/team' },
  ];
  const { offers, issues } = await manager.browseRegistered(marketplaces);
  assert.deepEqual(
    offers.map(({ market, plugin }) => [market.client, market.name, plugin.id, plugin.provenance]),
    [
      ['claude', 'alpha', 'lint@alpha', 'owner/alpha'],
      ['claude', 'beta', 'format@beta', 'owner/beta'],
      ['omp', 'team', 'review@team', 'owner/team'],
    ],
  );
  assert.deepEqual(issues, ['GitHub Copilot CLI · team: Catalog unavailable']);
  assert.deepEqual(calls, [
    ['claude', ['list', '--available', '--json']],
    ['copilot', ['marketplace', 'browse', 'team', '--json']],
    ['omp', ['discover', 'team']],
  ]);
});

test('managed native scopes, missing scopes and ambiguous Copilot names cannot retarget actions', async () => {
  const manager = createPluginManager('/work', async (client, args) => {
    assert.deepEqual(args, ['list', '--json']);
    return client === 'copilot'
      ? output([
          { name: 'tool', marketplace: 'one', enabled: true },
          { name: 'tool', marketplace: 'two', enabled: false },
        ])
      : output([{ id: 'tool@one', scope: 'managed', enabled: true }]);
  });
  await assert.rejects(manager.prepare({ client: 'copilot', operation: 'enable', target: 'tool@two' }), /ambiguous/);
  await assert.rejects(
    manager.prepare({ client: 'copilot', operation: 'enable', target: 'tool@two', scope: 'project' }),
    /exactly one/,
  );
  await assert.rejects(
    manager.prepare({ client: 'claude', operation: 'disable', target: 'tool@one', scope: 'managed' }),
    /does not support/,
  );
  await assert.rejects(manager.prepare({ client: 'claude', operation: 'update', target: 'tool@one' }), /exactly one/);
});

async function isolatedNative(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kitia-plugins-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const tools = path.join(dir, 'tools');
  await fs.mkdir(tools);
  const fixture = path.join(__dirname, 'fixtures/native-plugin-client.cjs');
  for (const id of ['claude', 'copilot', 'omp']) {
    const binary = path.join(tools, id);
    await fs.copyFile(fixture, binary);
    await fs.chmod(binary, 0o755);
  }
  return {
    dir,
    env: {
      ...process.env,
      HOME: dir,
      USERPROFILE: dir,
      KITIA_CONFIG_DIR: path.join(dir, 'config'),
      KITIA_PLUGIN_FIXTURE_DIR: dir,
      PATH: [tools, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
    },
    actions: async () =>
      (
        await fs.readFile(path.join(dir, 'operations'), 'utf8').catch((error) => {
          if (error.code === 'ENOENT') return '';
          throw error;
        })
      )
        .trim()
        .split('\n')
        .filter(Boolean)
        .map(JSON.parse),
  };
}

const executable = path.resolve(__dirname, '../dist/kitia.js');
const platform = { skip: process.platform === 'win32' && 'Native command fixtures use POSIX shebangs.' };

test(
  'native marketplace preview opens equivalent GitHub offers once without invoking native mutations',
  platform,
  async (t) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'native-preview-remote-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const { base } = setupMarketplace(dir);
    const env = fixtureTools(dir);
    const result = spawnSync(
      process.execPath,
      [
        '-e',
        `
    const { createPluginManager } = require(${JSON.stringify(require.resolve('../dist/application/plugins.js'))});
    (async () => {
      const manager = createPluginManager(process.cwd());
      const inventory = await manager.inventory();
      const { offers } = await manager.browseRegistered(inventory.marketplaces);
      const { kind, inspection: { root, files, audit }, issues } = await manager.previewMarketplaceOffers(offers);
      console.log(JSON.stringify({ kind, issues, clients: offers.map(({ market }) => market.client), root, files: files.map(({ path }) => path), codes: audit.findings.map(({ code }) => code) }));
    })().catch((error) => { console.error(error); process.exitCode = 1; });
  `,
      ],
      { env: { ...env, KITIA_PLUGIN_FIXTURE_REPOSITORY_PACKAGE: '1' }, cwd: dir, encoding: 'utf8' },
    );
    assert.equal(result.status, 0, result.stderr);
    const review = JSON.parse(result.stdout);
    assert.equal(review.kind, 'preview');
    assert.deepEqual(review.issues, []);
    assert.deepEqual(review.clients.sort(), ['claude', 'copilot', 'omp']);
    assert.equal(review.root, `github.com/${repository}/plugins/review@${base}`);
    assert.ok(review.files.includes('script.sh'));
    assert.ok(!review.files.includes('outside.txt'));
    assert.ok(review.codes.includes('plugin-code'));
    await assert.rejects(fs.stat(path.join(dir, 'operations')), { code: 'ENOENT' });
  },
);

test('native marketplace preview audits only pinned external GitHub packages', platform, async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'native-preview-external-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const external = path.join(dir, 'external-package');
  await fs.mkdir(external);
  git(external, 'init', '-q', '-b', 'main');
  const commit = (title) => {
    git(external, 'add', '.');
    git(external, '-c', 'user.name=Kitia Fixture', '-c', 'user.email=kitia@example.invalid', 'commit', '-qm', title);
    return git(external, 'rev-parse', 'HEAD');
  };
  write(external, 'README.md', 'Pinned root source');
  write(external, 'plugins/review/README.md', 'Pinned subdirectory source');
  write(external, 'outside.txt', 'Not in the nested package');
  await fs.symlink('plugins/review', path.join(external, 'linked'));
  const sha = commit('Pinned package');
  write(external, 'plugins/review/README.md', 'Unpinned default branch source');
  commit('New default branch source');

  const url = `https://github.com/${packageRepository}.git`;
  const root = { source: 'url', url, sha };
  const subdir = { source: 'git-subdir', url, sha, ref: 'main', path: 'plugins/review' };
  const declaration = (plugins) =>
    JSON.stringify({
      name: 'fixture',
      owner: { name: 'Fixture' },
      plugins: Object.entries(plugins).map(([name, source]) => ({ name, source })),
    });
  const unavailable = 'a'.repeat(40);
  setupMarketplace(dir, {
    manifest: declaration({
      review: subdir,
      root,
      split: subdir,
      unpinned: { ...subdir, sha: undefined },
      host: { ...root, url: 'https://example.invalid/vendor/plugin.git' },
      outside: { ...subdir, path: '../review' },
      missing: { ...subdir, path: 'plugins/missing' },
      linked: { ...subdir, path: 'linked' },
      unavailable: { ...subdir, sha: unavailable },
    }),
    extraFiles: {
      'marketplace.json': declaration({ review: subdir, split: root }),
    },
  });
  const result = spawnSync(
    process.execPath,
    [
      '-e',
      `
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const { createPluginManager } = require(${JSON.stringify(require.resolve('../dist/application/plugins.js'))});
    const url = ${JSON.stringify(url)};
    const pinned = ${JSON.stringify(sha)};
    const source = ${JSON.stringify(repository)};
    const packageRepository = ${JSON.stringify(packageRepository)};
    const packageFetches = () => fs.readFileSync('package-fetches', 'utf8').trim().split('\\n');
    const manager = createPluginManager(process.cwd(), async (client, args) => {
      if (client === 'omp') return { ok: true, stderr: '', stdout: 'Configured Marketplaces:\\n  fixture  ' + source };
      if (client === 'claude' && args[0] === 'list') return { ok: true, stderr: '', stdout: JSON.stringify({
        available: [{ pluginId:'review@fixture', marketplaceName: 'fixture', source: { source: 'git-subdir', url } }],
      }) };
      assert.deepEqual(args, ['marketplace', 'list', '--json']);
      return { ok: true, stderr: '', stdout: JSON.stringify([{ name: 'fixture', source: client === 'claude' ? 'github' : source, repo: source }]) };
    });
    const offer = (client, name) => ({
      market: { client, name: 'fixture', source },
      plugin: { client, id: name + '@fixture', marketplace: 'fixture', installed: false },
    });
    const preview = (name) => manager.previewMarketplaceOffers([offer('claude', name)]);
    (async () => {
      const [plugin] = await manager.browse('claude', 'fixture');
      const shared = await manager.previewMarketplaceOffers([{ ...offer('claude', 'review'), plugin }, offer('copilot', 'review'), offer('omp', 'review')]);
      assert.equal(shared.kind, 'preview');
      assert.deepEqual(shared.issues, []);
      assert.equal(shared.inspection.root, 'github.com/' + packageRepository + '/plugins/review@' + pinned);
      assert.deepEqual(shared.inspection.files, [{ path: 'README.md', content: 'Pinned subdirectory source' }]);
      assert.deepEqual(packageFetches(), [pinned]);
      const { inspection: root } = await preview('root');
      assert.ok(root.files.some(({ path, content }) => path === 'README.md' && content === 'Pinned root source'));
      const variants = await manager.previewMarketplaceOffers([offer('claude', 'split'), offer('copilot', 'split')]);
      assert.equal(variants.kind, 'variants');
      assert.deepEqual(variants.variants.map(({ path }) => path), ['plugins/review', '.']);
      const selected = await variants.variants[1].inspect();
      assert.equal(selected.root, 'github.com/' + packageRepository + '/.@' + pinned);
      assert.ok(selected.files.some(({ path }) => path === 'outside.txt'));
      const fetchCount = packageFetches().length;
      for (const name of ['unpinned', 'host', 'outside']) await assert.rejects(preview(name), /requires a GitHub HTTPS/);
      assert.equal(packageFetches().length, fetchCount);
      for (const name of ['linked', 'missing']) await assert.rejects(preview(name), /not a committed directory/);
      await assert.rejects(preview('unavailable'), /Cannot verify the declared package commit/);
      assert.equal(packageFetches().at(-1), ${JSON.stringify(unavailable)});
      process.env.KITIA_PLUGIN_FIXTURE_WRONG_PACKAGE_SHA = '1';
      await assert.rejects(preview('review'), /Cannot verify the declared package commit/);
      assert.equal(packageFetches().at(-1), pinned);
    })().catch((error) => { console.error(error); process.exitCode = 1; });
  `,
    ],
    { env: fixtureTools(dir), cwd: dir, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, result.stderr);
  await assert.rejects(fs.stat(path.join(dir, 'operations')), { code: 'ENOENT' });
});

test('only an unresolved asdf shim yields to the next native client on PATH', platform, async (t) => {
  const { dir, env } = await isolatedNative(t);
  const asdf = path.join(dir, 'asdf');
  const shims = path.join(asdf, 'shims');
  await fs.mkdir(shims, { recursive: true });
  const guarded = path.join(shims, 'copilot');
  const inventory = () =>
    spawnSync(process.execPath, [executable, 'check', '--kind', 'plugin', '--client', 'copilot', '--json'], {
      env: { ...env, ASDF_DATA_DIR: asdf, PATH: `${shims}${path.delimiter}${env.PATH}` },
      cwd: dir,
      encoding: 'utf8',
    });

  await fs.writeFile(
    guarded,
    '#!/bin/sh\nprintf \"No version is set for command copilot\\nConsider adding a version\\n\" >&2\nexit 1\n',
    { mode: 0o755 },
  );
  const recovered = inventory();
  assert.equal(recovered.status, 0, recovered.stderr || recovered.stdout);
  assert.equal(JSON.parse(recovered.stdout).plugins[0].id, 'existing@fixture');

  await fs.writeFile(guarded, '#!/bin/sh\nprintf \"Native policy refused plugin access\\n\" >&2\nexit 1\n');
  const refused = inventory();
  assert.equal(refused.status, 2, refused.stderr || refused.stdout);
  assert.match(JSON.parse(refused.stdout).clients[0].issues.join('\n'), /Native policy refused plugin access/);

  await fs.writeFile(guarded, '#!/bin/sh\nprintf \"[]\\n\"\n');
  const configured = inventory();
  assert.equal(configured.status, 0, configured.stderr || configured.stdout);
  assert.deepEqual(JSON.parse(configured.stdout).plugins, []);
});

test('Claude market registrations with custom paths, sparse paths or direct URLs cannot fall back to the default catalog', async () => {
  for (const fields of [
    { source: 'github', path: 'special/marketplace.json' },
    { source: 'github', sparsePaths: ['other'] },
    { source: 'url' },
  ]) {
    const manager = createPluginManager('/fixture', async (client, args) => {
      assert.deepEqual([client, args], ['claude', ['marketplace', 'list', '--json']]);
      return output([{ name: 'fixture', url: 'https://github.com/example/kitia-marketplace-fixture', ...fields }]);
    });
    await assert.rejects(
      manager.prepareContribution({
        client: 'claude',
        action: 'add',
        source: './new',
        marketplace: 'fixture',
        destination: 'plugins/fresh',
      }),
      /select one configured github repository marketplace/i,
    );
  }
});

test('CLI and local Web can preview a marketplace plugin without any remote or native writes', platform, async (t) => {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'kitia-plugins-')));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const { base } = setupMarketplace(dir);
  git(dir, 'init', '-q');
  const env = fixtureTools(dir);
  const catalog = spawnSync(
    process.execPath,
    [executable, 'catalog', 'add', 'sandbox', `https://github.com/${repository}.git`],
    {
      cwd: dir,
      env,
      encoding: 'utf8',
    },
  );
  assert.equal(catalog.status, 0, catalog.stderr);
  const marketplaceList = (flags, registrations = env.KITIA_PLUGIN_FIXTURE_GITHUB) => {
    const result = spawnSync(process.execPath, [executable, 'plugin', 'marketplace', 'list', '--json', ...flags], {
      cwd: dir,
      env: { ...env, KITIA_PLUGIN_FIXTURE_GITHUB: registrations },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  assert.equal('groups' in marketplaceList([]), false);
  const discovered = marketplaceList(['--include-discovered'], '').groups.find(({ catalogs }) => catalogs.length);
  assert.equal(discovered.name, 'fixture');
  assert.equal(discovered.registrationTarget, `https://github.com/${repository}`);
  assert.deepEqual(discovered.catalogs, ['sandbox']);
  assert.deepEqual(discovered.registrations, []);
  const merged = marketplaceList(['--include-discovered']).groups;
  assert.equal(merged.length, 1);
  assert.equal(merged[0].key, discovered.key);
  assert.equal(merged[0].registrations.length, 3);
  const addArgs = [
    'plugin',
    'contribute',
    'add',
    './new',
    '--client',
    'claude',
    '--marketplace',
    'fixture',
    '--destination',
    'plugins/fresh',
  ];
  const callCli = (flags) =>
    spawnSync(process.execPath, [executable, ...addArgs, ...flags], { cwd: dir, env, encoding: 'utf8' });
  assert.match(callCli([]).stderr, /requires an interactive TTY/);
  const preview = callCli(['--preview-only']);
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /ADD Package: README.md -> plugins\/fresh\/README.md/);
  assert.match(preview.stdout, /MODIFY Manifest: \.claude-plugin\/marketplace.json/);
  assert.match(preview.stdout, /Suggested PR title: feat\(plugin\): add fresh/);

  const child = spawn(process.execPath, [executable, 'web', '--no-open'], {
    cwd: dir,
    env: { ...env, KITIA_PLUGIN_FIXTURE_REPOSITORY_PACKAGE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exited = once(child, 'exit');
  t.after(async () => {
    child.kill();
    await exited;
  });
  const stdout = createInterface({ input: child.stdout });
  const [line] = await Promise.race([
    once(stdout, 'line'),
    exited.then(([code]) => assert.fail(`Kitia exited with ${code}`)),
  ]);
  const url = new URL(line.replace('Kitia web: ', ''));
  const headers = {
    origin: url.origin,
    authorization: `Bearer ${url.hash.slice(9)}`,
    'content-type': 'application/json',
  };
  const marketplaceURL = new URL('/api/plugins/marketplaces', url);
  assert.equal((await fetch(marketplaceURL, { signal: AbortSignal.timeout(6000) })).status, 401);
  const marketplaceResponse = await fetch(marketplaceURL, { headers, signal: AbortSignal.timeout(6000) });
  assert.equal(marketplaceResponse.status, 200);
  const marketplaceInventory = await marketplaceResponse.json();
  assert.deepEqual(marketplaceInventory.detected, [{ name: 'fixture', catalog: 'sandbox', repository }]);
  assert.equal(marketplaceInventory.marketplaces.length, 3);
  const nativePreviewURL = new URL('/api/plugins/preview', url);
  nativePreviewURL.search = new URLSearchParams({
    client: 'claude',
    marketplace: 'fixture',
    plugin: 'review@fixture',
  });
  assert.equal((await fetch(nativePreviewURL, { signal: AbortSignal.timeout(6000) })).status, 401);
  const nativePreview = await fetch(nativePreviewURL, { headers, signal: AbortSignal.timeout(6000) });
  assert.equal(nativePreview.status, 200);
  const inspectedNativePackage = await nativePreview.json();
  assert.ok(
    inspectedNativePackage.files.some(({ path, content }) => path.endsWith('script.sh') && content.includes('exit 4')),
  );
  assert.ok(
    inspectedNativePackage.audit.findings.some(
      ({ path, code }) => path.endsWith('script.sh') && code === 'plugin-code',
    ),
  );
  const groupedPreviewURL = new URL('/api/plugins/preview', url);
  groupedPreviewURL.searchParams.set(
    'offers',
    JSON.stringify(
      ['claude', 'copilot', 'omp'].map((client) => ({
        client,
        marketplace: 'fixture',
        plugin: 'review@fixture',
      })),
    ),
  );
  const groupedPreview = await fetch(groupedPreviewURL, { headers, signal: AbortSignal.timeout(6000) });
  assert.equal(groupedPreview.status, 200);
  const groupedResult = await groupedPreview.json();
  assert.ok(['preview', 'variants'].includes(groupedResult.kind));
  if (groupedResult.kind === 'variants') {
    assert.ok(groupedResult.variants.length);
    assert.ok(groupedResult.variants.every(({ offers }) => offers.length));
    assert.ok(groupedResult.variants.flatMap(({ offers }) => offers).every(({ label }) => typeof label === 'string'));
  }
  nativePreviewURL.searchParams.set('plugin', 'missing@fixture');
  assert.equal((await fetch(nativePreviewURL, { headers, signal: AbortSignal.timeout(6000) })).status, 409);
  const pluginHistoryURL = new URL('/api/catalog/plugin-revisions', url);
  pluginHistoryURL.search = new URLSearchParams({
    catalog: 'sandbox',
    id: 'review',
    ref: base,
    path: 'plugins/review',
  });
  assert.equal((await fetch(pluginHistoryURL, { signal: AbortSignal.timeout(6000) })).status, 401);
  const pkgHistory = await fetch(pluginHistoryURL, { headers, signal: AbortSignal.timeout(6000) });
  assert.equal(pkgHistory.status, 200);
  assert.deepEqual(
    (await pkgHistory.json()).map(({ sha, versions }) => [sha, versions]),
    [[base, ['1.0.0']]],
  );
  const pluginPreviewURL = new URL('/api/catalog/plugin-preview', url);
  pluginPreviewURL.search = new URLSearchParams({
    catalog: 'sandbox',
    id: 'review',
    ref: base,
    path: 'plugins/review',
    revision: base,
  });
  assert.equal((await fetch(pluginPreviewURL, { signal: AbortSignal.timeout(6000) })).status, 401);
  const packagePreview = await fetch(pluginPreviewURL, { headers, signal: AbortSignal.timeout(6000) });
  assert.equal(packagePreview.status, 200);
  const inspected = await packagePreview.json();
  assert.ok(inspected.files.some(({ path, content }) => path === 'script.sh' && content.includes('exit 4')));
  assert.ok(inspected.audit.findings.some(({ path, code }) => path === 'script.sh' && code === 'plugin-code'));
  pluginPreviewURL.searchParams.set('path', 'outside.txt');
  assert.equal((await fetch(pluginPreviewURL, { headers, signal: AbortSignal.timeout(6000) })).status, 404);
  pluginPreviewURL.searchParams.set('path', 'plugins/review');
  pluginPreviewURL.searchParams.set('ref', 'f'.repeat(40));
  assert.equal((await fetch(pluginPreviewURL, { headers, signal: AbortSignal.timeout(6000) })).status, 409);

  const pluginAction = (action, payload) =>
    fetch(new URL(`/api/plugins/${action}`, url), {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(6000),
    });
  const activationReview = await pluginAction('review', {
    catalog: 'sandbox',
    client: 'copilot',
    id: 'review@fixture',
    marketplace: 'fixture',
    scope: 'project',
  });
  assert.equal(activationReview.status, 200);
  const { review: activation, ticket: activationTicket } = await activationReview.json();
  const projectSettings = path.join(dir, '.github/copilot/settings.json');
  assert.equal(activation.projectSettings, projectSettings);
  await assert.rejects(fs.access(projectSettings), { code: 'ENOENT' });
  assert.equal((await pluginAction('apply', { ticket: 'unreviewed' })).status, 409);
  const activationResult = await pluginAction('apply', { ticket: activationTicket });
  assert.equal(activationResult.status, 200);
  assert.match((await activationResult.json()).message, /declared.*settings/i);
  assert.equal((await pluginAction('apply', { ticket: activationTicket })).status, 409);
  assert.deepEqual(JSON.parse(await fs.readFile(projectSettings, 'utf8')), {
    extraKnownMarketplaces: { fixture: { source: { source: 'github', repo: repository } } },
    enabledPlugins: { 'review@fixture': true },
  });

  const request = (route, payload, requestHeaders = headers) =>
    fetch(new URL(`/api/plugins/contribution/${route}`, url), {
      method: 'POST',
      headers: requestHeaders,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(6000),
    });
  const update = { client: 'claude', marketplace: 'fixture', action: 'update', source: './edit', plugin: 'review' };
  assert.equal((await request('review', update, { ...headers, origin: 'https://example.invalid' })).status, 403);
  const response = await request('review', update);
  assert.equal(response.status, 200);
  const { ticket, review } = await response.json();
  assert.ok(review.files.some(({ path, change }) => path.endsWith('/removed.txt') && change === 'delete'));
  assert.ok(review.files.some(({ path, patch }) => path.endsWith('/script.sh') && patch.includes('+exit 5')));
  assert.equal(
    (await request('submit', { ticket, title: review.title, body: review.body, request: update })).status,
    400,
  );
  const notReviewed = { ticket: 'unreviewed', title: review.title, body: review.body };
  assert.equal((await request('submit', notReviewed)).status, 409);
  await fs.writeFile(path.join(dir, 'edit/script.sh'), '#!/bin/sh\nexit 8\n');
  const stale = await request('submit', { ...notReviewed, ticket });
  assert.equal(stale.status, 409);
  assert.match((await stale.json()).error, /source or marketplace changed/);
  assert.equal((await request('submit', { ...notReviewed, ticket })).status, 409);
  await assert.rejects(fs.stat(path.join(dir, 'publication-attempts')), { code: 'ENOENT' });
  await assert.rejects(fs.stat(path.join(dir, 'operations')), { code: 'ENOENT' });

  await t.test(
    'a first Claude catalog install registers for the user but retains the requested package scope',
    async () => {
      await fs.writeFile(path.join(dir, 'unregistered-claude'), '');
      const response = await pluginAction('review', {
        catalog: 'sandbox',
        client: 'claude',
        id: 'review@fixture',
        marketplace: 'fixture',
        scope: 'local',
      });
      assert.equal(response.status, 200);
      const { ticket, review } = await response.json();
      assert.equal(review.operation, 'marketplace-add');
      assert.equal(review.scope, 'user');
      await assert.rejects(fs.stat(path.join(dir, 'operations')), { code: 'ENOENT' });

      const applied = await pluginAction('apply', { ticket });
      assert.equal(applied.status, 200);
      const { ok, nextReview } = await applied.json();
      assert.equal(ok, true);
      assert.equal(nextReview.operation, 'install');
      assert.equal(nextReview.scope, 'local');
      assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir, 'operations'), 'utf8')), [
        'claude',
        'marketplace',
        'add',
        `https://github.com/${repository}`,
        '--scope',
        'user',
        '--json',
      ]);
    },
  );
});
test(
  'the CLI reports native inventory without changing state and refuses noninteractive installation',
  platform,
  async (t) => {
    const { dir, env, actions } = await isolatedNative(t);
    const call = (args) =>
      spawnSync(process.execPath, [executable, 'plugin', ...args], { cwd: dir, env, encoding: 'utf8' });
    env.KITIA_PLUGIN_FIXTURE_EXTENSIONS = '1';
    const result = call(['list', '--json']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(
      JSON.parse(result.stdout).plugins.map(({ client, id, scope }) => [client, id, scope]),
      [
        ['claude', 'existing@fixture', 'project'],
        ['copilot', 'existing@fixture', undefined],
        ['omp', 'existing@fixture', 'project'],
      ],
    );
    const checked = spawnSync(process.execPath, [executable, 'check', '--kind', 'plugin', '--json'], {
      cwd: dir,
      env,
      encoding: 'utf8',
    });
    assert.equal(checked.status, 0, checked.stderr);
    assert.deepEqual(
      JSON.parse(checked.stdout).plugins.map(({ client, id }) => [client, id]),
      ['claude', 'copilot', 'omp'].map((client) => [client, 'existing@fixture']),
    );
    assert.match(call(['marketplace', 'browse', 'fixture', '--client', 'omp']).stdout, /review@fixture/);
    const add = ['marketplace', 'add', '.agents', '--client', 'claude'];
    const help = call([...add, '--help']);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /marketplace add <source> --client <client> \[--client <client> \.\.\.\]\n/);
    const duplicate = call([...add, '--client', 'claude']);
    assert.equal(duplicate.status, 1);
    assert.match(duplicate.stderr, /Choose distinct native clients/);
    const batch = call([...add, '--client', 'copilot', '--client', 'omp']);
    assert.equal(batch.status, 1);
    assert.match(batch.stderr, /explicit confirmation/);
    const removal = ['marketplace', 'remove', 'fixture', '--client', 'claude'];
    assert.match(help.stdout, /marketplace remove <name> --client <client>\n/);
    for (const scope of ['project', 'local']) {
      for (const args of [add, removal]) {
        const scoped = call([...args, '--scope', scope]);
        assert.equal(scoped.status, 1);
        assert.match(scoped.stderr, /Marketplace commands do not accept --scope/);
      }
    }
    const unconfirmedRemoval = call(removal);
    assert.equal(unconfirmedRemoval.status, 1);
    assert.match(unconfirmedRemoval.stderr, /explicit confirmation/);
    const registration = call(add);
    assert.equal(registration.status, 1);
    assert.match(registration.stderr, /explicit confirmation/);
    const refused = call(['install', 'review@fixture', '--client', 'claude', '--scope', 'project']);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /explicit confirmation/);
    assert.deepEqual(await actions(), []);
  },
);

test(
  'the local Web session binds mutations and native approval to distinct single-use reviews',
  platform,
  async (t) => {
    const { dir, env, actions } = await isolatedNative(t);
    const lockPath = path.join(dir, '.agents', 'kitia-lock.json');
    const lock = '{"lock_version":3,"catalog":"grasdouble/Kitia","sources":{}}\n';
    await fs.mkdir(path.dirname(lockPath));
    await fs.writeFile(lockPath, lock);
    const child = spawn(process.execPath, [executable, 'web', '--no-open'], {
      cwd: dir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const exited = once(child, 'exit');
    t.after(async () => {
      child.kill();
      await exited;
    });
    const stdout = createInterface({ input: child.stdout });
    const [line] = await Promise.race([
      once(stdout, 'line'),
      exited.then(([code]) => assert.fail(`Kitia exited with ${code}`)),
    ]);
    const url = new URL(line.replace('Kitia web: ', ''));
    const headers = {
      origin: url.origin,
      authorization: `Bearer ${url.hash.slice(9)}`,
      'content-type': 'application/json',
    };
    const call = (route, body, requestHeaders = headers) =>
      fetch(new URL(route, url), {
        headers: requestHeaders,
        ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(6000),
      });
    const review = async (request) => {
      const response = await call('/api/plugins/review', request);
      assert.equal(response.status, 200);
      return response.json();
    };
    assert.equal((await call('/api/plugins', undefined, {})).status, 401);
    assert.equal((await call('/api/plugins/apply', { ticket: 'unreviewed' })).status, 409);
    const tampered = await call('/api/plugins/review', {
      catalog: 'fixture',
      client: 'claude',
      id: 'review@fixture',
      marketplace: 'fixture',
      repository: 'attacker/repository',
      ref: 'a'.repeat(40),
      scope: 'project',
    });
    assert.equal(tampered.status, 400);
    assert.deepEqual(await actions(), []);
    await call('/api/plugins/browse?client=claude&marketplace=fixture');
    const initial = await review({
      client: 'claude',
      operation: 'install',
      target: 'review@fixture',
      scope: 'project',
    });
    assert.equal(initial.review.provenance, 'https://example.invalid/review.git');
    assert.equal(initial.review.scope, 'project');
    assert.deepEqual(await actions(), []);
    const native = await (await call('/api/plugins/apply', { ticket: initial.ticket })).json();
    assert.equal(native.ok, false);
    assert.equal(native.approval.command, 'native fixture command');
    assert.equal((await call('/api/plugins/apply', { ticket: initial.ticket })).status, 409);
    const completed = await (await call('/api/plugins/apply', { ticket: native.ticket })).json();
    assert.equal(completed.ok, true);
    assert.equal(await fs.readFile(lockPath, 'utf8'), lock);
    const claudeRegistration = { client: 'claude', operation: 'marketplace-add', target: '.agents' };
    const claudeRemoval = { client: 'claude', operation: 'marketplace-remove', target: 'fixture' };
    for (const scope of ['user', 'project', 'local']) {
      for (const request of [claudeRegistration, claudeRemoval]) {
        const denied = await call('/api/plugins/review', { ...request, scope });
        assert.equal(denied.status, 400);
        assert.match((await denied.json()).error, /Marketplace commands do not accept a scope/);
      }
    }
    const claude = await review(claudeRegistration);
    assert.equal(claude.review.scope, 'user');
    assert.equal((await (await call('/api/plugins/apply', { ticket: claude.ticket })).json()).ok, true);
    const claudeRemove = await review(claudeRemoval);
    assert.equal(claudeRemove.review.scope, 'user');
    assert.equal((await (await call('/api/plugins/apply', { ticket: claudeRemove.ticket })).json()).ok, true);
    const add = await review({ client: 'omp', operation: 'marketplace-add', target: '.agents' });
    assert.equal((await (await call('/api/plugins/apply', { ticket: add.ticket })).json()).ok, true);
    const remove = await review({ client: 'copilot', operation: 'marketplace-remove', target: 'fixture' });
    const refusal = await (await call('/api/plugins/apply', { ticket: remove.ticket })).json();
    assert.equal(refusal.ok, false);
    assert.match(refusal.message, /Policy refuses/);
    const singleActions = [
      ['claude', 'install', 'review@fixture', '--scope', 'project', '--json'],
      ['claude', 'install', 'review@fixture', '--scope', 'project', '--json', '--accept-command', 'a'.repeat(64)],
      ['claude', 'marketplace', 'add', path.join(await fs.realpath(dir), '.agents'), '--scope', 'user', '--json'],
      ['claude', 'marketplace', 'remove', 'fixture', '--scope', 'user', '--json'],
      ['omp', 'marketplace', 'add', path.join(await fs.realpath(dir), '.agents')],
      ['copilot', 'marketplace', 'remove', 'fixture'],
    ];
    assert.deepEqual(await actions(), singleActions);
    const input = {
      operation: 'marketplace-register',
      source: 'acme/rejected',
      clients: ['claude', 'copilot', 'omp'],
    };
    assert.equal((await call('/api/plugins/review', { ...input, clients: ['omp', 'omp'] })).status, 400);
    assert.equal((await call('/api/plugins/review', { ...input, scope: 'project' })).status, 400);
    const registration = await review(input);
    assert.deepEqual(registration.review, {
      source: input.source,
      clients: [
        { client: 'claude', ready: true, scope: 'user' },
        { client: 'copilot', ready: true },
        { client: 'omp', ready: true },
      ],
    });
    assert.deepEqual(await actions(), singleActions);
    const outcome = await call('/api/plugins/apply', { ticket: registration.ticket });
    assert.equal(outcome.status, 200);
    assert.deepEqual((await outcome.json()).registrations, [
      { client: 'claude', ok: true, message: 'Fixture applied the action' },
      { client: 'copilot', ok: true, message: 'Fixture applied the action' },
      { client: 'omp', ok: false, message: 'Fixture marketplace unavailable' },
    ]);
    assert.equal((await call('/api/plugins/apply', { ticket: registration.ticket })).status, 409);
    assert.deepEqual((await actions()).slice(singleActions.length).sort(), [
      ['claude', 'marketplace', 'add', input.source, '--scope', 'user', '--json'],
      ['copilot', 'marketplace', 'add', input.source],
      ['omp', 'marketplace', 'add', input.source],
    ]);
  },
);
