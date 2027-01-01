import assert from 'node:assert/strict';
import { constants } from 'node:fs';
import files from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { readInstalledEntryHeader, readInstalledFiles } from '../local-files.js';

test('installed reads refuse an unexpected or non-regular descriptor before reading bytes', async (t) => {
  const root = await files.mkdtemp(join(tmpdir(), 'kitia-checked-file-'));
  t.after(() => files.rm(root, { recursive: true, force: true }));
  const path = 'entry.md';
  const fullPath = join(root, path);
  await files.writeFile(fullPath, '# Installed entry\n');
  // The number of a file has 64 bits on Windows: as a JavaScript number, two files can have the same one.
  const lstat = files.lstat;
  const ino = 2n ** 53n;
  const as = (stat, number, options) => Object.assign(stat, { ino: options?.bigint ? number : Number(number) });
  const looked = t.mock.method(files, 'lstat', async (path, options) => as(await lstat(path, options), ino, options));
  const { dev } = await lstat(fullPath, { bigint: true });
  let descriptor;
  let closed = 0;
  let reads = 0;
  const opened = t.mock.method(files, 'open', async () => ({
    stat: async (options) => as({ ...descriptor, dev: options?.bigint ? dev : Number(dev) }, descriptor.ino, options),
    read: async () => {
      reads++;
      return { bytesRead: 0 };
    },
    close: async () => {
      closed++;
    },
  }));
  syncBuiltinESMExports();
  try {
    descriptor = { isFile: () => true, ino: ino + 1n };
    await assert.rejects(readInstalledEntryHeader(root, path), /Installed file changed before reading/);
    descriptor = { isFile: () => false, ino };
    await assert.rejects(readInstalledFiles({ localPaths: [path] }, root), /Installed file changed before reading/);
    assert.equal(reads, 0);
    assert.equal(closed, 2);
    for (const {
      arguments: [, flags],
    } of opened.mock.calls) {
      assert.equal(flags, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    }
  } finally {
    opened.mock.restore();
    looked.mock.restore();
    syncBuiltinESMExports();
  }
});
