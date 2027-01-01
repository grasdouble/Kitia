import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdir, rm, stat, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { exists, put, read, workspace } from './catalog-workspace.js';

const skill = '.agents/skills/review';
const review = '---\nname: review\ndescription: Review changes\n---\n# Review\n';
const reviewV2 = `${review}More.\n`;
const posixOnly = { skip: process.platform === 'win32' };

const record = (contents, executable = false) => ({
  sha256: createHash('sha256').update(contents).digest('hex'),
  executable,
});

// What Kitia 5.3.1 left after `update --force`: every file found next to the skill, and not the hidden one it shipped.
async function forcedUpdateOf531(context) {
  const { project, upstream, commit, git, writeLock, succeeds } = context;
  await put(upstream, 'skills/review/SKILL.md', review);
  await put(upstream, 'skills/review/scripts/old.sh', 'old\n');
  await put(upstream, 'skills/review/.hidden', 'shipped\n');
  const ref = commit();
  const files = {
    'SKILL.md': review,
    'scripts/old.sh': 'old\n',
    'notes.md': 'my notes\n',
    'node_modules/x/i.js': 'mine\n',
    '.env': 'TOKEN=mine\n',
  };
  for (const [path, contents] of Object.entries(files)) await put(project, `${skill}/${path}`, contents);
  await put(project, `${skill}/.hidden`, 'shipped\n');
  const sources = {
    Team: {
      skills: {
        review: {
          source_repository: 'acme/tools',
          source_path: 'skills/review',
          source_ref: ref,
          installed_skill_trees: { [`${skill}/SKILL.md`]: git('rev-parse', `${ref}:skills/review`) },
          files: Object.fromEntries(
            Object.entries(files).map(([path, contents]) => [`${skill}/${path}`, record(contents)]),
          ),
        },
      },
    },
  };
  await writeLock(sources);
  await succeeds('catalog', 'refresh', '--all');
  return { ref, sources };
}

const own = ['notes.md', 'node_modules/x/i.js', '.env'];

test('update of an older installation keeps the files that the catalog did not ship', async (t) => {
  const context = await workspace(t);
  const { project, upstream, commit, run, succeeds, lock } = context;
  await forcedUpdateOf531(context);
  await rm(join(upstream, 'skills/review/scripts'), { recursive: true });
  await put(upstream, 'skills/review/SKILL.md', reviewV2);
  await put(upstream, 'skills/review/.hidden', 'shipped 2\n');
  commit();
  await succeeds('catalog', 'refresh', '--all');

  const report = JSON.parse(await succeeds('update', 'skill', 'review', '--dry-run', '--json'));
  assert.deepEqual(
    report.actions.filter(({ action }) => action === 'remove').map(({ path }) => path),
    [`${skill}/scripts/old.sh`],
  );
  for (const path of own) assert.ok(report.messages.some((message) => message.startsWith(`Keep ${skill}/${path} `)));
  await succeeds('update', 'skill', 'review');

  for (const path of own) assert.equal(await exists(project, `${skill}/${path}`), true, path);
  assert.equal(await read(project, `${skill}/SKILL.md`), reviewV2);
  assert.equal(await read(project, `${skill}/.hidden`), 'shipped 2\n');
  assert.equal(await exists(project, `${skill}/scripts`), false);
  const updated = (await lock()).sources.Team.skills.review;
  assert.deepEqual(Object.keys(updated.files).sort(), [`${skill}/.hidden`, `${skill}/SKILL.md`]);
  assert.deepEqual(updated.verified_skill_copies, [`${skill}/SKILL.md`]);
  assert.match((await run('update', 'skill', 'review')).out, /no files changed/);
});

test('uninstall of an older installation removes what the catalog shipped and names what it keeps', async (t) => {
  const context = await workspace(t);
  const { project, execute, answers, lock } = context;
  await forcedUpdateOf531(context);
  await put(project, `${skill}/notes.md`, 'edited since\n');
  assert.ok((await answers('n', 'uninstall', 'skill', 'review')).out.includes(`Keep ${skill}/notes.md`));
  const removed = await execute(['uninstall', 'skill', 'review', '-y']);
  assert.equal(removed.status, 0, removed.err);
  assert.ok(removed.out.includes(`Keep ${skill}/notes.md`), removed.out);
  for (const path of own) assert.equal(await exists(project, `${skill}/${path}`), true, path);
  for (const path of ['SKILL.md', '.hidden', 'scripts'])
    assert.equal(await exists(project, `${skill}/${path}`), false, path);
  assert.deepEqual((await lock()).sources, {});
});

