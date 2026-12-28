import assert from 'node:assert/strict';
import { chmod, copyFile, link, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';

import { createNativeMarketplaceClients } from '../../plugins/index.js';
import { claudeHelp } from './claude-help.js';

// The commands Kitia runs, as the `--help` of each client describes them.
const commands = {
  claude: [
    /^plugin list( --available)? --json$/,
    /^plugin marketplace list --json$/,
    /^plugin (install|update|enable|disable|uninstall|marketplace (add|update|remove)) --help$/,
    /^plugin marketplace (add|remove) \S+ --scope user --json$/,
    /^plugin marketplace update \S+ --json$/,
    /^plugin (install|update) \S+( --scope (user|project|local|managed))? --json( --accept-command [a-f\d]{64})?$/,
    /^plugin (enable|disable|uninstall) \S+( --scope (user|project|local))? --json$/,
  ],
  copilot: [
    /^plugin list --json$/,
    /^plugin marketplace list --json$/,
    /^plugin marketplace browse \S+ --json$/,
    /^plugin marketplace (add|update|remove) \S+$/,
    /^plugin (install|update|enable|disable|uninstall) \S+$/,
  ],
  omp: [
    /^plugin list --json$/,
    /^plugin marketplace list$/,
    /^plugin marketplace (add|update|remove) \S+$/,
    /^plugin discover \S+$/,
    /^plugin (install|upgrade|enable|disable|uninstall) \S+( --scope (user|project))?$/,
  ],
};

// Refuses, as the clients do, a command they do not have, and any call the test did not expect.
// `--help` prints what the client really does, changed by `editHelp`. It is kept apart from the calls, and takes no
// response.
function runnerFor(responses, editHelp = (help) => help) {
  const calls = [];
  const probes = [];
  return {
    calls,
    probes,
    async run(command, args, options) {
      const line = args.join(' ');
      const known = commands[command].some((pattern) => pattern.test(line));
      if (known && line.endsWith(' --help')) {
        probes.push(line);
        return { stdout: editHelp(claudeHelp[args.slice(1, -1).join(' ')]) };
      }
      calls.push({ command, args, options });
      if (!known || !responses.length)
        throw Object.assign(new Error(`${command}: unexpected command: ${line}`), { code: 64 });
      const response = responses.shift();
      if (response instanceof Error) throw response;
      return response;
    },
  };
}

test('Claude lists registrations from JSON and mutates only the exact user registration', async () => {
  const listing = '[{"name":"team-tools","repo":"org/team-tools","ref":"main","id":"registration-id"}]';
  const done = { stdout: 'Working…\n{"outcome":"ok","message":"done"}\n' };
  const runner = runnerFor([{ stdout: listing }, done, { stdout: listing }, done, { stdout: listing }, done]);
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
      ['claude', ['plugin', 'marketplace', 'add', 'org/team-tools', '--scope', 'user', '--json']],
      ['claude', ['plugin', 'marketplace', 'update', 'team-tools', '--json']],
      ['claude', ['plugin', 'marketplace', 'remove', 'team-tools', '--scope', 'user', '--json']],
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
  assert.equal(offer.plugin.provenance, [source.url, source.path, source.sha].join(' · '));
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
      ['claude', ['plugin', 'install', 'review@team', '--scope', 'local', '--json']],
      ['copilot', ['plugin', 'install', 'review@team']],
      ['omp', ['plugin', 'install', 'review@team', '--scope', 'user']],
      ['claude', ['plugin', 'update', 'review@team', '--scope', 'project', '--json']],
      ['copilot', ['plugin', 'update', 'review@team']],
      ['omp', ['plugin', 'upgrade', 'review@team', '--scope', 'project']],
      ['claude', ['plugin', 'uninstall', 'review@team', '--scope', 'user', '--json']],
      ['copilot', ['plugin', 'uninstall', 'review@team']],
      ['omp', ['plugin', 'uninstall', 'review@team', '--scope', 'user']],
    ],
  );
});

