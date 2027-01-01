import assert from 'node:assert/strict';
import test from 'node:test';

import { scanInstalledInventory, scanInventory } from '../index.js';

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

test('scanInstalledInventory returns selected scope and installed records without reshaping them', async () => {
  const resources = [
    {
      catalog: 'Team',
      kind: 'skill',
      id: 'review',
      status: 'current',
      managed: true,
      paths: ['.github/skills/review/SKILL.md'],
      issues: [],
    },
    {
      catalog: '-',
      kind: 'agent',
      id: 'manual',
      status: 'unmanaged',
      managed: false,
      paths: ['.copilot/agents/manual.agent.md'],
      issues: [],
    },
  ];
  const calls = [];
  const result = await scanInstalledInventory(
    { scope: 'user', root: '/users/alex' },
    {
      installedInventory: {
        async inspect(request) {
          calls.push(request);
          return resources;
        },
      },
    },
  );

  assert.deepEqual(calls, [{ scope: 'user', root: '/users/alex' }]);
  assert.deepEqual(result, { scope: 'user', resources });
});

test('scanInstalledInventory rejects unsupported scope before reading installed records', async () => {
  let called = false;
  await assert.rejects(
    scanInstalledInventory(
      { scope: 'global', root: '/workspace' },
      {
        installedInventory: {
          async inspect() {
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
