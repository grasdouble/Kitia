import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import test from 'node:test';

import { createInventoryRoute, scanWebInventory } from '../index.js';

test('same-origin inventory route resolves roots on the server and reports boundary errors', async () => {
  let scannedRoot;
  const route = createInventoryRoute({
    inventoryDirectory: {
      async list(root) {
        scannedRoot = root;
        return [{ name: 'project-item', isDirectory: true }];
      },
    },
    resolveRoot: (scope) => `/server/${scope}`,
  });
  const result = await route(new Request('http://kitia.local/api/inventory?scope=project&root=/client/path'));

  assert.equal(result.status, 200);
  assert.equal(scannedRoot, '/server/project');
  assert.deepEqual(await result.json(), { scope: 'project', items: ['project-item'] });

  const unsupported = await route(new Request('http://kitia.local/api/inventory?scope=global'));
  const missingPath = await route(new Request('http://kitia.local/not-inventory'));
  const wrongMethod = await route(new Request('http://kitia.local/api/inventory', { method: 'POST' }));

  assert.equal(unsupported.status, 400);
  assert.equal(missingPath.status, 404);
  assert.equal(wrongMethod.status, 405);
});

test('same-origin inventory route returns filesystem failures as server errors', async () => {
  const route = createInventoryRoute({
    inventoryDirectory: {
      async list() {
        throw new Error('root unavailable');
      },
    },
    resolveRoot: () => '/server/project',
  });

  const result = await route(new Request('http://kitia.local/api/inventory?scope=project'));

  assert.equal(result.status, 500);
  assert.deepEqual(await result.json(), { error: 'root unavailable' });
});
test('Web server delegates the selected User scope to the shared inventory use case', async () => {
  const calls = [];
  const result = await scanWebInventory('user', {
    async list(root) {
      calls.push(root);
      return [
        { name: 'zeta', isDirectory: true },
        { name: 'readme.md', isDirectory: false },
      ];
    },
  });

  assert.deepEqual(calls, [homedir()]);
  assert.deepEqual(result, { scope: 'user', items: ['zeta'] });
});
test('Web server delegates the selected Project scope to its resolved root', async () => {
  const calls = [];
  const result = await scanWebInventory(
    'project',
    {
      async list(root) {
        calls.push(root);
        return [{ name: 'project-entry', isDirectory: true }];
      },
    },
    () => '/server/project',
  );

  assert.deepEqual(calls, ['/server/project']);
  assert.deepEqual(result, { scope: 'project', items: ['project-entry'] });
});
