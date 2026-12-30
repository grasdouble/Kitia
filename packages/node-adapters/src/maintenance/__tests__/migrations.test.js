import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createInventoryMigrationAdapter } from '../index.js';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-migration-adapter-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  return realpath(root);
}

async function putInventory(root, value) {
  const metadata = join(root, '.agents');
  await mkdir(metadata, { recursive: true });
  await writeFile(join(metadata, 'kitia-lock.json'), value);
}

const currentInventory = JSON.stringify({ lock_version: 1, catalog: 'grasdouble/Kitia', sources: {} });

test('migration inspection keeps Project and Home distinct and reports missing roots without creating them', async (t) => {
  const root = await fixture(t);
  const project = join(root, 'project');
  const home = join(root, 'home');
  await mkdir(project);
  await mkdir(home);
  await putInventory(project, currentInventory);

  const targets = await createInventoryMigrationAdapter().inspectTargets(project, home);
  assert.deepEqual(targets, [
    { root: project, state: 'current', version: 1, label: 'Project' },
    { root: home, state: 'missing', label: 'Home' },
  ]);
});

test('migration inspection deduplicates Project and Home when they resolve to the same directory', async (t) => {
  const root = await fixture(t);
  await putInventory(root, currentInventory);
  const targets = await createInventoryMigrationAdapter().inspectTargets(root, root);
  assert.deepEqual(targets, [{ root, state: 'current', version: 1, label: 'Project and Home' }]);
});

test('migration inspection refuses malformed, invalid-schema, historical and future inventories', async (t) => {
  const root = await fixture(t);
  for (const [label, contents, expected] of [
    ['malformed JSON', '{', /Cannot parse/],
    [
      'invalid schema',
      JSON.stringify({ lock_version: 1, catalog: 'other', sources: {} }),
      /Invalid installation inventory/,
    ],
    ['unavailable historical version', JSON.stringify({ lock_version: 0 }), /No migration path is available/],
    [
      'unavailable older version',
      JSON.stringify({ lock_version: 2, catalog: 'grasdouble/Kitia', sources: {} }),
      /newer than supported/,
    ],
    [
      'unsupported structure',
      JSON.stringify({ lock_version: 1, catalog: 'grasdouble/Kitia', sources: {}, future: true }),
      /Invalid installation inventory/,
    ],
  ]) {
    const target = join(root, label.replaceAll(' ', '-'));
    await mkdir(target);
    await putInventory(target, contents);
    await assert.rejects(createInventoryMigrationAdapter().inspectTargets(target, target), expected, label);
  }
});

test(
  'migration inspection rejects symlinked inventory directories and files',
  { skip: process.platform === 'win32' },
  async (t) => {
    const root = await fixture(t);
    const project = join(root, 'project');
    const outside = join(root, 'outside');
    await mkdir(project);
    await mkdir(join(outside, '.agents'), { recursive: true });
    await symlink(outside, join(project, '.agents'));
    await assert.rejects(
      createInventoryMigrationAdapter().inspectTargets(project, root),
      /symbolic link leaves the root/,
    );

    await rm(join(project, '.agents'));
    await mkdir(join(project, '.agents'));
    await writeFile(join(outside, '.agents', 'kitia-lock.json'), currentInventory);
    await symlink(join(outside, '.agents', 'kitia-lock.json'), join(project, '.agents', 'kitia-lock.json'));
    await assert.rejects(
      createInventoryMigrationAdapter().inspectTargets(project, root),
      /Refusing to follow a symbolic link/,
    );
  },
);
