import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createInventoryDirectory } from '@grasdouble/kitia-node-adapters/inventory';

import { runInventoryCommand } from '../src/inventory/index.js';

test('CLI inventory resolves the selected project root when no explicit root is supplied', async () => {
  let scannedRoot;
  const result = await runInventoryCommand(
    { scope: 'project' },
    {
      inventoryDirectory: {
        async list(root) {
          scannedRoot = root;
          return [{ name: 'alpha', isDirectory: true }];
        },
      },
    },
  );

  assert.equal(scannedRoot, process.cwd());
  assert.deepEqual(result, ['alpha']);
});

test('CLI inventory applies scope, case-insensitive text filtering, and sorted directory results', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-cli-inventory-'));
  try {
    await mkdir(join(root, 'Alpha skill'));
    await mkdir(join(root, 'beta-agent'));
    await writeFile(join(root, 'notes.txt'), 'ignored');

    const result = await runInventoryCommand(
      { scope: 'project', root, filter: 'ALP' },
      { inventoryDirectory: createInventoryDirectory() },
    );

    assert.deepEqual(result, ['Alpha skill']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
