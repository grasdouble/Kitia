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
test('explicit standalone revision is inspected and recorded instead of the catalog pin', async () => {
  const resource = {
    catalog: 'Team',
    kind: 'skill',
    id: 'reviewer',
    sourceRepository: 'example/team',
    sourceRef: 'catalog-pin',
    path: 'skills/reviewer',
    entry: 'SKILL.md',
  };
  const inspected = [];
  let lock = null;
  const source = {
    async latest() {
      throw new Error('An explicit revision must not select latest.');
    },
    async inspect(_resource, ref) {
      inspected.push(ref);
      return { ref, files: [{ path: 'skills/reviewer/SKILL.md', contents: 'selected' }] };
    },
  };
  const files = {
    async readLock() {
      return lock;
    },
    async fingerprint(_root, paths) {
      return Object.fromEntries(paths.map((path) => [path, null]));
    },
    async executable(_root, paths) {
      return Object.fromEntries(paths.map((path) => [path, false]));
    },
    async replace(_root, _expected, replacements) {
      return Object.fromEntries(Object.keys(replacements).map((path) => [path, 'selected-fingerprint']));
    },
    async writeLock(_root, value) {
      lock = structuredClone(value);
    },
  };

  await installCatalogResource(
    { root: '/project', scope: 'project', resource, ref: 'selected-ref' },
    { source, files },
  );
  assert.deepEqual(inspected, ['selected-ref']);
  assert.equal(lock.sources.Team.skills.reviewer.source_ref, 'selected-ref');
});
test('force reviews current owned bytes but still rejects post-review changes', async () => {
  const path = '.agents/skills/reviewer/SKILL.md';
  const resource = {
    catalog: 'Team',
    kind: 'skill',
    id: 'reviewer',
    sourceRepository: 'example/team',
    sourceRef: 'pinned-ref',
    path: 'skills/reviewer',
    entry: 'SKILL.md',
  };
  const state = {
    lock: {
      lock_version: 1,
      catalog: 'grasdouble/Kitia',
      sources: {
        Team: {
          skills: {
            reviewer: {
              source_repository: 'example/team',
              source_path: 'skills/reviewer',
              source_ref: 'pinned-ref',
              files: { [path]: { sha256: 'baseline', executable: false } },
            },
          },
        },
      },
    },
    fingerprint: 'locally-modified',
  };
  const source = {
    async latest() {
      return { ref: 'latest-ref' };
    },
    async inspect(_resource, ref) {
      return { ref, files: [{ path: 'skills/reviewer/SKILL.md', contents: 'upstream' }] };
    },
  };
  const files = {
    async readLock() {
      return state.lock;
    },
    async fingerprint(_root, paths) {
      return Object.fromEntries(paths.map((entry) => [entry, state.fingerprint]));
    },
    async executable(_root, paths) {
      return Object.fromEntries(paths.map((entry) => [entry, false]));
    },
    async replace(_root, expected, replacements) {
      if (expected[path] !== state.fingerprint) throw new Error('Target did not match reviewed fingerprint.');
      state.fingerprint = 'upstream-fingerprint';
      return Object.fromEntries(Object.keys(replacements).map((entry) => [entry, state.fingerprint]));
    },
    async remove(_root, expected) {
      if (expected[path] !== state.fingerprint) throw new Error('Target did not match reviewed fingerprint.');
      state.fingerprint = null;
    },
    async writeLock(_root, lock) {
      state.lock = structuredClone(lock);
    },
  };

  const review = await reviewCatalogResourceLifecycle(
    { operation: 'update', root: '/project', resource, scope: 'project', force: true },
    { source, files },
  );
  assert.equal(review.expected[path], 'locally-modified');
  await applyReviewedCatalogResourceLifecycle(review, { files });
  assert.equal(state.fingerprint, 'upstream-fingerprint');

  state.fingerprint = 'locally-modified-again';
  const secondReview = await reviewCatalogResourceLifecycle(
    { operation: 'update', root: '/project', resource, scope: 'project', force: true },
    { source, files },
  );
  state.fingerprint = 'changed-after-review';
  await assert.rejects(applyReviewedCatalogResourceLifecycle(secondReview, { files }), /did not match/);
  assert.equal(state.fingerprint, 'changed-after-review');

  state.fingerprint = 'locally-modified-before-uninstall';
  const removalReview = await reviewCatalogResourceLifecycle(
    { operation: 'uninstall', root: '/project', resource, scope: 'project', force: true },
    { source, files },
  );
  assert.equal(removalReview.expected[path], 'locally-modified-before-uninstall');
  await applyReviewedCatalogResourceLifecycle(removalReview, { files });
  assert.equal(state.fingerprint, null);
  assert.deepEqual(state.lock.sources, {});
});

