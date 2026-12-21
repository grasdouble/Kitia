'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { readCatalogMarketplaces, readCatalogPlugins } = require('../../../application/catalog-plugins.ts');
const { createPluginManager } = require('../../../application/plugins.ts');
const { catalogIndexFileName } = require('../../catalogs/config.ts');
const { createSourceIndex } = require('../../catalogs/discovery.ts');
const { discoverCatalogPlugins } = require('../catalog.ts');
const {
  catalogPluginState,
  catalogPluginSummary,
  groupCatalogPlugins,
  matchesCatalogPlugin,
} = require('../../../presentation/catalog-plugins.ts');

const repository = 'https://github.com/acme/demo';
const name = 'team';
const entry = { name: 'review', source: './plugins/review', description: 'Review package' };
const marketplace = (name, plugins = [entry]) => ({ name, owner: { name: 'Demo' }, plugins });

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kitia-plugin-catalog-'));
  const previous = process.env.KITIA_CONFIG_DIR;
  process.env.KITIA_CONFIG_DIR = path.join(root, 'config');
  t.after(() => {
    if (previous === undefined) delete process.env.KITIA_CONFIG_DIR;
    else process.env.KITIA_CONFIG_DIR = previous;
    fs.rmSync(root, { force: true, recursive: true });
  });
  const project = path.join(root, 'repo');
  const file = (relative, data) => {
    const absolute = path.join(project, relative);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, JSON.stringify(data));
  };
  file('.claude-plugin/marketplace.json', marketplace('claude-market'));
  file(
    'marketplace.json',
    marketplace('copilot-market', [entry, { ...entry, name: 'dupe' }, { ...entry, name: 'DUPE' }]),
  );
  file('plugins/review/package.json', { name: 'review' });
  const git = (...args) => execFileSync('git', ['-C', project, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  git('add', '.');
  const tree = git('write-tree');
  fs.writeFileSync(path.join(project, '.git/HEAD'), `${tree}\n`);
  const index = createSourceIndex(repository, name, project);
  const destination = path.join(process.env.KITIA_CONFIG_DIR, 'source-catalogs', catalogIndexFileName(name));
  const save = (data) => {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(
      path.join(process.env.KITIA_CONFIG_DIR, 'catalogSources.json'),
      JSON.stringify({ catalog_version: 1, sources: [{ name, repository }] }),
    );
    fs.writeFileSync(destination, JSON.stringify(data));
  };
  save(index);
  return { index, project, save };
}

test('indexes plugin-only catalogs without confusing bundled packages with standalone artifacts', (t) => {
  const { index } = fixture(t);
  assert.deepEqual(index.resources, []);
  assert.deepEqual(
    readCatalogPlugins().map(({ client, id }) => [client, id]),
    [
      ['claude', 'review@claude-market'],
      ['copilot', 'review@copilot-market'],
      ['omp', 'review@claude-market'],
    ],
  );
  assert.deepEqual(readCatalogPlugins(['other']), []);
});

test('keeps marketplaces declared by configured catalogs, including valid manifests without plugin offers', (t) => {
  const { index, project, save } = fixture(t);
  const names = () => readCatalogMarketplaces().map(({ name, catalog, repository }) => [name, catalog, repository]);
  const legacy = { ...index };
  delete legacy.marketplaces;
  save(legacy);
  assert.deepEqual(
    names().map(([name]) => name),
    ['claude-market', 'copilot-market'],
  );

  fs.mkdirSync(path.join(project, '.omp-plugin'));
  fs.writeFileSync(path.join(project, '.omp-plugin', 'marketplace.json'), JSON.stringify(marketplace('omp-empty', [])));
  save(createSourceIndex(repository, name, project));
  assert.deepEqual(names(), [
    ['claude-market', name, 'acme/demo'],
    ['copilot-market', name, 'acme/demo'],
    ['omp-empty', name, 'acme/demo'],
  ]);
  assert.equal(
    readCatalogPlugins().some(({ marketplace }) => marketplace === 'omp-empty'),
    false,
  );
});

test('groups only verified offers of the same package and preserves client-specific installation state', (t) => {
  fixture(t);
  const [claude, copilot, omp] = readCatalogPlugins();
  const entries = [
    claude,
    copilot,
    omp,
    { ...claude, marketplace: 'other', id: 'review@other', sourcePath: 'plugins/other' },
    { ...omp, catalog: 'another' },
    { ...copilot, marketplace: 'legacy', id: 'review@legacy', sourcePath: undefined },
  ];
  const groups = groupCatalogPlugins(entries);
  assert.deepEqual(
    groups.map((group) => group.targets.length),
    [3, 1, 1, 1],
  );
  const [shared] = groups;
  assert.equal(shared.sourcePath, 'plugins/review');
  assert.equal(matchesCatalogPlugin(shared, 'review GitHub Copilot'), true);
  assert.equal(matchesCatalogPlugin(shared, 'review unrelated'), false);

  const inventory = {
    clients: [
      { client: 'claude', issues: [] },
      { client: 'copilot', issues: [] },
      { client: 'omp', issues: ['Installed plugins unavailable: ENOENT'] },
    ],
    plugins: [
      { client: 'claude', id: claude.id, installed: true, scope: 'project', enabled: false },
      { client: 'claude', id: claude.id, installed: true, scope: 'user', enabled: true },
    ],
    marketplaces: [{ client: 'claude', name: claude.marketplace, source: repository }],
  };
  assert.deepEqual(
    shared.targets.map((target) => catalogPluginState(target, inventory).text),
    ['Installed (project, disabled; user, enabled)', 'Not installed', 'Inventory unavailable'],
  );
  assert.equal(catalogPluginSummary(shared, inventory), '1/3 ?');
  inventory.marketplaces[0].source = 'https://github.com/other/demo';
  assert.equal(catalogPluginState(claude, inventory).state, 'unknown');
  assert.equal(catalogPluginState(omp, undefined).state, 'unknown');
});

test('same names with different or unverified native source paths remain separate', (t) => {
  const { project } = fixture(t);
  fs.mkdirSync(path.join(project, 'plugins/other'));
  fs.writeFileSync(
    path.join(project, 'marketplace.json'),
    JSON.stringify(marketplace('copilot-market', [{ ...entry, source: './plugins/other' }])),
  );
  fs.mkdirSync(path.join(project, '.omp-plugin'));
  fs.writeFileSync(
    path.join(project, '.omp-plugin/marketplace.json'),
    JSON.stringify(marketplace('omp-market', [{ ...entry, source: { source: 'github', repo: 'other/demo' } }])),
  );
  const index = createSourceIndex(repository, name, project);
  assert.deepEqual(
    index.plugins.map(({ sourcePath }) => sourcePath),
    ['plugins/review', 'plugins/other', undefined],
  );
  const { catalogPluginsFromIndex } = require('../catalog.ts');
  assert.equal(groupCatalogPlugins(catalogPluginsFromIndex(index, name, 'acme/demo')).length, 3);
});

test('clients prefer their own native manifest and do not fall back past an invalid manifest', (t) => {
  const { project } = fixture(t);
  fs.mkdirSync(path.join(project, '.omp-plugin'));
  fs.writeFileSync(path.join(project, '.omp-plugin/marketplace.json'), JSON.stringify(marketplace('omp-market')));
  fs.writeFileSync(path.join(project, 'marketplace.json'), 'invalid');
  assert.deepEqual(
    discoverCatalogPlugins(project).map(({ client, id }) => [client, id]),
    [
      ['claude', 'review@claude-market'],
      ['omp', 'review@omp-market'],
    ],
  );
});

test('catalog install writes nothing until registration and installation are separately confirmed', async (t) => {
  const { project, index, save } = fixture(t);
  const plugin = readCatalogPlugins().find(({ client }) => client === 'copilot');
  const writes = [];
  let source;
  const output = (value) => ({ ok: true, stderr: '', stdout: JSON.stringify(value) });
  const manager = createPluginManager(project, async (client, args) => {
    assert.equal(client, 'copilot');
    const [command, operation, target] = args;
    if (command === 'marketplace' && operation === 'list')
      return output(source ? [{ name: 'copilot-market', source }] : []);
    if (command === 'marketplace' && operation === 'browse') return output([{ name: 'review' }]);
    writes.push(args);
    if (operation === 'add') source = `GitHub: ${target.replace('https://github.com/', '')}`;
    return output({});
  });

  await assert.rejects(manager.prepareCatalogInstall(plugin, 'local'), /Select a native scope: user, project/);
  const registration = await manager.prepareCatalogInstall(plugin);
  assert.equal(registration.review.operation, 'marketplace-add');
  assert.deepEqual(writes, []);
  const registered = await registration.apply();
  assert.equal(registered.result.ok, true);
  assert.equal(registered.next.review.operation, 'install');
  assert.deepEqual(writes, [['marketplace', 'add', repository]]);
  await assert.rejects(registration.apply(), /already been used/);

  source = 'GitHub: other/repo';
  await assert.rejects(registered.next.apply(), /conflicts with the catalog source/);
  source = 'GitHub: acme/demo';
  const stale = await manager.prepareCatalogInstall(plugin);
  save({ ...index, source_ref: 'a'.repeat(40) });
  await assert.rejects(stale.apply(), /changed or is no longer available/);
  assert.equal(writes.length, 1);
  save(index);
  const install = await manager.prepareCatalogInstall(plugin, 'user');
  assert.equal(install.review.scope, 'user');
  assert.equal((await install.apply()).result.ok, true);
  assert.deepEqual(writes.at(-1), ['install', 'review@copilot-market']);
});

test('Copilot project activation preserves comments, other projects and global native state', async (t) => {
  const { project: first } = fixture(t);
  const plugin = readCatalogPlugins().find(({ client }) => client === 'copilot');
  const second = path.join(path.dirname(first), 'second');
  fs.mkdirSync(second, { recursive: true });
  const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const git = (...args) => execFileSync('git', args, { cwd: second, env: gitEnv, encoding: 'utf8' }).trim();
  git('init', '-q');
  git(
    '-c',
    'user.name=Kitia Fixture',
    '-c',
    'user.email=kitia@example.invalid',
    'commit',
    '--allow-empty',
    '-qm',
    'Initialize project fixture',
  );
  const settings = (root) => path.join(root, '.github/copilot/settings.json');
  for (const root of [first, second]) fs.mkdirSync(path.dirname(settings(root)), { recursive: true });
  const firstText = '{"enabledPlugins":{"review@copilot-market":true}}\n';
  const original =
    '{\n  // Keep this project setting\n  "enabledPlugins": {"existing@other": false,},\n  "model": "preserve-me",\n}\n';
  fs.writeFileSync(settings(first), firstText);
  fs.writeFileSync(settings(second), original);
  const manager = createPluginManager(second, async (client, args) => {
    assert.equal(client, 'copilot');
    assert.ok(
      args[0] === 'list' || (args[0] === 'marketplace' && args[1] === 'list'),
      `Unexpected native command: ${args.join(' ')}`,
    );
    return { ok: true, stderr: '', stdout: '[]' };
  });

  const resolvedProject = path.resolve(second);
  const realProject = fs.realpathSync.native(resolvedProject);
  const projectRoot = fs.realpathSync.native(
    execFileSync('git', ['-C', resolvedProject, 'rev-parse', '--show-toplevel'], {
      env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 5000,
    }).replace(/\r?\n$/, ''),
  );
  assert.equal(
    path.relative(projectRoot, realProject),
    '',
    `Expected Git root ${JSON.stringify(projectRoot)} to contain ${JSON.stringify(realProject)}`,
  );
  const reviewed = await manager.prepareCatalogInstall(plugin, 'project');
  assert.equal(reviewed.review.projectSettings, settings(projectRoot));
  assert.equal(fs.readFileSync(settings(second), 'utf8'), original);
  fs.appendFileSync(settings(second), '// A collaborator changed the file after review\n');
  await assert.rejects(reviewed.apply(), /settings changed/i);
  assert.match(fs.readFileSync(settings(second), 'utf8'), /collaborator changed/);

  const fresh = await manager.prepareCatalogInstall(plugin, 'project');
  const result = await fresh.apply();
  assert.match(result.result.message, /Start a new Copilot session/);
  const text = fs.readFileSync(settings(second), 'utf8');
  assert.ok(text.includes('// Keep this project setting'));
  assert.ok(text.includes('"existing@other": false'));
  assert.ok(text.includes('"model": "preserve-me"'));
  assert.ok(text.includes('"review@copilot-market": true'));
  assert.ok(text.includes('"repo": "acme/demo"'));
  assert.equal(fs.readFileSync(settings(first), 'utf8'), firstText);
  assert.deepEqual((await manager.inventory('copilot')).copilotProjectPlugins, [plugin.id]);
  assert.match(
    (await (await manager.prepareCatalogInstall(plugin, 'project')).apply()).result.message,
    /already declared/,
  );
  assert.equal(fs.readFileSync(settings(second), 'utf8'), text);

  const localSettings = path.join(path.dirname(settings(second)), 'settings.local.json');
  fs.writeFileSync(localSettings, '{\"enabledPlugins\":{\"review@copilot-market\":false}}');
  await assert.rejects(manager.prepareCatalogInstall(plugin, 'project'), /explicitly disables/);
  fs.unlinkSync(localSettings);
  fs.writeFileSync(
    settings(second),
    '{\"extraKnownMarketplaces\":{\"copilot-market\":{\"source\":{\"source\":\"github\",\"repo\":\"other/repo\"}}}}',
  );
  await assert.rejects(manager.prepareCatalogInstall(plugin, 'project'), /different or pinned source/);
  if (process.platform !== 'win32') {
    fs.unlinkSync(settings(second));
    fs.symlinkSync(settings(first), settings(second));
    await assert.rejects(manager.prepareCatalogInstall(plugin, 'project'), /symbolic link/);
    assert.equal(fs.readFileSync(settings(first), 'utf8'), firstText);
  }
});
