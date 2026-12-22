import assert from 'node:assert/strict';
import test from 'node:test';

import { standaloneInstallPaths, validateInstallationTarget } from '../index.js';

test('standalone scopes allow Project and User for skills and agents but only Project for instructions', () => {
  for (const kind of ['skill', 'agent']) {
    assert.deepEqual(validateInstallationTarget({ kind, scope: 'project' }), { kind, scope: 'project' });
    assert.deepEqual(validateInstallationTarget({ kind, scope: 'user' }), { kind, scope: 'user' });
  }
  assert.deepEqual(validateInstallationTarget({ kind: 'instruction', scope: 'project' }), {
    kind: 'instruction',
    scope: 'project',
  });
  assert.throws(() => validateInstallationTarget({ kind: 'instruction', scope: 'user' }), /Project-only/);
});

test('standalone destinations add target CLI paths without changing the existing default', () => {
  const resource = {
    kind: 'skill',
    id: 'review',
    path: 'skills/review',
    entry: 'SKILL.md',
  };
  const files = [
    { path: 'skills/review/SKILL.md', contents: 'entry' },
    { path: 'skills/review/notes.md', contents: 'notes' },
  ];

  assert.deepEqual(standaloneInstallPaths(resource, files), [
    ['skills/review/SKILL.md', '.agents/skills/review/SKILL.md'],
    ['skills/review/notes.md', '.agents/skills/review/notes.md'],
  ]);
  assert.deepEqual(standaloneInstallPaths({ ...resource, destinations: ['standard', 'claude'] }, files), [
    ['skills/review/SKILL.md', '.agents/skills/review/SKILL.md'],
    ['skills/review/SKILL.md', '.claude/skills/review/SKILL.md'],
    ['skills/review/notes.md', '.agents/skills/review/notes.md'],
    ['skills/review/notes.md', '.claude/skills/review/notes.md'],
  ]);
  assert.deepEqual(
    standaloneInstallPaths(
      {
        kind: 'agent',
        id: 'reviewer',
        path: 'agents',
        entry: 'reviewer.agent.md',
        destinations: ['copilot', 'claude'],
      },
      [{ path: 'agents/reviewer.agent.md', contents: 'agent' }],
    ),
    [
      ['agents/reviewer.agent.md', '.github/agents/reviewer.agent.md'],
      ['agents/reviewer.agent.md', '.claude/agents/reviewer.md'],
    ],
  );
  assert.throws(
    () => standaloneInstallPaths({ ...resource, destinations: ['copilot', 'copilot'] }, files),
    /destinations/,
  );
});

test('native plugin scopes match the selected client and reject unsupported local scope', () => {
  for (const client of ['claude', 'copilot', 'omp']) {
    assert.deepEqual(validateInstallationTarget({ kind: 'plugin', client, scope: 'user' }), {
      kind: 'plugin',
      client,
      scope: 'user',
    });
    assert.deepEqual(validateInstallationTarget({ kind: 'plugin', client, scope: 'project' }), {
      kind: 'plugin',
      client,
      scope: 'project',
    });
  }
  assert.deepEqual(validateInstallationTarget({ kind: 'plugin', client: 'claude', scope: 'local' }), {
    kind: 'plugin',
    client: 'claude',
    scope: 'local',
  });
  assert.throws(() => validateInstallationTarget({ kind: 'plugin', client: 'copilot', scope: 'local' }), /Unsupported/);
  assert.throws(() => validateInstallationTarget({ kind: 'plugin', client: 'omp', scope: 'local' }), /Unsupported/);
});

test('unsupported resource kind and native client are rejected', () => {
  assert.throws(() => validateInstallationTarget({ kind: 'collection', scope: 'project' }), /Unsupported/);
  assert.throws(() => validateInstallationTarget({ kind: 'plugin', client: 'unknown', scope: 'user' }), /Unsupported/);
});
