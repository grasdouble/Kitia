import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmod, mkdir, readdir, rename, rm, stat, symlink } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import test from 'node:test';

import { exists, lockPath, put, read, workspace } from './catalog-workspace.js';

const skill = '.agents/skills/review';
const entry = '---\nname: review\ndescription: Review changes\n---\n# Review\n';
const agent = '---\nname: bot\ndescription: Bot\n---\nBot\n';
const posixOnly = { skip: process.platform === 'win32' };

const record = (contents) => ({ sha256: createHash('sha256').update(contents).digest('hex'), executable: false });

async function catalog(t, files) {
  const context = await workspace(t);
  const publish = async (changes) => {
    for (const [path, contents] of Object.entries(changes)) {
      if (contents === null) await rm(join(context.upstream, path), { recursive: true });
      else await put(context.upstream, path, contents);
    }
    context.commit();
  };
  const refresh = () => context.succeeds('catalog', 'refresh', '--all');
  const release = async (changes) => {
    await publish(changes);
    await refresh();
  };
  await release(files);
  const install = (...args) => context.succeeds('install', ...args, '--yes');
  const recorded = async () => Object.keys((await context.lock()).sources.Team.skills.review.files).sort();
  return { ...context, publish, release, install, recorded };
}

// The names under a directory, with slashes.
const namesIn = async (directory, keep = () => true) =>
  (await readdir(directory, { recursive: true, withFileTypes: true }))
    .filter(keep)
    .map((item) =>
      join(item.parentPath, item.name)
        .slice(directory.length + 1)
        .replaceAll(sep, '/'),
    )
    .sort();

// Whether two names are one file here, or a file in the place of a directory.
async function areOnePlace(root, left, right) {
  const probe = join(root, 'probe');
  await put(probe, left, '');
  const isOne = await exists(probe, right.split('/')[0]);
  await rm(probe, { recursive: true });
  return isOne;
}

test('update refuses a revision that has no skill any more, and keeps the skill and the inventory', async (t) => {
  const { project, publish, install, run, succeeds, lock } = await catalog(t, {
    'skills/review/SKILL.md': entry,
    'skills/review/a.md': 'one\n',
    'agents/bot.md': agent,
  });
  await install('skill', 'review');
  await install('agent', 'bot');
  const before = await lock();
  await publish({ 'skills/review/SKILL.md': null, 'skills/review/a.md': 'two\n' });

  for (const force of [[], ['--force']]) {
    const refused = await run('update', 'skill', 'review', ...force);
    assert.equal(refused.status, 1);
    assert.match(refused.err, /skills\/review\/SKILL\.md/);
  }
  assert.equal(await read(project, `${skill}/SKILL.md`), entry);
  assert.equal(await read(project, `${skill}/a.md`), 'one\n');
  assert.deepEqual(await lock(), before);
  await succeeds('uninstall', 'agent', 'bot');
});

test('update names a file that it cannot prove it installed instead of replacing it', async (t) => {
  const { project, release, run, answers, succeeds, writeLock, recorded } = await catalog(t, {
    'skills/review/SKILL.md': entry,
    'skills/review/same.md': 'same\n',
  });
  // Kitia 5.3.1 recorded the notes of the user, and the revision that it installed is gone.
  const files = { 'SKILL.md': entry, 'notes.md': 'MY NOTES\n', 'same.md': 'same\n' };
  for (const [path, contents] of Object.entries(files)) await put(project, `${skill}/${path}`, contents);
  await writeLock({
    Team: {
      skills: {
        review: {
          source_repository: 'acme/tools',
          source_path: 'skills/review',
          source_ref: 'f'.repeat(40),
          files: Object.fromEntries(
            Object.entries(files).map(([path, contents]) => [`${skill}/${path}`, record(contents)]),
          ),
        },
      },
    },
  });
  await release({ 'skills/review/notes.md': 'theirs\n' });

  const refused = await run('update', 'skill', 'review');
  assert.equal(refused.status, 1);
  assert.match(refused.err, /already exists: \.agents\/skills\/review\/notes\.md/);
  assert.equal(await read(project, `${skill}/notes.md`), 'MY NOTES\n');
  assert.match((await answers('n', 'update', 'skill', 'review', '--force')).out, /Force change .*notes\.md/);
  assert.equal(await read(project, `${skill}/notes.md`), 'MY NOTES\n');

  await rename(join(project, skill, 'notes.md'), join(project, 'saved.md'));
  await succeeds('update', 'skill', 'review');
  assert.deepEqual(
    await recorded(),
    ['SKILL.md', 'notes.md', 'same.md'].map((path) => `${skill}/${path}`),
  );
});

