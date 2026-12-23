import assert from 'node:assert/strict';
import test from 'node:test';

import { assessCatalogSnapshot } from '../../catalogs/index.js';
import { inferDestinations, installedLockResource } from '../../installations/index.js';
import {
  applyReviewedUnmanagedArtifactRemoval,
  reviewUnmanagedArtifactRemoval,
  scanInstalledInventory,
} from '../index.js';

const skill = '.agents/skills/demo/SKILL.md';
const agent = '.copilot/agents/demo.agent.md';
const instruction = '.github/instructions/demo.instructions.md';
const claudeRule = '.claude/rules/demo.md';
const source = { catalog: 'TEAM', sourceRepository: 'acme/tools', path: 'package', sourceRef: 'new' };

function installed(kind, id, paths, metadata) {
  return {
    kind,
    id,
    paths,
    catalog: 'Team',
    sourceRepository: 'https://github.com/Acme/Tools.git',
    sourcePath: 'package',
    sourceRef: 'old',
    managed: true,
    issues: [],
    ...metadata,
  };
}

const codes = (resource) => resource.issues.map(({ code }) => code);

test('dashboard freshness compares installed bytes and trees rather than source commits', () => {
  const skillCurrent = installed('skill', 'current', [skill, '.agents/skills/demo/notes.md'], {
    installedSkillTrees: { [skill]: 'old-tree' },
    checkedCatalogTrees: { [skill]: 'new-tree' },
  });
  const skillUpdate = installed('skill', 'update', [skill], { installedSkillTrees: { [skill]: 'old-tree' } });
  const agentCurrent = installed('agent', 'agent', [agent], {
    sourcePath: 'package/demo.agent.md',
    files: { [agent]: { sha256: 'same' } },
  });
  const instructionUpdate = installed('instruction', 'instruction', [instruction, claudeRule], {
    files: { [instruction]: { sha256: 'both' }, [claudeRule]: { sha256: 'old' } },
  });
  const staleNoDigest = installed('agent', 'not-comparable', [agent], {});
  const matchingRef = installed('instruction', 'old-digest', ['old/path.md'], { sourceRef: 'NEW' });
  const unavailable = installed('skill', 'missing', [skill], { catalog: 'Offline' });
  const removed = installed('skill', 'moved', [skill], { sourceRepository: 'https://other.invalid/acme/tools' });
  const unmanaged = { ...installed('skill', 'local', [skill]), managed: false };
  const { warnings } = assessCatalogSnapshot(
    [
      skillCurrent,
      skillUpdate,
      agentCurrent,
      instructionUpdate,
      staleNoDigest,
      matchingRef,
      unavailable,
      removed,
      unmanaged,
    ],
    {
      resources: [
        { ...source, kind: 'skill', id: 'current', source_tree: 'new-tree' },
        { ...source, kind: 'skill', id: 'update', source_tree: 'new-tree', status: 'deprecated' },
        { ...source, kind: 'agent', id: 'agent', entry: 'demo.agent.md', destination_digests: { default: 'same' } },
        {
          ...source,
          kind: 'instruction',
          id: 'instruction',
          destination_digests: { applyTo: 'both', paths: 'changed' },
        },
        { ...source, kind: 'agent', id: 'not-comparable' },
        { ...source, kind: 'instruction', id: 'old-digest' },
        { ...source, kind: 'skill', id: 'moved' },
      ],
      unavailable: [
        { catalog: 'Offline', error: new Error('index unavailable') },
        { catalog: 'Outside', error: new Error('no access') },
      ],
    },
    'offline',
  );
  assert.deepEqual(codes(skillCurrent), []);
  assert.deepEqual(codes(skillUpdate), ['DEPRECATED', 'UPDATE_AVAILABLE']);
  assert.deepEqual(codes(agentCurrent), []);
  assert.deepEqual(codes(instructionUpdate), ['UPDATE_AVAILABLE']);
  assert.deepEqual(codes(staleNoDigest), ['UPDATE_STATUS_UNKNOWN']);
  assert.deepEqual(codes(matchingRef), []);
  assert.deepEqual(codes(unavailable), ['UPDATE_STATUS_UNKNOWN']);
  assert.deepEqual(codes(removed), ['REMOVED_FROM_CATALOG']);
  assert.deepEqual(codes(unmanaged), []);
  assert.deepEqual(
    warnings.map(({ catalog }) => catalog),
    ['Offline'],
  );
});

test('revision replacement preserves actual destinations and refuses unknown managed locations', () => {
  assert.deepEqual(
    inferDestinations({
      kind: 'skill',
      id: 'demo',
      paths: [
        skill,
        '.agents/skills/demo/notes.md',
        '.claude/skills/demo/SKILL.md',
        '.vibe/skills/demo/SKILL.md',
        '.copilot/skills/demo/SKILL.md',
      ],
    }),
    ['standard', 'claude', 'mistral', 'copilot'],
  );
  assert.deepEqual(inferDestinations({ kind: 'agent', id: 'demo', paths: [agent, '.claude/agents/demo.md'] }), [
    'copilot',
    'claude',
  ]);
  const resource = installed('instruction', 'demo', [instruction, claudeRule]);
  assert.deepEqual(inferDestinations(resource), ['copilot', 'claude']);
  assert.equal(installedLockResource(resource).path, 'package');
  assert.throws(() => inferDestinations({ ...resource, paths: ['other.md'] }), /Unsupported managed destination/);
  assert.throws(() => inferDestinations({ ...resource, paths: [] }), /no destination paths/);
});

test('unmanaged review groups skill directories, protects tracked companions, and binds exact targets', async () => {
  const request = { scope: 'project', root: '/project', kind: 'skill', id: 'demo' };
  const unmanaged = {
    ...installed('skill', 'demo', [skill, '.claude/skills/demo/SKILL.md']),
    managed: false,
    status: 'unmanaged',
  };
  let tracked = [installed('skill', 'other', ['.agents/skills/demo/notes.md'])];
  const removed = [];
  const ports = {
    installedInventory: { inspect: async () => [unmanaged, ...tracked] },
    unmanagedArtifacts: {
      reviewUnmanaged: async ({ paths }) => paths.map((path) => ({ path, bytes: 42 })),
      removeUnmanaged: async ({ targets }) => removed.push(...targets.map(({ path }) => path)),
    },
  };
  assert.equal((await scanInstalledInventory(request, ports)).resources.length, 2);
  await assert.rejects(reviewUnmanagedArtifactRemoval(request, ports), /files tracked by Kitia/);
  tracked = [];
  const review = await reviewUnmanagedArtifactRemoval(request, ports);
  assert.deepEqual(review.paths, ['.agents/skills/demo', '.claude/skills/demo']);
  await assert.rejects(applyReviewedUnmanagedArtifactRemoval({ ...review, paths: ['other'] }, ports), /has changed/);
  assert.deepEqual(removed, []);
  await applyReviewedUnmanagedArtifactRemoval(review, ports);
  assert.deepEqual(removed, review.paths);
  await assert.rejects(
    reviewUnmanagedArtifactRemoval({ ...request, kind: 'instruction', scope: 'user' }, ports),
    /user instructions/,
  );
  await assert.rejects(reviewUnmanagedArtifactRemoval({ ...request, id: 'missing' }, ports), /no longer available/);
});
