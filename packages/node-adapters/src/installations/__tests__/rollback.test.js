import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs, { link, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { createStandaloneInstallations } from '../index.js';

const skill = '.agents/skills/review';
const lockPath = '.agents/kitia-lock.json';
const [composed, decomposed] = ['caf\u00e9', 'cafe\u0301'];

const resource = {
  catalog: 'Team',
  kind: 'skill',
  id: 'review',
  sourceRepository: 'acme/tools',
  sourceRef: '1'.repeat(40),
  path: 'skills/review',
  entry: 'SKILL.md',
  destinations: ['standard'],
};

function installations(ref, paths, contents) {
  const files = ['SKILL.md', ...paths].map((path) => ({ path: `skills/review/${path}`, contents }));
  const audit = { complete: true, findings: [] };
  return createStandaloneInstallations({
    source: { latest: async () => ({ ref }), inspect: async () => ({ ref, files, audit }) },
  });
}

async function put(root, path, contents) {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), contents);
}

// Every name, text and permission.
async function snapshot(root) {
  const state = {};
  for (const item of await readdir(root, { recursive: true, withFileTypes: true })) {
    const path = join(item.parentPath, item.name);
    const mode = item.isFile() && (await stat(path)).mode;
    state[path.slice(root.length)] = item.isFile() ? [mode, await readFile(path, 'utf8')] : 'directory';
  }
  return state;
}

// Makes the change number `position` of the files fail, once. Returns whether it was reached.
async function withFailureAt(position, operation) {
  let count = 0;
  const originals = {};
  for (const name of ['chmod', 'mkdir', 'rename', 'rm', 'writeFile']) {
    originals[name] = fs[name];
    fs[name] = async (...parameters) => {
      const isFile = parameters.some((path) => /[\\/]skills[\\/]review|kitia-lock\.json/.test(path));
      if (isFile && ++count === position) throw Object.assign(new Error('injected failure'), { code: 'EPERM' });
      return originals[name](...parameters);
    };
  }
  syncBuiltinESMExports();
  try {
    await operation();
  } finally {
    Object.assign(fs, originals);
    syncBuiltinESMExports();
  }
  return count >= position;
}

// As an installation writes it, and as earlier versions did also for names that are one file on this disk.
function recordShipped(root, shipped) {
  const recorded = { sha256: createHash('sha256').update('one').digest('hex'), executable: false };
  const record = {
    source_repository: resource.sourceRepository,
    source_path: resource.path,
    source_ref: resource.sourceRef,
    verified_skill_copies: [`${skill}/SKILL.md`],
    files: Object.fromEntries(['SKILL.md', ...shipped].map((path) => [`${skill}/${path}`, recorded])),
  };
  const sources = { Team: { skills: { review: record } } };
  return put(root, lockPath, JSON.stringify({ lock_version: 1, catalog: 'grasdouble/Kitia', sources }));
}

async function prepare(root, operation, { shipped, disk, links = [] }) {
  if (operation === 'update') {
    await put(root, `${skill}/SKILL.md`, 'one');
    await recordShipped(root, shipped);
  }
  for (const path of disk) await put(root, `${skill}/${path}`, `MY ${path}`);
  for (const [from, to] of links) await link(join(root, skill, from), join(root, skill, to));
}

async function failsEverywhere(operation, names) {
  for (let position = 1; ; position += 1) {
    const root = await mkdtemp(join(tmpdir(), 'kitia-rollback-'));
    try {
      await prepare(root, operation, names);
      const before = await snapshot(root);
      const request = { root, scope: 'project', resource: { ...resource, sourceRef: '2'.repeat(40) }, force: true };
      const next = installations('2'.repeat(40), names.next, 'two');
      const reached = await withFailureAt(position, () => next[operation](request)).catch((error) => error);
      if (reached === false) {
        assert.ok(position > names.next.length);
        for (const path of names.next) assert.equal(await readFile(join(root, skill, path), 'utf8'), 'two');
        return;
      }
      assert.match(reached.message, /^injected failure$/, `position ${position}`);
      assert.deepEqual(await snapshot(root), before, `position ${position}`);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
}

// Names that are one file on a disk that ignores the case or the Unicode form, with others written between them.
const aliases = {
  'case of a file': ['README.md', 'Rb.md', 'Readme.md', 'a.md', 'readme.md'],
  'case of a directory': ['DOCS/a.md', 'Da/a.md', 'Docs/a.md', 'a.md', 'docs/a.md'],
  'Unicode form of a file': [`${decomposed}.md`, 'b.md', `${composed}.md`, 'c.md', `${composed.toUpperCase()}.md`],
  'Unicode form of a directory': [
    `${decomposed}/a.md`,
    'b.md',
    `${composed}/a.md`,
    'c.md',
    `${composed.toUpperCase()}/a.md`,
  ],
};

for (const [name, shipped] of Object.entries(aliases)) {
  const [first, between, second, , third] = shipped;
  test(`install loses nothing, wherever it fails, when a name only differs by the ${name}`, async () => {
    for (const disk of [first, second, third])
      for (const next of [first, third])
        await failsEverywhere('install', { shipped, next: [next, between], disk: [disk, between] });
  });

  test(`update loses nothing, wherever it fails, when it drops names that only differ by the ${name}`, async () => {
    for (const disk of [first, second, third])
      for (const next of [
        [first, between],
        [between, third],
      ])
        await failsEverywhere('update', { shipped, next, disk: [disk, between] });
  });
}

test('update loses nothing, wherever it fails, when a file becomes a directory or the reverse', async () => {
  for (const [from, to] of [
    ['ref', 'ref/x.md'],
    ['ref/x.md', 'ref'],
    ['Ref', 'ref/x.md'],
    ['Ref/x.md', 'ref'],
    [composed, `${decomposed}/x.md`],
  ])
    await failsEverywhere('update', { shipped: [from, 'a.md'], next: ['a.md', to, 'z.md'], disk: [from, 'a.md'] });
});

test('hard links are files of their own, wherever an operation fails', async () => {
  const shipped = ['a.md', 'b.md', 'd/c.md'];
  // One link is not shipped, and one name is written as the disk does not have it.
  const links = [
    ['a.md', 'd/c.md'],
    ['a.md', 'Mine.md'],
  ];
  for (const next of [shipped, ['b.md', 'd/c.md'], ['A.md', 'b.md', 'd/C.md']]) {
    await failsEverywhere('update', { shipped, next, disk: ['a.md', 'b.md', 'd/x.md'], links });
    await failsEverywhere('install', { shipped, next, disk: ['a.md', 'b.md', 'd/x.md'], links });
  }
});
