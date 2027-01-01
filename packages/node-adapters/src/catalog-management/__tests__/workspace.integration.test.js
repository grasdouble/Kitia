import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

import { createCatalogWorkspace } from '../workspace.js';

const run = promisify(execFile);

async function git(root, ...args) {
  return (await run('git', ['-C', root, ...args])).stdout.trim();
}

async function commit(root, subject) {
  await git(root, 'add', '.');
  await git(
    root,
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '--no-gpg-sign',
    '-m',
    subject,
  );
  return git(root, 'rev-parse', 'HEAD');
}

test('workspace reads the actual upstream HEAD without advancing the stored catalog pin or checkout branch', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-catalog-workspace-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const repo = join(root, 'upstream');
  await mkdir(repo);
  await git(repo, 'init', '-b', 'main');
  const skill = join(repo, 'skills', 'review');
  await mkdir(skill, { recursive: true });
  await writeFile(join(skill, 'SKILL.md'), '---\nname: review\ndescription: Review fixture\n---\n# Review\n');
  const pinned = await commit(repo, 'catalog pin');
  const configDir = join(root, 'config');
  await mkdir(configDir);
  const definition = { id: 'team', name: 'Team', url: await realpath(repo), setup: 'basic' };
  await writeFile(join(configDir, 'catalogSources.json'), JSON.stringify([definition]));
  const workspace = createCatalogWorkspace(configDir);
  assert.equal((await workspace.catalogRegistryIndex.refresh('team')).sourceRef, pinned);
  const checkout = await workspace.readCatalogRepository.open(definition, pinned);
  await writeFile(join(skill, 'companion.md'), '# Upstream companion\n');
  const head = await commit(repo, 'companion only');

  assert.deepEqual(await workspace.readCatalogRepository.latest(definition), { ref: head });
  assert.equal(await git(checkout, 'cat-file', '-t', head), 'commit');
  assert.equal(await git(checkout, 'rev-parse', 'HEAD'), pinned);
  assert.equal(JSON.parse(await readFile(workspace.indexFileFor(definition), 'utf8')).source_ref, pinned);
  await git(checkout, 'remote', 'set-url', 'origin', join(root, 'other'));
  await assert.rejects(workspace.readCatalogRepository.open(definition, pinned), /origin does not match/);
});