test('uninstall only removes the entry when the installed revision can no longer be read', async (t) => {
  const context = await workspace(t);
  const { project, succeeds, writeLock } = context;
  const { sources } = await forcedUpdateOf531(context);
  const older = sources.Team.skills.review;
  older.source_ref = 'f'.repeat(40);
  older.installed_skill_trees = { [`${skill}/SKILL.md`]: 'e'.repeat(40) };
  await writeLock(sources);
  await succeeds('uninstall', 'skill', 'review');
  for (const path of [...own, 'scripts/old.sh']) assert.equal(await exists(project, `${skill}/${path}`), true, path);
  assert.equal(await exists(project, `${skill}/SKILL.md`), false);
});

test('update asks before it replaces a file of the user, and restores a missing one', async (t) => {
  const { project, upstream, commit, run, answers, succeeds } = await workspace(t);
  await put(upstream, 'skills/review/SKILL.md', review);
  await put(upstream, 'skills/review/ref.md', 'ref\n');
  commit();
  await succeeds('catalog', 'refresh', '--all');
  await succeeds('install', 'skill', 'review', '--yes');

  await rm(join(project, skill, 'ref.md'));
  await succeeds('update', 'skill', 'review');
  assert.equal(await read(project, `${skill}/ref.md`), 'ref\n');

  await put(upstream, 'skills/review/added.md', 'theirs\n');
  commit();
  await put(project, `${skill}/added.md`, 'mine\n');
  const refused = await run('update', 'skill', 'review');
  assert.equal(refused.status, 1);
  assert.match(refused.err, /already exists.*added\.md/);
  assert.equal(await read(project, `${skill}/added.md`), 'mine\n');
  const forced = await answers('n', 'update', 'skill', 'review', '--force');
  assert.match(forced.out, /Force change .*added\.md/);
  assert.equal(await read(project, `${skill}/added.md`), 'mine\n');
  await succeeds('update', 'skill', 'review', '--force');
  assert.equal(await read(project, `${skill}/added.md`), 'theirs\n');
});

test('uninstall ignores missing files and removes the directories that it empties', async (t) => {
  const { project, upstream, commit, succeeds } = await workspace(t);
  await put(upstream, 'skills/review/SKILL.md', review);
  await put(upstream, 'skills/review/a/b/deep.md', 'deep\n');
  await put(upstream, 'skills/review/ref.md', 'ref\n');
  commit();
  await succeeds('catalog', 'refresh', '--all');
  await succeeds('install', 'skill', 'review', '--yes');
  await rm(join(project, skill, 'ref.md'));
  await succeeds('uninstall', 'skill', 'review');
  assert.equal(await exists(project, skill), false);
  assert.equal(await exists(project, '.agents/skills'), true);
});

for (const [name, path, own = 'keep\n'] of [
  ['a file of the project', 'src/index.js'],
  ['another resource', '.agents/skills/other/SKILL.md'],
  ['a path outside the root', '.agents/skills/review/../../../../outside.txt'],
]) {
  test(`an inventory that claims ${name} is refused and nothing is removed`, async (t) => {
    const context = await workspace(t);
    const { project, run, writeLock } = context;
    const { sources } = await forcedUpdateOf531(context);
    await put(project, path, own);
    sources.Team.skills.review.files[path] = record(own);
    await writeLock(sources);
    for (const args of [
      ['uninstall', 'skill', 'review', '--force'],
      ['update', 'skill', 'review', '--force'],
      ['check'],
    ]) {
      const { status, err } = await run(...args);
      assert.equal(status, 1);
      assert.match(err, /Invalid installation state in \.agents\/kitia-lock\.json; restore it/);
    }
    assert.equal(await read(project, path), own);
    assert.equal(await read(project, `${skill}/SKILL.md`), review);
  });
}

