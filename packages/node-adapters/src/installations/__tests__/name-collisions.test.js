import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fsSync, { readdirSync } from 'node:fs';
import fs, { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import test from 'node:test';

import { createStandaloneInstallations } from '../index.js';

const [composed, decomposed] = ['caf\u00e9.md', 'cafe\u0301.md'];
const lockPath = '.agents/kitia-lock.json';
const skill = '.agents/skills/review';
const refs = ['1'.repeat(40), '2'.repeat(40)];

const folded = (name) => name.normalize('NFC').toLowerCase();

// As the real disk lists them, also while `readdirSync` stands for another one.
const listNames = readdirSync;

function namesIn(directory) {
  try {
    return listNames(directory);
  } catch {
    return [];
  }
}

// The same disks on every system: each gives a path the name under which the real disk keeps it. The one that ignores
// the case and the Unicode form keeps the name that a file was created with, as those of macOS and Windows do.
const disks = {
  ignoring: (root, path) =>
    path
      .split(/[\\/]/)
      .reduce(
        (directory, part) =>
          join(directory, namesIn(directory).find((name) => part && folded(name) === folded(part)) ?? part),
        root,
      ),
  // Where a backslash is a separator too, so that a name can lead elsewhere.
  separating: (root, path) => resolve(root + path.replaceAll('\\', '/')),
  distinguishing: (root, path) =>
    root + path.replace(/[A-Z]|[^\0-\x7f]/gu, (character) => `~${character.codePointAt(0).toString(16)}~`),
};

const pairs = {
  'the case of a file': ['README.md', 'Readme.md'],
  'the Unicode form of a file': [composed, decomposed],
  'the capital of a sharp s': ['stra\u00dfe.md', 'stra\u1e9ee.md'],
  'the case of a directory and of its file': ['Docs/a.md', 'docs/A.md'],
  'the case of a file and of a directory': ['Ref', 'ref/x.md'],
  'the case of a directory and of a file': ['Ref/x.md', 'ref'],
};

const methods = [
  [fs, ['chmod', 'lstat', 'mkdir', 'readFile', 'readdir', 'realpath', 'rename', 'rm', 'rmdir', 'stat', 'writeFile']],
  [fsSync, ['mkdirSync', 'readFileSync', 'readdirSync', 'rmSync', 'statSync', 'writeFileSync']],
];

async function onDisk(t, name) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'kitia-names-')));
  const place = (value) =>
    typeof value === 'string' && value.startsWith(root) ? disks[name](root, value.slice(root.length)) : value;
  const originals = methods.map(([module, names]) => [
    module,
    Object.fromEntries(names.map((key) => [key, module[key]])),
  ]);
  for (const [module, functions] of originals)
    for (const [key, original] of Object.entries(functions))
      module[key] = (...parameters) => original(...parameters.map(place));
  syncBuiltinESMExports();
  t.after(async () => {
    for (const [module, functions] of originals) Object.assign(module, functions);
    syncBuiltinESMExports();
    await rm(root, { recursive: true, force: true });
  });
  return root;
}

async function put(root, path, contents) {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), contents);
}

const read = (root, path) => readFile(join(root, path), 'utf8');

async function snapshot(root) {
  const state = {};
  for (const item of await readdir(root, { recursive: true, withFileTypes: true })) {
    const path = join(item.parentPath, item.name);
    state[path.slice(root.length).replaceAll(sep, '/')] = item.isFile() ? await readFile(path, 'utf8') : 'directory';
  }
  return state;
}

// `revision` is the number of the one that the catalog has, whose files hold their own name.
function catalog(root, revision, names, { scope = 'project', destinations = ['standard'] } = {}) {
  const ref = refs[revision];
  const files = ['SKILL.md', ...names].map((name) => ({
    path: `skills/review/${name}`,
    contents: `${revision} ${name}`,
  }));
  const installations = createStandaloneInstallations({
    source: {
      latest: async () => ({ ref }),
      inspect: async () => ({ ref, files, audit: { complete: true, findings: [] } }),
    },
  });
  const resource = {
    catalog: 'Team',
    kind: 'skill',
    id: 'review',
    sourceRepository: 'acme/tools',
    sourceRef: ref,
    path: 'skills/review',
    entry: 'SKILL.md',
    destinations,
  };
  return { installations, request: { root, scope, resource } };
}

const run = ({ installations, request }, operation, options) => installations[operation]({ ...request, ...options });

// What Kitia left before it refused the pairs: both names in the lock, and the content of the last one on the disk.
async function installLossy(root, names) {
  const files = {};
  for (const name of ['SKILL.md', ...names]) {
    const contents = `0 ${name}`;
    await put(root, `${skill}/${name}`, contents);
    files[`${skill}/${name}`] = { sha256: createHash('sha256').update(contents).digest('hex'), executable: false };
  }
  const record = {
    source_repository: 'acme/tools',
    source_path: 'skills/review',
    source_ref: refs[0],
    verified_skill_copies: [`${skill}/SKILL.md`],
    files,
  };
  const sources = { Team: { skills: { review: record } } };
  await put(root, lockPath, JSON.stringify({ lock_version: 1, catalog: 'grasdouble/Kitia', sources }));
}

