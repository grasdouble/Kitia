import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { openDashboard, send } from '../../__tests__/dashboard-harness.js';

// A `git` that only records whether it was allowed to ask for credentials, then fails as for a private repository.
async function stubGit(t) {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-tui-git-'));
  const log = join(directory, 'prompt.log');
  const git = join(directory, 'git');
  await writeFile(git, `#!/bin/sh\nprintf '%s\\n' "\${GIT_TERMINAL_PROMPT-unset}" >> "${log}"\nexit 128\n`);
  await chmod(git, 0o755);
  const { PATH, GIT_TERMINAL_PROMPT } = process.env;
  process.env.PATH = `${directory}${delimiter}${PATH}`;
  delete process.env.GIT_TERMINAL_PROMPT;
  t.after(async () => {
    process.env.PATH = PATH;
    if (GIT_TERMINAL_PROMPT === undefined) delete process.env.GIT_TERMINAL_PROMPT;
    else process.env.GIT_TERMINAL_PROMPT = GIT_TERMINAL_PROMPT;
    await rm(directory, { recursive: true, force: true });
  });
  return async () => {
    const deadline = performance.now() + 10_000;
    let recorded = '';
    while (!recorded && performance.now() < deadline) {
      await delay(10);
      recorded = await readFile(log, 'utf8').catch(() => '');
    }
    return recorded.trim().split('\n');
  };
}

test(
  'Manage Catalog never lets Git ask for credentials over the dashboard',
  { skip: process.platform === 'win32' },
  async (t) => {
    const promptSettings = await stubGit(t);
    const io = await openDashboard(t, 140, 50);
    await send(io, 'g');
    assert.deepEqual([...new Set(await promptSettings())], ['0']);
  },
);
