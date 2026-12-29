import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { inspectNativeMarketplaceOffers } from '../marketplace-inspection.js';

function git(root, ...args) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
}

async function put(root, path, value) {
  const target = join(root, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, value);
}

async function repository(root, files) {
  await mkdir(root, { recursive: true });
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.name', 'Marketplace Preview Test');
  git(root, 'config', 'user.email', 'marketplace-preview@example.invalid');
  for (const [file, contents] of Object.entries(files)) await put(root, file, contents);
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'marketplace snapshot');
  return git(root, 'rev-parse', 'HEAD');
}

function liveOffer(project, source = 'Local: .', plugin = {}) {
  const market = { registrationId: 'claude-team', name: 'team', source };
  const offer = {
    market: { ...market, client: 'claude' },
    plugin: {
      client: 'claude',
      id: 'review@team',
      marketplace: 'team',
      provenance: source,
      installed: false,
      ...plugin,
    },
  };
  const marketplaceClients = {
    claude: {
      async listMarketplaces() {
        return [market];
      },
      async browseOffers(name) {
        assert.equal(name, 'team');
        return [offer];
      },
    },
  };
  return { offer, marketplaceClients };
}

// The package of one offer, or the reason why it cannot be inspected.
async function inspectOffer(offer, options) {
  const { inspection, offer: verified, issues } = await inspectNativeMarketplaceOffers([offer], options);
  return { ...inspection, verified, reason: issues[0]?.message };
}

const localMarketplaceFiles = {
  '.claude-plugin/marketplace.json': JSON.stringify({
    name: 'team',
    owner: { name: 'Test team' },
    plugins: [{ name: 'review', source: './plugins/review' }],
  }),
  'plugins/review/.claude-plugin/plugin.json': JSON.stringify({ name: 'review' }),
};