test('install --force does not take over the files that an older inventory recorded', async (t) => {
  const { project, git, install, succeeds, writeLock, recorded, answers } = await catalog(t, {
    'skills/review/SKILL.md': entry,
  });
  await put(project, `${skill}/SKILL.md`, entry);
  await put(project, `${skill}/notes.md`, 'MY NOTES\n');
  await writeLock({
    Team: {
      skills: {
        review: {
          source_repository: 'acme/tools',
          source_path: 'skills/review',
          source_ref: git('rev-parse', 'HEAD'),
          files: { [`${skill}/SKILL.md`]: record(entry), [`${skill}/notes.md`]: record('MY NOTES\n') },
        },
      },
    },
  });
  assert.match((await answers('n', 'install', 'skill', 'review', '--force')).out, /Keep .*notes\.md/);
  await install('skill', 'review', '--force');
  assert.deepEqual(await recorded(), [`${skill}/SKILL.md`]);
  await succeeds('uninstall', 'skill', 'review');
  assert.equal(await read(project, `${skill}/notes.md`), 'MY NOTES\n');
});

for (const [name, link] of [
  ['a linked agent file', (project) => symlink('../../note.md', join(project, '.claude/agents/mine.md'))],
  ['a client directory outside the project', (project) => symlink('/usr', join(project, '.vibe'))],
  ['skills outside the project', (project) => symlink('/usr', join(project, '.claude/skills'))],
  ['skills linked to another client', (project) => symlink('../.agents/skills', join(project, '.claude/skills'))],
]) {
  test(`${name} does not prevent the update and removal of other resources`, posixOnly, async (t) => {
    const { project, release, install, succeeds } = await catalog(t, {
      'skills/review/SKILL.md': entry,
      'agents/bot.md': agent,
    });
    await put(project, 'note.md', 'mine\n');
    await mkdir(join(project, '.claude/agents'), { recursive: true });
    await mkdir(join(project, '.agents/skills'), { recursive: true });
    await link(project);
    await install('skill', 'review');
    await install('agent', 'bot');
    await release({ 'skills/review/SKILL.md': `${entry}Two.\n`, 'agents/bot.md': `${agent}Two.\n` });
    await succeeds('update');
    assert.equal(await read(project, `${skill}/SKILL.md`), `${entry}Two.\n`);
    assert.equal(await read(project, '.github/agents/bot.agent.md'), `${agent}Two.\n`);
    await succeeds('uninstall', 'skill', 'review');
    await succeeds('uninstall', 'agent', 'bot');
    assert.equal(await exists(project, '.github/agents/bot.agent.md'), false);
    assert.equal(await read(project, 'note.md'), 'mine\n');
  });
}

test('files whose names are not ASCII are installed, updated, and removed', async (t) => {
  const accented = { 'skills/review/café.md': 'one\n', 'skills/review/日本/語.md': 'one\n' };
  const { project, release, install, succeeds } = await catalog(t, {
    'skills/review/SKILL.md': entry,
    ...accented,
    'agents/Été.md': agent,
  });
  await install('skill', 'review');
  await install('agent', 't');
  assert.equal(await read(project, `${skill}/café.md`), 'one\n');
  assert.equal(await read(project, `${skill}/日本/語.md`), 'one\n');
  await release({ 'skills/review/café.md': 'two\n', 'skills/review/日本/語.md': null });
  await succeeds('update', 'skill', 'review');
  assert.equal(await read(project, `${skill}/café.md`), 'two\n');
  assert.equal(await exists(project, `${skill}/日本`), false);
  await succeeds('uninstall', 'skill', 'review');
  assert.equal(await exists(project, skill), false);
});

test('a file with quotes in its name is installed', posixOnly, async (t) => {
  const { project, install } = await catalog(t, {
    'skills/review/SKILL.md': entry,
    'skills/review/say "hi"\t.md': 'hi\n',
  });
  await install('skill', 'review');
  assert.equal(await read(project, `${skill}/say "hi"\t.md`), 'hi\n');
});

