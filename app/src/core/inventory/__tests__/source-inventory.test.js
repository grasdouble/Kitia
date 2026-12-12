'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { createSourceIndex } = require('../../catalogs/discovery.ts');
const { readInstallState } = require('../inventory.ts');
const { findUnmanagedArtifacts } = require('../discovery.ts');
const { installedFingerprint, fileFingerprint } = require('../../installations/files.ts');
const { collectInstalledScopes, checkInstalledResources } = require('../checks.ts');
const { enrichInstalledResources } = require('../../resources/queries.ts');
const { dashboardStatus } = require('../view.ts');
const { renderInstalledResources } = require('../../../presentation/resource-tables.ts');
const {
  setupTemporaryDirectory,
  writeJson,
  createSource,
} = require('../../../../test/fixtures/source-catalog-fixtures.js');

const makeTemporaryDirectory = setupTemporaryDirectory();

test('skill freshness compares directory tree SHAs from the local catalog', () => {
  const temporary = makeTemporaryDirectory('kitia-skill-freshness-');
  const target = path.join(temporary, 'target');
  fs.mkdirSync(target);
  const skillCommit = '26d8943616ffc1be09e121a3a666c284c526a761';
  const resource = {
    catalog: 'AI-Kit',
    id: 'conventional-commits',
    kind: 'skill',
    description: 'Conventional commits guidance.',
    source_repository: 'grasdouble/AI-Kit',
    source_path: 'skills/conventional-commits',
    source_ref: skillCommit,
    source_tree: 'a'.repeat(40),
    license_status: 'MIT',
  };
  const relativePath = '.agents/skills/conventional-commits/SKILL.md';
  const skill = [
    '---',
    'name: conventional-commits',
    'description: Conventional commits guidance.',
    'metadata:',
    `  github-repo: "https://github.com/${resource.source_repository}"`,
    `  github-path: "${resource.source_path}"`,
    `  github-ref: "${skillCommit}"`,
    `  github-pinned: "${skillCommit}"`,
    `  github-tree-sha: "${resource.source_tree}"`,
    '---',
    '',
    'Synthetic body.',
    '',
  ].join('\n');
  const skillFile = path.join(target, relativePath);
  fs.mkdirSync(path.dirname(skillFile), { recursive: true });
  fs.writeFileSync(skillFile, skill);
  const lockFile = path.join(target, '.agents/kitia-lock.json');
  writeJson(lockFile, {
    lock_version: 1,
    catalog: 'grasdouble/Kitia',
    sources: {
      'AI-Kit': {
        skills: {
          'conventional-commits': {
            source_repository: resource.source_repository,
            source_path: resource.source_path,
            source_ref: skillCommit,
            files: { [relativePath]: installedFingerprint(target, relativePath) },
          },
        },
      },
    },
  });
  // Other commits in the same repository do not change the skill directory.
  resource.source_ref = '8'.repeat(40);
  assert.equal(dashboardStatus(checkInstalledResources(target, [resource]).resources[0]), 'current');

  // A supporting file can change the directory even if SKILL.md does not.
  resource.source_tree = 'b'.repeat(40);
  const changed = checkInstalledResources(target, [resource]);
  assert.equal(dashboardStatus(changed.resources[0]), 'update');
  assert.equal(changed.resources[0].version, skillCommit.slice(0, 7));

  delete resource.source_tree;
  const legacy = collectInstalledScopes({ project: target }, [resource]);
  assert.deepEqual(legacy.errors, []);
  assert.equal(legacy.resources[0].issues[0].code, 'UPDATE_STATUS_UNKNOWN');
  assert.equal(fs.readFileSync(skillFile, 'utf8'), skill);
});

for (const { kind, id, sourcePath, installPath } of [
  {
    kind: 'agent',
    id: 'release-helper',
    sourcePath: 'agents/release-helper.agent.md',
    installPath: '.copilot/agents/release-helper.agent.md',
  },
  {
    kind: 'instruction',
    id: 'review-policy',
    sourcePath: 'instructions/review-policy.instructions.md',
    installPath: '.github/instructions/review-policy.instructions.md',
  },
]) {
  test(`${kind} freshness compares its destination content with the local catalog`, () => {
    const temporary = makeTemporaryDirectory(`kitia-${kind}-freshness-`);
    const target = path.join(temporary, 'target');
    fs.mkdirSync(target);
    const installedRef = 'a'.repeat(40);
    const catalogRef = 'b'.repeat(40);
    const updatedCatalogRef = 'd'.repeat(40);
    const resource = {
      catalog: 'AI-Kit',
      id,
      kind,
      description: `${kind} fixture.`,
      source_repository: 'grasdouble/AI-Kit',
      source_path: sourcePath,
      source_ref: catalogRef,
      license_status: 'MIT',
    };
    const installedText = `Managed ${kind} fixture.\n`;
    const installedFile = path.join(target, installPath);
    fs.mkdirSync(path.dirname(installedFile), { recursive: true });
    fs.writeFileSync(installedFile, installedText);
    const lockFile = path.join(target, '.agents/kitia-lock.json');
    writeJson(lockFile, {
      lock_version: 1,
      catalog: 'grasdouble/Kitia',
      sources: {
        'AI-Kit': {
          [`${kind}s`]: {
            [id]: {
              source_repository: resource.source_repository,
              source_path: resource.source_path,
              source_ref: installedRef,
              files: { [installPath]: installedFingerprint(target, installPath) },
            },
          },
        },
      },
    });
    const digestKey = kind === 'agent' ? 'default' : 'applyTo';
    resource.destination_digests = { [digestKey]: fileFingerprint(Buffer.from(installedText), false).sha256 };
    assert.equal(dashboardStatus(checkInstalledResources(target, [resource]).resources[0]), 'current');

    resource.source_ref = updatedCatalogRef;
    resource.destination_digests[digestKey] = fileFingerprint(Buffer.from('Different content'), false).sha256;
    const changed = checkInstalledResources(target, [resource]);
    assert.equal(changed.updateAvailable, true);
    assert.equal(changed.resources[0].issues[0].code, 'UPDATE_AVAILABLE');
    assert.equal(dashboardStatus(changed.resources[0]), 'update');
  });
}

