import assert from 'node:assert/strict';
import test from 'node:test';

import { scanInventory } from '../src/inventory/index.js';

test('scanInventory returns sorted immediate directories for the requested scope', async () => {
  const calls = [];
  const result = await scanInventory(
    { scope: 'project', root: '/workspace/.kitia/skills' },
    {
      inventoryDirectory: {
        async list(path) {
          calls.push(path);
          return [
            { name: 'zeta', isDirectory: true },
            { name: 'note.md', isDirectory: false },
            { name: 'alpha', isDirectory: true },
          ];
        },
      },
    },
  );

  assert.deepEqual(calls, ['/workspace/.kitia/skills']);
  assert.deepEqual(result, { scope: 'project', items: ['alpha', 'zeta'] });
});

test('scanInventory rejects unsupported scopes before reading', async () => {
  let called = false;
  await assert.rejects(
    scanInventory(
      { scope: 'global', root: '/workspace/.kitia/skills' },
      {
        inventoryDirectory: {
          async list() {
            called = true;
            return [];
          },
        },
      },
    ),
    /Unsupported inventory scope: global/,
  );
  assert.equal(called, false);
});
