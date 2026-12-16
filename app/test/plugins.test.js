const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { test } = require('node:test');
const { createPluginManager } = require('../dist/application/plugins.js');

const output = (value) => ({ ok: true, stdout: JSON.stringify(value), stderr: '' });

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
  'the CLI reports native inventory without changing state and refuses noninteractive installation',
  platform,
  async (t) => {
    const { dir, env, actions } = await isolatedNative(t);
    const call = (args) =>
      spawnSync(process.execPath, [executable, 'plugin', ...args], { cwd: dir, env, encoding: 'utf8' });
    const result = call(['list', '--json']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(
      JSON.parse(result.stdout).plugins.map(({ client, scope }) => [client, scope]),
      [
        ['claude', 'project'],
        ['copilot', undefined],
        ['omp', 'project'],
      ],
    );
    assert.match(call(['marketplace', 'browse', 'fixture', '--client', 'omp']).stdout, /review@fixture/);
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
    const add = await review({ client: 'omp', operation: 'marketplace-add', target: '.agents' });
    assert.equal((await (await call('/api/plugins/apply', { ticket: add.ticket })).json()).ok, true);
    const remove = await review({ client: 'copilot', operation: 'marketplace-remove', target: 'fixture' });
    const refusal = await (await call('/api/plugins/apply', { ticket: remove.ticket })).json();
    assert.equal(refusal.ok, false);
    assert.match(refusal.message, /Policy refuses/);
    assert.deepEqual(await actions(), [
      ['claude', 'install', 'review@fixture', '--scope', 'project', '--json'],
      ['claude', 'install', 'review@fixture', '--scope', 'project', '--json', '--accept-command', 'a'.repeat(64)],
      ['omp', 'marketplace', 'add', path.join(await fs.realpath(dir), '.agents')],
      ['copilot', 'marketplace', 'remove', 'fixture'],
    ]);
  },
);
