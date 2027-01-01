import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createCatalogIndexReader } from '@grasdouble/kitia-node-adapters/catalogs';

import { runCli } from '../../command-line/index.js';
import { runPluginArgv } from '../command.js';
import { claudeHelp } from './claude-help.js';
import { nativeFixtureEnvironment } from './native-fixture.js';

function stream() {
  let value = '';
  return { write: (chunk) => (value += chunk), read: () => value };
}

// The offers as a refresh writes them, read by the reader of the product.
async function indexedPlugins(indexDirectory, plugins) {
  await mkdir(indexDirectory, { recursive: true });
  const index = {
    catalog_version: 1,
    catalog_name: 'Team',
    source_repository: 'acme/team',
    source_ref: 'a'.repeat(40),
    resources: [],
    plugins,
  };
  await writeFile(join(indexDirectory, 'team.json'), JSON.stringify(index));
  const catalogDefinitions = { list: async () => [{ id: 'team', name: 'Team' }] };
  return createCatalogIndexReader({ catalogDefinitions, indexDirectory });
}

const nativeFixture = `
const { appendFileSync, readFileSync } = require('node:fs');
const { basename } = require('node:path');
const client = basename(process.argv[1], '.exe');
const args = process.argv.slice(2);
const command = args.join(' ');
const commands = {
  claude: [
    /^plugin list( --available)? --json$/,
    /^plugin marketplace list --json$/,
    /^plugin (install|update|enable|disable|uninstall|marketplace (add|update|remove)) --help$/,
    /^plugin marketplace (add|remove) \\S+ --scope user --json$/,
    /^plugin marketplace update \\S+ --json$/,
    /^plugin (install|update) \\S+( --scope (user|project|local|managed))? --json( --accept-command [a-f\\d]{64})?$/,
    /^plugin (enable|disable|uninstall) \\S+( --scope (user|project|local))? --json$/,
  ],
  copilot: [
    /^plugin list --json$/,
    /^plugin marketplace list --json$/,
    /^plugin marketplace browse \\S+ --json$/,
    /^plugin marketplace (add|update|remove) \\S+$/,
    /^plugin (install|update|enable|disable|uninstall) \\S+$/,
  ],
  omp: [
    /^plugin list --json$/,
    /^plugin marketplace list$/,
    /^plugin marketplace (add|update|remove) \\S+$/,
    /^plugin discover \\S+$/,
    /^plugin (install|upgrade|enable|disable|uninstall) \\S+( --scope (user|project))?$/,
  ],
};
if (!commands[client].some((pattern) => pattern.test(command))) {
  writeError(client + ': unknown command: ' + command);
  process.exit(64);
}
if (args.at(-1) === '--help') {
  writeOutput(${JSON.stringify(claudeHelp)}[args.slice(1, -1).join(' ')]);
  process.exit(0);
}
if (process.env.KITIA_PLUGIN_CALLS) appendFileSync(process.env.KITIA_PLUGIN_CALLS, client + ' ' + command + '\\n');
const unregistered = process.env.KITIA_UNREGISTERED && !readFileSync(process.env.KITIA_PLUGIN_CALLS, 'utf8').includes(client + ' plugin marketplace add ');
const owner = process.env.KITIA_OTHER_ORIGIN ? 'evil' : 'acme';
if (process.env.KITIA_BUILT_IN && command === 'plugin marketplace list --json') {
  writeOutput(JSON.stringify([{name:'core',source:'github/core',isDefault:true}]));
  process.exit(0);
}
if (unregistered && /^plugin marketplace list/.test(command)) {
  writeOutput(client === 'omp' ? 'No marketplaces configured.\\n' : '[]');
  process.exit(0);
}
if (client === 'copilot' && process.env.KITIA_FAIL_COPILOT && command === 'plugin list --json') {
  writeError('Copilot unavailable');
  process.exit(1);
}
if (client === 'claude') {
  if (command === 'plugin marketplace list --json') writeOutput(JSON.stringify([{name:'team',repo:owner + '/team'}]));
  else if (command === 'plugin list --json') writeOutput(JSON.stringify([{id:'review@team',scope:'user',enabled:true,version:'1.0.0',readFromFolder:'acme/team'}]));
  else if (command === 'plugin list --available --json') writeOutput(JSON.stringify({available:[{pluginId:'review@team',marketplaceName:'team',version:'1.0.0'}]}));
  else if (command.startsWith('plugin install ') && process.env.KITIA_REQUIRE_APPROVAL && !args.includes('--accept-command')) {
    writeOutput(JSON.stringify({outcome:'error',message:'Native approval required',shownCommand:{command:'claude plugin install review@team',sha256:'f'.repeat(64)}}));
    process.exit(1);
  }
  else if (/^plugin (install|update|enable|disable|uninstall|marketplace) /.test(command)) writeOutput(JSON.stringify({outcome:'ok',message:'Native action succeeded'}));
} else if (client === 'copilot') {
  if (command === 'plugin marketplace list --json') writeOutput(JSON.stringify([{name:'copilot-team',source:'GitHub: ' + owner + '/team'}]));
  else if (command === 'plugin list --json') writeOutput(JSON.stringify([{name:'review',marketplace:'copilot-team',enabled:true,version:'2.0.0'}]));
  else if (command === 'plugin marketplace browse copilot-team --json') writeOutput(JSON.stringify([{name:'review',version:'2.0.0'}]));
} else if (client === 'omp') {
  if (command === 'plugin marketplace list') writeOutput('Configured Marketplaces:\\n  omp-team  https://github.com/' + owner + '/team\\n');
  else if (command === 'plugin list --json') writeOutput(JSON.stringify({npm:[],marketplace:[{id:'review@omp-team',scope:'user',entries:[{version:'3.0.0',enabled:true}]}]}));
  else if (command === 'plugin discover omp-team') writeOutput('Available Plugins (omp-team):\\n  Review@3.0.0\\n');
}
`;

