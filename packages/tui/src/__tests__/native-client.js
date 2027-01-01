import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { settle } from './dashboard-harness.js';
import { fakeClients } from './fake-clients.js';

// The fake clients of `state`, and what the dashboard `io` made them run: only `changes` are not reads.
export async function nativeClients(t, state) {
  const env = await fakeClients(t, state);
  const { PATH } = env;
  const calls = async () => (await readFile(join(PATH, 'calls.log'), 'utf8')).split('\n');
  const changes = async () =>
    (await calls()).filter((call) => / (add|install|update|enable|disable|uninstall|remove) /.test(call));
  return {
    env,
    changes,
    release: () => writeFile(join(PATH, 'release'), ''),
    // Waits until the client runs the command.
    async started(io, command) {
      const deadline = performance.now() + 10_000;
      while (!(await changes()).some((call) => call.includes(command)) && performance.now() < deadline) await delay(10);
      assert.ok((await changes()).some((call) => call.includes(command)));
      await settle(io);
    },
  };
}
