import assert from 'node:assert/strict';
import test from 'node:test';

import { describeInspectionSource } from '../index.js';
import * as inspectionRules from '../index.js';

test('inspection source rules distinguish standalone resources, indexed plugins and pinned GitHub subdirectories', () => {
  assert.deepEqual(describeInspectionSource({ kind: 'skill', path: 'skills/review', entry: 'SKILL.md', ref: 'a1' }), {
    supported: true,
    source: 'indexed-resource',
    path: 'skills/review',
    ref: 'a1',
  });
  assert.deepEqual(describeInspectionSource({ kind: 'plugin', packagePath: 'plugins/review', ref: 'a1' }), {
    supported: true,
    source: 'indexed-plugin',
    path: 'plugins/review',
    ref: 'a1',
  });
  assert.equal(
    describeInspectionSource({
      kind: 'plugin',
      url: 'https://github.com/acme/plugins.git',
      gitSubdir: 'review',
      ref: 'a'.repeat(40),
    }).source,
    'github-subdirectory',
  );
  assert.equal(
    describeInspectionSource({
      kind: 'plugin',
      url: 'https://github.com/acme/plugins.git',
      gitSubdir: 'review',
      ref: 'main',
    }).supported,
    false,
  );
  assert.equal(
    describeInspectionSource({
      kind: 'plugin',
      url: 'https://github.com/acme/plugins.git',
      gitSubdir: '..\\outside',
      ref: 'a'.repeat(40),
    }).supported,
    false,
  );
  assert.deepEqual(
    describeInspectionSource({ kind: 'plugin', url: 'https://github.com/acme/repo.git', ref: 'a'.repeat(40) }),
    {
      supported: true,
      source: 'github-repository',
      path: '',
      ref: 'a'.repeat(40),
    },
  );
  assert.equal(
    describeInspectionSource({
      kind: 'plugin',
      packagePath: 'plugins/review',
      url: 'https://github.com/acme/plugins.git',
      gitSubdir: 'review',
      ref: 'main',
    }).supported,
    false,
  );
  assert.deepEqual(describeInspectionSource({ kind: 'unsupported', path: 'anything', ref: 'a'.repeat(40) }), {
    supported: false,
    source: 'unverifiable',
  });
});
test('installed inspection supports managed standalone artifact scopes only', () => {
  const cases = [
    ['skill', 'project', true],
    ['skill', 'user', true],
    ['agent', 'project', true],
    ['agent', 'user', true],
    ['instruction', 'project', true],
    ['instruction', 'user', false],
    ['plugin', 'project', false],
    ['plugin', 'local', false],
  ];
  for (const [kind, scope, expected] of cases) {
    assert.equal(inspectionRules.supportsInstalledInspection(kind, scope), expected, `${kind}:${scope}`);
  }
});
