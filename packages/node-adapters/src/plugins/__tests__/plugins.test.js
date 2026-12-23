import assert from 'node:assert/strict';
import { copyFile, link, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';

import { createNativeMarketplaceClients } from '../../plugins/index.js';

function runnerFor(responses) {
  const calls = [];
  return {
    calls,
    async run(command, args, options) {
      calls.push({ command, args, options });
      const response = responses.shift();
      if (response instanceof Error) throw response;
      return response;
    },
  };
}

test('Claude lists registrations from JSON and mutates only the exact user registration', async () => {
  const listing = '[{"name":"team-tools","repo":"org/team-tools","ref":"main","id":"registration-id"}]';
  const runner = runnerFor([
    { stdout: listing },
    { stdout: '' },
    { stdout: listing },
    { stdout: '' },
    { stdout: listing },
    { stdout: '' },
  ]);
  const client = createNativeMarketplaceClients({ cwd: '/repo', run: runner.run }).claude;
  assert.deepEqual(await client.listMarketplaces(), [
    { registrationId: 'team-tools', name: 'team-tools', source: 'org/team-tools # main' },
  ]);
  await client.register({ url: 'org/team-tools' });
  await client.refresh('team-tools');
  await client.remove('team-tools');
  assert.deepEqual(
    runner.calls.filter(({ args }) => args[2] !== 'list').map(({ command, args }) => [command, args]),
    [
      ['claude', ['plugin', 'marketplace', 'add', 'org/team-tools', '--scope', 'user']],
      ['claude', ['plugin', 'marketplace', 'update', 'team-tools']],
      ['claude', ['plugin', 'marketplace', 'remove', 'team-tools', '--scope', 'user']],
    ],
  );
});

test('Copilot parses JSON, reports empty explicitly, and targets exact registrations', async () => {
  const listing = '[{"name":"awesome","source":"github/awesome-copilot","isDefault":false}]';
  const runner = runnerFor([
    { stdout: listing },
    { stdout: '[]' },
    { stdout: '' },
    { stdout: listing },
    { stdout: '' },
    { stdout: listing },
    { stdout: '' },
  ]);
  const client = createNativeMarketplaceClients({ cwd: '/repo', run: runner.run }).copilot;
  assert.deepEqual(await client.listMarketplaces(), [
    { registrationId: 'awesome', name: 'awesome', source: 'github/awesome-copilot', builtIn: false },
  ]);
  assert.deepEqual(await client.listMarketplaces(), []);
  await client.register('github/team-tools');
  await client.refresh('awesome');
  await client.remove('awesome');
  assert.deepEqual(
    runner.calls.filter(({ args }) => args[2] !== 'list').map(({ command, args }) => [command, args]),
    [
      ['copilot', ['plugin', 'marketplace', 'add', 'github/team-tools']],
      ['copilot', ['plugin', 'marketplace', 'update', 'awesome']],
      ['copilot', ['plugin', 'marketplace', 'remove', 'awesome']],
    ],
  );
});

test('Oh My Pi parses text registrations and exact mutation identity', async () => {
  const listing = 'Configured Marketplaces:\n  team-tools  https://github.com/org/team-tools\n';
  const runner = runnerFor([
    { stdout: listing },
    { stdout: 'No marketplaces configured.' },
    { stdout: '' },
    { stdout: listing },
    { stdout: '' },
    { stdout: listing },
    { stdout: '' },
  ]);
  const client = createNativeMarketplaceClients({ cwd: '/repo', run: runner.run }).omp;
  assert.deepEqual(await client.listMarketplaces(), [
    { registrationId: 'team-tools', name: 'team-tools', source: 'https://github.com/org/team-tools' },
  ]);
  assert.deepEqual(await client.listMarketplaces(), []);
  await client.register('./marketplace');
  await client.refresh('team-tools');
  await client.remove('team-tools');
  assert.deepEqual(
    runner.calls.filter(({ args }) => args[2] !== 'list').map(({ command, args }) => [command, args]),
    [
      ['omp', ['plugin', 'marketplace', 'add', './marketplace']],
      ['omp', ['plugin', 'marketplace', 'update', 'team-tools']],
      ['omp', ['plugin', 'marketplace', 'remove', 'team-tools']],
    ],
  );
});

test('native marketplace browsing preserves client-specific individual offers', async () => {
  const claudeRunner = runnerFor([
    {
      stdout: '[{"name":"claude-market","repo":"org/team","id":"claude-market"}]',
    },
    {
      stdout: JSON.stringify({
        available: [
          { pluginId: 'review@claude-market', marketplaceName: 'claude-market', version: '1.2.0' },
          { pluginId: 'other@external', marketplaceName: 'external' },
        ],
      }),
    },
  ]);
  const copilotRunner = runnerFor([
    { stdout: '[{"name":"copilot-market","source":"github/org/team"}]' },
    { stdout: '[{"name":"Review","version":"2.0.0","source":"github/org/review"}]' },
  ]);
  const ompRunner = runnerFor([
    { stdout: 'Configured Marketplaces:\n  omp-market  https://github.com/org/team\n' },
    { stdout: 'Available Plugins (omp-market):\n  Review@3.0.0\n' },
  ]);
  const clients = createNativeMarketplaceClients({
    cwd: '/repo',
    run: async (command, args, options) => {
      if (command === 'claude') return claudeRunner.run(command, args, options);
      if (command === 'copilot') return copilotRunner.run(command, args, options);
      return ompRunner.run(command, args, options);
    },
  });

  assert.deepEqual(await clients.claude.browseOffers('claude-market'), [
    {
      market: { client: 'claude', registrationId: 'claude-market', name: 'claude-market', source: 'org/team' },
      plugin: {
        client: 'claude',
        id: 'review@claude-market',
        marketplace: 'claude-market',
        provenance: 'org/team',
        version: '1.2.0',
        installed: false,
        operations: ['install'],
      },
    },
  ]);
  assert.equal((await clients.copilot.browseOffers('copilot-market'))[0].plugin.id, 'Review@copilot-market');
  assert.equal((await clients.omp.browseOffers('omp-market'))[0].plugin.id, 'Review@omp-market');
});

test('native offer parsing preserves whether its source was externally declared', async () => {
  const source = {
    source: 'git-subdir',
    url: 'https://github.com/acme/plugins',
    sha: 'a'.repeat(40),
    path: 'plugins/review',
  };
  const runner = runnerFor([
    { stdout: '[{"name":"team","source":"https://github.com/acme/market"}]' },
    { stdout: JSON.stringify([{ name: 'review', source }]) },
  ]);
  const clients = createNativeMarketplaceClients({ cwd: '/repo', run: runner.run });

  const [offer] = await clients.copilot.browseOffers('team');

  assert.equal(offer.plugin.reportsExternal, true);
  assert.equal(offer.plugin.provenance, source.url);
});

test('native marketplace browsing rejects unknown or ambiguous registrations', async () => {
  const runner = runnerFor([{ stdout: '[{"name":"market","source":"github/org/repo"}]' }]);
  const clients = createNativeMarketplaceClients({ cwd: '/repo', run: runner.run });
  await assert.rejects(() => clients.copilot.browseOffers('missing'), /unique registered marketplace/);
});
test('native list failures and malformed output propagate; identity must resolve uniquely', async () => {
  const runner = runnerFor([
    { stdout: '{bad json' },
    new Error('native unavailable'),
    { stdout: '[{"name":"same","source":"one"},{"name":"same","source":"two"}]' },
  ]);
  const client = createNativeMarketplaceClients({ run: runner.run }).claude;
  await assert.rejects(client.listMarketplaces(), SyntaxError);
  await assert.rejects(client.listMarketplaces(), /native unavailable/);
  await assert.rejects(client.refresh('same'), /Ambiguous/);
});
test('native plugin lifecycle uses client-native commands and exact supported scopes', async () => {
  const runner = runnerFor(Array.from({ length: 9 }, () => ({ stdout: '' })));
  const clients = createNativeMarketplaceClients({ cwd: '/repo', run: runner.run });
  await clients.claude.installPlugin('review@team', 'local');
  await clients.copilot.installPlugin('review@team', 'user');
  await clients.omp.installPlugin('review@team', 'user');
  await clients.claude.updatePlugin('review@team', 'project');
  await clients.copilot.updatePlugin('review@team', 'project');
  await clients.omp.updatePlugin('review@team', 'project');
  await clients.claude.removePlugin('review@team', 'user');
  await clients.copilot.removePlugin('review@team', 'user');
  await clients.omp.removePlugin('review@team', 'user');
  assert.deepEqual(
    runner.calls.map(({ command, args }) => [command, args]),
    [
      ['claude', ['install', 'review@team', '--scope', 'local', '--json']],
      ['copilot', ['install', 'review@team']],
      ['omp', ['install', 'review@team', '--scope', 'user']],
      ['claude', ['update', 'review@team', '--scope', 'project', '--json']],
      ['copilot', ['update', 'review@team']],
      ['omp', ['upgrade', 'review@team', '--scope', 'project']],
      ['claude', ['uninstall', 'review@team', '--scope', 'user', '--json']],
      ['copilot', ['uninstall', 'review@team']],
      ['omp', ['uninstall', 'review@team', '--scope', 'user']],
    ],
  );
});

test('native plugin lifecycle rejects unsupported scopes before invoking a client', async () => {
  const runner = runnerFor([]);
  const clients = createNativeMarketplaceClients({ run: runner.run });
  await assert.rejects(clients.copilot.installPlugin('review@team', 'local'), /Unsupported copilot plugin scope/);
  await assert.rejects(clients.omp.removePlugin('review@team', 'local'), /Unsupported omp plugin scope/);
  assert.deepEqual(runner.calls, []);
});
test('Copilot Project activation edits only the repository settings declaration', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-copilot-plugin-'));
  const runner = runnerFor([]);
  const clients = createNativeMarketplaceClients({ cwd: root, run: runner.run });
  try {
    await mkdir(join(root, '.github', 'copilot'), { recursive: true });
    const settingsPath = join(root, '.github', 'copilot', 'settings.json');
    await writeFile(
      settingsPath,
      `// Keep this comment.
{
  "custom": {"nested": [1, 2,],},
  "extraKnownMarketplaces": {},
}
`,
    );
    await clients.copilot.installPlugin('review@team', 'project', 'https://github.com/acme/plugins');
    const installed = await readFile(settingsPath, 'utf8');
    assert.match(installed, /Keep this comment/);
    assert.match(installed, /"custom": \{"nested": \[1, 2,\],\}/);
    assert.match(installed, /"review@team": true/);
    assert.match(installed, /"repo":"acme\/plugins"/);
    await clients.copilot.removePlugin('review@team', 'project', 'https://github.com/acme/plugins');
    const removed = await readFile(settingsPath, 'utf8');
    assert.doesNotMatch(removed, /"review@team"/);
    assert.match(removed, /Keep this comment/);
    assert.match(removed, /"custom": \{"nested": \[1, 2,\],\}/);
    assert.deepEqual(runner.calls, []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('native plugin inventory parses the three client-specific installed shapes', async () => {
  const runner = runnerFor([
    { stdout: JSON.stringify([{ id: 'review@team', scope: 'user', enabled: true, folderVersion: '1.0.0' }]) },
    {
      stdout: JSON.stringify([
        { name: 'review', marketplace: 'copilot-team' },
        { name: 'builtin', source: 'builtin' },
      ]),
    },
    {
      stdout: JSON.stringify({
        npm: [{ name: 'npm-tool' }],
        marketplace: [{ id: 'review@omp-team', scope: 'project', entries: [{ version: '2.0.0' }] }],
      }),
    },
  ]);
  const env = { ...process.env, PATH: '/fixture/bin' };
  const clients = createNativeMarketplaceClients({ cwd: '/repo', env, run: runner.run });
  const inventories = await Promise.all(['claude', 'copilot', 'omp'].map((client) => clients[client].listPlugins()));

  assert.deepEqual(
    inventories.map((plugins) => plugins.map(({ id, marketplace, scope }) => [id, marketplace, scope])),
    [
      [['review@team', 'team', 'user']],
      [
        ['review@copilot-team', 'copilot-team', undefined],
        ['builtin', undefined, undefined],
      ],
      [
        ['npm-tool', undefined, undefined],
        ['review@omp-team', 'omp-team', 'project'],
      ],
    ],
  );
  assert.equal(
    runner.calls.every(({ options }) => options.env === env),
    true,
  );
});

test('Claude mutation approval retries only with the exact returned digest', async () => {
  const digest = 'c'.repeat(64);
  const runner = runnerFor([
    Object.assign(new Error('approval required'), {
      code: 1,
      stdout: JSON.stringify({
        outcome: 'error',
        message: 'approval required',
        shownCommand: { command: 'claude plugin install review@team', sha256: digest },
      }),
      stderr: '',
    }),
    { stdout: JSON.stringify({ outcome: 'ok', message: 'installed' }) },
  ]);
  const client = createNativeMarketplaceClients({ cwd: '/repo', run: runner.run }).claude;
  const preview = await client.installPlugin('review@team', 'user');
  const result = await client.installPlugin('review@team', 'user', undefined, preview.approval.digest);

  assert.deepEqual(preview, {
    ok: false,
    message: 'approval required',
    approval: { digest, command: 'claude plugin install review@team' },
  });
  assert.deepEqual(result, { ok: true, message: 'installed' });
  assert.deepEqual(
    runner.calls.map(({ args }) => args),
    [
      ['install', 'review@team', '--scope', 'user', '--json'],
      ['install', 'review@team', '--scope', 'user', '--json', '--accept-command', digest],
    ],
  );
});

test('native executable resolution uses the configured PATH and preserves client errors', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-native-plugin-path-'));
  const bin = join(root, 'bin');
  await mkdir(bin);
  const executable = join(bin, process.platform === 'win32' ? 'claude.exe' : 'claude');
  const node = await realpath(process.execPath);
  try {
    await link(node, executable);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    await copyFile(node, executable);
  }
  const preload = join(bin, 'fixture.cjs');
  await writeFile(
    preload,
    `const { basename } = require('node:path');
if ([basename(process.argv[1]), ...process.argv.slice(2)].join(' ') !== 'plugin list --json') {
  require('node:fs').writeSync(2, 'native client detail');
  process.exit(1);
}
require('node:fs').writeSync(1, '[{"id":"review@team","scope":"user"}]');
process.exit(0);
`,
  );
  try {
    const clients = createNativeMarketplaceClients({
      cwd: root,
      env: {
        ...process.env,
        PATH: `${bin}${process.env.PATH ? `${delimiter}${process.env.PATH}` : ''}`,
        NODE_OPTIONS: `--require ${JSON.stringify(preload.replaceAll('\\', '/'))}`,
      },
    });
    assert.equal((await clients.claude.listPlugins())[0].id, 'review@team');
    await assert.rejects(clients.claude.listMarketplaces(), /native client detail/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('Copilot Project activation rejects a conflicting marketplace without changing settings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-copilot-plugin-'));
  const runner = runnerFor([]);
  const clients = createNativeMarketplaceClients({ cwd: root, run: runner.run });
  const settingsPath = join(root, '.github', 'copilot', 'settings.json');
  try {
    await mkdir(join(root, '.github', 'copilot'), { recursive: true });
    const original = JSON.stringify({
      extraKnownMarketplaces: { team: { source: { source: 'github', repo: 'elsewhere/plugins' } } },
    });
    await writeFile(settingsPath, original);
    await assert.rejects(
      clients.copilot.installPlugin('review@team', 'project', 'https://github.com/acme/plugins'),
      /conflicts/,
    );
    assert.equal(await readFile(settingsPath, 'utf8'), original);
    assert.deepEqual(runner.calls, []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