async function fixture(t, { failCopilot = false, confirm = async () => true } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-plugin-command-'));
  const bin = join(root, 'bin');
  await mkdir(bin);
  const env = await nativeFixtureEnvironment(bin, ['claude', 'copilot', 'omp'], nativeFixture);
  const calls = join(root, 'native-calls.log');
  const stdout = stream();
  const stderr = stream();
  const ctx = {
    cwd: root,
    home: root,
    configDir: join(root, 'config'),
    env: {
      ...env,
      KITIA_PLUGIN_CALLS: calls,
      ...(failCopilot ? { KITIA_FAIL_COPILOT: '1' } : {}),
    },
    stdout,
    stderr,
    stdin: process.stdin,
    confirm,
    catalogDefinitions: { list: async () => [] },
    catalogIndex: await indexedPlugins(join(root, 'indexes'), [
      { client: 'claude', id: 'review@team', marketplace: 'team', sourcePath: 'plugins/review' },
    ]),
  };
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10 }));
  return { ctx, calls, stdout, stderr };
}

async function callLog(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

test('native CLI inventory uses actual clients, preserves client errors, and reports only marketplace packages', async (t) => {
  const { ctx, stdout, stderr } = await fixture(t, { failCopilot: true });
  const code = await runPluginArgv('plugin', ['list', '--json'], ctx);
  const report = JSON.parse(stdout.read());

  assert.equal(code, 2);
  assert.equal(stderr.read(), '');
  assert.deepEqual(
    report.plugins.map(({ client, id }) => [client, id]),
    [
      ['claude', 'review@team'],
      ['omp', 'review@omp-team'],
    ],
  );
  assert.equal(
    report.clients.find(({ client }) => client === 'copilot').issues[0].startsWith('Installed plugins unavailable:'),
    true,
  );
});

test('marketplace list groups the same recognized GitHub source across clients and catalog indexes', async (t) => {
  const { ctx, stdout } = await fixture(t);
  const code = await runPluginArgv('plugin', ['marketplace', 'list', '--include-discovered', '--json'], ctx);
  const report = JSON.parse(stdout.read());

  assert.equal(code, 0);
  assert.equal(report.marketplaces.length, 3);
  assert.ok(report.marketplaces.every((market) => !('recognizedId' in market)));
  assert.equal(report.groups.length, 1);
  assert.deepEqual(
    report.groups[0].registrations.map(({ client }) => client),
    ['claude', 'copilot', 'omp'],
  );
  assert.deepEqual(report.groups[0].catalogOrigins, ['Team']);
});

test('native marketplace registration and plugin installation never mutate before explicit confirmation', async (t) => {
  let consent = false;
  const { ctx, calls, stdout } = await fixture(t, { confirm: async () => consent });
  let code = await runPluginArgv(
    'plugin',
    ['marketplace', 'add', 'https://github.com/acme/tools', '--client', 'claude'],
    ctx,
  );
  assert.equal(code, 0);
  assert.doesNotMatch(await callLog(calls), /marketplace add/);

  consent = true;
  code = await runPluginArgv('plugin', ['install', 'review@team', '--client', 'claude', '--scope', 'user'], ctx);
  assert.equal(code, 0);
  assert.match(await callLog(calls), /claude plugin install review@team --scope user --json/);
  assert.match(stdout.read(), /Plugin install succeeded: review@team/);
});

test('generic catalog install reviews the indexed offer and uses its pinned application resource', async (t) => {
  const { ctx, calls, stdout } = await fixture(t);
  const code = await runPluginArgv(
    'install',
    ['plugin', 'review@team', '--catalog', 'Team', '--client', 'claude', '--scope', 'user'],
    ctx,
  );

  assert.equal(code, 0);
  assert.match(await callLog(calls), /claude plugin install review@team --scope user --json/);
  assert.match(stdout.read(), /Plugin install succeeded: review@team/);
});

const catalogPlugins = { claude: 'review@team', copilot: 'review@copilot-team', omp: 'Review@omp-team' };

// Runs `install plugin` for the offer of one client, against clients in the state that `env` describes.
async function installFor(t, client, env, confirm) {
  const setup = await fixture(t, { confirm });
  Object.assign(setup.ctx.env, env);
  const id = catalogPlugins[client];
  setup.ctx.catalogIndex = await indexedPlugins(join(setup.ctx.cwd, 'indexes'), [
    { client, id, marketplace: id.split('@')[1], sourcePath: 'plugins/review' },
  ]);
  const run = () =>
    runPluginArgv('install', ['plugin', id, '--catalog', 'Team', '--client', client, '--scope', 'user'], setup.ctx);
  const changes = async () =>
    (await callLog(setup.calls)).split('\n').filter((call) => / plugin (marketplace add|install) /.test(call));
  return { ...setup, id, run, changes };
}

for (const client of ['claude', 'copilot', 'omp']) {
  test(`catalog install asks to register a missing ${client} marketplace, then installs from it`, async (t) => {
    const prompts = [];
    const { id, run, changes, stdout } = await installFor(t, client, { KITIA_UNREGISTERED: '1' }, async (prompt) => {
      prompts.push(prompt);
      return true;
    });
    assert.equal(await run(), 0);
    assert.equal(prompts.length, 2);
    assert.match(prompts[0], /^install: /);
    assert.match(prompts[1], /^marketplace-add: .+ from https:\/\/github\.com\/acme\/team\n/);
    assert.match(prompts[1], /Notice: Registers marketplace .+, to install .+ from it\./);
    const [registered, installed, ...rest] = await changes();
    assert.match(registered, new RegExp(`^${client} plugin marketplace add https://github\\.com/acme/team`));
    assert.match(installed, new RegExp(`^${client} plugin install ${id}`));
    assert.deepEqual(rest, []);
    assert.match(stdout.read(), /Marketplace registered for .+: .+\nPlugin install succeeded: /);
  });

  test(`catalog install changes nothing in ${client} when either consent is declined or the origin differs`, async (t) => {
    for (const declined of [/^install:/, /^marketplace-add:/]) {
      const declining = async (prompt) => !declined.test(prompt);
      const { run, changes } = await installFor(t, client, { KITIA_UNREGISTERED: '1' }, declining);
      assert.equal(await run(), 0);
      assert.deepEqual(await changes(), []);
    }
    const { run, changes } = await installFor(t, client, { KITIA_OTHER_ORIGIN: '1' }, () =>
      assert.fail('a conflict is refused before any consent'),
    );
    await assert.rejects(run(), /already has marketplace .+evil\/team\), which is not .+acme\/team\)/);
    assert.deepEqual(await changes(), []);
  });
}