for (const [difference, names] of Object.entries(pairs)) {
  const namesBoth = (directory) => (error) => {
    for (const name of names) assert.ok(error.message.includes(`${directory}/review/${name}`), error.message);
    // A conflict would offer to force it.
    assert.notEqual(error.code, 'LOCAL_CONFLICT');
    return true;
  };

  for (const [scope, destination, directory] of [
    ['project', 'standard', '.agents/skills'],
    ['user', 'copilot', '.copilot/skills'],
  ]) {
    test(`a ${scope} install refuses names that only differ by ${difference}, before it writes`, async (t) => {
      const root = await onDisk(t, 'ignoring');
      await put(root, 'mine.md', 'mine');
      const before = await snapshot(root);
      const refused = catalog(root, 0, names, { scope, destinations: [destination] });
      for (const force of [false, true]) {
        await assert.rejects(run(refused, 'review', { operation: 'install', force }), namesBoth(directory));
        await assert.rejects(run(refused, 'install', { force }), namesBoth(directory));
      }
      assert.deepEqual(await snapshot(root), before);
    });
  }

  test(`an update refuses names that only differ by ${difference}, and keeps the skill`, async (t) => {
    const root = await onDisk(t, 'ignoring');
    await run(catalog(root, 0, ['a.md']), 'install');
    const before = await snapshot(root);
    for (const force of [false, true]) {
      const refused = catalog(root, 1, ['a.md', ...names]);
      await assert.rejects(run(refused, 'review', { operation: 'update', force }), namesBoth('.agents/skills'));
      await assert.rejects(run(refused, 'update', { force }), namesBoth('.agents/skills'));
    }
    assert.deepEqual(await snapshot(root), before);
  });

  test(`a disk that distinguishes ${difference} keeps both files`, async (t) => {
    const root = await onDisk(t, 'distinguishing');
    await run(catalog(root, 0, names), 'install');
    for (const name of names) assert.equal(await read(root, `${skill}/${name}`), `0 ${name}`);
    await run(catalog(root, 1, names), 'update');
    for (const name of names) assert.equal(await read(root, `${skill}/${name}`), `1 ${name}`);
    await run(catalog(root, 1, names), 'uninstall');
    assert.deepEqual(Object.keys(await snapshot(root)), ['/.agents', '/.agents/kitia-lock.json', '/.agents/skills']);
  });
}

test('directories that only differ by their case are merged when no file is lost', async (t) => {
  const root = await onDisk(t, 'ignoring');
  const names = ['Docs/a.md', 'docs/b.md'];
  await run(catalog(root, 0, names), 'install');
  for (const name of names) assert.equal(await read(root, `${skill}/${name}`), `0 ${name}`);
  await run(catalog(root, 1, names), 'update');
  for (const name of names) assert.equal(await read(root, `${skill}/${name}`), `1 ${name}`);
});

test('a file that has the name of none of its entries in the lock is updated and removed once', async (t) => {
  const root = await onDisk(t, 'ignoring');
  // The first file names the directory.
  const names = ['Docs/0.md', 'docs/a.md', 'docs/A.md'];
  for (const kept of names.slice(1)) {
    await installLossy(root, names);
    assert.deepEqual(await readdir(join(root, skill)), ['Docs', 'SKILL.md']);
    await run(catalog(root, 1, [names[0], kept]), 'update');
    assert.equal(await read(root, `${skill}/${kept}`), `1 ${kept}`);
    await run(catalog(root, 1, [names[0], kept]), 'uninstall');
    assert.deepEqual(await readdir(join(root, '.agents/skills')), []);
  }
});