test('adding an install destination preserves existing ownership and updates every copy', async () => {
  const resource = {
    catalog: 'Team',
    kind: 'skill',
    id: 'reviewer',
    sourceRepository: 'https://github.com/Example/Team.git',
    sourceRef: 'pinned-ref',
    source_tree: 'pinned-tree',
    path: 'skills/reviewer',
    entry: 'SKILL.md',
    destinations: ['standard'],
  };
  const state = { lock: null, files: {} };
  let content = 'first';
  const source = {
    async latest() {
      return { ref: 'latest-ref' };
    },
    async inspect(_resource, ref) {
      return {
        ref,
        sourceTree: ref === 'pinned-ref' ? 'pinned-tree' : 'upstream-tree',
        files: [{ path: 'skills/reviewer/SKILL.md', contents: content }],
      };
    },
  };
  const files = {
    async readLock() {
      return state.lock;
    },
    async fingerprint(_root, paths) {
      return Object.fromEntries(paths.map((path) => [path, state.files[path]?.sha256 ?? null]));
    },
    async executable() {
      return {};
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
    async remove() {
      throw new Error('No files should be removed.');
    },
    async writeLock(_root, lock) {
      state.lock = structuredClone(lock);
    },
  };
  const request = { root: '/project', scope: 'project', resource };

  await installCatalogResource(request, { source, files });
  assert.equal(state.lock.sources.Team.skills.reviewer.source_repository, 'example/team');
  await assert.rejects(
    installCatalogResource(
      {
        ...request,
        resource: { ...resource, sourceRef: 'different-pin', destinations: ['claude'] },
        force: true,
      },
      { source, files },
    ),
    /different revision/,
  );
  assert.equal(state.files['.claude/skills/reviewer/SKILL.md'], undefined);
  const second = await installCatalogResource(
    { ...request, resource: { ...resource, destinations: ['claude'] } },
    { source, files },
  );
  assert.deepEqual(second, { installed: ['.claude/skills/reviewer/SKILL.md'] });
  assert.deepEqual(Object.keys(state.lock.sources.Team.skills.reviewer.files).sort(), [
    '.agents/skills/reviewer/SKILL.md',
    '.claude/skills/reviewer/SKILL.md',
  ]);

  content = 'updated';
  const updated = await updateCatalogResource(
    { ...request, resource: { ...resource, destinations: ['standard', 'claude'] } },
    { source, files },
  );
  assert.deepEqual(updated, {
    updated: ['.agents/skills/reviewer/SKILL.md', '.claude/skills/reviewer/SKILL.md'],
  });
  assert.equal(state.files['.agents/skills/reviewer/SKILL.md'].sha256, 'sha-updated');
  assert.equal(state.files['.claude/skills/reviewer/SKILL.md'].sha256, 'sha-updated');
  const updatedRecord = state.lock.sources.Team.skills.reviewer;
  assert.deepEqual(updatedRecord.checked_catalog_trees, {
    '.agents/skills/reviewer/SKILL.md': 'pinned-tree',
    '.claude/skills/reviewer/SKILL.md': 'pinned-tree',
  });
  const third = await installCatalogResource(
    {
      ...request,
      resource: { ...resource, sourceRef: 'latest-ref', destinations: ['mistral'] },
    },
    { source, files },
  );
  assert.deepEqual(third.installed, ['.vibe/skills/reviewer/SKILL.md']);
  assert.deepEqual(state.lock.sources.Team.skills.reviewer.checked_catalog_trees, updatedRecord.checked_catalog_trees);
  assert.deepEqual(state.lock.sources.Team.skills.reviewer.installed_skill_trees, {
    '.agents/skills/reviewer/SKILL.md': 'upstream-tree',
    '.claude/skills/reviewer/SKILL.md': 'upstream-tree',
    '.vibe/skills/reviewer/SKILL.md': 'upstream-tree',
  });
});

test('installing a root-level instruction writes its runtime scope and interoperable ownership', async () => {
  let lock = { lock_version: 1, catalog: 'kitia', sources: {} };
  const resource = {
    catalog: 'Team',
    kind: 'instruction',
    id: 'rules',
    sourceRepository: 'example/team',
    sourceRef: 'pinned',
    path: '.',
    entry: 'rules.md',
    destinations: ['claude'],
  };
  const target = '.claude/rules/rules.md';
  const source = {
    async inspect(_resource, ref) {
      return { ref, files: [{ path: 'rules.md', contents: 'Scoped rule' }] };
    },
  };
  const files = {
    async readLock() {
      return structuredClone(lock);
    },
    async fingerprint() {
      return { [target]: null };
    },
    async replace(_root, _expected, replacements) {
      assert.equal(replacements[target].contents.toString(), 'paths: [src/**]\nScoped rule');
      return { [target]: 'fingerprint' };
    },
    async writeLock(_root, value) {
      lock = value;
    },
    prepareInstruction(contents) {
      return { applyTo: ['src/**'], render: () => Buffer.concat([Buffer.from('paths: [src/**]\n'), contents]) };
    },
  };
  await installCatalogResource({ root: '/project', scope: 'project', resource }, { source, files });
  assert.equal(lock.catalog, 'grasdouble/Kitia');
  assert.deepEqual(lock.sources.Team.instructions.rules, {
    source_repository: 'example/team',
    source_path: 'rules.md',
    source_ref: 'pinned',
    apply_to: ['src/**'],
    files: { [target]: { sha256: 'fingerprint', executable: false } },
  });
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
  assert.deepEqual(state.lock.sources, {});
});

test('the lock keeps the license of every kind through an update, and an old record without one takes it', async () => {
  for (const kind of ['skill', 'agent', 'instruction']) {
    const entry = kind === 'skill' ? 'SKILL.md' : 'demo.md';
    const resource = {
      catalog: 'Team',
      kind,
      id: 'demo',
      sourceRepository: 'example/team',
      sourceRef: 'a',
      path: kind === 'skill' ? 'skills/demo' : `${kind}s`,
      entry,
      licenseStatus: 'MIT',
    };
    let lock = null;
    let contents = {};
    const source = {
      latest: async () => ({ ref: 'b' }),
      inspect: async (_resource, ref) => ({ ref, files: [{ path: `${resource.path}/${entry}`, contents: ref }] }),
    };
    const files = {
      readLock: async () => structuredClone(lock),
      writeLock: async (_root, value) => (lock = value),
      fingerprint: async (_root, paths) => Object.fromEntries(paths.map((path) => [path, contents[path] ?? null])),
      replace: async (_root, _expected, replacements) =>
        (contents = Object.fromEntries(
          Object.entries(replacements).map(([path, file]) => [path, `sha-${file.contents}`]),
        )),
      remove: async () => {},
    };
    const record = () => lock.sources.Team[`${kind}s`].demo;
    const request = (licenseStatus) => ({
      root: '/project',
      scope: 'project',
      resource: { ...resource, sourceRef: 'b', licenseStatus },
    });
    await installCatalogResource({ root: '/project', scope: 'project', resource }, { source, files });
    assert.equal(record().license_status, 'MIT', kind);
    await updateCatalogResource(request('Apache-2.0'), { source, files });
    assert.equal(record().license_status, 'Apache-2.0', kind);
    // The catalog no longer tells it.
    await updateCatalogResource(request(undefined), { source, files });
    assert.equal(record().license_status, 'Apache-2.0', kind);
    delete record().license_status;
    await updateCatalogResource(request('MIT'), { source, files });
    assert.equal(record().license_status, 'MIT', kind);
  }
});
