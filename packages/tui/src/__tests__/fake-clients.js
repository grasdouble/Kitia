import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Stands in for `claude`, `copilot` and `omp`: it lists what `state.json` next to it declares and changes nothing.
// As `git`, it reaches no repository.
const script = `#!${process.execPath}
const { readFileSync } = require('node:fs');
const { basename, join } = require('node:path');
const client = basename(process.argv[1]);
const args = process.argv.slice(2);
const command = args.join(' ');
if (client === 'git') {
  process.stderr.write('fatal: repository not found\\n');
  process.exit(128);
}
const state = JSON.parse(readFileSync(join(__dirname, 'state.json'), 'utf8'));
const { markets = [], plugins = [], offers = [], summary } = state[client] ?? {};
const print = (value) => process.stdout.write(typeof value === 'string' ? value : JSON.stringify(value));
const [name, market] = ['name', 'market'].map((part) => (id) => id.split('@')[part === 'name' ? 0 : 1]);
const repository = (marketplace) => 'acme/' + marketplace;
const answers = {
  'plugin marketplace list --json': () =>
    markets.map((entry) =>
      client === 'claude' ? { name: entry, repo: repository(entry) } : { name: entry, source: repository(entry) },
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
`;

// Returns the PATH under which only these fakes answer: no installed client is reachable.
export async function fakeClients(t, state) {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-tui-clients-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, 'state.json'), JSON.stringify(state));
  for (const client of Object.keys(state).filter((key) => key !== 'approval')) {
    await writeFile(join(directory, client), script);
    await chmod(join(directory, client), 0o755);
  }
  return directory;
}

// Catalog freshness runs `git` from the process environment: until the test ends, no repository is reachable.
export async function unreachableRepositories(t) {
  const directory = await fakeClients(t, { git: {} });
  const { PATH } = process.env;
  process.env.PATH = directory;
  t.after(() => {
    process.env.PATH = PATH;
  });
}