test('marketplace removal refuses a built-in one before consent and says what each client does', async (t) => {
  const builtIn = await fixture(t, { confirm: () => assert.fail('no consent is asked') });
  builtIn.ctx.env.KITIA_BUILT_IN = '1';
  await assert.rejects(
    runPluginArgv('plugin', ['marketplace', 'remove', 'core', '--client', 'copilot'], builtIn.ctx),
    /The built-in marketplace core cannot be removed\./,
  );
  assert.doesNotMatch(await callLog(builtIn.calls), /marketplace remove/);

  for (const [client, name, notice] of [
    ['claude', 'team', /may uninstall its plugins and delete their saved data/],
    ['copilot', 'copilot-team', /can refuse .+ while plugins from it are installed/],
    ['omp', 'omp-team', /keeps the plugins installed from it/],
  ]) {
    const prompts = [];
    const { ctx, calls } = await fixture(t, { confirm: async (prompt) => Boolean(prompts.push(prompt)) });
    assert.equal(await runPluginArgv('plugin', ['marketplace', 'remove', name, '--client', client], ctx), 0);
    assert.match(prompts[0], notice);
    assert.match(await callLog(calls), new RegExp(`${client} plugin marketplace remove ${name}`));
  }
});

test('generic lifecycle actions resolve installed scope and invoke exact native operations', async (t) => {
  const prompts = [];
  const confirm = async (prompt) => Boolean(prompts.push(prompt));
  const { ctx, calls } = await fixture(t, { confirm });
  for (const action of ['update', 'enable', 'disable', 'uninstall']) {
    const code = await runPluginArgv(action, ['plugin', 'review@team', '--client', 'claude', '--scope', 'user'], ctx);
    assert.equal(code, 0);
    assert.equal(prompts.at(-1).includes('Native uninstall can delete saved plugin data.'), action === 'uninstall');
  }

  const log = await callLog(calls);
  assert.match(log, /claude plugin update review@team --scope user --json/);
  assert.match(log, /claude plugin enable review@team --scope user --json/);
  assert.match(log, /claude plugin disable review@team --scope user --json/);
  assert.match(log, /claude plugin uninstall review@team --scope user --json/);
});

