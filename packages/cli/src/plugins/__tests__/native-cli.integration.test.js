import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter } from 'node:path';
import { join } from 'node:path';
import test from 'node:test';

import { runPluginArgv } from '../command.js';

function stream() {
  let value = '';
  return { write: (chunk) => (value += chunk), read: () => value };
}

const nativeFixture = `#!/usr/bin/env node
const { appendFileSync } = require('node:fs');
const { basename } = require('node:path');
const client = basename(process.argv[1]);
const args = process.argv.slice(2);
const command = args.join(' ');
if (process.env.KITIA_PLUGIN_CALLS) appendFileSync(process.env.KITIA_PLUGIN_CALLS, client + ' ' + command + '\\n');
if (client === 'copilot' && process.env.KITIA_FAIL_COPILOT && command === 'plugin list --json') {
  process.stderr.write('Copilot unavailable');
  process.exit(1);
}
if (client === 'claude') {
  if (command === 'plugin marketplace list --json') process.stdout.write(JSON.stringify([{name:'team',repo:'acme/team'}]));
  else if (command === 'plugin list --json') process.stdout.write(JSON.stringify([{id:'review@team',scope:'user',enabled:true,version:'1.0.0',readFromFolder:'acme/team'}]));
  else if (command === 'plugin list --available --json') process.stdout.write(JSON.stringify({available:[{pluginId:'review@team',marketplaceName:'team',version:'1.0.0'}]}));
  else if (command.startsWith('install ') && process.env.KITIA_REQUIRE_APPROVAL && !args.includes('--accept-command')) {
    process.stdout.write(JSON.stringify({outcome:'error',message:'Native approval required',shownCommand:{command:'claude plugin install review@team',sha256:'f'.repeat(64)}}));
    process.exit(1);
  }
  else if (args.includes('--json')) process.stdout.write(JSON.stringify({outcome:'ok',message:'Native action succeeded'}));
} else if (client === 'copilot') {
  if (command === 'plugin marketplace list --json') process.stdout.write(JSON.stringify([{name:'copilot-team',source:'github/acme/team'}]));
  else if (command === 'plugin list --json') process.stdout.write(JSON.stringify([{name:'review',marketplace:'copilot-team',enabled:true,version:'2.0.0'}]));
  else if (command === 'plugin marketplace browse copilot-team --json') process.stdout.write(JSON.stringify([{name:'review',version:'2.0.0'}]));
} else if (client === 'omp') {
  if (command === 'plugin marketplace list') process.stdout.write('Configured Marketplaces:\\n  omp-team  https://github.com/acme/team\\n');
  else if (command === 'plugin list --json') process.stdout.write(JSON.stringify({npm:[],marketplace:[{id:'review@omp-team',scope:'user',entries:[{version:'3.0.0',enabled:true}]}]}));
  else if (command === 'plugin discover omp-team') process.stdout.write('Available Plugins (omp-team):\\n  Review@3.0.0\\n');
}
`;

async function fixture(t, { failCopilot = false, confirm = async () => true } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-plugin-command-'));
  const bin = join(root, 'bin');
  await mkdir(bin);
  for (const client of ['claude', 'copilot', 'omp']) {
    const executable = join(bin, client);
    await writeFile(executable, nativeFixture);
    await chmod(executable, 0o755);
  }
  const calls = join(root, 'native-calls.log');
  const stdout = stream();
  const stderr = stream();
  const ctx = {
    cwd: root,
    home: root,
    configDir: join(root, 'config'),
    env: {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
      KITIA_PLUGIN_CALLS: calls,
      ...(failCopilot ? { KITIA_FAIL_COPILOT: '1' } : {}),
    },
    stdout,
    stderr,
    stdin: process.stdin,
    confirm,
    catalogDefinitions: { list: async () => [] },
    catalogIndex: {
      async read() {
        return {
          resources: [
            {
              kind: 'plugin',
              catalog: 'Team',
              client: 'claude',
              id: 'review@team',
              name: 'review',
              marketplace: 'team',
              sourceRepository: 'https://github.com/acme/team',
              sourceRef: 'a'.repeat(40),
              packagePath: 'plugins/review',
            },
          ],
          unavailable: [],
          empty: [],
        };
      },
    },
  };
  t.after(() => rm(root, { recursive: true, force: true }));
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
  code = await runPluginArgv('plugin', ['install', 'review@team', '--client', 'claude'], ctx);
  assert.equal(code, 0);
  assert.match(await callLog(calls), /claude install review@team --scope user --json/);
  assert.match(stdout.read(), /Plugin install succeeded: review@team/);
});

test('generic catalog install reviews the indexed offer and uses its pinned application resource', async (t) => {
  const { ctx, calls, stdout } = await fixture(t);
  const code = await runPluginArgv(
    'install',
    ['plugin', 'review@team', '--catalog', 'Team', '--client', 'claude'],
    ctx,
  );

  assert.equal(code, 0);
  assert.match(await callLog(calls), /claude install review@team --scope user --json/);
  assert.match(stdout.read(), /Plugin install succeeded: review@team/);
});

test('generic lifecycle actions resolve installed scope and invoke exact native operations', async (t) => {
  const { ctx, calls } = await fixture(t);
  for (const action of ['update', 'enable', 'disable', 'uninstall']) {
    const code = await runPluginArgv(action, ['plugin', 'review@team', '--client', 'claude'], ctx);
    assert.equal(code, 0);
  }

  const log = await callLog(calls);
  assert.match(log, /claude update review@team --scope user --json/);
  assert.match(log, /claude enable review@team --scope user --json/);
  assert.match(log, /claude disable review@team --scope user --json/);
  assert.match(log, /claude uninstall review@team --scope user --json/);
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
  const code = await runPluginArgv('plugin', ['install', 'review@team', '--client', 'claude'], ctx);
  const log = await callLog(calls);

  assert.equal(code, 0);
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /claude plugin install review@team/);
  assert.match(prompts[1], /f{64}/);
  assert.match(log, /--accept-command f{64}/);
});