test(
  'a client directory linked inside the project is followed, and one that leaves it is refused',
  posixOnly,
  async (t) => {
    const { directory, project, upstream, commit, run, succeeds } = await workspace(t);
    await put(upstream, 'skills/review/SKILL.md', review);
    commit();
    await succeeds('catalog', 'refresh', '--all');
    await mkdir(join(project, 'config/claude'), { recursive: true });
    await symlink('config/claude', join(project, '.claude'));
    await succeeds('install', 'skill', 'review', '--destination', 'claude', '--yes');
    assert.equal(await read(project, 'config/claude/skills/review/SKILL.md'), review);
    assert.match(await succeeds('check'), /review/);
    await succeeds('uninstall', 'skill', 'review');
    assert.equal(await exists(project, 'config/claude/skills/review'), false);
    await rm(join(project, 'config/claude/skills'), { recursive: true });

    const outside = join(directory, 'outside');
    await mkdir(outside);
    await rm(join(project, '.claude'));
    await symlink(outside, join(project, '.claude'));
    const refused = await run('install', 'skill', 'review', '--destination', 'claude', '--yes');
    assert.equal(refused.status, 1);
    assert.match(refused.err, /symbolic link leaves the root/);
    assert.equal(await exists(outside, 'skills'), false);
  },
);

test('a resource is not installed over the same one of another catalog', async (t) => {
  const { directory, project, upstream, commit, run, succeeds, register, lock } = await workspace(t);
  await put(upstream, 'skills/review/SKILL.md', review);
  commit();
  execFileSync('git', ['clone', '-q', upstream, join(directory, 'acme/other')]);
  await register(['Team', 'Other']);
  await succeeds('catalog', 'refresh', '--all');
  await succeeds('install', 'skill', 'review', '--catalog', 'Team', '--yes');
  const refused = await run(
    ...['install', 'skill', 'review', '--catalog', 'Other', '--destination', 'claude', '--yes'],
  );
  assert.equal(refused.status, 1);
  assert.match(refused.err, /skill review is already installed from catalog Team/);
  assert.equal(await exists(project, '.claude'), false);
  assert.deepEqual(Object.keys((await lock()).sources), ['Team']);
});

test('neither --force nor identical content installs a resource over the one of another catalog', async (t) => {
  const { directory, project, upstream, commit, run, succeeds, register, lock } = await workspace(t);
  const contents = '---\nname: a\ndescription: a\nlicense: MIT\n---\nsame\n';
  const path = '.github/agents/a.agent.md';
  await put(upstream, 'agents/a.md', contents);
  commit();
  execFileSync('git', ['clone', '-q', upstream, join(directory, 'acme/other')]);
  await register(['Team', 'Other']);
  await succeeds('catalog', 'refresh', '--all');
  await succeeds('install', 'agent', 'a', '--catalog', 'Team', '--yes');
  const before = await lock();
  for (const text of [contents, 'mine\n']) {
    await put(project, path, text);
    for (const force of [[], ['--force']]) {
      const refused = await run('install', 'agent', 'a', '--catalog', 'Other', '--yes', ...force);
      assert.equal(refused.status, 1);
      assert.match(refused.err, /agent a is already installed from catalog Team/);
      assert.equal(await read(project, path), text);
      assert.deepEqual(await lock(), before);
    }
  }
});

test('check reports a changed executable bit', posixOnly, async (t) => {
  const { project, upstream, commit, run, succeeds } = await workspace(t);
  await put(upstream, 'skills/review/SKILL.md', review);
  commit();
  await succeeds('catalog', 'refresh', '--all');
  await succeeds('install', 'skill', 'review', '--yes');
  await chmod(join(project, skill, 'SKILL.md'), 0o755);
  const { resources } = JSON.parse((await run('check', '--json')).out);
  assert.deepEqual(resources[0].issues, [{ code: 'LOCAL_MODIFICATIONS', paths: [`${skill}/SKILL.md`] }]);
});

test('links and large files of a skill do not prevent its installation', posixOnly, async (t) => {
  const { project, upstream, commit, succeeds } = await workspace(t);
  await put(upstream, 'skills/review/SKILL.md', review);
  await put(upstream, 'skills/review/asset.bin', Buffer.alloc(9 * 1024 * 1024, 7));
  await symlink('SKILL.md', join(upstream, 'skills/review/alias.md'));
  commit();
  await succeeds('catalog', 'refresh', '--all');
  await succeeds('install', 'skill', 'review', '--yes');
  assert.equal((await stat(join(project, skill, 'asset.bin'))).size, 9 * 1024 * 1024);
  assert.equal(await exists(project, `${skill}/alias.md`), false);
});