for (const difference of ['the case of a file', 'the Unicode form of a file', 'the capital of a sharp s']) {
  const names = pairs[difference];
  test(`a skill installed with names that only differ by ${difference} can still be updated and removed`, async (t) => {
    const root = await onDisk(t, 'ignoring');
    for (const kept of names) {
      await installLossy(root, names);
      await put(root, `${skill}/mine.md`, 'mine');
      await run(catalog(root, 1, [kept]), 'update');
      assert.equal(await read(root, `${skill}/${kept}`), `1 ${kept}`);
      const { files } = JSON.parse(await read(root, lockPath)).sources.Team.skills.review;
      assert.deepEqual(Object.keys(files).sort(), [`${skill}/SKILL.md`, `${skill}/${kept}`].sort());
      await run(catalog(root, 1, [kept]), 'uninstall');
      assert.deepEqual(await readdir(join(root, skill)), ['mine.md']);
    }

    await installLossy(root, names);
    await run(catalog(root, 0, names), 'uninstall');
    assert.deepEqual(await readdir(join(root, skill)), ['mine.md']);
  });

  test(`a change of the user to a skill with names that only differ by ${difference} is kept`, async (t) => {
    const root = await onDisk(t, 'ignoring');
    await installLossy(root, names);
    await put(root, `${skill}/${names[0]}`, 'mine');
    await assert.rejects(run(catalog(root, 1, [names[0]]), 'update'), /was modified/);
    await assert.rejects(run(catalog(root, 1, [names[0]]), 'uninstall'), /was modified/);
    assert.equal(await read(root, `${skill}/${names[0]}`), 'mine');
  });

  test(`a file of the user whose name only differs by ${difference} is not replaced`, async (t) => {
    const root = await onDisk(t, 'ignoring');
    const [shipped, mine] = names;
    await put(root, `${skill}/${mine}`, 'mine');
    await assert.rejects(run(catalog(root, 0, [shipped]), 'install'), { code: 'LOCAL_CONFLICT' });
    assert.equal(await read(root, `${skill}/${mine}`), 'mine');
    await rm(join(root, skill), { recursive: true });
    await run(catalog(root, 0, []), 'install');
    await put(root, `${skill}/${mine}`, 'mine');
    await assert.rejects(run(catalog(root, 1, [shipped]), 'update'), { code: 'LOCAL_CONFLICT' });
    assert.equal(await read(root, `${skill}/${mine}`), 'mine');
  });
}

test('names that lead elsewhere are refused before they are tried', async (t) => {
  const root = await onDisk(t, 'separating');
  const project = join(root, 'project');
  await mkdir(project);
  await mkdir(join(root, 'outside'));
  const before = await snapshot(root);
  for (const names of [
    ['x\\..\\..\\..\\outside\\EVIL.md', 'x\\..\\..\\..\\outside\\evil.md'],
    ['C:EVIL.md', 'C:evil.md'],
  ])
    for (const operation of ['review', 'install'])
      await assert.rejects(
        run(catalog(project, 0, names), operation, operation === 'review' ? { operation: 'install' } : {}),
        /Unsafe installation path/,
      );
  assert.deepEqual(await snapshot(root), before);
});

const withoutPermissions = process.platform === 'win32' || process.getuid?.() === 0;

test('a directory that cannot be written says what was checked there', { skip: withoutPermissions }, async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'kitia-names-')));
  t.after(async () => {
    await chmod(root, 0o755);
    await rm(root, { recursive: true, force: true });
  });
  await chmod(root, 0o555);
  const checked = run(catalog(root, 0, pairs['the case of a file']), 'review', { operation: 'install' });
  await assert.rejects(checked, (error) => {
    assert.match(error.message, /Cannot check whether this disk can hold .*README\.md.*Readme\.md.*EACCES/);
    assert.equal(error.code, 'EACCES');
    return true;
  });
});

// macOS lists the names of an exFAT disk in their decomposed form, and only removes a file by the one it was written with.
test('the check leaves nothing on a disk that does not remove a file by its listed name', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'kitia-names-')));
  const { rmSync } = fsSync;
  const restore = () => {
    fsSync.rmSync = rmSync;
    syncBuiltinESMExports();
  };
  t.after(async () => {
    restore();
    await rm(root, { recursive: true, force: true });
  });
  fsSync.rmSync = (path, options) => {
    if (options?.recursive && namesIn(path).some((name) => name.includes('caf')))
      throw Object.assign(new Error('directory not empty'), { code: 'ENOTEMPTY' });
    return rmSync(path, options);
  };
  syncBuiltinESMExports();
  for (const names of [
    [composed, decomposed],
    [`${composed}/a.md`, `${decomposed}/a.md`],
  ]) {
    await run(catalog(root, 0, names), 'review', { operation: 'install' }).catch((error) =>
      assert.match(error.message, /This disk cannot hold both/),
    );
    assert.deepEqual(await readdir(root), []);
  }
});

test('the files that macOS adds beside others do not hide which names collide', async (t) => {
  const root = await onDisk(t, 'ignoring');
  const { writeFileSync } = fsSync;
  fsSync.writeFileSync = (path, ...parameters) => {
    writeFileSync(path, ...parameters);
    writeFileSync(join(dirname(path), '._added'), 'not a name');
  };
  syncBuiltinESMExports();
  const names = ['Ref/x.md', 'ref'];
  await assert.rejects(run(catalog(root, 0, names), 'review', { operation: 'install' }), /This disk cannot hold both/);
  assert.deepEqual(await readdir(root), []);
});

test('a renamed file is still a change of the user on a disk that distinguishes the names', async (t) => {
  const root = await onDisk(t, 'distinguishing');
  const [first, second] = pairs['the case of a file'];
  await run(catalog(root, 0, [first, second]), 'install');
  await rm(join(root, skill, second));
  await put(root, `${skill}/${first}`, `0 ${second}`);
  await assert.rejects(run(catalog(root, 1, [first]), 'uninstall'), /was modified/);
  assert.equal(await read(root, `${skill}/${first}`), `0 ${second}`);
});
