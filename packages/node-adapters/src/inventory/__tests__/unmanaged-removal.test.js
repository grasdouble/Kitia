import assert from 'node:assert/strict';
import files, { mkdtemp, mkdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import {
  applyReviewedUnmanagedArtifactRemoval,
  reviewUnmanagedArtifactRemoval,
} from '@grasdouble/kitia-application/inventory';

import { createStandaloneInstallations } from '../../installations/index.js';
import { createInstalledInventoryReader } from '../index.js';

const posixLinks = { skip: process.platform === 'win32' };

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

test('a file that took the place of the reviewed one is not removed, whatever its number', async (t) => {
  const { project, user, installedInventory, unmanagedArtifacts } = await setup();
  const ports = { installedInventory, unmanagedArtifacts };
  t.after(() => Promise.all([project, user].map((root) => rm(root, { recursive: true, force: true }))));
  await put(project, '.claude/agents/review.md', '# Review');
  await put(project, '.claude/skills/tidy/SKILL.md', '# Tidy');
  await put(project, '.claude/skills/tidy/notes.txt', 'notes');
  // The number of a file has 64 bits on Windows: as a JavaScript number, the two that are used here are the same.
  const reviewed = 2n ** 53n;
  let number;
  const { lstat } = files;
  const looked = t.mock.method(files, 'lstat', async (path, options) => {
    const stat = await lstat(path, options);
    return /(?:review\.md|notes\.txt)$/.test(path)
      ? Object.assign(stat, { ino: options?.bigint ? number : Number(number) })
      : stat;
  });
  syncBuiltinESMExports();
  try {
    for (const [kind, id, file] of [
      ['agent', 'review', '.claude/agents/review.md'],
      ['skill', 'tidy', '.claude/skills/tidy/notes.txt'],
    ]) {
      number = reviewed;
      const review = await reviewUnmanagedArtifactRemoval({ scope: 'project', root: project, kind, id }, ports);
      number = reviewed + 1n;
      await assert.rejects(applyReviewedUnmanagedArtifactRemoval(review, ports), /changed since review/);
      assert.ok(await readFile(join(project, file), 'utf8'));
      number = reviewed;
      await applyReviewedUnmanagedArtifactRemoval(review, ports);
      await assert.rejects(readFile(join(project, file)), { code: 'ENOENT' });
    }
  } finally {
    looked.mock.restore();
    syncBuiltinESMExports();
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

// An inventory that says what it is told, whatever is on disk.
function reporting(resources) {
  const installedInventory = { inspect: async () => resources };
  return { installedInventory, unmanagedArtifacts: createStandaloneInstallations({ installedInventory }) };
}

const removable = async ({ project, installedInventory }) =>
  (await installedInventory.inspect({ scope: 'project', root: project })).map(({ id, managed }) => [id, managed]);

test('a SKILL.md beside the skills never stands for all of them', async (t) => {
  const context = await setup();
  const { project, user } = context;
  t.after(() => Promise.all([project, user].map((path) => rm(path, { recursive: true, force: true }))));
  for (const path of ['SKILL.md', 'mine/SKILL.md', 'group/other/SKILL.md'])
    await put(project, `.agents/skills/${path}`, '# Mine');
  assert.deepEqual(await removable(context), [
    ['group/other', false],
    ['mine', false],
  ]);

  // Also when an inventory reports it, as 5.3.3 refused.
  const paths = ['.agents/skills/SKILL.md'];
  const reported = { kind: 'skill', id: 'SKILL.md', status: 'unmanaged', managed: false, paths };
  const ports = reporting([reported]);
  const request = { scope: 'project', root: project, kind: 'skill', id: 'SKILL.md' };
  await assert.rejects(reviewUnmanagedArtifactRemoval(request, ports), /outside a supported skills directory/);
  assert.equal(await readFile(join(project, '.agents/skills/mine/SKILL.md'), 'utf8'), '# Mine');
  await removeUnmanaged(context, 'mine');
  assert.deepEqual(await removable(context), [['group/other', false]]);
});

async function removeUnmanaged({ project, installedInventory, unmanagedArtifacts }, id, kind = 'skill') {
  const ports = { installedInventory, unmanagedArtifacts };
  const review = await reviewUnmanagedArtifactRemoval({ scope: 'project', root: project, kind, id }, ports);
  return applyReviewedUnmanagedArtifactRemoval(review, ports);
}

async function track(project, id, files) {
  const file = { sha256: 'a'.repeat(64), executable: false };
  const record = {
    source_repository: 'acme/tools',
    source_path: `skills/${id}`,
    verified_skill_copies: [`.agents/skills/${id}/SKILL.md`],
    files: Object.fromEntries(files.map((path) => [`.agents/skills/${id}/${path}`, file])),
  };
  const sources = { Team: { skills: { [id]: record } } };
  const lock = JSON.stringify({ lock_version: 1, catalog: 'grasdouble/Kitia', sources });
  await put(project, '.agents/kitia-lock.json', lock);
  return lock;
}

test('a tracked skill reached under a name of another case is not unmanaged', async (t) => {
  const context = await setup();
  const { project, user } = context;
  t.after(() => Promise.all([project, user].map((path) => rm(path, { recursive: true, force: true }))));
  await put(project, '.agents/skills/Review/SKILL.md', '# Review');
  await put(project, '.agents/skills/Review/mine.md', 'mine');
  const ignoresCase = await readFile(join(project, '.agents/skills/review/SKILL.md')).then(
    () => true,
    () => false,
  );
  if (!ignoresCase) return t.skip('This disk tells names apart by their case.');
  const lock = await track(project, 'review', ['SKILL.md', 'a.md']);
  assert.deepEqual(await removable(context), [['review', true]]);
  await assert.rejects(removeUnmanaged(context, 'Review'), /no longer available/);

  // A tracked file that is missing still protects its directory.
  const reported = [
    { kind: 'skill', id: 'review', managed: true, paths: ['.agents/skills/review/a.md'] },
    { kind: 'skill', id: 'Review', status: 'unmanaged', managed: false, paths: ['.agents/skills/Review/SKILL.md'] },
  ];
  const ports = reporting(reported);
  const request = { scope: 'project', root: project, kind: 'skill', id: 'Review' };
  await assert.rejects(reviewUnmanagedArtifactRemoval(request, ports), /tracked by Kitia/);
  assert.equal(await readFile(join(project, '.agents/skills/review/mine.md'), 'utf8'), 'mine');
  assert.equal(await readFile(join(project, '.agents/kitia-lock.json'), 'utf8'), lock);
});

test(
  'an unmanaged file behind a linked directory is listed, and never removed through the link',
  { skip: process.platform === 'win32' },
  async (t) => {
    const context = await setup();
    const { project, user } = context;
    t.after(() => Promise.all([project, user].map((path) => rm(path, { recursive: true, force: true }))));
    await put(project, 'dotfiles/skills/mine/SKILL.md', '# Mine');
    await put(project, 'dotfiles/agents/helper.md', '# Helper');
    await symlink('dotfiles', join(project, '.claude'));
    assert.deepEqual(await removable(context), [
      ['mine', false],
      ['helper', false],
    ]);
    await assert.rejects(removeUnmanaged(context, 'mine'), /through a symbolic link/);
    await assert.rejects(removeUnmanaged(context, 'helper', 'agent'), /through a symbolic link/);
    assert.equal(await readFile(join(project, 'dotfiles/skills/mine/SKILL.md'), 'utf8'), '# Mine');
    assert.equal(await readFile(join(project, 'dotfiles/agents/helper.md'), 'utf8'), '# Helper');
  },
);

test('skills behind a client directory linked to another one are listed once', posixLinks, async (t) => {
  const context = await setup();
  const { project, user } = context;
  t.after(() => Promise.all([project, user].map((path) => rm(path, { recursive: true, force: true }))));
  await put(project, '.agents/skills/mine/SKILL.md', '# Mine');
  await mkdir(join(project, '.claude'));
  await symlink('../.agents/skills', join(project, '.claude/skills'));
  assert.deepEqual(await removable(context), [['mine', false]]);
  await removeUnmanaged(context, 'mine');
  assert.deepEqual(await removable(context), []);
});

test('nothing in a hidden directory of a client is removed, and a visible skill beside it still is', async (t) => {
  const { project, user, installedInventory, unmanagedArtifacts } = await setup();
  const ports = { installedInventory, unmanagedArtifacts };
  t.after(() => Promise.all([project, user].map((path) => rm(path, { recursive: true, force: true }))));
  const trash = '.claude/skills/.trash/batch-1/mine';
  const staging = '.claude/skills/.staging/next';
  const agent = '.claude/agents/.trash/old.md';
  for (const [scope, root] of Object.entries({ project, user })) {
    for (const path of ['.claude/skills/mine/SKILL.md', `${trash}/SKILL.md`, `${staging}/SKILL.md`, agent])
      await put(root, path, '# Copy');

    for (const [kind, id, path, target] of [
      ['skill', '.trash/batch-1/mine', `${trash}/SKILL.md`, trash],
      ['skill', '.staging/next', `${staging}/SKILL.md`, staging],
      ['agent', '.trash/old', agent, agent],
    ]) {
      const request = { scope, root, kind, id };
      await assert.rejects(reviewUnmanagedArtifactRemoval(request, ports), /no longer available/);
      // Also when an inventory reports it.
      const reported = reporting([{ kind, id, status: 'unmanaged', managed: false, paths: [path] }]);
      await assert.rejects(reviewUnmanagedArtifactRemoval(request, reported), /hidden directory/);
      const review = { request: { ...request, paths: [target] }, targets: [{ path: target, fingerprint: 'any' }] };
      await assert.rejects(reported.unmanagedArtifacts.removeUnmanaged(review), /hidden directory/);
    }

    const review = await reviewUnmanagedArtifactRemoval({ scope, root, kind: 'skill', id: 'mine' }, ports);
    assert.deepEqual(review.paths, ['.claude/skills/mine']);
    await applyReviewedUnmanagedArtifactRemoval(review, ports);
    await assert.rejects(readFile(join(root, '.claude/skills/mine/SKILL.md')), { code: 'ENOENT' });
    for (const path of [`${trash}/SKILL.md`, `${staging}/SKILL.md`, agent])
      assert.equal(await readFile(join(root, path), 'utf8'), '# Copy');
  }
});

test('a tracked skill that ships a hidden directory is listed as before', async (t) => {
  const context = await setup();
  const { project, user } = context;
  t.after(() => Promise.all([project, user].map((path) => rm(path, { recursive: true, force: true }))));
  for (const path of ['SKILL.md', '.templates/note/SKILL.md']) await put(project, `.agents/skills/review/${path}`, '#');
  await track(project, 'review', ['SKILL.md', '.templates/note/SKILL.md']);
  const [resource, ...others] = await context.installedInventory.inspect({ scope: 'project', root: project });
  assert.deepEqual(others, []);
  assert.equal(resource.managed, true);
  assert.deepEqual(resource.paths.toSorted(), [
    '.agents/skills/review/.templates/note/SKILL.md',
    '.agents/skills/review/SKILL.md',
  ]);
});
