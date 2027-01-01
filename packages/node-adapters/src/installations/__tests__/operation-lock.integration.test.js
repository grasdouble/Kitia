import assert from 'node:assert/strict';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createStandaloneInstallations } from '../index.js';

const resource = {
  catalog: 'Team',
  kind: 'skill',
  id: 'review',
  sourceRepository: 'acme/tools',
  sourceRef: 'a'.repeat(40),
  path: 'skills/review',
  entry: 'SKILL.md',
  destinations: ['standard'],
};
const source = {
  inspect: async (_resource, ref) => ({ ref, files: [{ path: 'skills/review/SKILL.md', contents: '# Review\n' }] }),
};

async function target(t) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-operation-lock-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  return { root, lock: join(root, '.kitia-operation.lock') };
}

test('an operation whose lock was replaced fails and leaves the other lock in place', async (t) => {
  const { root, lock } = await target(t);
  const installations = createStandaloneInstallations({
    source,
    async publishLock(temporary, path) {
      await rename(temporary, path);
      await writeFile(lock, 'another operation');
    },
  });
  await assert.rejects(installations.install({ root, resource, scope: 'project' }), {
    code: 'OPERATION_LOCK_CHANGED',
  });
  assert.equal(await readFile(lock, 'utf8'), 'another operation');
  assert.equal(await readFile(join(root, '.agents/skills/review/SKILL.md'), 'utf8'), '# Review\n');
});

test('a failed operation keeps its own error when its lock was replaced', async (t) => {
  const { root, lock } = await target(t);
  const installations = createStandaloneInstallations({
    source,
    async publishLock() {
      await writeFile(lock, 'another operation');
      throw new Error('publication failed');
    },
  });
  await assert.rejects(installations.install({ root, resource, scope: 'project' }), /publication failed/);
  assert.equal(await readFile(lock, 'utf8'), 'another operation');
});
