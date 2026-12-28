import assert from 'node:assert/strict';
import test from 'node:test';

import { validateContributionRequest, contributionMessageProblem, mayContainSecret } from '../index.js';

test('standalone contribution permits project/user skills and agents but project-only instructions', () => {
  for (const kind of ['skill', 'agent']) {
    for (const scope of ['project', 'user']) {
      assert.deepEqual(validateContributionRequest({ kind, scope, mode: 'unmanaged' }), { valid: true });
    }
  }
  assert.deepEqual(validateContributionRequest({ kind: 'instruction', scope: 'project', mode: 'unmanaged' }), {
    valid: true,
  });
  assert.deepEqual(validateContributionRequest({ kind: 'instruction', scope: 'user', mode: 'unmanaged' }), {
    valid: false,
    reason: 'unsupported-scope',
  });
});

test('only skills may exclude safe paths, and a new one keeps its entry', () => {
  assert.deepEqual(
    validateContributionRequest({
      kind: 'skill',
      scope: 'project',
      mode: 'unmanaged',
      exclude: ['README.md', 'docs/notes.txt'],
    }),
    { valid: true },
  );
  for (const request of [
    { kind: 'agent', scope: 'project', mode: 'unmanaged', exclude: ['README.md'] },
    { kind: 'skill', scope: 'project', mode: 'installed', exclude: ['../outside'] },
    { kind: 'skill', scope: 'project', mode: 'unmanaged', exclude: ['../outside'] },
    { kind: 'skill', scope: 'project', mode: 'unmanaged', exclude: ['SKILL.md'] },
  ]) {
    assert.deepEqual(validateContributionRequest(request), { valid: false, reason: 'invalid-exclusions' });
  }
});

test('installed changes and native plugin add/update require their matching proposal identities', () => {
  assert.deepEqual(
    validateContributionRequest({
      kind: 'skill',
      scope: 'user',
      mode: 'installed',
      installation: { verified: true, changed: true },
    }),
    { valid: true },
  );
  assert.deepEqual(
    validateContributionRequest({
      kind: 'skill',
      scope: 'project',
      mode: 'installed',
      installation: { verified: false, changed: true },
    }),
    {
      valid: false,
      reason: 'unverified-installation',
    },
  );
  assert.deepEqual(validateContributionRequest({ kind: 'plugin', mode: 'add', packagePath: 'plugins/new' }), {
    valid: true,
  });
  assert.deepEqual(
    validateContributionRequest({
      kind: 'plugin',
      mode: 'update',
      packagePath: 'plugins/existing',
      plugin: { verified: true, packagePath: 'plugins/existing' },
    }),
    { valid: true },
  );
  assert.deepEqual(
    validateContributionRequest({
      kind: 'plugin',
      mode: 'update',
      packagePath: 'plugins/other',
      plugin: { verified: true, packagePath: 'plugins/existing' },
    }),
    {
      valid: false,
      reason: 'plugin-path-mismatch',
    },
  );
  assert.deepEqual(
    validateContributionRequest({
      kind: 'plugin',
      mode: 'update',
      packagePath: '../outside',
      plugin: { verified: true },
    }),
    {
      valid: false,
      reason: 'unsafe-path',
    },
  );
});

test('a sentence can name a token, and only a quoted value or a known secret blocks it', () => {
  const title = 'fix(skill): token: authentication-rework';
  assert.equal(contributionMessageProblem({ title, body: 'Uses password: correct-horse-battery.' }), undefined);
  assert.equal(contributionMessageProblem({ title, body: "token = 'abcdefghijklmnop'" }).reason, 'secret-message');
  assert.ok(mayContainSecret('token: authentication-rework'), 'files keep the wider rule');
});
