import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { applyCatalogPluginTargets, loadCatalogPluginGroups } from '../native.js';

const origin = 'https://github.com/acme/plugins';
const fixture = fileURLToPath(
  new URL('../../../server/plugins/__tests__/native-registration.fixture.js', import.meta.url),
);

// The Web client over the real route, which runs in its own process with the given native clients.
async function serve(t, scenario) {
  const child = spawn(process.execPath, [fixture, JSON.stringify(scenario)], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(async () => {
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    await exited;
  });
  const [ready] = await once(child.stdout.setEncoding('utf8'), 'data');
  const fetcher = (url, options) => fetch(`http://127.0.0.1:${/READY (\d+)/.exec(ready)[1]}${url}`, options);
  const state = async () => (await fetcher('/state')).json();
  async function install(targets, answer) {
    const prompts = [];
    const { pluginGroups } = await loadCatalogPluginGroups(fetcher);
    const { result } = await applyCatalogPluginTargets(
      'install',
      pluginGroups[0],
      targets.map(([client, scope]) => ({ client, id: 'tool@acme', scope })),
      {
        fetcher,
        async confirm(prompt) {
          prompts.push(prompt);
          return answer(prompt);
        },
      },
    );
    return { result, prompts };
  }
  return { state, install };
}

const summary = (result) =>
  result.map(({ client, scope, ok, cancelled }) => [client, scope, cancelled ? 'cancelled' : ok]);

test('Web asks to register each missing marketplace before any change, and keeps one outcome per target', async (t) => {
  const web = await serve(t, { registered: { omp: 'evil/plugins' } });
  const { result, prompts } = await web.install(
    [
      ['claude', 'user'],
      ['claude', 'project'],
      ['copilot', 'user'],
      ['omp', 'user'],
    ],
    async ({ operation, client }) => {
      assert.deepEqual((await web.state()).changes, []);
      return operation === 'install' || client === 'claude';
    },
  );
  assert.deepEqual(
    prompts.map(({ operation, client, id }) => [operation, client, id]),
    [
      ['install', undefined, undefined],
      ['marketplace-add', 'claude', `acme from ${origin}`],
      ['marketplace-add', 'copilot', `acme from ${origin}`],
    ],
  );
  assert.deepEqual(summary(result), [
    ['claude', 'user', true],
    ['claude', 'project', true],
    ['copilot', 'user', 'cancelled'],
    ['omp', 'user', false],
  ]);
  assert.match(result[3].error, /Oh My Pi already has marketplace acme \(evil\/plugins\)/);
  assert.deepEqual((await web.state()).changes, [
    ['claude', 'register', origin],
    ['claude', 'install', 'user'],
    ['claude', 'install', 'project'],
  ]);
});

test('Web retries only the targets that wait for a native approval', async (t) => {
  const approvals = {
    user: { digest: 'b'.repeat(64), command: 'claude plugin install tool@acme --scope user' },
    local: { digest: 'c'.repeat(64), command: 'claude plugin install tool@acme --scope local' },
  };
  const scenario = { registered: { claude: 'acme/plugins', copilot: 'acme/plugins' }, approvals };
  const targets = [
    ['claude', 'user'],
    ['claude', 'local'],
    ['copilot', 'user'],
  ];
  const accepted = await serve(t, scenario);
  const approved = await accepted.install(targets, () => true);
  assert.deepEqual(
    approved.prompts.map(({ approval }) => approval?.command),
    [undefined, approvals.user.command, approvals.local.command],
  );
  assert.deepEqual(summary(approved.result).sort(), [
    ['claude', 'local', true],
    ['claude', 'user', true],
    ['copilot', 'user', true],
  ]);
  assert.deepEqual((await accepted.state()).changes, [
    ['copilot', 'install', 'user'],
    ['claude', 'install', 'user'],
    ['claude', 'install', 'local'],
  ]);

  const refusing = await serve(t, scenario);
  const refused = await refusing.install(targets, ({ approval }) => !approval);
  assert.deepEqual(summary(refused.result).sort(), [
    ['claude', 'local', 'cancelled'],
    ['claude', 'user', 'cancelled'],
    ['copilot', 'user', true],
  ]);
  assert.equal((await refusing.state()).requests.length, 1);
});