// Git keeps both names, and the disk may not.
function moveInGit({ git, upstream }, from, to, contents) {
  git('config', 'core.ignorecase', 'false');
  git('config', 'core.precomposeunicode', 'false');
  return put(upstream, '../../blob', contents).then(() => {
    const blob = git('hash-object', '-w', join(upstream, '../../blob'));
    if (from) git('rm', '-q', '--cached', from);
    git('update-index', '--add', '--cacheinfo', `100644,${blob},${to}`);
    git('-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '--no-gpg-sign', '-qm', 'move');
  });
}

for (const [name, from, to] of [
  ['case of a file', 'Readme.md', 'README.md'],
  ['case of a directory', 'Docs/a.md', 'docs/a.md'],
  ['Unicode form of a file', 'caf\u00e9.md', 'cafe\u0301.md'],
]) {
  test(`update follows a change of the ${name}`, async (t) => {
    const context = await catalog(t, { 'skills/review/SKILL.md': entry, [`skills/review/${from}`]: 'one\n' });
    const { project, install, run, succeeds, recorded } = context;
    await install('skill', 'review');
    await moveInGit(context, `skills/review/${from}`, `skills/review/${to}`, 'two\n');
    await succeeds('catalog', 'refresh', '--all');

    await put(project, `${skill}/${from}`, 'mine\n');
    assert.equal((await run('update', 'skill', 'review')).status, 1);
    assert.equal(await read(project, `${skill}/${from}`), 'mine\n');
    await put(project, `${skill}/${from}`, 'one\n');

    await succeeds('update', 'skill', 'review');
    assert.equal(await read(project, `${skill}/${to}`), 'two\n');
    assert.deepEqual(await recorded(), [`${skill}/SKILL.md`, `${skill}/${to}`].sort());
    const names = await namesIn(join(project, skill));
    assert.ok(names.includes(to), names.join());
    assert.ok(!names.includes(from), names.join());
    await succeeds('check');
    await succeeds('uninstall', 'skill', 'review');
    assert.equal(await exists(project, skill), false);
  });
}

// On a disk that distinguishes the names, both files are installed.
for (const [difference, first, second] of [
  ['case of a file', 'README.md', 'Readme.md'],
  ['Unicode form of a file', 'caf\u00e9.md', 'cafe\u0301.md'],
  ['capital of a sharp s', 'stra\u00dfe.md', 'stra\u1e9ee.md'],
  ['case of a file and of a directory', 'Ref', 'ref/x.md'],
]) {
  test(`two files whose names only differ by the ${difference} are refused, unless the disk holds both`, async (t) => {
    const context = await catalog(t, { 'skills/review/SKILL.md': entry });
    const { project, install, run, succeeds, lock } = context;
    const names = [first, second];
    const shipsBoth = async () => {
      for (const name of names) await moveInGit(context, null, `skills/review/${name}`, `${name}\n`);
      await succeeds('catalog', 'refresh', '--all');
    };

    if (!(await areOnePlace(project, first, second))) {
      await shipsBoth();
      await install('skill', 'review');
      for (const name of names) assert.equal(await read(project, `${skill}/${name}`), `${name}\n`);
      await succeeds('check');
      await succeeds('uninstall', 'skill', 'review');
      assert.equal(await exists(project, skill), false);
      return;
    }

    const refuses = async (...args) => {
      const refused = await run(...args);
      assert.equal(refused.status, 1, args.join(' '));
      const message = args.includes('--json') ? JSON.parse(refused.out).errors[0].message : refused.err;
      for (const name of names) assert.ok(message.includes(`${skill}/${name}`), message);
    };
    const refusesEveryForm = async (operation) => {
      for (const force of [[], ['--force']])
        for (const form of [['--yes'], ['--dry-run'], ['--dry-run', '--json']])
          await refuses(operation, 'skill', 'review', ...form, ...force);
    };

    await install('skill', 'review');
    const before = [await namesIn(project), await lock()];
    await shipsBoth();
    await refusesEveryForm('update');
    await refuses('update', '--yes');
    assert.deepEqual([await namesIn(project), await lock()], before);

    await succeeds('uninstall', 'skill', 'review');
    const empty = [await namesIn(project), await lock()];
    await refusesEveryForm('install');
    assert.deepEqual([await namesIn(project), await lock()], empty);
  });
}

test('update refuses a file of the user whose name differs by its case from a new one', async (t) => {
  const { project, release, install, run } = await catalog(t, { 'skills/review/SKILL.md': entry });
  if (!(await areOnePlace(project, 'notes.md', 'NOTES.md')))
    return t.skip('This disk tells names apart by their case.');
  await install('skill', 'review');
  await put(project, `${skill}/notes.md`, 'mine\n');
  await release({ 'skills/review/NOTES.md': 'theirs\n' });
  const refused = await run('update', 'skill', 'review');
  assert.equal(refused.status, 1);
  assert.match(refused.err, /NOTES\.md/);
  assert.equal(await read(project, `${skill}/notes.md`), 'mine\n');
});

test('update brings a copy of an older revision up to date after another one was added', async (t) => {
  const { project, release, install, succeeds, lock, writeLock } = await catalog(t, {
    'skills/review/SKILL.md': entry,
  });
  await install('skill', 'review');
  // Kitia 5.3.3 only keeps the tree of a skill that it updated.
  const { sources } = await lock();
  delete sources.Team.skills.review.source_ref;
  await writeLock(sources);
  await release({ 'skills/review/SKILL.md': `${entry}Two.\n` });
  await install('skill', 'review', '--destination', 'claude');
  await succeeds('update', 'skill', 'review');
  assert.equal(await read(project, `${skill}/SKILL.md`), `${entry}Two.\n`);
  assert.match(await succeeds('update', 'skill', 'review'), /no files changed/);
});

for (const [name, before, after] of [
  ['a file becomes a directory', { ref: 'one\n' }, { ref: null, 'ref/x.md': 'two\n' }],
  ['a directory becomes a file', { 'ref/x.md': 'one\n', 'ref/deep/y.md': 'one\n' }, { ref: null, 'ref ': 'two\n' }],
]) {
  const shipped = (files) =>
    Object.fromEntries(Object.entries(files).map(([path, text]) => [`skills/review/${path}`, text]));
  test(`update applies it when ${name}, and never drops a file of the user`, posixOnly, async (t) => {
    const context = await catalog(t, { 'skills/review/SKILL.md': entry, ...shipped(before) });
    const { project, upstream, install, run, succeeds, publish, recorded, lock } = context;
    await install('skill', 'review');
    await publish(shipped(after));
    if (await exists(upstream, 'skills/review/ref ')) {
      await rename(join(upstream, 'skills/review/ref '), join(upstream, 'skills/review/ref'));
      context.commit();
    }
    await succeeds('catalog', 'refresh', '--all');
    const saved = await lock();

    if (before['ref/x.md']) {
      await put(project, `${skill}/ref/mine.md`, 'mine\n');
      for (const force of [[], ['--force']]) {
        const refused = await run('update', 'skill', 'review', ...force);
        assert.equal(refused.status, 1);
        assert.match(refused.err, /holds other files is in the place of \.agents\/skills\/review\/ref\./);
      }
      assert.equal(await read(project, `${skill}/ref/mine.md`), 'mine\n');
      assert.equal(await read(project, `${skill}/ref/x.md`), 'one\n');
      assert.equal(await read(project, `${skill}/ref/deep/y.md`), 'one\n');
      assert.deepEqual(await lock(), saved);
      await rm(join(project, skill, 'ref/mine.md'));
    }
    await succeeds('update', 'skill', 'review');
    const path = before['ref/x.md'] ? `${skill}/ref` : `${skill}/ref/x.md`;
    assert.equal(await read(project, path), 'two\n');
    assert.deepEqual(await recorded(), [`${skill}/SKILL.md`, path]);
    await succeeds('uninstall', 'skill', 'review');
    assert.equal(await exists(project, skill), false);
  });
}

test('a removal that fails restores everything, and says why', posixOnly, async (t) => {
  const { project, install, run, lock } = await catalog(t, {
    'skills/review/SKILL.md': entry,
    'skills/review/d/a.md': 'a\n',
  });
  await install('skill', 'review');
  const before = await lock();
  await chmod(join(project, skill, 'd'), 0o555);
  const failed = await run('uninstall', 'skill', 'review');
  await chmod(join(project, skill, 'd'), 0o755);
  assert.equal(failed.status, 1);
  assert.match(failed.err, /EACCES|EPERM/);
  assert.doesNotMatch(failed.err, /rollback was incomplete/);
  assert.equal(await read(project, `${skill}/SKILL.md`), entry);
  assert.equal(await read(project, `${skill}/d/a.md`), 'a\n');
  assert.deepEqual(await lock(), before);
});

test('an uninstall succeeds when the empty directory of the skill has to stay', posixOnly, async (t) => {
  const { project, install, run, lock } = await catalog(t, { 'skills/review/SKILL.md': entry });
  await install('skill', 'review');
  await chmod(join(project, '.agents/skills'), 0o555);
  const { status, err } = await run('uninstall', 'skill', 'review');
  await chmod(join(project, '.agents/skills'), 0o755);
  assert.equal(status, 0, err);
  assert.deepEqual((await lock()).sources, {});
  assert.equal(await exists(project, `${skill}/SKILL.md`), false);
});

test('a skill whose name cannot be recorded is refused before anything is written', async (t) => {
  const { project, run } = await catalog(t, {
    'skills/My Skill/SKILL.md': entry,
    'skills/constructor/SKILL.md': entry,
    [`skills/${'a'.repeat(65)}/SKILL.md`]: entry,
  });
  for (const id of ['My Skill', 'a'.repeat(65)]) {
    const refused = await run('install', 'skill', id, '--yes');
    assert.equal(refused.status, 1);
    assert.match(refused.err, /Unsupported resource identifier/);
  }
  assert.equal(await exists(project, '.agents'), false);
  assert.equal((await run('install', 'skill', 'constructor', '--yes')).status, 0);
  assert.ok(await exists(project, lockPath));
});

test('an executable bit that the user changed is not reset by an update', posixOnly, async (t) => {
  const { project, release, install, run } = await catalog(t, {
    'skills/review/SKILL.md': entry,
    'skills/review/run.sh': 'one\n',
  });
  await install('skill', 'review');
  await chmod(join(project, skill, 'run.sh'), 0o755);
  await release({ 'skills/review/run.sh': 'two\n' });
  const refused = await run('update', 'skill', 'review');
  assert.equal(refused.status, 1);
  assert.match(refused.err, /was modified: \.agents\/skills\/review\/run\.sh/);
  assert.equal(await read(project, `${skill}/run.sh`), 'one\n');
});

test('a linked skill directory is refused, also inside the project', posixOnly, async (t) => {
  const { project, install, run } = await catalog(t, { 'skills/review/SKILL.md': entry });
  await install('skill', 'review');
  await rename(join(project, skill), join(project, 'other'));
  await symlink('../../other', join(project, skill));
  for (const operation of ['update', 'uninstall']) {
    const refused = await run(operation, 'skill', 'review', '--force');
    assert.equal(refused.status, 1);
    assert.match(refused.err, /symbolic link/);
  }
  assert.equal(await read(project, 'other/SKILL.md'), entry);
});

test('files are not the catalog’s when its name now means another repository', async (t) => {
  const { project, succeeds, writeLock, git } = await catalog(t, {
    'skills/review/SKILL.md': entry,
    'skills/review/notes.md': 'theirs\n',
  });
  await put(project, `${skill}/SKILL.md`, entry);
  await put(project, `${skill}/notes.md`, 'theirs\n');
  // Installed from another repository, whose files are not known.
  await writeLock({
    Team: {
      skills: {
        review: {
          source_repository: 'acme/former',
          source_path: 'skills/review',
          source_ref: git('rev-parse', 'HEAD'),
          files: { [`${skill}/SKILL.md`]: record(entry), [`${skill}/notes.md`]: record('theirs\n') },
        },
      },
    },
  });
  await succeeds('uninstall', 'skill', 'review');
  assert.equal(await exists(project, `${skill}/SKILL.md`), false);
  assert.equal(await read(project, `${skill}/notes.md`), 'theirs\n');
});

test('hidden and ignored files of an older inventory are not checked as the skill’s', async (t) => {
  const { project, run, succeeds, writeLock } = await catalog(t, { 'skills/review/SKILL.md': entry });
  const files = { 'SKILL.md': entry, '.env': 'A=1\n', '.gitignore': 'cache\n', 'cache/x': 'x\n', 'kept.md': 'k\n' };
  for (const [path, contents] of Object.entries(files)) await put(project, `${skill}/${path}`, contents);
  await writeLock({
    Team: {
      skills: {
        review: {
          source_repository: 'acme/tools',
          source_path: 'skills/review',
          source_ref: 'f'.repeat(40),
          files: Object.fromEntries(Object.entries(files).map(([path, text]) => [`${skill}/${path}`, record(text)])),
        },
      },
    },
  });
  for (const path of ['.env', 'cache/x']) await put(project, `${skill}/${path}`, 'changed\n');
  assert.doesNotMatch((await run('check')).out, /LOCAL_MODIFICATIONS/);
  const out = await succeeds('uninstall', 'skill', 'review');
  for (const path of ['.env', 'cache/x', 'kept.md']) {
    assert.ok(out.includes(`Keep ${skill}/${path}`), out);
    assert.equal(await exists(project, `${skill}/${path}`), true);
  }
});

const notesRecord = (record, changes) => ({
  Team: {
    skills: {
      review: {
        source_repository: 'acme/tools',
        source_path: 'skills/review',
        files: { [`${skill}/SKILL.md`]: record(entry), [`${skill}/notes.md`]: record('MY NOTES\n') },
        ...changes,
      },
    },
  },
});

// Older copies that nothing can prove, with the notes of the user in their record.
for (const [name, changes] of [
  ['whose tree is gone', { installed_skill_trees: { [`${skill}/SKILL.md`]: 'e'.repeat(40) } }],
  ['without a tree nor a commit', {}],
]) {
  test(`a copy ${name} is not proven by the revision of a copy that is added`, async (t) => {
    for (const operation of ['uninstall', 'update']) {
      const { project, release, install, run, succeeds, writeLock } = await catalog(t, {
        'skills/review/SKILL.md': entry,
      });
      await put(project, `${skill}/SKILL.md`, entry);
      await put(project, `${skill}/notes.md`, 'MY NOTES\n');
      await writeLock(notesRecord(record, changes));
      await release({ 'skills/review/notes.md': 'theirs\n' });
      await install('skill', 'review', '--destination', 'claude');
      if (operation === 'uninstall') {
        assert.match(await succeeds('uninstall', 'skill', 'review'), /Keep \.agents\/skills\/review\/notes\.md/);
        assert.equal(await exists(project, `${skill}/SKILL.md`), false);
      } else {
        const refused = await run('update', 'skill', 'review');
        assert.equal(refused.status, 1);
        assert.match(refused.err, /already exists: \.agents\/skills\/review\/notes\.md/);
      }
      assert.equal(await read(project, `${skill}/notes.md`), 'MY NOTES\n');
    }
  });
}

test('a copy that is added does not prove the files of an earlier one', async (t) => {
  const { project, install, succeeds, writeLock, lock } = await catalog(t, { 'skills/review/SKILL.md': entry });
  await put(project, `${skill}/SKILL.md`, entry);
  await put(project, `${skill}/notes.md`, 'MY NOTES\n');
  await writeLock(notesRecord(record, { installed_skill_trees: { [`${skill}/SKILL.md`]: 'e'.repeat(40) } }));
  await install('skill', 'review', '--destination', 'claude');
  assert.deepEqual((await lock()).sources.Team.skills.review.verified_skill_copies, ['.claude/skills/review/SKILL.md']);
  await succeeds('uninstall', 'skill', 'review');
  assert.equal(await read(project, `${skill}/notes.md`), 'MY NOTES\n');
  assert.equal(await exists(project, '.claude/skills/review'), false);
});

// Names that are one file on a disk that ignores the case, or the Unicode form.
const renames = [
  ['case of a file', 'Readme.md', 'README.md'],
  ['case of a directory', 'Docs/a.md', 'docs/a.md'],
  ['Unicode form of a file', 'caf\u00e9.md', 'cafe\u0301.md'],
  ['Unicode form of a directory', 'caf\u00e9/a.md', 'cafe\u0301/a.md'],
];

// An update fails before the new files are in place, as one cannot be prepared, and then after, as an old one cannot be
// removed.
async function failsHalfway({ project, run }, check, ...options) {
  if (process.platform === 'win32') return;
  for (const directory of ['z', 'y']) {
    await chmod(join(project, skill, directory), 0o555);
    const failed = await run('update', 'skill', 'review', ...options);
    await chmod(join(project, skill, directory), 0o755);
    assert.match(failed.err, /EACCES|EPERM/);
    assert.doesNotMatch(failed.err, /rollback was incomplete/);
    await check();
  }
}

async function shipsNames(t, files) {
  const context = await catalog(t, {
    'skills/review/SKILL.md': entry,
    'skills/review/y/old.md': 'one\n',
    'skills/review/z/a.md': 'one\n',
  });
  const publishNames = async (changes, { dropsOld = false } = {}) => {
    if (dropsOld) context.git('rm', '-q', '--cached', 'skills/review/y/old.md');
    for (const [from, to, contents] of changes)
      await moveInGit(context, from && `skills/review/${from}`, `skills/review/${to}`, contents);
    await context.succeeds('catalog', 'refresh', '--all');
  };
  await publishNames(files.map((path) => [null, path, 'one\n']));
  await context.install('skill', 'review');
  const names = () => namesIn(join(context.project, skill), (item) => item.isFile());
  return { ...context, publishNames, names };
}

for (const [name, from, to] of renames) {
  test(`update writes a missing file under its new name after a change of the ${name}`, async (t) => {
    const { project, publishNames, succeeds, names } = await shipsNames(t, [from]);
    await rm(join(project, skill, from));
    await publishNames([[from, to, 'two\n']]);
    await succeeds('update', 'skill', 'review');
    assert.equal(await read(project, `${skill}/${to}`), 'two\n');
    assert.ok((await names()).includes(to));
    await succeeds('check');
  });

  test(`update --force finishes when the user already made the change of the ${name}`, async (t) => {
    for (const contents of ['one\n', 'MY EDITS\n']) {
      const { project, publishNames, run, succeeds } = await shipsNames(t, [from]);
      await rm(join(project, skill, from.split('/')[0]), { recursive: true });
      await put(project, `${skill}/${to}`, contents);
      await publishNames(
        [
          [from, to, 'two\n'],
          ['z/a.md', 'z/a.md', 'two\n'],
        ],
        { dropsOld: true },
      );
      const refused = await run('update', 'skill', 'review');
      assert.equal(refused.status, 1);
      assert.match(refused.err, /already exists|was modified/);
      assert.equal(await read(project, `${skill}/${to}`), contents);

      const isRestored = async () => assert.equal(await read(project, `${skill}/${to}`), contents);
      await failsHalfway({ project, run }, isRestored, '--force');
      await succeeds('update', 'skill', 'review', '--force');
      assert.equal(await read(project, `${skill}/${to}`), 'two\n');
      await succeeds('check');
      await succeeds('uninstall', 'skill', 'review');
      assert.equal(await exists(project, skill), false);
    }
  });

  test(`update follows a catalog that had both names and drops one, for the ${name}`, async (t) => {
    const { project, publishNames, run, succeeds, names, lock, writeLock } = await shipsNames(t, [from]);
    // Earlier versions installed both, also where they are one file.
    const { sources } = await lock();
    const { files } = sources.Team.skills.review;
    files[`${skill}/${to}`] = files[`${skill}/${from}`];
    await writeLock(sources);
    await put(project, `${skill}/${to}`, 'one\n');
    const before = await names();
    await publishNames(
      [
        [from, to, 'two\n'],
        ['z/a.md', 'z/a.md', 'two\n'],
      ],
      { dropsOld: true },
    );
    await failsHalfway({ project, run }, async () => {
      assert.deepEqual(await names(), before);
      assert.equal(await read(project, `${skill}/${from}`), 'one\n');
      assert.equal(await read(project, `${skill}/${to}`), 'one\n');
    });
    await succeeds('update', 'skill', 'review');
    assert.equal(await read(project, `${skill}/${to}`), 'two\n');
    await succeeds('check');
    await succeeds('uninstall', 'skill', 'review');
    assert.equal(await exists(project, skill), false);
  });

  test(`a failed update takes back the change of the ${name}, and can be repeated`, posixOnly, async (t) => {
    const { project, publishNames, run, succeeds, names, lock } = await shipsNames(t, [from]);
    const before = [await names(), await lock()];
    await chmod(join(project, skill, 'SKILL.md'), 0o666);
    await publishNames(
      [
        [from, to, 'two\n'],
        ['z/a.md', 'z/a.md', 'two\n'],
      ],
      { dropsOld: true },
    );
    await failsHalfway({ project, run }, async () => {
      assert.deepEqual([await names(), await lock()], before);
      assert.equal(await read(project, `${skill}/${from}`), 'one\n');
      assert.equal((await stat(join(project, skill, 'SKILL.md'))).mode & 0o777, 0o666);
    });
    await succeeds('update', 'skill', 'review');
    assert.equal(await read(project, `${skill}/${to}`), 'two\n');
    assert.ok((await names()).includes(to));
  });
}

for (const [from, to] of [
  ['ref', 'ref/x.md'],
  ['ref/x.md', 'ref'],
  ['Ref', 'ref/x.md'],
  ['Ref/x.md', 'ref'],
  ['caf\u00e9', 'cafe\u0301/x.md'],
]) {
  test(
    `update from ${JSON.stringify(from)} to ${JSON.stringify(to)} is applied, or taken back whole`,
    posixOnly,
    async (t) => {
      const { project, publishNames, run, succeeds, names, recorded } = await shipsNames(t, [from]);
      const before = await names();
      await publishNames(
        [
          [from, to, 'two\n'],
          ['z/a.md', 'z/a.md', 'two\n'],
        ],
        { dropsOld: true },
      );
      await failsHalfway({ project, run }, async () => {
        assert.deepEqual(await names(), before);
        assert.equal(await read(project, `${skill}/${from}`), 'one\n');
      });
      await succeeds('update', 'skill', 'review');
      assert.equal(await read(project, `${skill}/${to}`), 'two\n');
      assert.ok((await recorded()).includes(`${skill}/${to}`));
      await succeeds('check');
    },
  );
}

test('an agent of another repository is not replaced without --force, also without a commit', async (t) => {
  const { project, run, writeLock, install } = await catalog(t, { 'agents/bot.md': agent });
  const path = '.github/agents/bot.agent.md';
  const theirs = `${agent}From elsewhere.\n`;
  await put(project, path, theirs);
  await writeLock({
    Team: {
      agents: {
        bot: { source_repository: 'acme/former', source_path: 'agents/bot.md', files: { [path]: record(theirs) } },
      },
    },
  });
  const refused = await run('install', 'agent', 'bot', '--yes');
  assert.equal(refused.status, 1);
  assert.match(refused.err, /already exists: \.github\/agents\/bot\.agent\.md/);
  assert.equal(await read(project, path), theirs);
  await install('agent', 'bot', '--force');
  assert.equal(await read(project, path), agent);
});

test('a skill of another repository is refused, also with --force', async (t) => {
  const { project, run, writeLock, lock } = await catalog(t, { 'skills/review/SKILL.md': entry });
  await put(project, `${skill}/SKILL.md`, 'theirs\n');
  await writeLock({
    Team: {
      skills: {
        review: {
          source_repository: 'acme/former',
          source_path: 'skills/review',
          files: { [`${skill}/SKILL.md`]: record('theirs\n') },
        },
      },
    },
  });
  const before = await lock();
  const refused = await run('install', 'skill', 'review', '--force', '--yes');
  assert.equal(refused.status, 1);
  assert.match(refused.err, /different source provenance/);
  assert.equal(await read(project, `${skill}/SKILL.md`), 'theirs\n');
  assert.deepEqual(await lock(), before);
});

for (const [link, target, destination] of [
  ['.agents/skills', '../.git', 'standard'],
  ['.claude/skills', '../.git', 'claude'],
  ['.claude', '.git/modules', 'claude'],
  // The same directory, on a disk that ignores the case.
  ['.claude/skills', '../.GIT', 'claude'],
]) {
  test(`nothing is installed through ${link} linked to ${target}`, posixOnly, async (t) => {
    const context = await catalog(t, { 'skills/hooks/SKILL.md': entry });
    const { project, upstream, commit, succeeds, run } = context;
    await put(upstream, 'skills/hooks/pre-commit', '#!/bin/sh\n', 0o755);
    commit();
    await succeeds('catalog', 'refresh', '--all');
    const directory = /\.git/i.exec(target)[0];
    await mkdir(join(project, directory, 'modules'), { recursive: true });
    await mkdir(dirname(join(project, link)), { recursive: true });
    await symlink(target, join(project, link));
    for (const force of [[], ['--force']]) {
      const refused = await run('install', 'skill', 'hooks', '--destination', destination, ...force, '--yes');
      assert.equal(refused.status, 1);
      assert.match(refused.err, /Git directory.*\.(?:agents|claude)\/skills\/hooks/);
    }
    assert.deepEqual(await readdir(join(project, directory), { recursive: true }), ['modules']);
  });
}