test('Claude command approvals require a second exact-digest confirmation', async (t) => {
  const prompts = [];
  const { ctx, calls } = await fixture(t, {
    confirm: async (prompt) => {
      prompts.push(prompt);
      return true;
    },
  });
  ctx.env.KITIA_REQUIRE_APPROVAL = '1';
  const code = await runPluginArgv('plugin', ['install', 'review@team', '--client', 'claude', '--scope', 'user'], ctx);
  const log = await callLog(calls);

  assert.equal(code, 0);
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /claude plugin install review@team/);
  assert.match(prompts[1], /f{64}/);
  assert.match(log, /--accept-command f{64}/);
});

test('every form of the plugin help succeeds', async (t) => {
  const { ctx, calls } = await fixture(t);
  const forms = ['plugin', 'plugin list', 'plugin marketplace', 'plugin marketplace list', 'plugin contribute'];
  for (const form of [...forms, 'plugin enable', 'install plugin', 'enable plugin', 'enable', 'check --kind plugin']) {
    for (const flag of ['--help', '-h']) {
      const stdout = stream();
      const status = await runCli([...form.split(' '), flag], { ...ctx, stdout });
      assert.equal(status, 0, form);
      assert.match(stdout.read(), /^Usage:\n {2}kitia plugin list /, form);
    }
  }
  assert.equal(await callLog(calls), '');
});

test('a change in Claude Code or Oh My Pi names its scope, and is refused without one before any change', async (t) => {
  const asked = async () => assert.fail('no consent is asked');
  const { ctx, calls } = await fixture(t, { confirm: asked });
  const catalogIndex = (client, id) =>
    indexedPlugins(join(ctx.cwd, `indexes-${client}`), [
      { client, id, marketplace: id.split('@')[1], sourcePath: 'plugins/review' },
    ]);
  for (const [client, id, installable, installed] of [
    ['claude', 'review@team', 'user, project, local', 'user'],
    ['omp', 'review@omp-team', 'user, project', 'user'],
  ]) {
    const refused = (command, args, scopes, index) =>
      assert.rejects(
        runPluginArgv(command, [...args, '--client', client], { ...ctx, ...(index && { catalogIndex: index }) }),
        ({ code, message }) => code === 'INVALID_ARGUMENT' && message === `Select a native scope: ${scopes}.`,
        [command, ...args].join(' '),
      );
    const catalog = await catalogIndex(client, catalogPlugins[client]);
    await refused('install', ['plugin', catalogPlugins[client], '--catalog', 'Team'], installable, catalog);
    await refused('plugin', ['install', id], installable);
    for (const action of ['update', 'uninstall', 'enable', 'disable']) {
      await refused(action, ['plugin', id], installed);
      await refused('plugin', [action, id], installed);
    }
  }
  assert.doesNotMatch(await callLog(calls), / plugin (install|update|upgrade|uninstall|enable|disable) /);
});