test('dashboard lists unmanaged skills, agents, and instructions without a catalog', () => {
  const temporary = makeTemporaryDirectory('kitia-unmanaged-inventory-');
  const target = path.join(temporary, 'project');
  fs.mkdirSync(target, { recursive: true });
  const externalRepository = 'https://github.com/example/external-skills';
  const sourceIndex = createSourceIndex(
    externalRepository,
    'External',
    createSource(temporary, 'external-upstream', externalRepository),
  );
  const externalResource = {
    ...sourceIndex.resources[0],
    catalog: 'External',
    source_repository: sourceIndex.source_repository,
    source_ref: sourceIndex.source_ref,
  };
  const writeArtifact = (relativePath, content) => {
    const file = path.join(target, relativePath);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };
  const sourceSkillPath = '.agents/skills/demo-skill/SKILL.md';
  writeArtifact(
    sourceSkillPath,
    [
      '---',
      'name: demo-skill',
      'description: Installed outside Kitia.',
      'metadata:',
      `  github-repo: "${externalResource.source_repository}"`,
      `  github-path: "${externalResource.source_path}"`,
      `  github-pinned: "${externalResource.source_ref}"`,
      '---',
      '',
      'External skill.',
      '',
    ].join('\n'),
  );
  writeArtifact('.claude/skills/category/local-skill/SKILL.md', 'Local skill.');
  writeArtifact(
    '.claude/agents/review-helper.md',
    ['---', 'name: review-helper', 'description: Reviews code changes.', '---', ''].join('\n'),
  );
  writeArtifact(
    '.github/instructions/repo-rules.instructions.md',
    ['---', 'description: Repository-specific guidance.', '---', ''].join('\n'),
  );
  assert.ok(
    findUnmanagedArtifacts(target).some((artifact) => artifact.kind === 'instruction' && artifact.id === 'repo-rules'),
    JSON.stringify(findUnmanagedArtifacts(target)),
  );
  const trackedPath = '.agents/skills/kitia-tracked/SKILL.md';
  writeArtifact(trackedPath, 'Tracked through Kitia.');
  const state = readInstallState(target);
  state.sources.Tracked = {
    skills: {
      'kitia-tracked': {
        source_repository: 'example/tracked',
        source_path: 'skills/kitia-tracked',
        source_ref: 'a'.repeat(40),
        files: { [trackedPath]: installedFingerprint(target, trackedPath) },
      },
    },
  };
  writeJson(path.join(target, '.agents/kitia-lock.json'), state);

  const result = collectInstalledScopes({ project: target }, [externalResource]);
  const unmanaged = result.resources.filter((resource) => resource.managed === false);
  assert.deepEqual(
    unmanaged.map(({ kind, id, catalog }) => `${catalog}:${kind}:${id}`).sort(),
    ['-:agent:review-helper', '-:instruction:repo-rules', '-:skill:category/local-skill', '-:skill:demo-skill'],
    JSON.stringify(result),
  );
  assert.ok(unmanaged.every((resource) => resource.status === 'unmanaged' && resource.scope === 'project'));
  const resource = (id) => unmanaged.find((entry) => entry.id === id);
  assert.equal(resource('demo-skill').description, 'Installed outside Kitia.');
  assert.equal(resource('review-helper').description, 'Reviews code changes.');
  assert.equal(resource('repo-rules').description, 'Repository-specific guidance.');
  assert.equal(resource('category/local-skill').description, '.claude/skills/category/local-skill/SKILL.md');
  const rendered = renderInstalledResources(enrichInstalledResources(result.resources, []), {
    columns: 120,
    isTTY: false,
  });
  assert.match(rendered, /project\s+-\s+skill\s+demo-skill\s+unmanaged/);
  assert.match(rendered, /Installed outside Kitia\./);
  assert.deepEqual(result.errors, []);
  assert.ok(
    result.resources.some(
      (resource) => resource.catalog === 'Tracked' && resource.id === 'kitia-tracked' && resource.managed !== false,
    ),
  );
});
