import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createInventoryDirectory, resolveInventoryRoot } from '../src/inventory/index.js';

test('inventory directory adapter lists immediate directory and file entries without mutation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-inventory-'));
  try {
    await mkdir(join(root, 'skill-one'));
    await writeFile(join(root, 'note.md'), 'unchanged');

    const entries = await createInventoryDirectory().list(root);

    assert.deepEqual(
      entries.sort((left, right) => left.name.localeCompare(right.name)),
      [
        { name: 'note.md', isDirectory: false },
        { name: 'skill-one', isDirectory: true },
      ],
    );
    assert.equal(await readFile(join(root, 'note.md'), 'utf8'), 'unchanged');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('inventory directory adapter propagates a missing-root error', async () => {
  await assert.rejects(createInventoryDirectory().list(join(tmpdir(), 'missing-kitia-inventory')), {
    code: 'ENOENT',
  });
});

test('inventory root resolution selects only the requested project or user root', () => {
  assert.equal(resolveInventoryRoot('project', { cwd: '/workspace', home: '/users/alex' }), '/workspace');
  assert.equal(resolveInventoryRoot('user', { cwd: '/workspace', home: '/users/alex' }), '/users/alex');
});
