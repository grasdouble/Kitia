import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import {
  applyReviewedUnmanagedArtifactRemoval,
  reviewUnmanagedArtifactRemoval,
} from '@grasdouble/kitia-application/inventory';

import { createStandaloneInstallations } from '../../installations/index.js';
import { createInstalledInventoryReader } from '../index.js';

async function put(root, path, contents) {
  const target = join(root, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, contents);
}

async function setup() {
  const project = await mkdtemp(join(tmpdir(), 'kitia-unmanaged-project-'));
  const user = await mkdtemp(join(tmpdir(), 'kitia-unmanaged-user-'));
  const installedInventory = createInstalledInventoryReader({
    rootForScope: (scope) => (scope === 'project' ? project : user),
  });
  const unmanagedArtifacts = createStandaloneInstallations({ source: {} });
  return { project, user, installedInventory, unmanagedArtifacts };
}

test('review and apply remove unmanaged artifacts only in supported selected scopes', async () => {
  const { project, user, installedInventory, unmanagedArtifacts } = await setup();
  const ports = { installedInventory, unmanagedArtifacts };
  try {
    const cases = [
      { scope: 'project', root: project, kind: 'skill', id: 'project-skill', path: '.agents/skills/project-skill' },
      { scope: 'project', root: project, kind: 'agent', id: 'project-agent', path: '.github/agents/project-agent.md' },
      {
        scope: 'project',
        root: project,
        kind: 'instruction',
        id: 'project-rules',
        path: '.claude/rules/project-rules.md',
      },
      { scope: 'user', root: user, kind: 'skill', id: 'user-skill', path: '.claude/skills/user-skill' },
      { scope: 'user', root: user, kind: 'agent', id: 'user-agent', path: '.copilot/agents/user-agent.md' },
    ];
    for (const entry of cases) {
      if (entry.kind === 'skill') {
        await put(entry.root, `${entry.path}/SKILL.md`, `# ${entry.id}`);
        await put(entry.root, `${entry.path}/reference.txt`, 'companion bytes');
      } else {
        await put(entry.root, entry.path, `# ${entry.id}`);
      }
      const review = await reviewUnmanagedArtifactRemoval(
        { scope: entry.scope, root: entry.root, kind: entry.kind, id: entry.id },
        ports,
      );
      const target = join(entry.root, entry.path);
      if (entry.kind === 'skill') {
        assert.equal(await readFile(join(target, 'reference.txt'), 'utf8'), 'companion bytes');
      } else {
        assert.equal(await readFile(target, 'utf8'), `# ${entry.id}`);
      }
      await applyReviewedUnmanagedArtifactRemoval(review, ports);
      await assert.rejects(readFile(target));
      if (entry.kind === 'skill') await assert.rejects(readFile(join(target, 'reference.txt')));
    }

    await assert.rejects(
      reviewUnmanagedArtifactRemoval({ scope: 'user', root: user, kind: 'instruction', id: 'not-supported' }, ports),
      /Unsupported unmanaged artifact scope/,
    );
  } finally {
    await rm(project, { recursive: true, force: true });
    await rm(user, { recursive: true, force: true });
  }
});

