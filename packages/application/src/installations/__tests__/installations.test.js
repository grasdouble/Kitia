import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyReviewedCatalogResourceLifecycle,
  applyReviewedUpdate,
  installCatalogResource,
  installReviewedFiles,
  removeReviewedFiles,
  reviewCatalogResourceLifecycle,
  reviewRemoval,
  reviewUpdate,
  uninstallCatalogResource,
  updateCatalogResource,
} from '../index.js';

test('reviewUpdate fingerprints requested paths and applyReviewedUpdate delegates reviewed replacements', async () => {
  const calls = [];
  const files = {
    async fingerprint(root, paths) {
      calls.push(['fingerprint', root, paths]);
      return { 'skills/a/SKILL.md': 'reviewed-sha' };
    },
    async replace(root, expected, replacements) {
      calls.push(['replace', root, expected, replacements]);
    },
  };
  const request = { root: '/project', paths: ['skills/a/SKILL.md'], kind: 'skill', scope: 'project' };
  const review = await reviewUpdate(request, { files });
  const replacements = { 'skills/a/SKILL.md': Buffer.from('new source') };
  const result = await applyReviewedUpdate({ root: request.root, review, replacements }, { files });

  assert.deepEqual(result, { updated: ['skills/a/SKILL.md'] });
  assert.deepEqual(calls, [
    ['fingerprint', '/project', request.paths],
    ['replace', '/project', review.expected, replacements],
  ]);
});
test('reviewRemoval fingerprints target paths and removeReviewedFiles delegates the reviewed paths', async () => {
  const calls = [];
  const files = {
    async fingerprint(root, paths) {
      calls.push(['fingerprint', root, paths]);
      return { 'skills/a/SKILL.md': 'reviewed-sha' };
    },
    async remove(root, expected) {
      calls.push(['remove', root, expected]);
    },
  };
  const request = { root: '/project', paths: ['skills/a/SKILL.md'], kind: 'skill', scope: 'project' };
  const review = await reviewRemoval(request, { files });
  const result = await removeReviewedFiles({ root: request.root, review }, { files });

  assert.deepEqual(result, { removed: ['skills/a/SKILL.md'] });
  assert.deepEqual(calls, [
    ['fingerprint', '/project', request.paths],
    ['remove', '/project', review.expected],
  ]);
});
test('installReviewedFiles refuses an existing reviewed destination before writing', async () => {
  let replaced = false;
  const files = {
    async replace() {
      replaced = true;
    },
  };

  await assert.rejects(
    installReviewedFiles(
      {
        root: '/project',
        review: { expected: { 'skills/a/SKILL.md': 'existing-sha' } },
        replacements: { 'skills/a/SKILL.md': Buffer.from('new source') },
      },
      { files },
    ),
    /already exists/,
  );
  assert.equal(replaced, false);
});
test('reviewUpdate rejects User instruction scope before inspecting file contents', async () => {
  let fingerprinted = false;
  const files = {
    async fingerprint() {
      fingerprinted = true;
      return {};
    },
  };

  await assert.rejects(
    reviewUpdate(
      { root: '/home', paths: ['.claude/commands/review.md'], kind: 'instruction', scope: 'user' },
      { files },
    ),
    /Project-only/,
  );
  assert.equal(fingerprinted, false);
});
test('catalog lifecycle review refuses a changed lock before applying reviewed files', async () => {
  let reads = 0;
  let replaced = false;
  const source = {
    async inspect(_resource, ref) {
      return { ref, files: [{ path: 'agents/reviewer/reviewer.md', contents: 'reviewed content' }] };
    },
  };
  const files = {
    async readLock() {
      reads += 1;
      return reads === 1 ? null : { lock_version: 1, catalog: 'concurrent change', sources: {} };
    },
    async fingerprint() {
      return { '.agents/agents/reviewer/reviewer.md': null };
    },
    async replace() {
      replaced = true;
    },
  };
  const resource = {
    catalog: 'Team',
    kind: 'agent',
    id: 'reviewer',
    sourceRepository: 'example/team',
    sourceRef: 'pinned-ref',
    path: 'agents/reviewer',
    entry: 'reviewer.md',
  };
  const review = await reviewCatalogResourceLifecycle(
    { operation: 'install', root: '/project', resource, scope: 'project' },
    { source, files },
  );

  await assert.rejects(applyReviewedCatalogResourceLifecycle(review, { files }), /lock changed since review/);
  assert.equal(replaced, false);
});
test('requested standalone audit findings and incomplete coverage block reviewed installation', async () => {
  let replaced = false;
  let audit = {
    complete: true,
    findings: [{ code: 'unsafe-command', path: 'agents/reviewer/reviewer.md', line: 2 }],
  };
  const source = {
    async inspect(_resource, ref) {
      return { ref, files: [{ path: 'agents/reviewer/reviewer.md', contents: 'reviewed content' }], audit };
    },
  };
  const files = {
    async readLock() {
      return null;
    },
    async fingerprint() {
      return { '.agents/agents/reviewer/reviewer.md': null };
    },
    async replace() {
      replaced = true;
    },
  };
  const resource = {
    catalog: 'Team',
    kind: 'agent',
    id: 'reviewer',
    sourceRepository: 'example/team',
    sourceRef: 'pinned-ref',
    path: 'agents/reviewer',
    entry: 'reviewer.md',
  };
  const review = await reviewCatalogResourceLifecycle(
    { operation: 'install', root: '/project', resource, scope: 'project', audit: true },
    { source, files },
  );

  assert.equal(review.auditBlocked, true);
  await assert.rejects(applyReviewedCatalogResourceLifecycle(review, { files }), /audit blocks/);
  audit = { complete: false, findings: [] };
  const incompleteReview = await reviewCatalogResourceLifecycle(
    { operation: 'install', root: '/project', resource, scope: 'project', audit: true },
    { source, files },
  );
  assert.equal(incompleteReview.auditBlocked, true);
  await assert.rejects(applyReviewedCatalogResourceLifecycle(incompleteReview, { files }), /audit blocks/);
  assert.equal(replaced, false);
});
test('standalone install pins skills, updates to upstream HEAD, reconciles files, and uninstalls safely', async () => {
  const resource = {
    catalog: 'Team',
    kind: 'skill',
    id: 'reviewer',
    sourceRepository: 'example/team',
    sourceRef: 'pinned-ref',
    path: 'skills/reviewer',
    entry: 'SKILL.md',
  };
  const entryPath = '.agents/skills/reviewer/SKILL.md';
  const extraPath = '.agents/skills/reviewer/notes.md';
  const state = { lock: null, files: {} };
  const inspected = [];
  let latestCalls = 0;
  let supportsExecutableInspection = true;
  let sourceFiles = [{ path: 'skills/reviewer/SKILL.md', contents: 'first' }];
  const source = {
    async latest() {
      latestCalls += 1;
      return { ref: 'latest-ref' };
    },
    async inspect(_resource, ref) {
      inspected.push(ref);
      return { ref, files: sourceFiles };
    },
  };
  const files = {
    async readLock() {
      return state.lock;
    },
    async fingerprint(_root, paths) {
      return Object.fromEntries(paths.map((path) => [path, state.files[path]?.sha256 ?? null]));
    },
    async executable(_root, paths) {
      if (!supportsExecutableInspection) return {};
      return Object.fromEntries(paths.map((path) => [path, state.files[path]?.executable ?? false]));
    },
    async replace(_root, expected, replacements) {
      for (const [path, fingerprint] of Object.entries(expected)) {
        assert.equal(state.files[path]?.sha256 ?? null, fingerprint);
      }
      const fingerprints = {};
      for (const [path, replacement] of Object.entries(replacements)) {
        const sha256 = `sha-${replacement.contents.toString()}`;
        fingerprints[path] = sha256;
        state.files[path] = { sha256, executable: replacement.executable };
      }
      return fingerprints;
    },
    async remove(_root, expected) {
      for (const [path, fingerprint] of Object.entries(expected)) {
        assert.equal(state.files[path]?.sha256 ?? null, fingerprint);
        delete state.files[path];
      }
    },
    async writeLock(_root, lock) {
      state.lock = structuredClone(lock);
    },
  };
  const request = { root: '/project', resource, scope: 'project' };

  const installed = await installCatalogResource(request, { source, files });
  assert.deepEqual(installed, { installed: [entryPath] });
  assert.deepEqual(inspected, ['pinned-ref']);
  assert.equal(state.lock.sources.Team.skills.reviewer.source_ref, 'pinned-ref');
  assert.equal(state.files[entryPath].sha256, 'sha-first');

  sourceFiles = [
    { path: 'skills/reviewer/SKILL.md', contents: 'second' },
    { path: 'skills/reviewer/notes.md', contents: 'new notes' },
  ];
  const updated = await updateCatalogResource(request, { source, files });
  assert.deepEqual(updated, { updated: [entryPath, extraPath] });
  assert.equal(latestCalls, 1);
  assert.deepEqual(inspected, ['pinned-ref', 'latest-ref']);
  assert.equal(state.lock.sources.Team.skills.reviewer.source_ref, 'latest-ref');
  assert.equal(state.files[entryPath].sha256, 'sha-second');

  sourceFiles = [{ path: 'skills/reviewer/SKILL.md', contents: 'third' }];
  const reconciled = await updateCatalogResource(request, { source, files });
  assert.deepEqual(reconciled, { updated: [entryPath, extraPath] });
  assert.equal(state.files[entryPath].sha256, 'sha-third');
  assert.equal(state.files[extraPath], undefined);

  const scriptPath = '.agents/skills/reviewer/run.sh';
  sourceFiles = [
    { path: 'skills/reviewer/SKILL.md', contents: 'third' },
    { path: 'skills/reviewer/run.sh', contents: '#!/bin/sh', executable: true },
  ];
  const executableUpdate = await updateCatalogResource(request, { source, files });
  assert.deepEqual(executableUpdate, { updated: [entryPath, scriptPath] });
  assert.equal(state.lock.sources.Team.skills.reviewer.files[scriptPath].executable, true);

  supportsExecutableInspection = false;
  const repeatedUpdate = await updateCatalogResource(request, { source, files });
  assert.deepEqual(repeatedUpdate, { updated: [entryPath, scriptPath] });
  assert.equal(state.lock.sources.Team.skills.reviewer.files[scriptPath].executable, true);

  const removed = await uninstallCatalogResource(request, { source, files });
  assert.deepEqual(removed, { removed: [entryPath, scriptPath] });
  assert.equal(state.files[entryPath], undefined);
  assert.equal(state.lock.sources.Team.skills.reviewer, undefined);
});
