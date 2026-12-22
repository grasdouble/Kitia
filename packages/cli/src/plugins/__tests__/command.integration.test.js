import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';

import { runCli } from '../../command-line/index.js';

function stream() {
  let value = '';
  return { write: (chunk) => (value += chunk), read: () => value };
}

test('real CLI reads native marketplace registrations through the executable on configured PATH', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-native-plugin-cli-'));
  const bin = join(root, 'bin');
  const executable = join(bin, 'claude');
  const stdout = stream();
  const stderr = stream();
  await mkdir(bin);
  await writeFile(
    executable,
    `#!/usr/bin/env node\nconst args = process.argv.slice(2);\nif (args.join(' ') !== 'plugin marketplace list --json') process.exit(3);\nprocess.stdout.write(JSON.stringify([{name:'team-tools',repo:'acme/team-tools',id:'registration-id'}]));\n`,
  );
  await chmod(executable, 0o755);
  try {
    const code = await runCli(['plugin', 'marketplace', 'list', '--client', 'claude', '--json'], {
      cwd: root,
      home: root,
      configDir: join(root, 'config'),
      env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ''}` },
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
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('real host confirmation uses terminal streams and cancellation prevents native registration', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-native-plugin-confirm-'));
  const bin = join(root, 'bin');
  const executable = join(bin, 'claude');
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
  await writeFile(
    executable,
    `#!/usr/bin/env node
require('node:fs').appendFileSync(process.env.KITIA_PLUGIN_CALLS, process.argv.slice(2).join(' ') + '\\n');
`,
  );
  await chmod(executable, 0o755);
  stdin.end('n\n');
  try {
    const code = await runCli(['plugin', 'marketplace', 'add', 'https://github.com/acme/team', '--client', 'claude'], {
      cwd: root,
      home: root,
      configDir: join(root, 'config'),
      env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`, KITIA_PLUGIN_CALLS: calls },
      stdin,
      stdout,
      stderr,
    });

    assert.equal(code, 0, errors);
    assert.match(output, /marketplace-add/);
    await assert.rejects(readFile(calls, 'utf8'), { code: 'ENOENT' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
