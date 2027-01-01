import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

// Sends itself the signal once the first of the two names is written, with what Ink ends the process with loaded.
const signalled = `
  import fs from 'node:fs';
  import { createRequire, syncBuiltinESMExports } from 'node:module';
  const [module, signalExit, root, signal] = process.argv.slice(1);
  const loaded = createRequire(signalExit)(signalExit);
  (loaded.onExit ?? loaded)(() => {});
  const { createInstallationFiles } = await import(module);
  const { writeFileSync } = fs;
  fs.writeFileSync = (...parameters) => {
    writeFileSync(...parameters);
    fs.writeFileSync = writeFileSync;
    syncBuiltinESMExports();
    process.kill(process.pid, signal);
  };
  syncBuiltinESMExports();
  const names = ['.agents/skills/review/A.md', '.agents/skills/review/a.md'];
  await createInstallationFiles().findSharedPlace(root, names).catch(() => {});
  // The dashboard stays open until something ends it.
  setTimeout(() => process.exit(7), 2000);
`;

for (const signal of ['SIGHUP', 'SIGINT', 'SIGTERM']) {
  test(
    `one ${signal} during the check of the names of a skill ends the dashboard, and leaves nothing`,
    {
      skip: process.platform === 'win32',
    },
    async (t) => {
      const root = await realpath(await mkdtemp(join(tmpdir(), 'kitia-ending-')));
      t.after(() => rm(root, { recursive: true, force: true }));
      const module = import.meta.resolve('@grasdouble/kitia-node-adapters/installations');
      const signalExit = createRequire(import.meta.resolve('ink')).resolve('signal-exit');
      const child = spawn(
        process.execPath,
        ['--input-type=module', '-e', signalled, module, signalExit, root, signal],
        {
          stdio: 'inherit',
        },
      );
      assert.deepEqual(await once(child, 'exit'), [null, signal]);
      assert.deepEqual(await readdir(root), []);
    },
  );
}
