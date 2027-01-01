import { copyFile, link, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { claudeHelp } from './claude-help.js';

// Stands in for `claude`, `copilot` and `omp`: it refuses every command that Kitia is not known to run, lists what
// `state.json` next to it declares, changes nothing and records its commands in `calls.log`. A command that starts with
// `state.hold` ends only once `release` exists there. `state.origins` replaces the `acme/<name>` of a marketplace.
// As `git`, it reaches no repository.
// Each one is Node itself under another name, with this script loaded first: Windows starts no script with a shebang.
// Node takes the first argument as the path of a script, so only its last part is the argument.
const script = `const { appendFileSync, existsSync, readFileSync, writeSync } = require('node:fs');
const { basename, join } = require('node:path');
const client = basename(process.argv0, '.exe');
const args = [basename(process.argv[1]), ...process.argv.slice(2)];
const command = args.join(' ');
if (client === 'git') {
  writeSync(2, 'fatal: repository not found\\n');
  process.exit(128);
}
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
  writeSync(2, client + ': unknown command: ' + command + '\\n');
  process.exit(64);
}
if (args.at(-1) === '--help') {
  writeSync(1, ${JSON.stringify(claudeHelp)}[args.slice(1, -1).join(' ')]);
  process.exit(0);
}
const state = JSON.parse(readFileSync(join(__dirname, 'state.json'), 'utf8'));
appendFileSync(join(__dirname, 'calls.log'), client + ' ' + command + '\\n');
if (state.hold && command.startsWith(state.hold))
  while (existsSync(__dirname) && !existsSync(join(__dirname, 'release'))) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
if (state.fail && command.startsWith(state.fail)) {
  writeSync(2, 'policy denied');
  process.exit(1);
}
const { markets = [], builtIn = [], plugins = [], offers = [], summary } = state[client] ?? {};
const print = (value) => writeSync(1, typeof value === 'string' ? value : JSON.stringify(value));
const [name, market] = ['name', 'market'].map((part) => (id) => id.split('@')[part === 'name' ? 0 : 1]);
const repository = (marketplace) => state.origins?.[marketplace] ?? 'acme/' + marketplace;
const answers = {
  'plugin marketplace list --json': () =>
    markets.map((entry) =>
      client === 'claude'
        ? { name: entry, repo: repository(entry) }
        : { name: entry, source: 'GitHub: ' + repository(entry), isDefault: builtIn.includes(entry) },
    ),
  'plugin marketplace list': () =>
    markets.length
      ? 'Configured Marketplaces:\\n' + markets.map((entry) => '  ' + entry + '  ' + repository(entry) + '\\n').join('')
      : 'No marketplaces configured.\\n',
  'plugin list --json': () => {
    if (client === 'claude') return plugins.map((id) => ({ id, scope: 'user', enabled: true, version: '1.0' }));
    if (client === 'copilot') return plugins.map((id) => ({ name: name(id), marketplace: market(id), enabled: true }));
    return { npm: [], marketplace: plugins.map((id) => ({ id, scope: 'user', entries: [{ enabled: true }] })) };
  },
  'plugin list --available --json': () => ({
    available: offers.map((id) => ({
      pluginId: id,
      marketplaceName: market(id),
      description: summary ?? 'Offer ' + id + '.',
    })),
  }),
};
if (command.startsWith('plugin marketplace browse '))
  print(offers.filter((id) => market(id) === args[3]).map((id) => ({ name: name(id) })));
else if (answers[command]) print(answers[command]());
else if (state.approval && client === 'claude' && !args.includes('--accept-command'))
  print({ outcome: 'blocked', message: 'This plugin runs a command.', shownCommand: state.approval });
else print(client === 'claude' ? { outcome: 'ok', message: 'done' } : 'done\\n');
process.exit(0);
`;

// Returns the environment in which only these fakes answer: no installed client is reachable.
export async function fakeClients(t, state) {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-tui-clients-'));
  // Windows keeps the file of a client that still runs, and the directory where it runs.
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 10 }));
  await writeFile(join(directory, 'state.json'), JSON.stringify(state));
  const preload = join(directory, 'client.cjs');
  await writeFile(preload, script);
  const node = await realpath(process.execPath);
  for (const client of Object.keys(state).filter((key) => !['approval', 'hold', 'fail', 'origins'].includes(key))) {
    const executable = join(directory, process.platform === 'win32' ? `${client}.exe` : client);
    await link(node, executable).catch((error) => {
      if (error.code !== 'EXDEV') throw error;
      return copyFile(node, executable);
    });
  }
  return { PATH: directory, NODE_OPTIONS: `--require ${JSON.stringify(preload.replaceAll('\\', '/'))}` };
}
