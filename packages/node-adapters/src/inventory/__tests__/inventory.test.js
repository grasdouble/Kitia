import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import {
  createInstalledInventoryReader,
  createInventoryDirectory,
  resolveInventoryRoot,
} from '../../inventory/index.js';

function fingerprint(contents) {
  return createHash('sha256').update(contents).digest('hex');
}

async function put(root, path, contents) {
  const target = join(root, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, contents);
}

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

test('installed inventory verifies lock paths, deduplicates managed copies, and scopes unmanaged locations', async () => {
  const project = await mkdtemp(join(tmpdir(), 'kitia-installed-project-'));
  const home = await mkdtemp(join(tmpdir(), 'kitia-installed-home-'));
  const managedPath = '.github/skills/managed/SKILL.md';
  const managedContents = 'managed skill';
  const reader = createInstalledInventoryReader();
  try {
    await put(project, managedPath, managedContents);
    await put(project, '.github/skills/manual/SKILL.md', 'unmanaged skill');
    await put(project, '.claude/agents/editor.agent.md', 'project agent');
    await put(project, '.github/instructions/check.instructions.md', 'copilot instructions');
    await put(project, '.claude/rules/policy.md', 'claude instructions');
    await put(home, '.copilot/skills/personal/SKILL.md', 'user skill');
    await put(home, '.copilot/agents/helper.agent.md', 'user agent');
    await put(home, '.github/instructions/user.instructions.md', 'unsupported user instruction');
    await put(
      project,
      '.agents/kitia-lock.json',
      JSON.stringify({
        lock_version: 1,
        catalog: 'grasdouble/Kitia',
        sources: {
          Team: {
            skills: {
              managed: {
                source_repository: 'team/catalog',
                source_path: 'skills/managed',
                source_ref: 'a'.repeat(40),
                files: { [managedPath]: { sha256: fingerprint(managedContents), executable: false } },
              },
            },
          },
        },
      }),
    );

    const projectResources = await reader.inspect({ scope: 'project', root: project });
    const userResources = await reader.inspect({ scope: 'user', root: home });
    const managed = projectResources.find(({ id, managed: isManaged }) => id === 'managed' && isManaged);
    const managedCopies = projectResources.filter(({ kind, id }) => kind === 'skill' && id === 'managed');
    assert.deepEqual(managed.paths, [managedPath]);
    assert.equal(managed.status, 'current');
    assert.equal(managedCopies.length, 1);
    assert.deepEqual(
      projectResources
        .filter(({ managed: isManaged }) => !isManaged)
        .map(({ kind, id }) => `${kind}:${id}`)
        .sort(),
      ['agent:editor', 'instruction:check', 'instruction:policy', 'skill:manual'],
    );
    assert.deepEqual(userResources.map(({ kind, id }) => `${kind}:${id}`).sort(), ['agent:helper', 'skill:personal']);
    assert.ok(userResources.every(({ status, issues }) => status === 'unmanaged' && issues.length === 0));
    assert.equal(await readFile(join(project, managedPath), 'utf8'), managedContents);
  } finally {
    await rm(project, { recursive: true, force: true });
    await rm(home, { recursive: true, force: true });
  }
});