test('cancelled and stale reviews do not mutate artifact bytes', async () => {
  const { project, user, installedInventory, unmanagedArtifacts } = await setup();
  const ports = { installedInventory, unmanagedArtifacts };
  try {
    const cancelledPath = '.agents/agents/cancelled.md';
    await put(project, cancelledPath, 'cancelled original');
    const cancelledReview = await reviewUnmanagedArtifactRemoval(
      { scope: 'project', root: project, kind: 'agent', id: 'cancelled' },
      ports,
    );
    assert.ok(cancelledReview);
    assert.equal(await readFile(join(project, cancelledPath), 'utf8'), 'cancelled original');

    const stalePath = '.agents/agents/stale.md';
    await put(project, stalePath, 'reviewed original');
    const staleReview = await reviewUnmanagedArtifactRemoval(
      { scope: 'project', root: project, kind: 'agent', id: 'stale' },
      ports,
    );
    await writeFile(join(project, stalePath), 'changed after review');
    await assert.rejects(applyReviewedUnmanagedArtifactRemoval(staleReview, ports), /changed since review/);
    assert.equal(await readFile(join(project, stalePath), 'utf8'), 'changed after review');

    const movedPath = '.agents/agents/moved.md';
    const newPath = '.agents/agents/renamed.md';
    await put(project, movedPath, 'moved original');
    const movedReview = await reviewUnmanagedArtifactRemoval(
      { scope: 'project', root: project, kind: 'agent', id: 'moved' },
      ports,
    );
    await rename(join(project, movedPath), join(project, newPath));
    await assert.rejects(applyReviewedUnmanagedArtifactRemoval(movedReview, ports), /changed since review/);
    assert.equal(await readFile(join(project, newPath), 'utf8'), 'moved original');

    const firstCopy = '.agents/agents/multi.md';
    const secondCopy = '.github/agents/multi.agent.md';
    await put(project, firstCopy, 'first original');
    await put(project, secondCopy, 'second original');
    const multiReview = await reviewUnmanagedArtifactRemoval(
      { scope: 'project', root: project, kind: 'agent', id: 'multi' },
      ports,
    );
    await writeFile(join(project, secondCopy), 'second changed');
    await assert.rejects(applyReviewedUnmanagedArtifactRemoval(multiReview, ports), /changed since review/);
    assert.equal(await readFile(join(project, firstCopy), 'utf8'), 'first original');
    assert.equal(await readFile(join(project, secondCopy), 'utf8'), 'second changed');
  } finally {
    await rm(project, { recursive: true, force: true });
    await rm(user, { recursive: true, force: true });
  }
});

test(
  'review rejects symlinked selected artifacts and protected tracked descendants',
  { skip: process.platform === 'win32' },
  async () => {
    const { project, user, installedInventory, unmanagedArtifacts } = await setup();
    const ports = { installedInventory, unmanagedArtifacts };
    try {
      const outside = await mkdtemp(join(tmpdir(), 'kitia-unmanaged-outside-'));
      await put(outside, 'SKILL.md', 'outside bytes');
      await mkdir(join(project, '.agents/skills'), { recursive: true });
      await symlink(outside, join(project, '.agents/skills/linked'));
      await assert.rejects(
        reviewUnmanagedArtifactRemoval({ scope: 'project', root: project, kind: 'skill', id: 'linked' }, ports),
        /Unsafe|symbolic link|no longer available/i,
      );
      assert.equal(await readFile(join(outside, 'SKILL.md'), 'utf8'), 'outside bytes');
      await rm(join(project, '.agents/skills/linked'));
      await put(project, '.agents/skills/nested-link/SKILL.md', 'entry with unsafe companion');
      await symlink(join(outside, 'SKILL.md'), join(project, '.agents/skills/nested-link/external.txt'));
      await assert.rejects(
        reviewUnmanagedArtifactRemoval({ scope: 'project', root: project, kind: 'skill', id: 'nested-link' }, ports),
        /Unsafe|symbolic link/i,
      );
      assert.equal(await readFile(join(outside, 'SKILL.md'), 'utf8'), 'outside bytes');

      await put(project, '.agents/skills/protected/SKILL.md', 'unmanaged entry');
      await put(project, '.agents/skills/protected/managed.txt', 'tracked descendant');
      const originalInspect = installedInventory.inspect;
      installedInventory.inspect = async (request) => [
        ...(await originalInspect(request)),
        {
          catalog: 'tracked',
          kind: 'skill',
          id: 'other',
          status: 'installed',
          managed: true,
          paths: ['.agents/skills/protected/managed.txt'],
        },
      ];
      await assert.rejects(
        reviewUnmanagedArtifactRemoval({ scope: 'project', root: project, kind: 'skill', id: 'protected' }, ports),
        /managed|tracked/i,
      );
      assert.equal(await readFile(join(project, '.agents/skills/protected/SKILL.md'), 'utf8'), 'unmanaged entry');
      await rm(outside, { recursive: true, force: true });
    } finally {
      await rm(project, { recursive: true, force: true });
      await rm(user, { recursive: true, force: true });
    }
  },
);
