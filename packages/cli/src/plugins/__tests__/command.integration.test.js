import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';

import { runCli } from '../../command-line/index.js';
import { nativeFixtureEnvironment } from './native-fixture.js';

function stream() {
  let value = '';
  return { write: (chunk) => (value += chunk), read: () => value };
}

test('real CLI reads native marketplace registrations through the executable on configured PATH', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-native-plugin-cli-'));
  const bin = join(root, 'bin');
  const stdout = stream();
  const stderr = stream();
  await mkdir(bin);
  const env = await nativeFixtureEnvironment(
    bin,
    ['claude'],
    `const args = process.argv.slice(2);\nif (args.join(' ') !== 'plugin marketplace list --json') process.exit(3);\nwriteOutput(JSON.stringify([{name:'team-tools',repo:'acme/team-tools',id:'registration-id'}]));\n`,
  );
  try {
    const code = await runCli(['plugin', 'marketplace', 'list', '--client', 'claude', '--json'], {
      cwd: root,
      home: root,
      configDir: join(root, 'config'),
      env,
      stdout,
      stderr,
    });

    assert.equal(code, 0, stderr.read());
    assert.equal(stderr.read(), '');
    const report = JSON.parse(stdout.read());
    assert.deepEqual(
      report.marketplaces.map(({ client, name, source }) => [client, name, source]),
      [['claude', 'team-tools', 'acme/team-tools']],
    );
    assert.deepEqual(report.clients, [{ client: 'claude', issues: [] }]);
    assert.equal(Object.hasOwn(report, 'groups'), false, 'discovered groups are listed only on request');
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10 });
  }
});

test('real host confirmation uses terminal streams and cancellation prevents native registration', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-native-plugin-confirm-'));
  const bin = join(root, 'bin');
  const calls = join(root, 'calls.log');
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  stdin.isTTY = true;
  stdout.isTTY = true;
  let output = '';
  let errors = '';
  stdout.on('data', (chunk) => (output += chunk));
  stderr.on('data', (chunk) => (errors += chunk));
  await mkdir(bin);
  const env = await nativeFixtureEnvironment(
    bin,
    ['claude'],
    `require('node:fs').appendFileSync(process.env.KITIA_PLUGIN_CALLS, process.argv.slice(2).join(' ') + '\\n');
process.exit(64);`,
  );
  stdin.end('n\n');
  try {
    const code = await runCli(['plugin', 'marketplace', 'add', 'https://github.com/acme/team', '--client', 'claude'], {
      cwd: root,
      home: root,
      configDir: join(root, 'config'),
      env: { ...env, KITIA_PLUGIN_CALLS: calls },
      stdin,
      stdout,
      stderr,
    });

    assert.equal(code, 0, errors);
    assert.match(output, /marketplace-add/);
    await assert.rejects(readFile(calls, 'utf8'), { code: 'ENOENT' });
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10 });
  }
});