test('installed inventory rejects malformed lock syntax and unsupported lock versions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-invalid-lock-'));
  try {
    await mkdir(join(root, '.agents'));
    const lockPath = join(root, '.agents/kitia-lock.json');
    await writeFile(lockPath, '{invalid');
    await assert.rejects(
      createInstalledInventoryReader().inspect({ scope: 'project', root }),
      /Cannot read installation lock/,
    );
    await writeFile(lockPath, JSON.stringify({ lock_version: 2, sources: {} }));
    await assert.rejects(
      createInstalledInventoryReader().inspect({ scope: 'project', root }),
      /inventory version 2 is not supported by this CLI \(supported: 1\)\. Use a compatible version/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test(
  'a client directory linked to another one lists each file once',
  { skip: process.platform === 'win32' },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'kitia-linked-inventory-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const entry = '.copilot/agents/managed.agent.md';
    await put(root, entry, 'managed');
    await put(root, '.copilot/agents/helper.agent.md', 'helper');
    await put(root, 'dotfiles/claude/skills/mine/SKILL.md', 'mine');
    await symlink('dotfiles/claude', join(root, '.claude'));
    await symlink('../../.copilot/agents', join(root, 'dotfiles/claude/agents'));
    const record = {
      source_repository: 'team/catalog',
      source_path: 'agents/managed.md',
      files: { [entry]: { sha256: fingerprint('managed'), executable: false } },
    };
    await put(
      root,
      '.agents/kitia-lock.json',
      JSON.stringify({
        lock_version: 1,
        catalog: 'grasdouble/Kitia',
        sources: { Team: { agents: { managed: record } } },
      }),
    );
    const resources = await createInstalledInventoryReader().inspect({ scope: 'user', root });
    assert.deepEqual(resources.map(({ id, managed, paths }) => [id, managed, paths]).sort(), [
      ['helper', false, ['.copilot/agents/helper.agent.md']],
      ['managed', true, [entry]],
      ['mine', false, ['.claude/skills/mine/SKILL.md']],
    ]);
  },
);

test('installed inventory rejects symlinked Markdown copies', { skip: process.platform === 'win32' }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-symlink-inventory-'));
  try {
    await put(root, 'outside.md', 'outside content');
    await mkdir(join(root, '.github/agents'), { recursive: true });
    await symlink(join(root, 'outside.md'), join(root, '.github/agents/linked.md'));
    await assert.rejects(createInstalledInventoryReader().inspect({ scope: 'project', root }), /Unsafe inventory path/);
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

test('the hidden directories of a client are not listed, in either scope and for every kind', async (t) => {
  const visible = {
    project: ['.claude/skills/mine/SKILL.md', '.claude/skills/group/other/SKILL.md', '.claude/agents/team/helper.md'],
    user: ['.claude/skills/mine/SKILL.md', '.copilot/agents/helper.agent.md'],
  };
  const hidden = {
    project: [
      '.claude/skills/.trash/batch-1/mine/SKILL.md',
      '.claude/skills/.staging/next/SKILL.md',
      '.claude/skills/.hidden-looking/SKILL.md',
      '.claude/skills/group/.trash/old/SKILL.md',
      '.agents/skills/.system/creator/SKILL.md',
      '.github/skills/.trash/old/SKILL.md',
      '.vibe/skills/.trash/old/SKILL.md',
      '.claude/agents/.trash/old.md',
      '.claude/agents/team/.trash/old.md',
      '.claude/rules/.trash/old.md',
      '.github/instructions/.trash/old.instructions.md',
    ],
    user: [
      '.claude/skills/.trash/batch-1/mine/SKILL.md',
      '.claude/skills/.staging/next/SKILL.md',
      '.agents/skills/.system/creator/SKILL.md',
      '.copilot/skills/.trash/old/SKILL.md',
      '.vibe/skills/.trash/old/SKILL.md',
      '.copilot/agents/.trash/old.agent.md',
    ],
  };
  for (const scope of ['project', 'user']) {
    const root = await mkdtemp(join(tmpdir(), `kitia-hidden-${scope}-`));
    t.after(() => rm(root, { recursive: true, force: true }));
    for (const path of [...visible[scope], ...hidden[scope]]) await put(root, path, '# Copy');
    const resources = await createInstalledInventoryReader().inspect({ scope, root });
    assert.deepEqual(resources.flatMap(({ paths }) => paths).sort(), visible[scope].sort());
  }
});

test(
  'a hidden link to a directory is ignored and never followed, and the other links are still refused',
  { skip: process.platform === 'win32' },
  async (t) => {
    const inspect = (scope, root) => createInstalledInventoryReader().inspect({ scope, root });
    for (const [scope, directory] of [
      ['project', '.claude/agents'],
      ['project', '.claude/rules'],
      ['user', '.claude/agents'],
    ]) {
      const root = await mkdtemp(join(tmpdir(), 'kitia-hidden-link-'));
      const outside = await mkdtemp(join(tmpdir(), 'kitia-hidden-link-target-'));
      t.after(() => Promise.all([root, outside].map((path) => rm(path, { recursive: true, force: true }))));
      await put(outside, 'old.md', '# Old');
      await put(root, `${directory}/team/helper.md`, '# Helper');
      await symlink(outside, join(root, directory, '.trash'));
      await symlink(outside, join(root, directory, 'team/.trash'));
      const resources = await inspect(scope, root);
      assert.deepEqual(
        resources.flatMap(({ paths }) => paths),
        [`${directory}/team/helper.md`],
      );

      for (const [name, target] of [
        ['visible', outside],
        ['.old.md', join(outside, 'old.md')],
      ]) {
        const link = join(root, directory, name);
        await symlink(target, link);
        await assert.rejects(inspect(scope, root), /Unsafe inventory path/, name);
        await rm(link);
      }
      assert.equal(await readFile(join(outside, 'old.md'), 'utf8'), '# Old');
    }
  },
);
