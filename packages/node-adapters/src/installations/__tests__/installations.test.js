import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, writeFileSync } from 'node:fs';
import { chmod, mkdtemp, mkdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

import {
  applyReviewedUpdate,
  removeReviewedFiles,
  reviewRemoval,
  reviewUpdate,
} from '@grasdouble/kitia-application/installations';

import { createSourceInspection } from '../../source-inspection/index.js';
import { createInstallationFiles, createStandaloneInstallations } from '../index.js';

const exec = promisify(execFile);
const refOne = '1'.repeat(40);
const refTwo = '2'.repeat(40);

test('standalone agent lifecycle follows pinned I5 records and lock ownership', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'kitia-install-source-'));
  const root = await mkdtemp(join(tmpdir(), 'kitia-install-project-'));
  const target = join(root, '.github', 'agents', 'reviewer.agent.md');
  const unrelated = join(root, '.github', 'agents', 'notes.txt');

  try {
    await exec('git', ['init', '-q', repository]);
    await exec('git', ['-C', repository, 'config', 'user.email', 'test@example.com']);
    await exec('git', ['-C', repository, 'config', 'user.name', 'Test']);
    await mkdir(join(repository, 'agents', 'reviewer'), { recursive: true });
    await writeFile(join(repository, 'agents', 'reviewer', 'reviewer.md'), 'version one\n');
    await exec('git', ['-C', repository, 'add', '.']);
    await exec('git', ['-C', repository, 'commit', '-qm', 'one']);
    const firstRef = (await exec('git', ['-C', repository, 'rev-parse', 'HEAD'])).stdout.trim();
    const resource = {
      catalog: 'Team',
      kind: 'agent',
      id: 'reviewer',
      sourceRepository: 'example/team',
      sourceRef: firstRef,
      path: 'agents/reviewer',
      entry: 'reviewer.md',
      destinations: ['copilot'],
    };
    const lifecycle = createStandaloneInstallations({ source: createSourceInspection({ repositoryRoot: repository }) });
    await lifecycle.install({ root, resource, scope: 'project' });
    assert.equal(await readFile(target, 'utf8'), 'version one\n');
    const operationLock = join(root, '.kitia-operation.lock');
    await assert.rejects(readFile(operationLock), { code: 'ENOENT' });
    await writeFile(operationLock, 'stale operation');
    await assert.rejects(lifecycle.update({ root, resource, scope: 'project' }), /operation lock exists/);
    assert.equal(await readFile(target, 'utf8'), 'version one\n');
    await rm(operationLock);
    const lockPath = join(root, '.agents', 'kitia-lock.json');
    let lock = JSON.parse(await readFile(lockPath, 'utf8'));
    let fingerprint = lock.sources.Team.agents.reviewer.files['.github/agents/reviewer.agent.md'].sha256;
    assert.equal(fingerprint, createHash('sha256').update('version one\n').digest('hex'));

    await writeFile(join(repository, 'agents', 'reviewer', 'reviewer.md'), 'version two\n');
    await exec('git', ['-C', repository, 'add', '.']);
    await exec('git', ['-C', repository, 'commit', '-qm', 'two']);
    const secondRef = (await exec('git', ['-C', repository, 'rev-parse', 'HEAD'])).stdout.trim();
    const updated = { ...resource, sourceRef: secondRef };
    await writeFile(unrelated, 'user-owned\\n');
    await lifecycle.update({ root, resource: updated, scope: 'project' });
    assert.equal(await readFile(target, 'utf8'), 'version two\n');
    lock = JSON.parse(await readFile(lockPath, 'utf8'));
    assert.equal(
      lock.sources.Team.agents.reviewer.files['.github/agents/reviewer.agent.md'].sha256,
      createHash('sha256').update('version two\n').digest('hex'),
    );
    await lifecycle.uninstall({ root, resource: updated, scope: 'project' });
    await assert.rejects(readFile(target));
    assert.equal(await readFile(unrelated, 'utf8'), 'user-owned\\n');
  } finally {
    await Promise.all([rm(repository, { recursive: true, force: true }), rm(root, { recursive: true, force: true })]);
  }
});
test(
  'standalone update restores destination bytes, modes, and inventory when lock publication fails',
  { skip: process.platform === 'win32' },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'kitia-transaction-rollback-'));
    const resource = {
      catalog: 'Team',
      kind: 'skill',
      id: 'review',
      sourceRepository: 'example/team',
      sourceRef: refOne,
      path: 'skills/review',
      entry: 'SKILL.md',
    };
    const source = {
      async latest() {
        return { ref: refTwo };
      },
      async inspect(_resource, ref) {
        return {
          ref,
          files:
            ref === refOne
              ? [
                  { path: 'skills/review/SKILL.md', contents: 'version one\n', executable: true },
                  { path: 'skills/review/notes.md', contents: 'notes one\n' },
                  { path: 'skills/review/obsolete.md', contents: 'obsolete bytes\n' },
                ]
              : [
                  { path: 'skills/review/SKILL.md', contents: 'version two\n', executable: false },
                  { path: 'skills/review/notes.md', contents: 'notes two\n' },
                ],
        };
      },
    };
    const lifecycle = createStandaloneInstallations({ source });
    const entry = join(root, '.agents', 'skills', 'review', 'SKILL.md');
    const companion = join(root, '.agents', 'skills', 'review', 'notes.md');
    const obsolete = join(root, '.agents', 'skills', 'review', 'obsolete.md');
    const lockPath = join(root, '.agents', 'kitia-lock.json');

    try {
      await lifecycle.install({ root, resource, scope: 'project' });
      const oldEntry = await readFile(entry);
      const oldEntryMode = (await stat(entry)).mode & 0o7777;
      const oldCompanion = await readFile(companion);
      const oldObsolete = await readFile(obsolete);
      const oldLock = await readFile(lockPath);
      const failingLifecycle = createStandaloneInstallations({
        source,
        async publishLock(temporary, target) {
          assert.equal(await readFile(entry, 'utf8'), 'version two\n');
          assert.deepEqual(await readFile(target), oldLock);
          assert.ok((await readFile(temporary, 'utf8')).includes(refTwo));
          throw new Error('injected inventory publication failure');
        },
      });

      await assert.rejects(
        failingLifecycle.update({ root, resource, scope: 'project' }),
        /injected inventory publication failure/,
      );
      assert.deepEqual(await readFile(entry), oldEntry);
      assert.equal((await stat(entry)).mode & 0o7777, oldEntryMode);
      assert.deepEqual(await readFile(companion), oldCompanion);
      assert.deepEqual(await readFile(obsolete), oldObsolete);
      assert.deepEqual(await readFile(lockPath), oldLock);
      await assert.rejects(readFile(join(root, '.kitia-operation.lock')), { code: 'ENOENT' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

test('reviewed catalog agent update refuses a changed file and preserves bytes before apply', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-reviewed-agent-'));
  const target = join(root, '.github', 'agents', 'reviewer.agent.md');
  const source = {
    async inspect(_resource, ref) {
      return {
        ref,
        files: [{ path: 'agents/reviewer/reviewer.md', contents: ref === refOne ? 'version one' : 'version two' }],
      };
    },
  };
  const lifecycle = createStandaloneInstallations({ source });
  const resource = {
    catalog: 'Team',
    kind: 'agent',
    id: 'reviewer',
    sourceRepository: 'example/team',
    sourceRef: refOne,
    path: 'agents/reviewer',
    entry: 'reviewer.md',
    destinations: ['copilot'],
  };

  try {
    await lifecycle.install({ root, resource, scope: 'project' });
    const review = await lifecycle.review({
      operation: 'update',
      root,
      resource: { ...resource, sourceRef: refTwo },
      scope: 'project',
    });
    await writeFile(target, 'changed after review');

    await assert.rejects(lifecycle.applyReview(review), /changed since review/);
    assert.equal(await readFile(target, 'utf8'), 'changed after review');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test(
  'reviewed update refuses changed executable permissions without changing file bytes',
  { skip: process.platform === 'win32' },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'kitia-reviewed-mode-'));
    const target = join(root, '.agents', 'skills', 'formatter', 'SKILL.md');
    const resource = {
      catalog: 'Team',
      kind: 'skill',
      id: 'formatter',
      sourceRepository: 'example/team',
      sourceRef: refOne,
      path: 'skills/formatter',
      entry: 'SKILL.md',
    };
    const source = {
      async inspect(_resource, ref) {
        return { ref, files: [{ path: 'skills/formatter/SKILL.md', contents: 'same content', executable: false }] };
      },
      async latest() {
        return { ref: refTwo };
      },
    };
    const lifecycle = createStandaloneInstallations({ source });

    try {
      await lifecycle.install({ root, resource, scope: 'project' });
      const review = await lifecycle.review({
        operation: 'update',
        root,
        resource: { ...resource, sourceRef: refTwo },
        scope: 'project',
      });
      await chmod(target, 0o755);

      await assert.rejects(lifecycle.applyReview(review), /permissions changed since review/);
      assert.equal(await readFile(target, 'utf8'), 'same content');
      assert.ok((await stat(target)).mode & 0o111);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

test('skill update follows latest upstream and safely reconciles its owned file set', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'kitia-skill-source-'));
  const root = await mkdtemp(join(tmpdir(), 'kitia-skill-project-'));
  const skillPath = join(repository, 'skills', 'formatter');

  try {
    await exec('git', ['init', '-q', repository]);
    await exec('git', ['-C', repository, 'config', 'user.email', 'test@example.com']);
    await exec('git', ['-C', repository, 'config', 'user.name', 'Test']);
    await mkdir(skillPath, { recursive: true });
    await writeFile(join(skillPath, 'SKILL.md'), 'skill version one');
    await writeFile(join(skillPath, 'obsolete.md'), 'owned old file');
    const binary = Buffer.from([0, 255, 1]);
    await writeFile(join(skillPath, 'asset.bin'), binary);
    await exec('git', ['-C', repository, 'add', '.']);
    await exec('git', ['-C', repository, 'commit', '-qm', 'one']);
    const catalogRef = (await exec('git', ['-C', repository, 'rev-parse', 'HEAD'])).stdout.trim();
    const resource = {
      catalog: 'Team',
      kind: 'skill',
      id: 'formatter',
      sourceRepository: 'example/team',
      sourceRef: catalogRef,
      path: 'skills/formatter',
      entry: 'SKILL.md',
    };
    const lifecycle = createStandaloneInstallations({
      source: createSourceInspection({ repositoryRoot: repository }),
    });
    await lifecycle.install({ root, resource, scope: 'project' });
    assert.deepEqual(await readFile(join(root, '.agents', 'skills', 'formatter', 'asset.bin')), binary);
    await writeFile(join(skillPath, 'SKILL.md'), 'skill version two');
    await rm(join(skillPath, 'obsolete.md'));
    await writeFile(join(skillPath, 'added.md'), 'new owned file');
    await writeFile(join(skillPath, 'run.sh'), '#!/bin/sh');
    await exec('git', ['-C', repository, 'add', '-A']);
    await exec('git', ['-C', repository, 'update-index', '--chmod=+x', 'skills/formatter/run.sh']);
    await exec('git', ['-C', repository, 'commit', '-qm', 'two']);
    const latestRef = (await exec('git', ['-C', repository, 'rev-parse', 'HEAD'])).stdout.trim();

    await lifecycle.update({ root, resource, scope: 'project' });
    await lifecycle.update({ root, resource, scope: 'project' });

    assert.equal(await readFile(join(root, '.agents', 'skills', 'formatter', 'SKILL.md'), 'utf8'), 'skill version two');
    assert.equal(await readFile(join(root, '.agents', 'skills', 'formatter', 'added.md'), 'utf8'), 'new owned file');
    assert.deepEqual(await readFile(join(root, '.agents', 'skills', 'formatter', 'asset.bin')), binary);
    if (process.platform !== 'win32') {
      assert.ok((await stat(join(root, '.agents', 'skills', 'formatter', 'run.sh'))).mode & 0o111);
    }
    await assert.rejects(readFile(join(root, '.agents', 'skills', 'formatter', 'obsolete.md')));
    const lock = JSON.parse(await readFile(join(root, '.agents', 'kitia-lock.json'), 'utf8'));
    assert.equal(lock.sources.Team.skills.formatter.source_ref, latestRef);
    assert.equal(lock.sources.Team.skills.formatter.files['.agents/skills/formatter/run.sh'].executable, true);
  } finally {
    await Promise.all([rm(repository, { recursive: true, force: true }), rm(root, { recursive: true, force: true })]);
  }
});

test('skill update follows repository HEAD when only a companion file changes', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'kitia-skill-companion-source-'));
  const root = await mkdtemp(join(tmpdir(), 'kitia-skill-companion-project-'));
  const skillPath = join(repository, 'skills', 'formatter');
  const target = join(root, '.agents', 'skills', 'formatter', 'notes.md');

  try {
    await exec('git', ['init', '-q', repository]);
    await exec('git', ['-C', repository, 'config', 'user.email', 'test@example.com']);
    await exec('git', ['-C', repository, 'config', 'user.name', 'Test']);
    await mkdir(skillPath, { recursive: true });
    await writeFile(join(skillPath, 'SKILL.md'), 'same entry');
    await writeFile(join(skillPath, 'notes.md'), 'companion version one');
    await exec('git', ['-C', repository, 'add', '.']);
    await exec('git', ['-C', repository, 'commit', '-qm', 'initial skill']);
    const sourceRef = (await exec('git', ['-C', repository, 'rev-parse', 'HEAD'])).stdout.trim();
    const resource = {
      catalog: 'Team',
      kind: 'skill',
      id: 'formatter',
      sourceRepository: 'example/team',
      sourceRef,
      path: 'skills/formatter',
      entry: 'SKILL.md',
    };
    const lifecycle = createStandaloneInstallations({
      source: createSourceInspection({ repositoryRoot: repository }),
    });
    await lifecycle.install({ root, resource, scope: 'project' });

    await writeFile(join(skillPath, 'notes.md'), 'companion version two');
    await exec('git', ['-C', repository, 'add', '.']);
    await exec('git', ['-C', repository, 'commit', '-qm', 'companion only']);
    const latestRef = (await exec('git', ['-C', repository, 'rev-parse', 'HEAD'])).stdout.trim();

    await lifecycle.update({ root, resource, scope: 'project' });

    assert.equal(await readFile(target, 'utf8'), 'companion version two');
    const lock = JSON.parse(await readFile(join(root, '.agents', 'kitia-lock.json'), 'utf8'));
    assert.equal(lock.sources.Team.skills.formatter.source_ref, latestRef);
  } finally {
    await Promise.all([rm(repository, { recursive: true, force: true }), rm(root, { recursive: true, force: true })]);
  }
});
for (const { kind, id, scope, path, entry, destination, installed } of [
  {
    kind: 'skill',
    id: 'formatter',
    scope: 'user',
    path: 'skills/formatter',
    entry: 'SKILL.md',
    destination: 'mistral',
    installed: '.vibe/skills/formatter/SKILL.md',
  },
  {
    kind: 'agent',
    id: 'reviewer',
    scope: 'user',
    path: 'agents/reviewer',
    entry: 'reviewer.md',
    destination: 'copilot',
    installed: '.copilot/agents/reviewer.agent.md',
  },
  {
    kind: 'instruction',
    id: 'review',
    scope: 'project',
    path: 'instructions/review',
    entry: 'review.md',
    destination: 'claude',
    installed: '.claude/rules/review.md',
  },
]) {
  test(`${kind} ${scope} lifecycle installs its supported destination`, async () => {
    const root = await mkdtemp(join(tmpdir(), `kitia-${kind}-${scope}-`));
    const source = {
      async inspect(_resource, ref) {
        return { ref, files: [{ path: `${path}/${entry}`, contents: `${kind} payload` }] };
      },
    };
    const resource = {
      catalog: 'Team',
      kind,
      id,
      sourceRepository: 'example/team',
      sourceRef: refOne,
      path,
      entry,
      destinations: [destination],
    };
    const target = join(root, installed);

    try {
      await createStandaloneInstallations({ source }).install({ root, resource, scope });
      const text = await readFile(target, 'utf8');
      assert.equal(text, kind === 'instruction' ? `---\npaths: ["**"]\n---\n\n${kind} payload` : `${kind} payload`);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}

test('standalone lifecycle refuses modified owned files and mismatched provenance', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-install-safety-'));
  const target = join(root, '.github', 'agents', 'reviewer.agent.md');
  const resource = {
    catalog: 'Team',
    kind: 'agent',
    id: 'reviewer',
    sourceRepository: 'org/team',
    sourceRef: refOne,
    path: 'agents/reviewer',
    entry: 'reviewer.md',
    destinations: ['copilot'],
  };
  const source = {
    async inspect(record, ref) {
      return { ref, files: [{ path: `${record.path}/${record.entry}`, contents: Buffer.from('catalog\\n') }] };
    },
  };
  const lifecycle = createStandaloneInstallations({ source });

  try {
    await lifecycle.install({ root, resource, scope: 'project' });
    await writeFile(target, 'user edit\\n');
    await assert.rejects(lifecycle.update({ root, resource, scope: 'project' }), /modified/);
    assert.equal(await readFile(target, 'utf8'), 'user edit\\n');

    const lockPath = join(root, '.agents', 'kitia-lock.json');
    const lock = JSON.parse(await readFile(lockPath, 'utf8'));
    lock.sources.Team.agents.reviewer.source_repository = 'other/repository';
    await writeFile(lockPath, JSON.stringify(lock));
    await assert.rejects(lifecycle.uninstall({ root, resource, scope: 'project' }), /provenance/);
    assert.equal(await readFile(target, 'utf8'), 'user edit\\n');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('standalone instruction destination is project-only and user scope fails before source inspection', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-instruction-scope-'));
  let inspected = false;
  const lifecycle = createStandaloneInstallations({
    source: {
      async inspect() {
        inspected = true;
        return { ref: 'ref', files: [] };
      },
    },
  });
  const resource = {
    catalog: 'Team',
    kind: 'instruction',
    id: 'review',
    sourceRepository: 'org/team',
    sourceRef: 'ref',
    path: 'instructions',
    entry: 'review.md',
  };

  try {
    await assert.rejects(lifecycle.install({ root, resource, scope: 'user' }), /Project-only/);
    assert.equal(inspected, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('reviewed update refuses a changed target and preserves its new bytes before retry', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-reviewed-update-'));
  const target = join(root, '.agents', 'skills', 'review', 'SKILL.md');
  const original = Buffer.from('reviewed source\n');
  const changed = Buffer.from('local change after review\n');
  const replacement = Buffer.from('new catalog source\n');

  try {
    await mkdir(join(root, '.agents', 'skills', 'review'), { recursive: true });
    await writeFile(target, original);
    const files = createInstallationFiles();
    const review = await reviewUpdate(
      { root, paths: ['.agents/skills/review/SKILL.md'], kind: 'skill', scope: 'project' },
      { files },
    );
    await writeFile(target, changed);

    await assert.rejects(
      applyReviewedUpdate({ root, review, replacements: { '.agents/skills/review/SKILL.md': replacement } }, { files }),
      /changed since review/,
    );
    assert.deepEqual(await readFile(target), changed);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test('reviewed replacement checks every target before writing any replacement', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-reviewed-update-batch-'));
  const first = join(root, 'first.md');
  const second = join(root, 'second.md');

  try {
    await writeFile(first, 'first reviewed\\n');
    await writeFile(second, 'second reviewed\\n');
    const files = createInstallationFiles();
    const review = await reviewUpdate(
      { root, paths: ['first.md', 'second.md'], kind: 'skill', scope: 'project' },
      { files },
    );
    await writeFile(second, 'second changed after review\\n');

    await assert.rejects(
      applyReviewedUpdate(
        {
          root,
          review,
          replacements: { 'first.md': Buffer.from('new first\\n'), 'second.md': Buffer.from('new second\\n') },
        },
        { files },
      ),
      /changed since review/,
    );
    assert.equal(await readFile(first, 'utf8'), 'first reviewed\\n');
    assert.equal(await readFile(second, 'utf8'), 'second changed after review\\n');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test('reviewed replacement updates the file when its reviewed bytes are unchanged', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-reviewed-update-green-'));
  const target = join(root, 'SKILL.md');

  try {
    await writeFile(target, 'reviewed source\\n');
    const files = createInstallationFiles();
    const review = await reviewUpdate({ root, paths: ['SKILL.md'], kind: 'skill', scope: 'project' }, { files });
    const result = await applyReviewedUpdate(
      { root, review, replacements: { 'SKILL.md': Buffer.from('new source\\n') } },
      { files },
    );

    assert.deepEqual(result, { updated: ['SKILL.md'] });
    assert.equal(await readFile(target, 'utf8'), 'new source\\n');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test('reviewed update refuses a symlinked parent and preserves bytes outside the target root', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-reviewed-update-root-'));
  const outside = await mkdtemp(join(tmpdir(), 'kitia-reviewed-update-outside-'));
  const target = join(outside, 'SKILL.md');

  try {
    const linked = join(root, 'linked');
    await mkdir(linked);
    await writeFile(join(linked, 'SKILL.md'), 'reviewed bytes\\n');
    await writeFile(target, 'outside bytes\\n');
    const files = createInstallationFiles();
    const review = await reviewUpdate({ root, paths: ['linked/SKILL.md'], kind: 'skill', scope: 'project' }, { files });
    await rm(linked, { recursive: true });
    await symlink(outside, linked, 'dir');

    await assert.rejects(
      applyReviewedUpdate(
        { root, review, replacements: { 'linked/SKILL.md': Buffer.from('overwritten\\n') } },
        { files },
      ),
      /Unsafe installation path/,
    );
    assert.equal(await readFile(target, 'utf8'), 'outside bytes\\n');
  } finally {
    await Promise.all([rm(root, { recursive: true, force: true }), rm(outside, { recursive: true, force: true })]);
  }
});
test('reviewed removal refuses a changed file and preserves bytes after review', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-reviewed-remove-'));
  const target = join(root, 'SKILL.md');

  try {
    await writeFile(target, 'reviewed source\\n');
    const files = createInstallationFiles();
    const review = await reviewRemoval({ root, paths: ['SKILL.md'], kind: 'skill', scope: 'project' }, { files });
    await writeFile(target, 'local change after review\\n');

    await assert.rejects(removeReviewedFiles({ root, review }, { files }), /changed since review/);
    assert.equal(await readFile(target, 'utf8'), 'local change after review\\n');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test('reviewed install creates missing safe destination parents', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-reviewed-install-'));
  const target = join(root, '.agents', 'skills', 'new-skill', 'SKILL.md');

  try {
    const files = createInstallationFiles();
    const review = await reviewUpdate(
      { root, paths: ['.agents/skills/new-skill/SKILL.md'], kind: 'skill', scope: 'project' },
      { files },
    );
    assert.deepEqual(review.expected, { '.agents/skills/new-skill/SKILL.md': null });

    const result = await applyReviewedUpdate(
      { root, review, replacements: { '.agents/skills/new-skill/SKILL.md': Buffer.from('new skill\\n') } },
      { files },
    );

    assert.deepEqual(result, { updated: ['.agents/skills/new-skill/SKILL.md'] });
    assert.equal(await readFile(target, 'utf8'), 'new skill\\n');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('an update looks at the files once more before it replaces the first one', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-last-check-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const paths = ['SKILL.md', ...Array.from({ length: 40 }, (_value, index) => `part-${index}.md`)];
  const source = {
    latest: async () => ({ ref: refTwo }),
    inspect: async (_resource, ref) => ({
      ref,
      files: paths.map((path) => ({ path: `skills/review/${path}`, contents: `${ref} ${path}\n` })),
    }),
  };
  const resource = {
    catalog: 'Team',
    kind: 'skill',
    id: 'review',
    sourceRepository: 'example/team',
    sourceRef: refOne,
    path: 'skills/review',
    entry: 'SKILL.md',
  };
  const lifecycle = createStandaloneInstallations({ source });
  await lifecycle.install({ root, resource, scope: 'project' });
  const directory = join(root, '.agents/skills/review');

  // The user saves a file while the new ones are being prepared beside it.
  let edited = false;
  const watching = setInterval(() => {
    if (edited || !readdirSync(directory).some((name) => name.endsWith('.tmp'))) return;
    edited = true;
    writeFileSync(join(directory, 'part-39.md'), 'mine\n');
  }, 0);
  const updating = lifecycle.update({ root, resource, scope: 'project' });
  await assert.rejects(updating, /changed since review: .*part-39\.md/).finally(() => clearInterval(watching));
  assert.equal(edited, true);
  assert.equal(await readFile(join(directory, 'part-39.md'), 'utf8'), 'mine\n');
  assert.equal(await readFile(join(directory, 'SKILL.md'), 'utf8'), `${refOne} SKILL.md\n`);
  assert.deepEqual(readdirSync(directory).sort(), [...paths].sort());
});