test('pins a GitHub marketplace registration to the fetched commit before resolving its offer', async (t) => {
  const project = await mkdtemp(join(tmpdir(), 'kitia-remote-marketplace-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  const expectedRef = await repository(project, localMarketplaceFiles);
  const source = 'https://github.com/acme/market';
  const { offer, marketplaceClients } = liveOffer(project, source);
  let fetches = 0;
  const fetchRepository = async (directory, env, repositoryName, ref, exact) => {
    fetches += 1;
    assert.ok((await stat(env.GIT_CONFIG_GLOBAL)).isFile(), 'Git config must use a regular file, not a null device');
    assert.equal(await readFile(env.GIT_CONFIG_GLOBAL, 'utf8'), '');
    assert.equal(repositoryName, 'acme/market');
    assert.equal(ref, 'HEAD');
    assert.equal(exact, undefined);
    await mkdir(dirname(directory), { recursive: true });
    execFileSync('git', ['clone', '--quiet', '--bare', project, directory]);
    const gitAt = (...args) => git(directory, ...args);
    const tree = (file) => {
      const object = file === '.' ? `${expectedRef}^{tree}` : `${expectedRef}:${file}`;
      try {
        return gitAt('cat-file', '-t', object) === 'tree';
      } catch {
        return false;
      }
    };
    const manifest = (file) => {
      const entry = gitAt('--literal-pathspecs', 'ls-tree', '-l', expectedRef, '--', file);
      if (!entry) return undefined;
      const blob = entry.match(/^100(?:644|755) blob ([a-f0-9]{40})/)[1];
      return JSON.parse(gitAt('cat-file', 'blob', blob));
    };
    return { directory, source: `github.com/${repositoryName}`, ref: expectedRef, tree, manifest };
  };

  const preview = await inspectOffer(offer, {
    cwd: project,
    marketplaceClients,
    fetchRepository,
  });

  assert.equal(preview.ref, expectedRef);
  assert.equal(preview.audit.complete, true);
  assert.equal(fetches, 1);
});

test('verifies the live registration and offer against a committed repository-relative package', async (t) => {
  const project = await mkdtemp(join(tmpdir(), 'kitia-marketplace-source-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  const ref = await repository(project, localMarketplaceFiles);
  const pluginManifest = 'plugins/review/.claude-plugin/plugin.json';
  await put(project, pluginManifest, JSON.stringify({ name: 'not-the-pinned-plugin' }));
  git(project, 'add', pluginManifest);
  const alternate = git(project, 'commit-tree', git(project, 'write-tree'), '-p', ref, '-m', 'alternate package');
  git(project, 'replace', ref, alternate);
  const { offer, marketplaceClients } = liveOffer(project);

  const preview = await inspectOffer(offer, { cwd: project, marketplaceClients });

  assert.equal(preview.ref, ref);
  assert.equal(preview.verified.market.registrationId, 'claude-team');
  assert.equal(preview.verified.market.client, 'claude');
  assert.equal(preview.verified.plugin.id, 'review@team');
  assert.equal(preview.audit.complete, true);
  assert.deepEqual(JSON.parse(preview.files.find(({ path }) => path.endsWith('plugin.json')).contents), {
    name: 'review',
  });
});

test('inspects the declared nested marketplace package, never a package at the repository root with the same path', async (t) => {
  const project = await mkdtemp(join(tmpdir(), 'kitia-nested-marketplace-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  const rootPlugin = 'plugins/review/.claude-plugin/plugin.json';
  const ref = await repository(project, {
    [rootPlugin]: JSON.stringify({ name: 'other' }),
    ...Object.fromEntries(Object.entries(localMarketplaceFiles).map(([file, value]) => [`nested/${file}`, value])),
  });
  const { offer, marketplaceClients } = liveOffer(project, join(await realpath(project), 'nested'));
  const preview = await inspectOffer(offer, { cwd: project, marketplaceClients });
  assert.equal(preview.ref, ref);
  assert.equal(preview.audit.complete, true);
  const manifest = preview.files.find(({ path }) => path.endsWith('plugin.json'));
  assert.deepEqual(JSON.parse(manifest.contents), { name: 'review' });
});

test('refuses changed registrations, missing live offers, and ambiguous manifest identities', async (t) => {
  const project = await mkdtemp(join(tmpdir(), 'kitia-marketplace-ambiguous-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  await repository(project, {
    ...localMarketplaceFiles,
    '.claude-plugin/marketplace.json': JSON.stringify({
      name: 'team',
      owner: { name: 'Test team' },
      plugins: [
        { name: 'review', source: './plugins/review' },
        { name: 'Review', source: './plugins/review' },
      ],
    }),
  });
  const { offer, marketplaceClients } = liveOffer(project);
  const ambiguous = await inspectOffer(offer, { cwd: project, marketplaceClients });
  assert.equal(ambiguous.files, undefined);
  assert.match(ambiguous.reason, /does not declare|ambiguous/);

  marketplaceClients.claude.browseOffers = async () => [];
  const refused = async () => {
    const { files, reason } = await inspectOffer(offer, { cwd: project, marketplaceClients });
    assert.equal(files, undefined);
    return reason;
  };
  assert.match(await refused(), /offer changed or is ambiguous/);
  marketplaceClients.claude.listMarketplaces = async () => [
    {
      registrationId: 'claude-team',
      name: 'team',
      source: 'Local: changed',
    },
  ];
  assert.match(await refused(), /registration changed or is ambiguous/);
});

test('refuses traversal in an external git-subdir declaration without fetching it', async (t) => {
  const project = await mkdtemp(join(tmpdir(), 'kitia-marketplace-invalid-external-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  await repository(project, {
    '.claude-plugin/marketplace.json': JSON.stringify({
      name: 'team',
      owner: { name: 'Test team' },
      plugins: [
        {
          name: 'review',
          source: {
            source: 'git-subdir',
            url: 'https://github.com/acme/plugins',
            sha: 'a'.repeat(40),
            path: '../private',
          },
        },
      ],
    }),
  });
  const source = 'https://github.com/acme/plugins';
  const { offer, marketplaceClients } = liveOffer(project, 'Local: .', {
    provenance: source,
    reportsExternal: true,
  });
  let fetches = 0;

  const preview = await inspectOffer(offer, {
    cwd: project,
    marketplaceClients,
    async fetchRepository() {
      fetches += 1;
      throw new Error('Unverifiable declaration must not fetch');
    },
  });

  assert.equal(preview.files, undefined);
  assert.match(preview.reason, / a full commit SHA and a valid package path\.$/);
  assert.equal(fetches, 0);
});

test('verifies full-SHA GitHub url and git-subdir packages without executing package content', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-marketplace-external-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const externalRoot = join(root, 'external');
  const externalRef = await repository(externalRoot, {
    'plugin.json': JSON.stringify({ name: 'review' }),
    'plugins/review/.claude-plugin/plugin.json': JSON.stringify({ name: 'review' }),
    'plugins/review/setup.sh': 'echo do-not-run\n',
  });
  const localRoot = join(root, 'marketplace');
  const declarations = [
    {
      source: { source: 'url', url: 'https://github.com/acme/plugins', sha: externalRef },
      path: '.',
      entryPath: 'plugin.json',
    },
    {
      source: {
        source: 'git-subdir',
        url: 'https://github.com/acme/plugins.git',
        sha: externalRef,
        path: 'plugins/review',
      },
      path: 'plugins/review',
      entryPath: 'plugins/review/.claude-plugin/plugin.json',
    },
  ];

  for (const { source, path: expectedPath, entryPath } of declarations) {
    const marketplaceFiles = {
      '.claude-plugin/marketplace.json': JSON.stringify({
        name: 'team',
        owner: { name: 'Test team' },
        plugins: [{ name: 'review', source }],
      }),
    };
    await rm(localRoot, { recursive: true, force: true });
    await repository(localRoot, marketplaceFiles);
    const { offer, marketplaceClients } = liveOffer(localRoot, 'Local: .', {
      provenance: source.url,
      reportsExternal: true,
    });
    let fetches = 0;
    const fetchRepository = async (directory, _env, repositoryName, ref, exact) => {
      fetches += 1;
      assert.equal(repositoryName, 'acme/plugins');
      assert.equal(ref, externalRef);
      assert.equal(exact, true);
      await mkdir(dirname(directory), { recursive: true });
      execFileSync('git', ['clone', '--quiet', '--bare', externalRoot, directory]);
      const directoryTree = (packagePath) => {
        const object = packagePath === '.' ? `${ref}^{tree}` : `${ref}:${packagePath}`;
        try {
          return git(directory, 'cat-file', '-t', object) === 'tree';
        } catch {
          return false;
        }
      };
      return { directory, source: `github.com/${repositoryName}`, ref, tree: directoryTree };
    };

    const preview = await inspectOffer(offer, {
      cwd: localRoot,
      marketplaceClients,
      fetchRepository,
    });

    assert.equal(preview.ref, externalRef, JSON.stringify(preview));
    assert.equal(preview.audit.complete, true, JSON.stringify(preview));
    assert.ok(preview.files.some(({ path }) => path === entryPath));
    if (expectedPath === 'plugins/review') {
      assert.ok(preview.audit.findings.some(({ code }) => code === 'script-or-executable'));
    }
    assert.equal(fetches, 1);
  }
});

// The same plugin, offered by three clients that read different manifests of one marketplace.
async function sharedMarketplace(t, copilotSource) {
  const project = await mkdtemp(join(tmpdir(), 'kitia-shared-marketplace-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  const manifest = (source) =>
    JSON.stringify({ name: 'team', owner: { name: 'Test team' }, plugins: [{ name: 'review', source }] });
  await repository(project, {
    '.claude-plugin/marketplace.json': manifest('./plugins/review'),
    'marketplace.json': manifest(copilotSource),
    'plugins/review/.claude-plugin/plugin.json': JSON.stringify({ name: 'review' }),
    'plugins/review-copilot/plugin.json': JSON.stringify({ name: 'review', version: '2.0.0' }),
  });
  const offers = [];
  const marketplaceClients = {};
  for (const client of ['claude', 'copilot', 'omp']) {
    const market = { registrationId: 'team', name: 'team', source: 'Local: .' };
    const offer = {
      market: { ...market, client },
      plugin: { client, id: 'review@team', marketplace: 'team', installed: false },
    };
    offers.push(offer);
    marketplaceClients[client] = { listMarketplaces: async () => [market], browseOffers: async () => [offer] };
  }
  const inspect = (pin) => inspectNativeMarketplaceOffers(offers, { cwd: project, marketplaceClients, pin });
  return { project, marketplaceClients, offers, inspect };
}

test('a plugin that every client takes from the same files is inspected once', async (t) => {
  const { inspect, marketplaceClients } = await sharedMarketplace(t, './plugins/review');
  marketplaceClients.omp.listMarketplaces = async () => [];
  const { inspection, offer, issues } = await inspect();
  assert.equal(offer.plugin.client, 'claude');
  assert.equal(inspection.packagePath, 'plugins/review');
  assert.equal(inspection.audit.complete, true);
  assert.match(inspection.root, /\/plugins\/review@[a-f\d]{40}$/);
  // The client that no longer has the marketplace is told apart.
  assert.deepEqual(
    issues.map(({ market, message }) => [market.client, /registration changed or is ambiguous/.test(message)]),
    [['omp', true]],
  );
});

test('a plugin with other files for one client gives a choice, and each choice is pinned to what was listed', async (t) => {
  const { inspect, project, offers, marketplaceClients } = await sharedMarketplace(t, './plugins/review-copilot');
  const { variants, issues } = await inspect();
  assert.deepEqual(issues, []);
  assert.deepEqual(
    variants.map((variant) => variant.offers.map(({ plugin, path, manifest }) => [plugin.client, path, manifest])),
    [
      [
        ['claude', 'plugins/review', '.claude-plugin/marketplace.json'],
        ['omp', 'plugins/review', '.claude-plugin/marketplace.json'],
      ],
      [['copilot', 'plugins/review-copilot', 'marketplace.json']],
    ],
  );
  const [, { pin }] = variants;
  const choose = () => inspectNativeMarketplaceOffers([offers[1]], { cwd: project, marketplaceClients, pin });
  assert.equal((await choose()).inspection.packagePath, 'plugins/review-copilot');
  await put(project, 'plugins/review-copilot/extra.md', '# More');
  git(project, 'add', '.');
  git(project, 'commit', '-qm', 'later');
  await assert.rejects(choose, /The verified package source changed\. Reopen Preview \/ audit to choose again\./);
});

test('a marketplace that cannot be fetched, or that a client reads in its own way, is not previewed', async (t) => {
  const project = await mkdtemp(join(tmpdir(), 'kitia-unfetched-marketplace-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  const { offer, marketplaceClients } = liveOffer(project, 'https://github.com/acme/market');
  const fetchRepository = async () => {
    throw new Error('offline');
  };
  const inspect = () => inspectNativeMarketplaceOffers([offer], { cwd: project, marketplaceClients, fetchRepository });
  await assert.rejects(
    inspect,
    /^Error: Cannot fetch the registered GitHub marketplace source for static inspection\.$/,
  );
  offer.market.unsupportedContributionSource = true;
  await assert.rejects(inspect, /requires a supported GitHub marketplace/);
});
