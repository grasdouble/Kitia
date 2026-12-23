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
  const observed = await files.lstat(fullPath);
  let descriptor;
  let closed = 0;
  let reads = 0;
  const opened = t.mock.method(files, 'open', async () => ({
    stat: async () => descriptor,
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
    descriptor = { isFile: () => true, dev: observed.dev, ino: observed.ino + 1 };
    await assert.rejects(readInstalledEntryHeader(root, path), /Installed file changed before reading/);
    descriptor = { isFile: () => false, dev: observed.dev, ino: observed.ino };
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
    syncBuiltinESMExports();
  }
});