test('every command of every client is a `plugin` command, so that none can act on the client itself', async () => {
  const listings = { claude: '[{"name":"team","repo":"org/team"}]', copilot: '[{"name":"team","source":"org/team"}]' };
  const omp = 'Configured Marketplaces:\n  team  org/team\n';
  for (const client of ['claude', 'copilot', 'omp']) {
    const lines = [];
    const adapter = createNativeMarketplaceClients({
      async run(command, args) {
        assert.equal(command, client);
        lines.push(args);
        if (args.includes('--help')) return { stdout: claudeHelp[args.slice(1, -1).join(' ')] };
        return { stdout: args.includes('list') ? (listings[client] ?? omp) : '{"outcome":"ok"}' };
      },
    })[client];
    for (const method of Object.keys(adapter)) {
      const target = method.endsWith('Plugin') ? 'review@team' : 'team';
      // What a client answers does not matter here, only what it is asked.
      await adapter[method](target, 'user', 'org/team').catch(() => {});
    }
    assert.ok(lines.length >= Object.keys(adapter).length - 1);
    assert.deepEqual(
      lines.filter(([first, second]) => first !== 'plugin' || second === 'plugin'),
      [],
    );
  }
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

test('Copilot Project activation declares the GitHub repository of every reported marketplace source', async () => {
  for (const [source, repository] of [
    ['github/awesome-copilot', 'github/awesome-copilot'],
    ['github/acme/plugins', 'acme/plugins'],
    ['acme/plugins', 'acme/plugins'],
    ['https://github.com/acme/plugins.git', 'acme/plugins'],
    ['GitHub: acme/plugins', 'acme/plugins'],
  ]) {
    const root = await mkdtemp(join(tmpdir(), 'kitia-copilot-source-'));
    try {
      const clients = createNativeMarketplaceClients({ cwd: root, run: runnerFor([]).run });
      const path = join(root, '.github', 'copilot', 'settings.json');
      const review = () => clients.copilot.reviewProjectPlugin('review@team', source);
      assert.deepEqual(await review(), { repository, projectSettings: path, addedMarketplace: 'team' });
      const { message } = await clients.copilot.installPlugin('review@team', 'project', source);
      assert.match(message, /^Plugin declared in the Copilot repository settings\./);
      assert.equal((await review()).addedMarketplace, undefined);
      const again = await clients.copilot.installPlugin('review@team', 'project', source);
      assert.match(again.message, /^Plugin is already declared /);
      const settings = JSON.parse(await readFile(join(root, '.github', 'copilot', 'settings.json'), 'utf8'));
      assert.deepEqual(settings.extraKnownMarketplaces.team, { source: { source: 'github', repo: repository } });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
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
      ['plugin', 'install', 'review@team', '--scope', 'user', '--json'],
      ['plugin', 'install', 'review@team', '--scope', 'user', '--json', '--accept-command', digest],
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

test(
  'a native command that never returns is stopped at the timeout with a readable error',
  { skip: process.platform === 'win32' },
  async (t) => {
    const bin = await mkdtemp(join(tmpdir(), 'kitia-native-timeout-'));
    t.after(() => rm(bin, { recursive: true, force: true }));
    const wait = 'setInterval(() => {}, 1000);';
    const scripts = {
      claude: wait,
      // Ignores the request to stop.
      copilot: `process.on('SIGTERM', () => {}); ${wait}`,
      // Asks a question, which nobody can answer here, and gives up when its input ends.
      omp: "process.stdin.on('end', () => { process.stderr.write('no answer'); process.exit(1); }).resume();",
    };
    for (const [name, script] of Object.entries(scripts)) {
      await writeFile(join(bin, name), `#!${process.execPath}\n${script}\n`);
      await chmod(join(bin, name), 0o755);
    }
    const clients = createNativeMarketplaceClients({ cwd: bin, env: { PATH: bin }, timeout: 1_000 });
    const stopped = (name) => new RegExp(`^Error: ${name} did not finish within 1 seconds and was stopped\\.`);
    await assert.rejects(clients.claude.installPlugin('review@team', 'user'), stopped('claude'));
    await assert.rejects(clients.copilot.installPlugin('review@team', 'user'), stopped('copilot'));
    await assert.rejects(clients.omp.installPlugin('review@team', 'user'), /no answer/);
  },
);

test('a Claude marketplace change that reports a failed outcome is a failure, whatever its exit code', async () => {
  const listing = { stdout: '[{"name":"team","repo":"org/team"}]' };
  const reported = '{"outcome":"error","message":"policy denied"}';
  const exits = [{ stdout: reported }, Object.assign(new Error('exit 1'), { code: 1, stdout: reported, stderr: '' })];
  for (const answer of exits) {
    const runner = runnerFor([answer, listing, answer, listing, answer]);
    const { claude } = createNativeMarketplaceClients({ run: runner.run });
    await assert.rejects(claude.register('org/team'), /policy denied/);
    await assert.rejects(claude.refresh('team'), /policy denied/);
    await assert.rejects(claude.remove('team'), /policy denied/);
  }
  const silent = runnerFor([{ stdout: '' }]);
  const { claude } = createNativeMarketplaceClients({ run: silent.run });
  await assert.rejects(claude.register('org/team'), /Claude did not report a structured result\./);
});

test('a Claude version without the structured result or scope is refused before any change', async () => {
  const refusal = /This Claude Code version does not expose the required structured result or scope\./;
  const listing = { stdout: '[{"name":"team","repo":"org/team"}]' };
  for (const option of ['--json', '--scope']) {
    const runner = runnerFor([listing, listing], (help) => help.replaceAll(option, '--other'));
    const { claude } = createNativeMarketplaceClients({ run: runner.run });
    await assert.rejects(claude.installPlugin('review@team', 'user'), refusal);
    await assert.rejects(claude.updatePlugin('review@team', 'managed'), refusal);
    await assert.rejects(claude.removePlugin('review@team', 'local'), refusal);
    await assert.rejects(claude.register('org/team'), refusal);
    await assert.rejects(claude.remove('team'), refusal);
    assert.deepEqual(
      runner.calls.map(({ args }) => args.join(' ')),
      ['plugin marketplace list --json'],
    );
  }
  // Synced plugins are toggled, and marketplaces refreshed, without a scope.
  const done = { stdout: '{"outcome":"ok"}' };
  const unscoped = runnerFor([done, listing, done], (help) => help.replaceAll('--scope', '--other'));
  const { claude } = createNativeMarketplaceClients({ run: unscoped.run });
  assert.equal((await claude.enablePlugin('review@synced')).ok, true);
  await claude.refresh('team');
});

test('the options of a Claude command are read once per session, and again only after a failed read', async () => {
  const done = { stdout: '{"outcome":"ok"}' };
  const runner = runnerFor([done, done, done, done]);
  let offline = true;
  const { claude, copilot, omp } = createNativeMarketplaceClients({
    async run(command, args, options) {
      if (offline && args.includes('--help')) {
        offline = false;
        throw new Error('claude is busy');
      }
      return runner.run(command, args, options);
    },
  });
  await assert.rejects(claude.installPlugin('review@team', 'user'), /claude is busy/);
  assert.deepEqual(runner.calls, []);
  await Promise.all([claude.installPlugin('review@team', 'user'), claude.installPlugin('other@team', 'project')]);
  await copilot.installPlugin('review@team', 'user');
  await omp.installPlugin('review@team', 'user');
  assert.deepEqual(runner.probes, ['plugin install --help']);
});

function claudeCommand(args) {
  return args.slice(0, args[0] === 'marketplace' ? 2 : 1).join(' ');
}

test('Kitia sends a Claude command only options that its real help lists', async () => {
  const listing = { stdout: '[{"name":"team","repo":"org/team"}]' };
  const done = { stdout: '{"outcome":"ok"}' };
  const runner = runnerFor([done, done, done, done, done, done, listing, done, listing, done]);
  const { claude } = createNativeMarketplaceClients({ run: runner.run });
  const digest = 'a'.repeat(64);
  await claude.installPlugin('review@team', 'user', undefined, digest);
  await claude.updatePlugin('review@team', 'user', undefined, digest);
  await claude.enablePlugin('review@team', 'user');
  await claude.disablePlugin('review@team', 'user');
  await claude.removePlugin('review@team', 'user');
  await claude.register('org/team');
  await claude.refresh('team');
  await claude.remove('team');
  const changes = runner.calls.map(({ args }) => args.slice(1)).filter((args) => !args.includes('list'));
  const sent = changes.map((args) => [claudeCommand(args), args.filter((arg) => arg.startsWith('--'))]);
  assert.deepEqual(Object.fromEntries(sent), {
    install: ['--scope', '--json', '--accept-command'],
    update: ['--scope', '--json', '--accept-command'],
    enable: ['--scope', '--json'],
    disable: ['--scope', '--json'],
    uninstall: ['--scope', '--json'],
    'marketplace add': ['--scope', '--json'],
    'marketplace update': ['--json'],
    'marketplace remove': ['--scope', '--json'],
  });
  for (const [command, options] of sent) {
    for (const option of options)
      assert.match(claudeHelp[command], new RegExp(`^  (-\\w, )?${option}\\b`, 'm'), command);
  }
  assert.deepEqual(
    runner.probes,
    sent.map(([command]) => `plugin ${command} --help`),
  );
});

// Installs shell scripts as the clients of a PATH, and returns what each of them was asked.
async function scriptedClients(t, scripts) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-native-shim-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const log = join(root, 'calls.log');
  for (const [file, script] of Object.entries(scripts)) {
    await mkdir(join(root, file, '..'), { recursive: true });
    await writeFile(join(root, file), `#!/bin/sh\necho "${file} $*" >> "${log}"\n${script}\n`);
    await chmod(join(root, file), 0o755);
  }
  const PATH = ['asdf/shims', 'real'].map((directory) => join(root, directory)).join(delimiter);
  return {
    root,
    env: { PATH: `${PATH}${delimiter}/bin`, ASDF_DATA_DIR: join(root, 'asdf') },
    async calls() {
      const lines = (await readFile(log, 'utf8')).trim().split('\n');
      await rm(log);
      return lines;
    },
  };
}

const unresolved = (client) =>
  `printf 'No version is set for command ${client}\\nConsider adding a version\\n' >&2; exit 126`;
const posix = { skip: process.platform === 'win32' };

test(
  'an asdf shim without a version yields to the next client on PATH, which runs each command once',
  posix,
  async (t) => {
    const { root, env, calls } = await scriptedClients(t, {
      'asdf/shims/copilot': unresolved('copilot'),
      'real/copilot':
        'case "$*" in *list*) printf "[]";; *deny*) echo "policy denied" >&2; exit 1;; *) printf "done";; esac',
    });
    const { copilot } = createNativeMarketplaceClients({ cwd: root, env });
    assert.deepEqual(await copilot.listPlugins(), []);
    assert.deepEqual(await calls(), ['asdf/shims/copilot plugin list --json', 'real/copilot plugin list --json']);
    await copilot.installPlugin('review@team', 'user');
    assert.deepEqual(await calls(), [
      'asdf/shims/copilot plugin install review@team',
      'real/copilot plugin install review@team',
    ]);
    await assert.rejects(copilot.installPlugin('deny@team', 'user'), /policy denied/);
    assert.deepEqual(await calls(), [
      'asdf/shims/copilot plugin install deny@team',
      'real/copilot plugin install deny@team',
    ]);
  },
);

test('a client that ran a command is never asked again, whatever it reports', posix, async (t) => {
  const refusals = {
    'a client refusal through the shim': { 'asdf/shims/copilot': 'echo "Native policy refused" >&2; exit 1' },
    'output before the shim message': { 'asdf/shims/copilot': `printf 'installing'; ${unresolved('copilot')}` },
    'the message of another command': { 'asdf/shims/copilot': unresolved('node') },
    'the same message from outside asdf': { 'real/copilot': unresolved('copilot') },
  };
  for (const [reason, scripts] of Object.entries(refusals)) {
    const { root, env, calls } = await scriptedClients(t, { 'last/copilot': 'printf "done"', ...scripts });
    const { copilot } = createNativeMarketplaceClients({
      cwd: root,
      env: { ...env, PATH: `${env.PATH}${delimiter}${join(root, 'last')}` },
    });
    await assert.rejects(copilot.installPlugin('review@team', 'user'), undefined, reason);
    assert.equal((await calls()).length, 1, reason);
  }
});

test('native commands are told not to color their output', posix, async (t) => {
  const { root, env } = await scriptedClients(t, {
    'real/claude': `printf '[{"id":"review@team","scope":"user","version":"%s/%s"}]' "$NO_COLOR" "$FORCE_COLOR"`,
  });
  const { claude } = createNativeMarketplaceClients({ cwd: root, env: { ...env, FORCE_COLOR: '3' } });
  assert.equal((await claude.listPlugins())[0].version, '1/0');
});

test('a Claude registration that Kitia cannot map to a default manifest is marked for contributions', async () => {
  const entries = [
    { name: 'plain', source: 'github', repo: 'acme/plain' },
    { name: 'manifest', source: 'github', repo: 'acme/manifest', path: 'other/marketplace.json' },
    { name: 'default', source: 'github', repo: 'acme/default', path: '.claude-plugin/marketplace.json' },
    { name: 'sparse', source: 'git', url: 'https://github.com/acme/sparse', sparsePaths: ['plugins'] },
    { name: 'commit', source: 'github', repo: 'acme/commit', sha: 'a'.repeat(40) },
    { name: 'url', source: 'url', url: 'https://github.com/acme/url' },
  ];
  const runner = runnerFor([{ stdout: JSON.stringify(entries) }]);
  const { claude } = createNativeMarketplaceClients({ cwd: '/repo', run: runner.run });
  assert.deepEqual(
    (await claude.listMarketplaces()).filter((item) => item.unsupportedContributionSource).map(({ name }) => name),
    ['manifest', 'sparse', 'commit', 'url'],
  );
});
