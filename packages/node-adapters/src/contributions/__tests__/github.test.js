import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';

import { nodeExecutable } from '../../__tests__/node-executable.js';
import { gitEnvironment } from '../git-environment.js';
import { createGithubRunner, isNotFound, readableGithub } from '../github.js';

const verify = 'Verify the active gh account and repository permissions.';

const failure = (error, args) =>
  readableGithub(async () => {
    throw error;
  })(args).catch((readable) => readable);

test('a failed GitHub command is told without its command line', async () => {
  const failed = (args, stderr) => {
    const cmd = `gh ${args.join(' ')}`;
    return failure(Object.assign(new Error(`Command failed: ${cmd}`), { cmd, stderr }), args);
  };
  const missing = await failed(['api', 'repos/acme/kit/contents/404?ref=main'], 'gh: Not Found (HTTP 404)');
  assert.equal(
    missing.message,
    `GitHub rejected the contribution request (HTTP 404, repos/acme/kit/contents/404). ${verify}`,
  );
  assert.ok(isNotFound(missing));
  assert.ok(!isNotFound(await failed(['api', 'repos/acme/kit/contents/404'], 'HTTP 403')), 'a path is not a status');
  const { message } = await failed(['auth', 'status'], '');
  assert.equal(message, `GitHub rejected the contribution request. ${verify}`);
  const refused = await failed(['pr', 'create', '--repo', 'acme/kit', '--title', 'x'], 'HTTP 403');
  assert.match(refused.message, /\(HTTP 403, repos\/acme\/kit\/pulls\)/);
});

test('a missing GitHub CLI says how to install it, and any other failure is kept', async () => {
  const missing = Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT', path: 'gh', syscall: 'spawn gh' });
  assert.match((await failure(missing, ['auth', 'status'])).message, /Install gh and run gh auth login/);
  const other = new Error('No local changes to contribute');
  assert.equal(await failure(other, ['auth', 'status']), other);
});

test('the GitHub CLI is asked about github.com, without a question on the terminal', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-gh-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 10 }));
  // Node takes the first argument as the path of a script.
  const script = `const { GH_HOST, GH_PROMPT_DISABLED } = process.env;
const text = [GH_HOST, GH_PROMPT_DISABLED, require('node:path').basename(process.argv[1])].join(' ');
require('node:fs').writeSync(1, text + '\\n');
process.exit(0);
`;
  const options = await nodeExecutable(directory, 'gh', script);
  const run = createGithubRunner({ env: { ...options, PATH: directory, GH_HOST: 'github.example.com' } });
  assert.equal((await run(['auth'])).stdout, 'github.com 1 auth');
});

test('Git asks the GitHub CLI for its login, and not the helpers of the user', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-credential-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const script = "#!/bin/sh\nprintf 'username=active\\npassword=fixture\\n'\n";
  await writeFile(join(directory, 'gh'), script, { mode: 0o755 });
  await writeFile(
    join(directory, '.gitconfig'),
    '[credential]\n\thelper = "!printf \'username=other\\\\npassword=fixture\\\\n\'; :"\n',
  );
  const env = gitEnvironment({ PATH: `${directory}${delimiter}${process.env.PATH}`, HOME: directory });
  const input = 'protocol=https\nhost=github.com\n\n';
  assert.match(execFileSync('git', ['credential', 'fill'], { env, input }).toString(), /username=active/);
});
