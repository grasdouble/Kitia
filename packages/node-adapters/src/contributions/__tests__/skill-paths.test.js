import assert from 'node:assert/strict';
import files from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { ignoredSkillFiles } from '../skill-paths.js';

// The number of a file has 64 bits on Windows: as a JavaScript number, these two are the same.
const observed = 2n ** 53n;
const other = observed + 1n;

test('the ignore rules of a skill are only read from the file that was looked at', async (t) => {
  const root = await files.mkdtemp(join(tmpdir(), 'kitia-skill-rules-'));
  t.after(() => files.rm(root, { recursive: true, force: true }));
  await files.writeFile(join(root, '.gitignore'), 'cache\n');
  const { lstat, open } = files;
  const numbered = (stat, number, options) => Object.assign(stat, { ino: options?.bigint ? number : Number(number) });
  let opened;
  const reads = [];
  const mocks = [
    t.mock.method(files, 'lstat', async (path, options) => numbered(await lstat(path, options), observed, options)),
    t.mock.method(files, 'open', async (...args) => {
      const handle = await open(...args);
      return {
        stat: async (options) => numbered(await handle.stat(options), opened, options),
        read: (...request) => {
          reads.push(opened);
          return handle.read(...request);
        },
        close: () => handle.close(),
      };
    }),
  ];
  syncBuiltinESMExports();
  try {
    opened = observed;
    assert.deepEqual([...(await ignoredSkillFiles(root, ['cache', 'kept.md']))], ['cache']);
    opened = other;
    await assert.rejects(ignoredSkillFiles(root, ['cache', 'kept.md']), /Cannot safely read skill ignore rules/);
    assert.deepEqual(reads, [observed]);
  } finally {
    for (const mock of mocks) mock.mock.restore();
    syncBuiltinESMExports();
  }
});

for (const field of ['mtimeNs', 'ctimeNs']) {
  test(`ignore rules that change while they are read are refused, also within a millisecond: ${field}`, async (t) => {
    const root = await files.mkdtemp(join(tmpdir(), 'kitia-skill-rules-'));
    t.after(() => files.rm(root, { recursive: true, force: true }));
    await files.writeFile(join(root, '.gitignore'), 'cache\n');
    const { open } = files;
    let looks = 0;
    const opened = t.mock.method(files, 'open', async (...args) => {
      const handle = await open(...args);
      return {
        stat: async (options) => {
          const stat = await handle.stat(options);
          looks += 1;
          // The second look comes after the read. Only the nanoseconds differ.
          return looks === 2 ? Object.assign(stat, { [field]: stat[field] + 1n }) : stat;
        },
        read: (...request) => handle.read(...request),
        close: () => handle.close(),
      };
    });
    syncBuiltinESMExports();
    try {
      await assert.rejects(ignoredSkillFiles(root, ['cache']), /changed during review/);
      assert.equal(looks, 2);
    } finally {
      opened.mock.restore();
      syncBuiltinESMExports();
    }
  });
}
